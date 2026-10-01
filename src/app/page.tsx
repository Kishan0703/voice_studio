import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  readSessionTokenFromCookieHeader,
  verifySessionToken,
} from "@/auth/session";
import { StudioDashboard } from "@/components/studio-dashboard";
import { authStore } from "@/server/auth-store";

export default async function Home() {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((item) => `${item.name}=${item.value}`)
    .join("; ");
  const session = await verifySessionToken(
    readSessionTokenFromCookieHeader(cookieHeader),
  );
  if (!session) redirect("/login");
  const user = authStore.findUser(session.userId);
  if (!user) redirect("/login");
  return <StudioDashboard user={user} />;
}
