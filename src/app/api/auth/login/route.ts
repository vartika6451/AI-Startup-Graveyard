import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api/handler";
import { errors, readJsonBody } from "@/lib/api/errors";
import { burnPasswordCheck, hashPassword, needsRehash, verifyPassword } from "@/lib/services/crypto";
import { loginSchema } from "@/lib/validation/schemas";
import { clientIp, enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { publicUser, startSession } from "@/lib/auth/server";

export const POST = withApi(async (request) => {
  await enforceRateLimit(`login:ip:${clientIp(request)}`, RULES.loginIp);

  const { email, password } = loginSchema.parse(await readJsonBody(request));
  await enforceRateLimit(`login:email:${email}`, RULES.loginEmail);

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await burnPasswordCheck(password);
    throw errors.invalidCredentials();
  }

  if (!(await verifyPassword(password, user.password))) {
    throw errors.invalidCredentials();
  }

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
