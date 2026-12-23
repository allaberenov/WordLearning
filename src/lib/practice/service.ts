import { randomInt } from "node:crypto";
import { Prisma, type PracticeLesson } from "@prisma/client";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireGenerationRateLimit, requireRateLimit } from "@/lib/rate-limit";
import { submitReview } from "@/lib/reviews";
import {
  createPracticePlan, gradeBlank, lessonLength, pickPracticeCards, practiceKinds,
  publicExercise, storedExercisesSchema, type Exercise
} from "./exercises";
import { assessPracticeMessage, generatePracticeExercises } from "./generation";

export const startPracticeSchema = z.object({ deckId: z.string().uuid(), requestId: z.string().uuid() });
export const practiceActionSchema = z.object({
  requestId: z.string().uuid(),
  version: z.number().int().min(0).max(16),
  action: z.discriminatedUnion("type", [
    z.object({ type: z.literal("hint") }),
    z.object({
      type: z.literal("answer"),
      answer: z.union([z.string().trim().min(1).max(800), z.number().int().min(0).max(3)])
    })
  ])
});

const resultSchema = z.object({
  index: z.number(),
  kind: z.enum(practiceKinds),
  word: z.string(),
  theme: z.string(),
  correct: z.boolean(),
  usedHint: z.boolean(),
  feedback: z.string(),
  sample: z.string().optional(),
  goalMet: z.boolean().optional(),
  wordUsed: z.boolean().optional()
});

type Result = z.infer<typeof resultSchema>;
type Summary = {
  results: Result[];
  words: { word: string; needsReview: boolean; dueAt: string }[];
};

export type PracticeView = {
  id: string;
  version: number;
  exercise: ReturnType<typeof publicExercise> | null;
  reaction?: string;
  answered?: boolean;
  summary?: Summary;
};

type PracticeAction = z.infer<typeof practiceActionSchema>;

function practiceConflict() {
  return new ApiError(409, "Этот урок уже изменился. Начните новый урок.", "PRACTICE_STALE");
}

function practiceView(lesson: PracticeLesson): PracticeView {
  if (lesson.reply) return lesson.reply as unknown as PracticeView;
  const exercise = storedExercisesSchema.parse(lesson.exercises)[lesson.position];
  return { id: lesson.id, version: lesson.version, exercise: publicExercise(exercise, lesson.dialogueNode, lesson.usedHint) };
}

export async function startPractice(userId: string, input: z.infer<typeof startPracticeSchema>): Promise<PracticeView> {
  const reservation = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    const existing = await tx.practiceLesson.findUnique({
      where: { userId_requestId: { userId, requestId: input.requestId } }
    });
    if (existing) {
      if (existing.status === "ACTIVE" && existing.deckId === input.deckId) return { existing };
      throw practiceConflict();
    }
    const deck = await tx.deck.findFirst({ where: { id: input.deckId, userId }, select: { id: true } });
    if (!deck) throw new ApiError(404, "Набор не найден.", "DECK_NOT_FOUND");

    const cards = await tx.card.findMany({
      where: { deckId: deck.id },
      select: {
        id: true, word: true, normalizedWord: true, definitionEn: true, partOfSpeech: true, revision: true, dueAt: true,
        reviews: { where: { userId }, orderBy: { reviewedAt: "desc" }, take: 1, select: { rating: true } }
      }
    });
    if (!cards.length) throw new ApiError(422, "Добавьте хотя бы одно слово в этот набор.", "PRACTICE_EMPTY_DECK");

    requireGenerationRateLimit(userId);
    await tx.practiceLesson.updateMany({
      where: { userId, status: { in: ["GENERATING", "ACTIVE"] } },
      data: { status: "ABANDONED", results: [], lastRequestId: null, reply: Prisma.DbNull }
    });
    const lesson = await tx.practiceLesson.create({ data: { userId, ...input } });
    const recent = await tx.practiceLesson.findMany({
      where: { userId, deckId: deck.id, exercises: { not: Prisma.DbNull } },
      orderBy: { createdAt: "desc" }, take: 10, select: { exercises: true }
    });
    const history = recent.flatMap(({ exercises }) => {
      const parsed = storedExercisesSchema.safeParse(exercises);
      return parsed.success ? parsed.data : [];
    });
    const selected = pickPracticeCards(cards.map(({ reviews, ...card }) => ({
      ...card, lastRating: reviews[0]?.rating ?? null
    })), new Date());
    const plan = createPracticePlan(selected, history, randomInt(0, 60));
    return { lesson, plan, history };
  });

  if (reservation.existing) return practiceView(reservation.existing);
  const { lesson, plan, history } = reservation;
  try {
    const exercises = await generatePracticeExercises(plan, history);
    const updated = await prisma.practiceLesson.updateMany({
      where: { id: lesson.id, status: "GENERATING" },
      data: { status: "ACTIVE", exercises }
    });
    if (!updated.count) throw practiceConflict();
    return { id: lesson.id, version: 0, exercise: publicExercise(exercises[0], null, false) };
  } catch (error) {
    await prisma.practiceLesson.updateMany({
      where: { id: lesson.id, status: "GENERATING" }, data: { status: "FAILED" }
    });
    throw error;
  }
}

function invalidAnswer() {
  return new ApiError(422, "Выберите или введите ответ.", "PRACTICE_INVALID_ANSWER");
}

async function evaluate(lesson: PracticeLesson, exercise: Exercise, answer: string | number) {
  const result: Result = {
    index: exercise.index, kind: exercise.kind, word: exercise.card.word, theme: exercise.theme,
    correct: false, usedHint: lesson.usedHint, feedback: exercise.explanation
  };
  if (exercise.kind === "message") {
    if (typeof answer !== "string") throw invalidAnswer();
    const card = await prisma.card.findFirst({
      where: { id: exercise.card.id, deckId: lesson.deckId, revision: exercise.card.revision },
      select: { definitionEn: true }
    });
    if (!card) throw practiceConflict();
    requireRateLimit(`practice:assessment:${lesson.userId}`, 15, 60_000);
    const assessment = await assessPracticeMessage(exercise, card.definitionEn, answer);
    return { result: { ...result, ...assessment, correct: assessment.goalMet && assessment.wordUsed, sample: exercise.example } };
  }
  if (exercise.kind === "blank") {
    if (typeof answer !== "string") throw invalidAnswer();
    return { result: { ...result, correct: gradeBlank(answer, exercise.accepted), sample: exercise.accepted[0] } };
  }
  if (typeof answer !== "number") throw invalidAnswer();
  if (exercise.kind === "choice") {
    if (exercise.options[answer] === undefined) throw invalidAnswer();
    return { result: { ...result, correct: answer === exercise.correct, sample: exercise.options[exercise.correct] } };
  }
  const options = lesson.dialogueNode === null ? exercise.first : exercise.followups[lesson.dialogueNode];
  const branch = options[answer];
  if (!branch) throw invalidAnswer();
  return {
    result: { ...result, correct: lesson.dialogueOk && branch.correct, sample: options.find((option) => option.correct)?.text },
    reaction: branch.reaction,
    next: branch.next
  };
}

async function saveSummary(tx: Prisma.TransactionClient, lesson: PracticeLesson, exercises: Exercise[], results: Result[]) {
  const words: Summary["words"] = [];
  const cards = new Map(exercises.map(({ card }) => [card.id, card]));
  for (const card of cards.values()) {
    const needsReview = exercises.some((exercise, index) =>
      exercise.card.id === card.id && (!results[index].correct || results[index].usedHint)
    );
    const current = await tx.card.findFirst({
      where: { id: card.id, deckId: lesson.deckId, revision: card.revision }, select: { dueAt: true }
    });
    if (!current) throw practiceConflict();
    const dueAt = needsReview || current.dueAt <= new Date()
      ? (await submitReview(lesson.userId, card.id, needsReview ? "AGAIN" : "GOOD", undefined, card.revision, tx)).dueAt
      : current.dueAt;
    words.push({ word: card.word, needsReview, dueAt: dueAt.toISOString() });
  }
  return { results, words };
}

export async function actOnPractice(userId: string, lessonId: string, input: PracticeAction): Promise<PracticeView> {
  const lesson = await prisma.practiceLesson.findFirst({ where: { id: lessonId, userId } });
  if (!lesson) throw new ApiError(404, "Урок не найден.", "PRACTICE_NOT_FOUND");
  if (lesson.lastRequestId === input.requestId && (lesson.status === "ACTIVE" || lesson.status === "COMPLETED")) {
    return practiceView(lesson);
  }
  if (lesson.status !== "ACTIVE" || lesson.version !== input.version) throw practiceConflict();

  const exercises = storedExercisesSchema.parse(lesson.exercises);
  const exercise = exercises[lesson.position];
  const version = lesson.version + 1;
  const where = { id: lesson.id, version: lesson.version, status: "ACTIVE" as const };
  const mutation = { version, lastRequestId: input.requestId };

  if (input.action.type === "hint") {
    if (lesson.usedHint) return practiceView(lesson);
    const reply = { id: lesson.id, version, exercise: publicExercise(exercise, lesson.dialogueNode, true) };
    const { count } = await prisma.practiceLesson.updateMany({ where, data: { ...mutation, usedHint: true, reply } });
    if (!count) throw practiceConflict();
    return reply;
  }

  const assessment = await evaluate(lesson, exercise, input.action.answer);
  const reaction = assessment.reaction;
  if (assessment.next != null) {
    const reply = { id: lesson.id, version, exercise: publicExercise(exercise, assessment.next, lesson.usedHint), reaction };
    const { count } = await prisma.practiceLesson.updateMany({
      where, data: { ...mutation, reply, dialogueNode: assessment.next, dialogueOk: assessment.result.correct }
    });
    if (!count) throw practiceConflict();
    return reply;
  }

  const results = [...z.array(resultSchema).parse(lesson.results), assessment.result];
  const position = lesson.position + 1;
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.practiceLesson.updateMany({
      where, data: { ...mutation, position, results, dialogueNode: null, dialogueOk: true, usedHint: false }
    });
    if (!count) {
      const current = await tx.practiceLesson.findUnique({ where: { id: lesson.id } });
      if (current?.lastRequestId === input.requestId && (current.status === "ACTIVE" || current.status === "COMPLETED")) {
        return practiceView(current);
      }
      throw practiceConflict();
    }
    const summary = position === lessonLength ? await saveSummary(tx, lesson, exercises, results) : undefined;
    const reply: PracticeView = {
      id: lesson.id,
      version,
      exercise: summary ? null : publicExercise(exercises[position], null, false),
      ...(reaction !== undefined ? { reaction } : {}),
      answered: true,
      ...(summary ? { summary } : {})
    };
    await tx.practiceLesson.update({
      where: { id: lesson.id }, data: { ...(summary ? { status: "COMPLETED" } : {}), reply }
    });
    return reply;
  });
}
