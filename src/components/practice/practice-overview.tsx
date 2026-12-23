import { BetweenHorizontalStart, ListChecks, MessageCircleReply, MessagesSquare } from "lucide-react";
import type { PracticeKind } from "@/lib/practice/exercises";

export const practiceFormats = {
  message: {
    title: "Ответить на сообщение",
    description: "Напиши ответ своими словами. В разборе видно, удалось ли передать мысль и уместно употребить слово.",
    icon: MessageCircleReply,
    tone: "bg-sky-400/15 text-sky-200"
  },
  choice: {
    title: "Выбрать по контексту",
    description: "Прочитай объявление и найди подходящий вариант. Так проще замечать детали, которые меняют смысл.",
    icon: ListChecks,
    tone: "bg-indigo-400/15 text-indigo-200"
  },
  dialogue: {
    title: "Пройти диалог",
    description: "Выбирай реплики и наблюдай за реакцией собеседника. Потренируйся вести разговор к своей цели.",
    icon: MessagesSquare,
    tone: "bg-cyan-400/15 text-cyan-200"
  },
  blank: {
    title: "Дополнить реплику",
    description: "Вспомни слово, которое подходит по смыслу. Заодно потренируешься ставить его в нужную форму.",
    icon: BetweenHorizontalStart,
    tone: "bg-violet-400/15 text-violet-200"
  }
} satisfies Record<PracticeKind, { title: string; description: string; icon: typeof ListChecks; tone: string }>;

export function PracticeOverview() {
  return (
    <section aria-label="Форматы новой практики" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {Object.values(practiceFormats).map(({ title, description, icon: Icon, tone }) => (
        <article key={title} className="rounded-2xl border border-white/10 bg-[#0e1c33] p-5 text-slate-50 transition-colors duration-300 hover:border-sky-300/40">
          <div className={`mb-4 grid h-11 w-11 place-items-center rounded-xl ${tone}`}>
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mb-1.5 font-semibold">{title}</h2>
          <p className="text-sm leading-relaxed text-slate-300">{description}</p>
        </article>
      ))}
    </section>
  );
}
