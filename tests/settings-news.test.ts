import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import SettingsPage from "@/app/(app)/settings/page";

const { countUsers } = vi.hoisted(() => ({ countUsers: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "reader", timezone: "UTC" })
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { user: { count: countUsers } }
}));
vi.mock("@/lib/settings", () => ({ getOrCreateSettings: async () => ({}) }));
vi.mock("@/lib/teacher", () => ({ listActiveTeachers: async () => [] }));
vi.mock("@/components/settings/settings-form", () => ({ SettingsForm: () => null }));

it("shows the current registered user count inside the news card", async () => {
  vi.stubGlobal("React", React);
  try {
    countUsers.mockResolvedValue(42);
    const html = renderToStaticMarkup(await SettingsPage());
    expect(html).toMatch(/Новости<\/div>[\s\S]*Нас уже 42<\/p>[\s\S]*Открыть канал/);
    expect(countUsers).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
