import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api/handler";
import { errors, readJsonBody } from "@/lib/api/errors";
import { resetConfirmSchema } from "@/lib/validation/schemas";
import { clientIp, enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { hashToken } from "@/lib/auth/session";
import { hashPassword } from "@/lib/services/crypto";
import { writeAudit } from "@/lib/audit";

export const POST = withApi(async (request) => {
  const ip = clientIp(request);
  await enforceRateLimit(`reset-confirm:ip:${ip}`, RULES.resetConfirmIp);
  const { token, password } = resetConfirmSchema.parse(await readJsonBody(request));

  const now = new Date();
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!record || record.usedAt !== null || record.expiresAt.getTime() <= now.getTime()) {
    throw errors.badRequest("Reset token is invalid or expired");
  }

  const newHash = await hashPassword(password);
  // Claim, password write and session revocation commit together: if the write
  // fails the token is not consumed. The conditional update returns count 0 if the
  // token was consumed concurrently (single use).
  await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: now },
    });
    if (claimed.count === 0) throw errors.badRequest("Reset token is invalid or expired");
    await tx.user.update({ where: { id: record.userId }, data: { password: newHash } });
    // A password reset signs the account out everywhere.
    await tx.session.updateMany({ where: { userId: record.userId, revokedAt: null }, data: { revokedAt: now } });
  });
  await writeAudit({ userId: record.userId, action: "auth.password_reset", ip });

  return Response.json({ success: true });
});
