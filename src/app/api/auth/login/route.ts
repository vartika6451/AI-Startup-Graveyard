import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api/handler";
import { errors, readJsonBody } from "@/lib/api/errors";
import { burnPasswordCheck, hashPassword, needsRehash, verifyPassword } from "@/lib/services/crypto";
import { loginSchema } from "@/lib/validation/schemas";
import { assertNotRateLimited, clientIp, enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES, getRateLimiter } from "@/lib/rate-limit";
import { publicUser, startSession } from "@/lib/auth/server";

export const POST = withApi(async (request) => {
  await enforceRateLimit(`login:ip:${clientIp(request)}`, RULES.loginIp);

  const { email, password } = loginSchema.parse(await readJsonBody(request));
  // Only failed attempts count, and the key includes the client IP, so a third
  // party cannot lock a victim out by sending bad logins for their email.
  const failKey = `login:fail:${email}:${clientIp(request)}`;
  await assertNotRateLimited(failKey, RULES.loginFail);

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await burnPasswordCheck(password);
    await enforceRateLimit(failKey, RULES.loginFail);
    throw errors.invalidCredentials();
  }

  if (!(await verifyPassword(password, user.password))) {
    await enforceRateLimit(failKey, RULES.loginFail);
    throw errors.invalidCredentials();
  }
  await getRateLimiter().reset(failKey);

  // Transparently upgrade legacy PBKDF2 (or weaker scrypt) hashes.
  if (needsRehash(user.password)) {
    await prisma.user.update({
      where: { id: user.id },
      data: { password: await hashPassword(password) },
    });
  }

  await startSession(user.id, request);
  return Response.json({
    user: publicUser({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      persona: user.persona,
      createdAt: user.createdAt,
    }),
  });
});
