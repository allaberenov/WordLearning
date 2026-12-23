import type { Card, Prisma, UserSettings } from "@prisma/client";
import { ApiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { startOfDayInTimeZone, endOfDayInTimeZone } from "@/lib/date";
import { previewRatings, scheduleCard, type FsrsRating, type SchedulableCard } from "@/lib/fsrs";
import { assertDeckOwner } from "@/lib/decks";
import { getOrCreateSettings } from "@/lib/settings";

function toSchedulableCard(card: Card): SchedulableCard {
  return {
    state: card.state,
    difficulty: card.difficulty,
    stability: card.stability,
    dueAt: card.dueAt,
    lastReviewedAt: card.lastReviewedAt,
    scheduledDays: card.scheduledDays,
    reps: card.reps,
    lapses: card.lapses,
    learningSteps: card.learningSteps
  };
}

function serializeCardForReview(card: Card, settings: UserSettings, now: Date) {
  return {
    id: card.id,
    revision: card.revision,
    word: card.word,
    normalizedWord: card.normalizedWord,
    partOfSpeech: card.partOfSpeech,
    transcription: card.transcription,
    translations: card.translations,
    definitionEn: card.definitionEn,
    examples: card.examples,
    state: card.state,
    previews: previewRatings(toSchedulableCard(card), now, settings.desiredRetention)
  };
}

export async function getNextReviewCard(
  userId: string,
  deckId?: string | null,
  db: Prisma.TransactionClient = prisma
) {
  if (deckId) await assertDeckOwner(userId, deckId, db);

  const settings = await getOrCreateSettings(userId, undefined, db);
  const timezone = settings.timezone || "UTC";
  const now = new Date();
  const todayReviewFilter = {
    userId,
    reviewedAt: {
      gte: startOfDayInTimeZone(now, timezone),
      lte: endOfDayInTimeZone(now, timezone)
    }
  };
  const reviewedToday = await db.review.count({ where: todayReviewFilter });
  if (reviewedToday >= settings.maxReviewsPerDay) {
    return { card: null, reason: "limit" as const };
  }

  const deckFilter = deckId ? { deckId } : { deck: { userId } };
  const dueCard = await db.card.findFirst({
    where: {
      ...deckFilter,
      state: { not: "NEW" },
      dueAt: { lte: now }
    },
    orderBy: [{ dueAt: "asc" }, { lastReviewedAt: "asc" }]
  });

  if (dueCard) {
    return { card: serializeCardForReview(dueCard, settings, now), reason: null };
  }

  const newToday = await db.review.count({ where: { ...todayReviewFilter, previousState: "NEW" } });
  const newRemaining = Math.max(0, settings.newCardsPerDay - newToday);
  if (newRemaining <= 0) {
    return { card: null, reason: "new-limit" as const };
  }

  const newCards = await db.card.findMany({
    where: {
      ...deckFilter,
      state: "NEW",
      dueAt: { lte: now }
    },
    orderBy: [{ createdAt: "asc" }],
    take: settings.newCardOrder === "RANDOM" ? Math.min(20, newRemaining + 20) : 1
  });

  const newCard =
    settings.newCardOrder === "RANDOM" && newCards.length > 0
      ? newCards[Math.floor(Math.random() * newCards.length)]
      : newCards[0];

  if (!newCard) {
    return { card: null, reason: "empty" as const };
  }

  return { card: serializeCardForReview(newCard, settings, now), reason: null };
}

export async function submitReview(
  userId: string,
  cardId: string,
  rating: FsrsRating,
  responseTimeMs?: number,
  revision?: number,
  db?: Prisma.TransactionClient
) {
  const saveReview = async (tx: Prisma.TransactionClient) => {
    const card = await tx.card.findFirst({ where: { id: cardId, deck: { userId } } });
    if (!card) throw new ApiError(404, "Карточка не найдена.", "CARD_NOT_FOUND");
    if (revision !== undefined && revision !== card.revision) throw staleReviewError();

    const now = new Date();
    if (
      revision === undefined &&
      card.dueAt > now &&
      card.lastReviewedAt &&
      now.getTime() - card.lastReviewedAt.getTime() < 30_000
    ) {
      throw new ApiError(409, "Ответ по этой карточке уже сохранен.", "REVIEW_ALREADY_SAVED");
    }

    const settings = await getOrCreateSettings(userId, undefined, tx);
    const result = scheduleCard(toSchedulableCard(card), rating, now, settings.desiredRetention);
    const { count } = await tx.card.updateMany({
      where: { id: card.id, revision: card.revision },
      data: {
        revision: { increment: 1 },
        dueAt: result.dueAt,
        lastReviewedAt: now,
        state: result.state,
        difficulty: result.difficulty,
        stability: result.stability,
        elapsedDays: result.elapsedDays,
        scheduledDays: result.scheduledDays,
        learningSteps: result.learningSteps,
        reps: { increment: 1 },
        lapses: { increment: result.lapsesDelta }
      }
    });
    if (count === 0) throw staleReviewError();

    await tx.review.create({
      data: {
        cardId: card.id,
        userId,
        rating,
        reviewedAt: now,
        previousDueAt: card.dueAt,
        nextDueAt: result.dueAt,
        previousState: card.state,
        nextState: result.state,
        responseTimeMs,
        elapsedDays: result.elapsedDays,
        scheduledDays: result.scheduledDays,
        difficulty: result.difficulty,
        stability: result.stability
      }
    });
    await tx.deck.update({
      where: { id: card.deckId },
      data: { lastStudiedAt: now }
    });
    return result;
  };

  return db ? saveReview(db) : prisma.$transaction(saveReview);
}

function staleReviewError() {
  return new ApiError(409, "Карточка изменилась. Обновите очередь повторений.", "REVIEW_STALE");
}
