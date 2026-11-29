import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api/handler";
import { readJsonBody } from "@/lib/api/errors";
import { resetRequestSchema } from "@/lib/validation/schemas";
import { clientIp, enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { hashToken } from "@/lib/auth/session";
import { RESET_TOKEN_TTL_MS } from "@/lib/auth/constants";

/**
 * Always answers 200 with the same body so the endpoint cannot be used to find
 * registered emails. Email delivery is NOT configured: the token is only logged
 * when NODE_ENV is "development". In production a reset token is created but
 * cannot be delivered until a mail provider is wired in.
 */
export const POST = withApi(async (request) => {
  await enforceRateLimit(`reset:ip:${clientIp(request)}`, RULES.resetIp);
  const { email } = resetRequestSchema.parse(await readJsonBody(request));
  await enforceRateLimit(`reset:email:${email}`, RULES.resetEmail);

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (user) {
    const token = crypto.randomBytes(32).toString("base64url");
    await prisma.passwordResetToken.create({
      data: {
        tokenHash: hashToken(token),
        userId: user.id,
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
      },
    });
    if (process.env.NODE_ENV === "development") {
      console.log(`[dev only] Password reset token for ${email}: ${token}`);
    }
  }

  return Response.json({ success: true });
});
