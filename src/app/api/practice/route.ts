import { apiOk, handleApiError, readJson } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { startPractice, startPracticeSchema } from "@/lib/practice/service";

export const runtime = "nodejs";
export const maxDuration = 90;

export async function POST(request: Request) {
  try {
    const user = await requireApiUser();
    const input = await readJson(request, startPracticeSchema, { maxBytes: 1500 });
    return apiOk(await startPractice(user.id, input));
  } catch (error) {
    return handleApiError(error);
  }
}
