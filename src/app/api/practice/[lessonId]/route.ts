import { z } from "zod";
import { ApiError, apiOk, handleApiError, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { actOnPractice, practiceActionSchema } from "@/lib/practice/service";

export const runtime = "nodejs";
export const maxDuration = 90;

export async function POST(request: Request, { params }: { params: Promise<{ lessonId: string }> }) {
  try {
    const user = await requireApiUser();
    const { lessonId } = await params;
    if (!z.string().uuid().safeParse(lessonId).success) throw new ApiError(404, "Урок не найден.", "PRACTICE_NOT_FOUND");
    const input = await readJson(request, practiceActionSchema, { maxBytes: 4500 });
    return apiOk(await actOnPractice(user.id, lessonId, input));
  } catch (error) {
    return handleApiError(error);
  }
}
