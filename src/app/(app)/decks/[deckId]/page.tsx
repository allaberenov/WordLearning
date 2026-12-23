import Link from "next/link";
import { BookOpen, Clock, GraduationCap, Layers3, Play, PlusCircle, RotateCcw, Sparkles } from "lucide-react";
import { AddWordDialog } from "@/components/cards/add-word-dialog";
import { CardTable } from "@/components/cards/card-table";
import { DeckFilters } from "@/components/cards/deck-filters";
import { DeckDangerActions } from "@/components/decks/deck-danger-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth";
import { getDeckPageData } from "@/lib/decks";
import { prisma } from "@/lib/prisma";
import { cardStateLabels } from "@/lib/labels";
import type { GeneratedCardInput } from "@/lib/schemas";

function toSearchParams(input: Record<string, string | string[] | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else if (value) {
      params.set(key, value);
    }
  }
  return params;
}

function normalizeExamples(value: unknown): GeneratedCardInput["examples"] {
  if (Array.isArray(value) && value.length === 2) {
    return value.map((item) => ({
      en: typeof item?.en === "string" ? item.en : "",
      ru: typeof item?.ru === "string" ? item.ru : ""
    })) as GeneratedCardInput["examples"];
  }
  return [
    { en: "", ru: "" },
    { en: "", ru: "" }
  ];
}

function paginationItems(currentPage: number, totalPages: number) {
  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  return [...pages]
    .filter((page) => page >= 1 && page <= totalPages)
    .sort((a, b) => a - b);
}

export default async function DeckPage({
  params,
  searchParams
}: {
  params: Promise<{ deckId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const { deckId } = await params;
  const queryParams = await searchParams;
  const urlParams = toSearchParams(queryParams);
  const data = await getDeckPageData(
    user.id,
    deckId,
    urlParams,
    user.settings?.timezone || user.timezone || "UTC"
  );
  const decks = await prisma.deck.findMany({
    where: { userId: user.id },
    orderBy: { name: "asc" },
    select: { id: true, name: true }
  });

  const cards = data.cards.map((card) => ({
    id: card.id,
    word: card.word,
    normalizedWord: card.normalizedWord,
    partOfSpeech: card.partOfSpeech,
    transcription: card.transcription,
    translations: card.translations,
    definitionEn: card.definitionEn,
    examples: normalizeExamples(card.examples),
    createdAt: card.createdAt,
    dueAt: card.dueAt,
    state: card.state
  }));

  const summary = [
    { label: "Всего", value: data.totalCards, icon: Layers3, tone: "text-blue bg-blue-soft" },
    { label: cardStateLabels.NEW, value: data.stateCounts.NEW, icon: PlusCircle, tone: "text-blue bg-blue-soft" },
    {
      label: cardStateLabels.LEARNING,
      value: data.stateCounts.LEARNING + data.stateCounts.RELEARNING,
      icon: RotateCcw,
      tone: "text-warning bg-warning/10"
    },
    { label: cardStateLabels.REVIEW, value: data.stateCounts.REVIEW, icon: Clock, tone: "text-primary bg-primary/10" },
    { label: "Просрочены", value: data.overdueCount, icon: BookOpen, tone: "text-destructive bg-destructive/10" },
    { label: cardStateLabels.MATURE, value: data.stateCounts.MATURE, icon: GraduationCap, tone: "text-success bg-success/10" }
  ];
  const { pagination } = data;
  const pageStart =
    pagination.totalItems === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const pageEnd = Math.min(pagination.totalItems, pagination.page * pagination.pageSize);

  function pageHref(page: number) {
    const nextParams = new URLSearchParams(urlParams.toString());
    if (page <= 1) nextParams.delete("page");
    else nextParams.set("page", String(page));
    const query = nextParams.toString();
    return query ? `?${query}` : `/decks/${data.deck.id}`;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-semibold tracking-normal">{data.deck.name}</h1>
            {data.dueTodayCount > 0 ? <Badge variant="warning">{data.dueTodayCount} к повторению</Badge> : null}
            {data.deck.assignedByTeacherId ? <Badge variant="blue">назначено преподавателем</Badge> : null}
          </div>
          {data.deck.description ? (
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{data.deck.description}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href={`/practice?deckId=${data.deck.id}`}>
              <Sparkles className="h-4 w-4" />
              Начать урок
            </Link>
          </Button>
          <Button asChild>
            <Link href={`/review?deckId=${data.deck.id}`}>
              <Play className="h-4 w-4" />
              Начать повторение
            </Link>
          </Button>
          <AddWordDialog deckId={data.deck.id} />
          <DeckDangerActions deck={data.deck} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {summary.map((item) => {
          const Icon = item.icon;
          return (
            <Card key={item.label} className="transition-colors hover:border-border-strong">
              <CardContent className="flex min-h-28 flex-col justify-between p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-muted-foreground">{item.label}</div>
                  <div className={`flex h-9 w-9 items-center justify-center rounded-md ${item.tone}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <div className="mt-2 text-2xl font-semibold">{item.value}</div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <DeckFilters />
      <CardTable
        cards={cards}
        decks={decks}
      />
      {pagination.totalItems > 0 ? (
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <div>
            Показаны {pageStart}–{pageEnd} из {pagination.totalItems}. По {pagination.pageSize} карточек на странице.
          </div>
          {pagination.totalPages > 1 ? (
            <div className="flex flex-wrap gap-2">
              <Button
                asChild
                variant="outline"
                size="sm"
                className={pagination.page <= 1 ? "pointer-events-none opacity-50" : undefined}
                aria-disabled={pagination.page <= 1}
              >
                <Link href={pageHref(Math.max(1, pagination.page - 1))}>Назад</Link>
              </Button>
              {paginationItems(pagination.page, pagination.totalPages).map((page, index, pages) => (
                <div key={page} className="flex items-center gap-2">
                  {index > 0 && page - pages[index - 1] > 1 ? (
                    <span className="px-1 text-muted-foreground">…</span>
                  ) : null}
                  <Button
                    asChild
                    variant={page === pagination.page ? "primary" : "outline"}
                    size="sm"
                    aria-current={page === pagination.page ? "page" : undefined}
                  >
                    <Link href={pageHref(page)}>{page}</Link>
                  </Button>
                </div>
              ))}
              <Button
                asChild
                variant="outline"
                size="sm"
                className={pagination.page >= pagination.totalPages ? "pointer-events-none opacity-50" : undefined}
                aria-disabled={pagination.page >= pagination.totalPages}
              >
                <Link href={pageHref(Math.min(pagination.totalPages, pagination.page + 1))}>Вперёд</Link>
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
