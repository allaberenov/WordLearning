import { z } from "zod";

export const practiceKinds = ["message", "choice", "dialogue", "blank"] as const;
export type PracticeKind = (typeof practiceKinds)[number];
export const lessonLength = 4;
const themes = [
  "путешествия", "работа", "дом", "покупки", "город", "учёба",
  "спорт", "друзья", "технологии", "культура", "природа", "хобби"
];

export type PracticeCard = {
  id: string;
  word: string;
  normalizedWord: string;
  partOfSpeech: string;
  definitionEn: string;
  revision: number;
  dueAt: Date;
  lastRating: "AGAIN" | "HARD" | "GOOD" | "EASY" | null;
};

const plannedCard = z.object({
  id: z.string(),
  word: z.string(),
  revision: z.number().int()
});

export type PracticeSlot = {
  index: number;
  card: PracticeCard;
  kind: PracticeKind;
  theme: string;
};

const copy = z.string().trim().min(1).max(900);
const option = z.string().trim().min(1).max(300);
const basic = {
  index: z.number().int().min(0).max(lessonLength - 1),
  prompt: copy,
  hint: copy,
  explanation: copy
};
const branch = z.object({
  text: option, reaction: copy, correct: z.boolean(), next: z.number().int().min(0).max(3).nullable().default(null)
});
const exerciseSchema = z.discriminatedUnion("kind", [
  z.object({ ...basic, kind: z.literal("message"), goal: copy, example: copy }),
  z.object({
    ...basic, kind: z.literal("choice"),
    options: z.array(option).min(2).max(4), correct: z.number().int().nonnegative()
  }),
  z.object({
    ...basic, kind: z.literal("dialogue"),
    first: z.array(branch).min(2).max(3),
    followups: z.array(z.array(branch).min(2).max(3)).max(4).default([])
  }),
  z.object({ ...basic, kind: z.literal("blank"), accepted: z.array(option).min(1).max(6) })
]);
export const storedExercisesSchema = z.array(exerciseSchema.and(z.object({
  theme: copy,
  card: plannedCard
}))).length(lessonLength);
export type Exercise = z.infer<typeof storedExercisesSchema>[number];
type PreviousContext = Pick<Exercise, "card" | "prompt" | "theme">;

export function pickPracticeCards(cards: PracticeCard[], now: Date) {
  function priority(card: PracticeCard) {
    if (card.dueAt > now) return 2;
    return card.lastRating === "AGAIN" || card.lastRating === "HARD" ? 0 : 1;
  }
  const eligible = [...cards].sort((a, b) =>
    priority(a) - priority(b) || a.dueAt.getTime() - b.dueAt.getTime() || a.id.localeCompare(b.id)
  );
  const seen = new Set<string>();
  return eligible.filter((card) => {
    if (seen.has(card.normalizedWord)) return false;
    seen.add(card.normalizedWord);
    return true;
  }).slice(0, 3);
}

export function createPracticePlan(cards: PracticeCard[], history: PreviousContext[], offset: number): PracticeSlot[] {
  const [focus, second = focus, third = second] = cards;
  const usedThemes = new Set<string>();
  const orderedThemes = [...themes.slice(offset % themes.length), ...themes.slice(0, offset % themes.length)];
  return [focus, second, third, focus].map((card, index) => {
    const seen = new Set(history.filter((exercise) => exercise.card.id === card.id).map((exercise) => exercise.theme));
    const available = orderedThemes.filter((theme) => !usedThemes.has(theme));
    const theme = available.find((candidate) => !seen.has(candidate)) ?? available[0];
    usedThemes.add(theme);
    return { card, index, theme, kind: practiceKinds[(offset + index) % practiceKinds.length] };
  });
}

function normalizedText(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/’/g, "'").trim();
}

function normalizedPrompt(text: string) {
  return normalizedText(text).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

const fallbackExplanations = {
  message: "Сравни свою формулировку с примером ответа.",
  choice: "Ниже указан вариант, который подходит по условиям.",
  dialogue: "Сравни свою реплику с подходящим вариантом.",
  blank: "Ниже указана форма слова, которая подходит к реплике."
};

export function parseExercises(raw: unknown, plan: PracticeSlot[], history: PreviousContext[]): Exercise[] {
  const shape = z.object({ index: basic.index, kind: z.enum(practiceKinds) }).passthrough();
  const { exercises } = z.object({ exercises: z.array(shape).length(lessonLength) }).parse(raw);
  const prompts = new Set<string>();
  return plan.map((slot) => {
    const received = exercises.find(({ index }) => index === slot.index);
    if (!received || received.kind !== slot.kind) throw new Error("Unexpected exercise index or format");
    const exercise = exerciseSchema.parse({
      ...received,
      hint: copy.safeParse(received.hint).data ?? `Вспомни значение слова — ${slot.card.definitionEn}`,
      explanation: copy.safeParse(received.explanation).data ?? fallbackExplanations[slot.kind]
    });
    const prompt = normalizedPrompt(exercise.prompt);
    if (!prompt || prompts.has(prompt) || history.some((old) =>
      old.card.id === slot.card.id && normalizedPrompt(old.prompt) === prompt
    )) throw new Error("Repeated exercise context");
    prompts.add(prompt);

    if (exercise.kind === "choice" && (
      exercise.correct >= exercise.options.length ||
      new Set(exercise.options.map(normalizedPrompt)).size !== exercise.options.length
    )) throw new Error("Invalid choice key");

    if (exercise.kind === "blank" && exercise.prompt.match(/_{3,}/g)?.length !== 1) {
      throw new Error("Invalid blank");
    }

    if (exercise.kind === "dialogue") {
      const groups = [exercise.first, ...exercise.followups];
      if (exercise.first.some((item) => item.next !== null && item.next >= exercise.followups.length) ||
        exercise.followups.some((group) => group.some((item) => item.next !== null)) ||
        groups.some((group) => new Set(group.map((item) => normalizedPrompt(item.text))).size !== group.length) ||
        !exercise.first.some((item) => item.correct &&
          (item.next === null || exercise.followups[item.next].some((followup) => followup.correct))
        ) || groups.some((group) => group.every((item) => item.correct))) {
        throw new Error("Invalid dialogue branch");
      }
    }

    const { id, word, revision } = slot.card;
    return { ...exercise, theme: slot.theme, card: { id, word, revision } };
  });
}

export function gradeBlank(answer: string, accepted: string[]) {
  const normalize = (text: string) => normalizedText(text).replace(/[.!?]+$/, "").trim().replace(/\s+/g, " ");
  return accepted.some((form) => normalize(form) === normalize(answer));
}

export function publicExercise(exercise: Exercise, node: number | null, usedHint: boolean) {
  const { index, kind, prompt, theme } = exercise;
  const base = { index, kind, prompt, theme, ...(usedHint ? { hint: exercise.hint } : {}) };
  switch (kind) {
    case "message":
      return { ...base, kind, word: exercise.card.word, goal: exercise.goal };
    case "choice":
      return { ...base, kind, options: exercise.options };
    case "dialogue": {
      const options = node === null ? exercise.first : exercise.followups[node];
      return { ...base, kind, options: options.map(({ text }) => text) };
    }
    case "blank":
      return { ...base, kind };
  }
}
