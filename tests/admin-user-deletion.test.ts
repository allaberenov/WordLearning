import { randomUUID } from "node:crypto";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "@/app/api/admin/users/[userId]/route";
import { createSession, SESSION_COOKIE } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  return { prisma: new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL }) };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => name === SESSION_COOKIE && token ? { value: token } : undefined })
}));

let token: string | undefined;
const userIds: string[] = [];

async function createUser() {
  const user = await prisma.user.create({ data: {
    email: `${randomUUID()}@example.test`, passwordHash: "unused", settings: { create: {} }
  } });
  userIds.push(user.id);
  return user;
}

function removeUser(userId: string) {
  return DELETE(new Request(`http://localhost/api/admin/users/${userId}`, { method: "DELETE" }), {
    params: Promise.resolve({ userId })
  });
}

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))("admin user deletion against PostgreSQL", () => {
  afterEach(async () => {
    token = undefined;
    vi.unstubAllEnvs();
    await prisma.user.deleteMany({ where: { id: { in: userIds.splice(0) } } });
  });
  afterAll(() => prisma.$disconnect());

  it("rejects anonymous and non-admin requests without deleting the account", async () => {
    const admin = await createUser();
    const member = await createUser();
    const target = await createUser();
    vi.stubEnv("ADMIN_EMAILS", admin.email);

    expect((await removeUser(target.id)).status).toBe(401);
    token = (await createSession(member.id)).token;
    expect((await removeUser(target.id)).status).toBe(403);
    expect(await prisma.user.count({ where: { id: target.id } })).toBe(1);
  });

  it("protects all admin accounts and returns 404 for an unknown account", async () => {
    const admin = await createUser();
    const otherAdmin = await createUser();
    vi.stubEnv("ADMIN_EMAILS", `${admin.email}, ${otherAdmin.email.toUpperCase()}`);
    token = (await createSession(admin.id)).token;

    expect((await removeUser(admin.id)).status).toBe(403);
    expect((await removeUser(otherAdmin.id)).status).toBe(403);
    expect((await removeUser(randomUUID())).status).toBe(404);
    expect(await prisma.user.count({ where: { id: { in: [admin.id, otherAdmin.id] } } })).toBe(2);
  });

  it("deletes one account and its data, while keeping the student's assigned deck", async () => {
    const admin = await createUser();
    const target = await createUser();
    const student = await createUser();
    vi.stubEnv("ADMIN_EMAILS", admin.email);
    const targetSession = await createSession(target.id);
    token = (await createSession(admin.id)).token;

    const deck = await prisma.deck.create({ data: { userId: target.id, name: "My words" } });
    await prisma.practiceLesson.create({ data: { userId: target.id, deckId: deck.id, requestId: randomUUID() } });
    await prisma.teacherStudent.create({ data: { teacherId: target.id, studentId: student.id } });
    const assigned = await prisma.deck.create({ data: { userId: student.id, assignedByTeacherId: target.id, name: "Assigned words" } });
    const cardData = {
      word: "learn", normalizedWord: "learn", partOfSpeech: "verb", definitionEn: "To study", translations: ["учить"], examples: []
    };
    const card = await prisma.card.create({ data: { ...cardData, deckId: deck.id } });
    const assignedCard = await prisma.card.create({ data: { ...cardData, deckId: assigned.id } });
    const reviewData = {
      rating: "GOOD", nextDueAt: new Date(), previousState: "NEW", nextState: "REVIEW",
      elapsedDays: 0, scheduledDays: 1, difficulty: 4, stability: 1
    } as const;
    await prisma.review.createMany({ data: [
      { ...reviewData, userId: target.id, cardId: card.id },
      { ...reviewData, userId: student.id, cardId: assignedCard.id }
    ] });

    const responses = await Promise.all([removeUser(target.id), removeUser(target.id)]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 404]);
    expect(await prisma.userSettings.count({ where: { userId: target.id } })).toBe(0);
    expect(await prisma.session.count({ where: { userId: target.id } })).toBe(0);
    expect(await prisma.deck.count({ where: { id: deck.id } })).toBe(0);
    expect(await prisma.card.count({ where: { id: card.id } })).toBe(0);
    expect(await prisma.review.count({ where: { userId: target.id } })).toBe(0);
    expect(await prisma.practiceLesson.count({ where: { userId: target.id } })).toBe(0);
    expect(await prisma.teacherStudent.count({ where: { teacherId: target.id } })).toBe(0);
    expect(await prisma.deck.findUnique({ where: { id: assigned.id } })).toMatchObject({
      userId: student.id, assignedByTeacherId: null
    });
    expect(await prisma.review.count({ where: { userId: student.id, cardId: assignedCard.id } })).toBe(1);
    token = targetSession.token;
    expect((await removeUser(student.id)).status).toBe(401);
  });
});
