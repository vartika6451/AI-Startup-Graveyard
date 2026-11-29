import { withApi } from "@/lib/api/handler";
import { getCurrentUser, publicUser } from "@/lib/auth/server";

export const GET = withApi(async () => {
  const user = await getCurrentUser();
  return Response.json({ user: user ? publicUser(user) : null });
});
