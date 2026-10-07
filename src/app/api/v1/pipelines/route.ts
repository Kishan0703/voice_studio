import { operationsStore } from "@/server/operations-store";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  return Response.json({ data: operationsStore.snapshot().pipelines });
}
