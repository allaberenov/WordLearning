"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDownRight, ArrowRight, BookOpen, Check, ChevronDown, Lightbulb, Loader2, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { practiceFormats, PracticeOverview } from "./practice-overview";
import type { PracticeView } from "@/lib/practice/service";
import { lessonLength } from "@/lib/practice/exercises";
import { cn } from "@/lib/utils";

export type PracticeDeck = { id: string; name: string; cardCount: number };

type PracticeAction = { type: "hint" } | { type: "answer"; answer: string | number };
type Phase = "landing" | "loading" | "exercise" | "summary";

const mainButton = "bg-sky-300 text-[#0b1830] hover:bg-sky-200";
const transition = "animate-[practice-enter_220ms_ease-out_both] motion-reduce:animate-none";

async function postPractice(path: string, input: object): Promise<PracticeView> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Не удалось выполнить запрос. Попробуйте ещё раз.");
  return result;
}

export function PracticeClient({ decks, initialDeckId, timezone, overview = true }: {
  decks: PracticeDeck[];
  initialDeckId?: string;
  timezone: string;
  overview?: boolean;
}) {
  const [deckId, setDeckId] = useState(initialDeckId ?? decks[0]?.id ?? "");
  const [phase, setPhase] = useState<Phase>("landing");
  const [view, setView] = useState<PracticeView | null>(null);
  const [gateway, setGateway] = useState<PracticeView | null>(null);
  const [dialogueLine, setDialogueLine] = useState<string>();
  const [text, setText] = useState("");
  const [selection, setSelection] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const lastAction = useRef<{ key: string; requestId: string } | null>(null);
  const deck = decks.find((item) => item.id === deckId);
  const exercise = view?.exercise;

  function reset() {
    setView(null);
    setGateway(null);
    setDialogueLine(undefined);
    setText("");
    setSelection(undefined);
    setError("");
    lastAction.current = null;
  }

  async function start() {
    if (!deck?.cardCount || pending.current) return;
    pending.current = true;
    reset();
    setPhase("loading");
    try {
      setView(await postPractice("/api/practice", { deckId, requestId: crypto.randomUUID() }));
      setPhase("exercise");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось начать урок.");
      setPhase("landing");
    } finally {
      pending.current = false;
    }
  }

  async function act(action: PracticeAction) {
    if (!view || pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    const key = JSON.stringify({ version: view.version, action });
    if (lastAction.current?.key !== key) lastAction.current = { key, requestId: crypto.randomUUID() };
    try {
      const updated = await postPractice(`/api/practice/${view.id}`, {
        requestId: lastAction.current.requestId, version: view.version, action
      });
      if (action.type === "hint") {
        setView(updated);
      } else if (updated.answered) {
        setGateway(updated);
      } else {
        setDialogueLine(updated.reaction);
        setSelection(undefined);
        setView(updated);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось отправить ответ.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function next() {
    if (!gateway) return;
    setSelection(undefined);
    setText("");
    setDialogueLine(undefined);
    setView(gateway);
    setGateway(null);
    setError("");
    if (gateway.summary) setPhase("summary");
  }

  function exit() {
    reset();
    setPhase("landing");
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (gateway || !exercise) return;
    const answer = "options" in exercise ? selection : text.trim();
    if (answer !== undefined && answer !== "") void act({ type: "answer", answer });
  }

  const errorMessage = error ? <p role="alert" className="rounded-lg bg-rose-400/10 px-4 py-3 text-sm text-rose-200">{error}</p> : null;

  if (phase === "landing") {
    return (
      <div className={cn("space-y-4", transition)}>
        <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#071426] px-5 py-8 text-slate-50 sm:px-10 sm:py-11">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_84%_0%,#1d3d6c_0%,transparent_62%)]" aria-hidden="true" />
          <div className="relative grid items-end gap-7 md:grid-cols-[1fr_auto]">
            <div>
              <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-sky-200/10 px-3 py-1 text-xs font-medium text-sky-100">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Новая практика
              </p>
              <h1 className="max-w-2xl text-balance text-4xl font-semibold tracking-tight sm:text-5xl">Слова в ситуациях</h1>
              <p className="mt-4 max-w-xl text-pretty leading-relaxed text-slate-300">
                Применяй свои слова в переписке, диалогах и повседневных ситуациях. Каждый короткий урок даёт четыре новых задания.
              </p>
            </div>
            {decks.length ? (
              <div className="w-full space-y-3 rounded-2xl border border-white/10 bg-[#0b1b31]/90 p-4 md:w-72">
                <label htmlFor="practice-deck" className="flex items-center gap-2 text-sm text-slate-300">
                  <BookOpen className="h-4 w-4" aria-hidden="true" /> Набор для урока
                </label>
                <div className="relative">
                  <select
                    id="practice-deck" value={deckId} onChange={(event) => { setDeckId(event.target.value); setError(""); }}
                    className="focus-ring w-full appearance-none truncate rounded-lg border border-slate-500/60 bg-[#101f37] py-2 pl-3 pr-9 text-sm text-slate-50"
                  >
                    {decks.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-2.5 h-4 w-4 text-slate-300" aria-hidden="true" />
                </div>
                {deck?.cardCount ? (
                  <Button className={cn("w-full justify-between px-4", mainButton)} onClick={() => void start()}>
                    Начать урок <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                ) : (
                  <Button asChild className={cn("w-full", mainButton)}>
                    <Link href={`/decks/${deckId}`}>Добавить слова в набор</Link>
                  </Button>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-slate-300">Для первого урока нужен набор со словами.</p>
                <Button asChild className={mainButton}><Link href="/decks#deck-list">Открыть наборы</Link></Button>
              </div>
            )}
          </div>
          {errorMessage ? <div className="relative mt-4">{errorMessage}</div> : null}
        </section>
        {overview ? <PracticeOverview /> : null}
      </div>
    );
  }

  if (phase === "loading") {
    return (
      <Stage>
        <div role="status" className="py-12 text-center">
          <Loader2 className="mx-auto mb-5 h-8 w-8 animate-spin text-sky-300 motion-reduce:animate-none" aria-hidden="true" />
          <h1 className="text-2xl font-semibold">Готовим урок</h1>
          <p className="mt-2 text-slate-300">ИИ подбирает новые ситуации для слов из набора «{deck?.name}».</p>
        </div>
      </Stage>
    );
  }

  if (phase === "summary" && view?.summary) {
    const { results, words } = view.summary;
    const formatDate = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short", timeZone: timezone });
    return (
      <Stage>
        <div className="mb-6">
          <div className="mb-4 grid h-12 w-12 place-items-center rounded-xl bg-sky-400/15 text-sky-200">
            <Check className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="text-3xl font-semibold">Урок завершён</h1>
          <p className="mt-2 text-slate-300">Верных ответов без подсказки — {results.filter((result) => result.correct && !result.usedHint).length} из {lessonLength}.</p>
        </div>
        <div className="space-y-2">
          {results.map((result) => (
            <details key={result.index} className="group rounded-xl border border-white/10 bg-white/5 px-4 py-3">
              <summary className="cursor-pointer text-sm">
                <span className="ml-1 font-semibold">{result.word}</span>
                <span className="ml-2 text-slate-300">{practiceFormats[result.kind].title}</span>
                <span className={cn("ml-2 text-xs", result.correct && !result.usedHint ? "text-emerald-300" : "text-amber-200")}>
                  {result.usedHint ? "С подсказкой" : result.correct ? "Верно" : "Стоит повторить"}
                </span>
              </summary>
              <div className="mt-3 space-y-2 text-sm text-slate-200">
                {result.goalMet !== undefined ? (
                  <p>Цель {result.goalMet ? "достигнута" : "пока не достигнута"} · Слово {result.wordUsed ? "употреблено уместно" : "стоит употребить иначе"}</p>
                ) : null}
                <p>{result.feedback}</p>
                {result.sample ? <p lang="en" className="rounded-md bg-sky-300/10 px-3 py-2">{result.sample}</p> : null}
              </div>
            </details>
          ))}
        </div>
        <h2 className="mb-2 mt-6 text-lg font-semibold">Следующее повторение</h2>
        <ul className="space-y-2 rounded-xl border border-white/10 p-4 text-sm">
          {words.map(({ word, needsReview, dueAt }) => (
            <li key={word} className="flex flex-wrap justify-between gap-x-4 gap-y-1">
              <span className="font-medium">{word}</span>
              <span className={needsReview ? "text-amber-200" : "text-slate-300"}>{formatDate.format(new Date(dueAt))}</span>
            </li>
          ))}
        </ul>
        <Button className={cn("mt-6", mainButton)} onClick={() => void start()}>
          Начать новый урок <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </Stage>
    );
  }

  if (!exercise) return null;
  const format = practiceFormats[exercise.kind];
  const Icon = format.icon;
  const hasOptions = "options" in exercise;

  return (
    <Stage>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-sky-200">Задание {exercise.index + 1} из {lessonLength}</p>
        <Button type="button" variant="ghost" size="icon" className="text-slate-200 hover:bg-white/10 hover:text-white" disabled={busy || Boolean(gateway?.summary)} onClick={exit} aria-label="Выйти из урока">
          <X className="h-5 w-5" aria-hidden="true" />
        </Button>
      </div>
      <ol aria-label="Ход урока" className="mb-7 mt-2 grid grid-cols-4 gap-1.5">
        {Array.from({ length: lessonLength }, (_, index) => (
          <li key={index} aria-current={index === exercise.index ? "step" : undefined} aria-label={`Задание ${index + 1}`}
            className={cn("h-1 rounded-full transition-colors duration-300", index <= exercise.index ? "bg-sky-300" : "bg-slate-700")} />
        ))}
      </ol>
      <form key={exercise.index} onSubmit={submit} className={cn("space-y-4", transition)}>
        <div>
          <div className={cn("mb-3 grid h-11 w-11 place-items-center rounded-xl", format.tone)}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-semibold">{format.title}</h1>
          <p className="mt-1 text-sm text-slate-300">{exercise.theme}</p>
        </div>
        <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 px-4 py-3">
          <p className="whitespace-pre-line text-lg leading-relaxed">{exercise.prompt}</p>
          {"goal" in exercise ? <><p className="text-sm text-slate-300">{exercise.goal}</p><p className="text-sm text-sky-200">Используй <strong lang="en">{exercise.word}</strong></p></> : null}
        </div>
        {dialogueLine ? <p aria-live="polite" lang="en" className="rounded-xl bg-sky-300/10 px-4 py-3 text-sky-100">{dialogueLine}</p> : null}
        {hasOptions ? (
          <fieldset disabled={busy || Boolean(gateway)} className="space-y-2">
            <legend className="sr-only">Варианты ответа</legend>
            {exercise.options.map((option, index) => (
              <label key={option} className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-sky-300",
                selection === index ? "border-sky-300/80 bg-sky-300/10" : "border-white/15 hover:border-sky-300/40"
              )}>
                <input type="radio" name="practice-option" className="mt-1 accent-sky-300" checked={selection === index} onChange={() => setSelection(index)} />
                <span lang="en">{option}</span>
              </label>
            ))}
          </fieldset>
        ) : exercise.kind === "message" ? (
          <textarea aria-label="Твой ответ" disabled={busy || Boolean(gateway)} rows={3} maxLength={800}
            value={text} onChange={(event) => setText(event.target.value)} placeholder="Напиши ответ на английском"
            className="focus-ring w-full rounded-lg border border-white/15 bg-[#101f37] px-3 py-2 text-slate-50 placeholder:text-slate-400" />
        ) : (
          <input aria-label="Слово или выражение" disabled={busy || Boolean(gateway)} maxLength={160} autoComplete="off"
            value={text} onChange={(event) => setText(event.target.value)} placeholder="Введи слово или выражение"
            className="focus-ring w-full rounded-lg border border-white/15 bg-[#101f37] px-3 py-2 text-slate-50 placeholder:text-slate-400" />
        )}
        {exercise.hint ? <p role="status" className="rounded-lg bg-amber-300/10 px-4 py-3 text-sm text-amber-100">{exercise.hint}</p> : null}
        {errorMessage}
        {gateway?.reaction ? (
          <p aria-live="polite" lang="en" className="flex gap-2 rounded-xl bg-sky-300/10 px-4 py-3 text-sky-100">
            <ArrowDownRight className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {gateway.reaction}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {gateway ? (
            <Button type="button" className={mainButton} onClick={next}>
              {gateway.summary ? "Посмотреть разбор" : "Следующее задание"} <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <>
              <Button type="submit" className={mainButton} disabled={busy || (hasOptions ? selection === undefined : !text.trim())}>
                {busy ? "Подождите…" : "Ответить"}
              </Button>
              {!exercise.hint ? <Button type="button" variant="ghost" disabled={busy}
                className="text-sky-100 hover:bg-white/10 hover:text-white" onClick={() => void act({ type: "hint" })}>
                <Lightbulb className="h-4 w-4" aria-hidden="true" /> Подсказка
              </Button> : null}
            </>
          )}
        </div>
      </form>
    </Stage>
  );
}

function Stage({ children }: { children: ReactNode }) {
  return (
    <section className={cn("mx-auto w-full max-w-2xl rounded-3xl border border-white/10 bg-[#0b1830] p-5 text-slate-50 sm:p-8", transition)}>
      {children}
    </section>
  );
}
