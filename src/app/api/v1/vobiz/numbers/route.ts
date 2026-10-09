import {
  getVobizCredentials,
  listVobizPhoneNumbers,
} from "@/server/vobiz";
import { authorizeWorkspaceRequest } from "@/server/auth-guard";
import { getEffectiveProviderCredentials } from "@/server/provider-credentials";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const unauthorized = await authorizeWorkspaceRequest(request);
  if (unauthorized) return unauthorized;
  const credentials = getVobizCredentials();
  if (!credentials.configured) {
    return Response.json(
      { error: "vobiz_not_configured" },
      { status: 503 },
    );
  }

  try {
    const numbers = await listVobizPhoneNumbers(credentials);
    const defaultApplicationId =
      process.env["VOBIZ_APPLICATION_ID"]?.trim() || null;
    const configuredNumber =
      getEffectiveProviderCredentials().vobiz?.phoneNumber;
    return Response.json({
      data: numbers.map((number) => ({
        ...number,
        routing: number.application_id
          ? "direct_application"
          : defaultApplicationId && number.e164 === configuredNumber
            ? "default_application"
            : "unassigned",
      })),
    });
  } catch (error: unknown) {
    return Response.json(
      {
        error: "provider_error",
        message:
          error instanceof Error
            ? error.message
            : "Could not retrieve Vobiz numbers",
      },
      { status: 502 },
    );
  }
}
