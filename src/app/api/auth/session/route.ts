import { authStore } from "@/server/auth-store";
import { getRequestSession } from "@/server/auth-guard";

export async function GET(request: Request) {
  const session = await getRequestSession(request);
  if (!session || session.userId === "voice-media-bridge") {
    return Response.json({ data: null }, { status: 401 });
  }
  return Response.json({ data: authStore.findUser(session.userId) });
}
