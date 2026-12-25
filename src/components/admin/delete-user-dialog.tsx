"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/dialog";

export function DeleteUserDialog({ userId, email }: { userId: string; email: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function changeOpen(nextOpen: boolean) {
    if (pending) return;
    setError(null);
    setOpen(nextOpen);
  }

  async function remove() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, { method: "DELETE" });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        setError(payload?.error || "Не удалось удалить пользователя.");
        return;
      }
      setOpen(false);
      toast({ title: "Пользователь удалён" });
      router.refresh();
    } catch {
      setError("Нет соединения с сервером.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="mt-2 text-destructive" aria-label={`Удалить ${email}`}>
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          Удалить
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md" aria-busy={pending}>
        <DialogHeader>
          <DialogTitle>Удалить пользователя?</DialogTitle>
          <DialogDescription className="pr-4">
            Аккаунт <strong className="break-all font-medium text-foreground">{email}</strong>, его наборы, карточки и
            история обучения будут удалены без возможности восстановления.
          </DialogDescription>
        </DialogHeader>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        <div className="flex flex-wrap justify-end gap-2">
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={pending}>Отмена</Button>
          </DialogClose>
          <Button type="button" variant="destructive" onClick={remove} disabled={pending}>
            {pending ? "Удаляем…" : "Удалить пользователя"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
