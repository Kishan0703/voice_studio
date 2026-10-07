import {
  providerCredentialInputSchema,
  providerIdSchema,
  getProviderCredentialSummary,
  removeSavedProviderCredentials,
  saveProviderCredentials,
} from "@/server/provider-credentials";
import {
  getRequestSession,
  isSameOriginMutation,
} from "@/server/auth-guard";

export const dynamic = "force-dynamic";

async function requireSession(request: Request): Promise<Response | null> {
  const session = await getRequestSession(request);
  if (!session) {
    return Response.json({ error: "authentication_required" }, { status: 401 });
  }
  return null;
}

async function requireOwner(request: Request): Promise<Response | null> {
  const session = await getRequestSession(request);
  if (!session) {
    return Response.json({ error: "authentication_required" }, { status: 401 });
  }
  if (session.role !== "owner") {
    return Response.json({ error: "owner_access_required" }, { status: 403 });
  }
  return null;
}

export async function GET(request: Request) {
  const forbidden = await requireSession(request);
  if (forbidden) return forbidden;
  return Response.json({ data: getProviderCredentialSummary() });
}

export async function PUT(request: Request) {
  const forbidden = await requireOwner(request);
  if (forbidden) return forbidden;
  if (!isSameOriginMutation(request)) {
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  }
  const input = providerCredentialInputSchema.safeParse(
    await request.json().catch(() => null),
  );
  if (!input.success) {
    return Response.json(
      { error: "invalid_provider_credentials", details: input.error.flatten() },
      { status: 400 },
    );
  }
  saveProviderCredentials(input.data);
  return Response.json({ data: getProviderCredentialSummary() });
}

export async function DELETE(request: Request) {
  const forbidden = await requireOwner(request);
  if (forbidden) return forbidden;
  if (!isSameOriginMutation(request)) {
    return Response.json({ error: "invalid_origin" }, { status: 403 });
  }
  const provider = providerIdSchema.safeParse(
    new URL(request.url).searchParams.get("provider"),
  );
  if (!provider.success) {
    return Response.json({ error: "invalid_provider" }, { status: 400 });
  }
  removeSavedProviderCredentials(provider.data);
  return Response.json({ data: getProviderCredentialSummary() });
}
