import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { POST as startRoute } from "@/app/api/practice/route";
import { POST as actionRoute } from "@/app/api/practice/[lessonId]/route";
import { prisma } from "@/lib/prisma";
import { requestPracticeJson } from "@/lib/openai";
import type { PracticeView } from "@/lib/practice/service";
import type { PracticeKind } from "@/lib/practice/exercises";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL }) };
});
vi.mock("@/lib/auth", () => ({ requireApiUser: async () => ({ id: userId }) }));
vi.mock("@/lib/openai", () => ({ requestPracticeJson: vi.fn() }));

let userId: string;
const api = "http://localhost/api/practice";

function start(deckId: string, requestId = randomUUID()) {
  return startRoute(new Request(api, { method: "POST", body: JSON.stringify({ deckId, requestId }) }));
}

function respond(view: PracticeView, action: { type: "hint" } | { type: "answer"; answer: string | number }, requestId = randomUUID()) {
  return actionRoute(
    new Request(`${api}/${view.id}`, {
      method: "POST", body: JSON.stringify({ requestId, version: view.version, action })
    }),
    { params: Promise.resolve({ lessonId: view.id }) }
  );
}

async function parse(response: Response): Promise<PracticeView> {
  const data = await response.json();
  expect(response.status, JSON.stringify(data)).toBe(200);
  return data;
}

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))("practice lesson routes against PostgreSQL", () => {
  afterEach(async () => {
    if (userId) await prisma.user.deleteMany({ where: { id: userId } });
  });
  afterAll(() => prisma.$disconnect());

  it("restarts cleanly, saves only on completion and replays the final response", async () => {
    let generations = 0;
    vi.mocked(requestPracticeJson).mockImplementation(async (operation, _, input) => {
      if (operation === "grade_lesson") return { goalMet: true, wordUsed: false, feedback: "Add the target word." };
      generations++;
      const { slots } = input as { slots: { index: number; kind: PracticeKind; word: string }[] };
      return { exercises: slots.map(({ index, kind, word }) => {
        const base = { index, kind, hint: "Hint", explanation: "Explanation", prompt: `Situation ${generations}/${index} in English` };
        switch (kind) {
          case "message":
            return { ...base, goal: "Respond", example: `Use ${word}.` };
          case "choice":
            return { ...base, options: ["a", "b", "c"], correct: 0 };
          case "blank":
            return { ...base, prompt: `In situation ${generations}/${index}, please ___ here.`, accepted: [word] };
          case "dialogue":
            return {
              ...base,
              first: [{ text: "a", reaction: "Follow-up", correct: true, next: 0 }, { text: "b", reaction: "Stop", correct: false, next: null }],
              followups: [[{ text: "c", reaction: "Good", correct: true, next: null }, { text: "d", reaction: "Bad", correct: false, next: null }]]
            };
        }
      }) };
    });
    const owner = await prisma.user.create({ data: {
      email: `${randomUUID()}@example.test`, passwordHash: "unused", settings: { create: {} }
    } });
    userId = owner.id;
    function cards(words: string[]) {
      return words.map((word) => ({
        word, normalizedWord: word, partOfSpeech: "verb", definitionEn: `The meaning of ${word}`,
        translations: ["значение"], examples: []
      }));
    }
    const deck = await prisma.deck.create({
      data: { userId, name: "Primary", cards: { create: cards(["wait", "walk", "move"]) } }
    });
    await prisma.deck.create({ data: { userId, name: "Another", cards: { create: cards(["ignore"]) } } });

    const sameStart = randomUUID();
    let first = await parse(await start(deck.id, sameStart));
    expect((await parse(await start(deck.id, sameStart))).id).toBe(first.id);
    expect(generations).toBe(1);
    first = await parse(await respond(first, { type: "hint" }));
    expect(first.exercise?.hint).toBe("Hint");
    first = await parse(await respond(first, {
      type: "answer",
      answer: first.exercise && "options" in first.exercise ? 0 : "example"
    }));
    expect(await prisma.review.count({ where: { userId } })).toBe(0);
    let view = await parse(await start(deck.id));
    expect(generations).toBe(2);
    expect(view.id).not.toBe(first.id);
    expect((await respond(first, { type: "hint" })).status).toBe(409);
    expect(await prisma.review.count({ where: { userId } })).toBe(0);

    while (view.exercise) {
      if (view.exercise.kind === "dialogue") {
        view = await parse(await respond(view, { type: "answer", answer: 0 }));
        expect(view.answered).toBeUndefined();
        expect(view.reaction).toBe("Follow-up");
        expect(view.exercise).toMatchObject({ options: ["c", "d"] });
      }
      const answer = "options" in view.exercise! ? 0 : "example";
      const requestId = randomUUID();
      const previous = view;
      if (view.exercise?.index === 3) {
        const requests = await Promise.all([
          respond(previous, { type: "answer", answer }, requestId),
          respond(previous, { type: "answer", answer }, requestId)
        ]);
        view = await parse(requests[0]);
        expect(await parse(requests[1])).toEqual(view);
      } else {
        view = await parse(await respond(previous, { type: "answer", answer }, requestId));
        expect(await prisma.review.count({ where: { userId } })).toBe(0);
      }
    }

    expect(view.summary?.results).toHaveLength(4);
    expect(view.summary?.words.map(({ word }) => word).sort()).toEqual(["move", "wait", "walk"]);
    expect(view.summary?.results.find(({ kind }) => kind === "message")).toMatchObject({ goalMet: true, wordUsed: false, correct: false });
    expect(await prisma.review.count({ where: { userId } })).toBe(3);
  });
});
