import { withApi } from "@/lib/api/handler";
import { requireUser, endSession } from "@/lib/auth/server";
import { prismaSessionStore } from "@/lib/auth/prisma-store";
import { revokeAllSessions } from "@/lib/auth/session";

/** POST /api/auth/logout revokes this session. POST /api/auth/logout?all=1 revokes every session of the user. */
export const POST = withApi(async (request) => {
  const revokeAll = new URL(request.url).searchParams.get("all") === "1";
  if (revokeAll) {
    const user = await requireUser();
    await revokeAllSessions(prismaSessionStore, user.id);
  }
  await endSession();
  return Response.json({ success: true });
});
