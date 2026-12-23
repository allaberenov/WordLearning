import { PracticeClient } from "@/components/practice/practice-client";
import { requireUser } from "@/lib/auth";
import { listDeckSummaries } from "@/lib/decks";

export default async function PracticePage({ searchParams }: { searchParams: Promise<{ deckId?: string }> }) {
  const user = await requireUser();
  const { deckId } = await searchParams;
  const timezone = user.settings?.timezone || user.timezone || "UTC";
  const decks = await listDeckSummaries(user.id, "lastActivity", timezone);
  const selected = decks.find((deck) => deck.id === deckId) ?? decks.find((deck) => deck.cardCount) ?? decks[0];

  return <PracticeClient decks={decks.map(({ id, name, cardCount }) => ({ id, name, cardCount }))} initialDeckId={selected?.id} timezone={timezone} />;
}
