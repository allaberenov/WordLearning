import { isAdminEmail } from "@/lib/admin";
import { ApiError, apiOk, handleApiError } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";

type Params = { params: Promise<{ userId: string }> };

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const admin = await requireApiUser();
    if (!isAdminEmail(admin.email)) {
      throw new ApiError(403, "Удалять пользователей может только администратор.", "FORBIDDEN");
    }

    const { userId } = await params;
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user) {
      throw new ApiError(404, "Пользователь не найден.", "USER_NOT_FOUND");
    }
    if (isAdminEmail(user.email)) {
      throw new ApiError(403, "Аккаунт администратора защищён от удаления.", "ADMIN_ACCOUNT_PROTECTED");
    }

    const { count } = await prisma.user.deleteMany({ where: { id: userId, email: user.email } });
    if (count === 0) {
      throw new ApiError(404, "Пользователь не найден.", "USER_NOT_FOUND");
    }

    return apiOk({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
