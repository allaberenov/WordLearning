import { describe, expect, it } from "vitest";
import {
  createPracticePlan, gradeBlank, parseExercises, pickPracticeCards, publicExercise,
  type PracticeCard
} from "@/lib/practice/exercises";

function card(id: string, lastRating: "AGAIN" | "GOOD" = "GOOD", due = 0): PracticeCard {
  return {
    id, word: id, normalizedWord: id, partOfSpeech: "verb", definitionEn: "move",
    revision: 1, dueAt: new Date(due), lastRating
  };
}

describe("practice lessons", () => {
  it("prioritizes due mistakes and chooses distinct words", () => {
    const cards = [card("walk"), card("wait", "AGAIN"), card("move", "GOOD", 1), card("later", "AGAIN", 500)];
    expect(pickPracticeCards(cards, new Date(100)).map(({ id }) => id)).toEqual(["wait", "walk", "move"]);
  });

  it.each([1, 2, 3])("makes four different themes with %i available words", (count) => {
    const cards = [card("walk"), card("wait"), card("move")].slice(0, count);
    const plan = createPracticePlan(cards, [], 0);
    expect(plan).toHaveLength(4);
    expect(new Set(plan.map(({ card }) => card.id)).size).toBe(count);
    expect(plan[0].card.id).toBe(plan[3].card.id);
    expect(plan[0].kind).not.toBe(plan[3].kind);
    expect(new Set(plan.map(({ theme }) => theme)).size).toBe(4);
    const next = createPracticePlan(cards, plan.map((slot) => ({
      ...slot, prompt: "Context " + slot.index
    })), 0);
    expect(next[0].theme).not.toBe(plan[0].theme);
  });

  it("checks normalized blanks", () => {
    expect(gradeBlank("  Put   OFF. ", ["put off"])).toBe(true);
    expect(gradeBlank("put on", ["put off"])).toBe(false);
  });

  it("validates AI keys and hides them until a hint is requested", () => {
    const plan = createPracticePlan([card("walk")], [], 0);
    const base = (index: number) => ({
      index, prompt: "Context " + index, hint: "Hint", explanation: "Explanation"
    });
    const data = [
      { ...base(0), kind: "message", goal: "Respond", example: "I walk." },
      { ...base(1), kind: "choice", options: ["a", "b", "c"], correct: 0 },
      { ...base(2), kind: "dialogue", first: [
        { text: "a", reaction: "Answer a", correct: true, next: null },
        { text: "b", reaction: "Answer b", correct: false, next: null }
      ], followups: [] },
      { ...base(3), kind: "blank", prompt: "I ___ to work.", accepted: ["walk"] }
    ];
    const lesson = parseExercises({ exercises: data }, plan, []);
    expect(publicExercise(lesson[1], null, false)).not.toHaveProperty("correct");
    expect(publicExercise(lesson[1], null, false)).not.toHaveProperty("hint");
    expect(publicExercise(lesson[1], null, true)).toHaveProperty("hint", "Hint");
    expect(publicExercise(lesson[3], null, false)).not.toHaveProperty("accepted");
    const optionalCopy = data.map((e) => e.kind === "choice" ? { ...e, hint: undefined, explanation: undefined } : e);
    expect(parseExercises({ exercises: optionalCopy }, plan, [])[1]).toMatchObject({
      hint: "Вспомни значение слова — move",
      explanation: "Ниже указан вариант, который подходит по условиям."
    });
    expect(() => parseExercises({ exercises: data.map((e) => e.kind === "choice" ? { ...e, correct: 3 } : e) }, plan, [])).toThrow();
    expect(() => parseExercises({ exercises: data }, plan, [{ ...lesson[0] }])).toThrow();
  });
});
