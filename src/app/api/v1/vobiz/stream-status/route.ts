import { validateVobizCallback } from "@/server/vobiz";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!validateVobizCallback(request)) {
    return Response.json({ error: "invalid_signature" }, { status: 403 });
  }

  await request.formData().catch(() => null);
  return Response.json({ status: "received" });
}
