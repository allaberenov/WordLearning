"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  CircleUserRound,
  LogOut,
  Repeat2,
  Settings,
  ShieldCheck,
  Sparkles,
  UsersRound
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/layout/brand-logo";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/providers/toast-provider";

const baseNavItems = [
  { href: "/decks", label: "Наборы", icon: BookOpen },
  { href: "/practice", label: "Практика", icon: Sparkles },
  { href: "/review", label: "Повторение", icon: Repeat2 },
  { href: "/stats", label: "Статистика", icon: BarChart3 },
  { href: "/teacher", label: "Преподаватель", icon: UsersRound },
  { href: "/settings", label: "Настройки", icon: Settings },
  { href: "/profile", label: "Профиль", icon: CircleUserRound }
];

export function AppShell({
  children,
  user
}: {
  children: React.ReactNode;
  user: { email: string; name: string | null; isAdmin?: boolean; pendingTeacherRequestCount?: number };
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const navItems = user.isAdmin
    ? [...baseNavItems, { href: "/admin", label: "Админ", icon: ShieldCheck }]
    : baseNavItems;

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    toast({ title: "Вы вышли из аккаунта" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen pb-20 lg:pb-0">
      <header className="sticky top-0 z-40 border-b border-border bg-background-secondary/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/decks" className="focus-ring flex items-center gap-2 rounded-md">
            <BrandLogo compact />
          </Link>
          <nav className="hidden items-center gap-1 lg:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const notificationCount =
                item.href === "/teacher" ? user.pendingTeacherRequestCount ?? 0 : 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "focus-ring relative inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground",
                    active && "bg-blue-soft text-foreground shadow-soft"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                  {notificationCount > 0 ? (
                    <span className="absolute right-1 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground shadow-soft">
                      {notificationCount > 99 ? "99+" : notificationCount}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/profile"
              className="focus-ring hidden min-w-0 max-w-48 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-surface-hover hover:text-foreground xl:flex"
            >
              <CircleUserRound className="h-4 w-4 shrink-0" />
              <span className="truncate">{user.name || user.email}</span>
            </Link>
            <Button type="button" variant="ghost" size="icon" onClick={logout} title="Выйти" aria-label="Выйти">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:py-8">{children}</main>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid border-t border-border bg-card lg:hidden"
        style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          const notificationCount =
            item.href === "/teacher" ? user.pendingTeacherRequestCount ?? 0 : 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              title={item.label}
              className={cn(
                "focus-ring relative flex h-14 items-center justify-center text-muted-foreground",
                active && "bg-blue-soft text-primary"
              )}
            >
              <Icon className="h-5 w-5" />
              <span className="sr-only">{item.label}</span>
              {notificationCount > 0 ? (
                <span className="absolute left-1/2 top-1 flex h-4 min-w-4 translate-x-0 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground shadow-soft">
                  {notificationCount > 99 ? "99+" : notificationCount}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
