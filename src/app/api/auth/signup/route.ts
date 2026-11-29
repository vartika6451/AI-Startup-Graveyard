import { prisma } from "@/lib/db";
import { withApi } from "@/lib/api/handler";
import { errors, readJsonBody } from "@/lib/api/errors";
import { hashPassword } from "@/lib/services/crypto";
import { signupSchema } from "@/lib/validation/schemas";
import { clientIp, enforceRateLimit } from "@/lib/rate-limit/enforce";
import { RULES } from "@/lib/rate-limit";
import { publicUser, startSession } from "@/lib/auth/server";

export const POST = withApi(async (request) => {
  await enforceRateLimit(`signup:ip:${clientIp(request)}`, RULES.signupIp);

  const { name, email, password, role } = signupSchema.parse(await readJsonBody(request));

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw errors.conflict("An account with this email already exists");

  // The submitted "role" is only a self-described persona. Privileges always start at FREE.
  const user = await prisma.user.create({
    data: {
      name,
      email,
      password: await hashPassword(password),
      role: "FREE",
      persona: role ?? null,
    },
  });

  await startSession(user.id, request);
  return Response.json(
    {
      user: publicUser({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        persona: user.persona,
        createdAt: user.createdAt,
      }),
    },
    { status: 201 },
  );
});
