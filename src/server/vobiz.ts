import {
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import {
  vobizPhoneNumbersResponseSchema,
  type VobizCallRequest,
  type VobizPhoneNumber,
} from "@/domain/voice-studio";
import { getEffectiveProviderCredentials } from "@/server/provider-credentials";

const vobizCredentialsSchema = z.object({
  VOBIZ_AUTH_ID: z.string().min(1),
  VOBIZ_AUTH_TOKEN: z.string().min(1),
});

const vobizEnvironmentSchema = z.object({
  VOBIZ_AUTH_ID: z.string().min(1),
  VOBIZ_AUTH_TOKEN: z.string().min(1),
  VOBIZ_CALL_ENDPOINT: z.string().url(),
  VOICE_STUDIO_ANSWER_URL: z.string().url(),
  VOICE_STUDIO_HANGUP_URL: z.string().url(),
  VOICE_STUDIO_ENABLE_LIVE_DIALING: z.literal("true"),
});

export type VobizConfiguration =
  | { readonly configured: false; readonly reason: string }
  | {
      readonly configured: true;
      readonly authId: string;
      readonly authToken: string;
      readonly callEndpoint: string;
      readonly answerUrl: string;
      readonly hangupUrl: string;
    };

export type VobizCredentials =
  | { readonly configured: false }
  | {
      readonly configured: true;
      readonly authId: string;
      readonly authToken: string;
    };

export function getVobizCredentials(): VobizCredentials {
  const credentials = getEffectiveProviderCredentials().vobiz;
  const result = vobizCredentialsSchema.safeParse({
    VOBIZ_AUTH_ID: credentials?.authId,
    VOBIZ_AUTH_TOKEN: credentials?.authToken,
  });
  if (!result.success) return { configured: false };
  return {
    configured: true,
    authId: result.data.VOBIZ_AUTH_ID,
    authToken: result.data.VOBIZ_AUTH_TOKEN,
  };
}

export function getVobizConfiguration(): VobizConfiguration {
  const credentials = getEffectiveProviderCredentials().vobiz;
  const result = vobizEnvironmentSchema.safeParse({
    ...process.env,
    VOBIZ_AUTH_ID: credentials?.authId,
    VOBIZ_AUTH_TOKEN: credentials?.authToken,
  });
  if (!result.success) {
    return {
      configured: false,
      reason: "Live dialing is locked until all Vobiz credentials and the safety flag are set.",
    };
  }

  return {
    configured: true,
    authId: result.data.VOBIZ_AUTH_ID,
    authToken: result.data.VOBIZ_AUTH_TOKEN,
    callEndpoint: result.data.VOBIZ_CALL_ENDPOINT,
    answerUrl: result.data.VOICE_STUDIO_ANSWER_URL,
    hangupUrl: result.data.VOICE_STUDIO_HANGUP_URL,
  };
}

export async function listVobizPhoneNumbers(
  credentials: Extract<VobizCredentials, { configured: true }>,
): Promise<readonly VobizPhoneNumber[]> {
  const response = await fetch(
    `https://api.vobiz.ai/api/v1/Account/${encodeURIComponent(credentials.authId)}/numbers`,
    {
      headers: {
        "X-Auth-ID": credentials.authId,
        "X-Auth-Token": credentials.authToken,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    },
  );

  if (!response.ok) {
    throw new Error(
      `Vobiz number inventory returned status ${response.status}`,
    );
  }

  const payload: unknown = await response.json();
  return vobizPhoneNumbersResponseSchema.parse(payload).items;
}

function signatureMatches(
  signature: string,
  message: string,
  authToken: string,
): boolean {
  const expected = createHmac("sha256", authToken)
    .update(message)
    .digest("base64");
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

export function getPublicRequestUrl(request: Request): URL {
  const requestUrl = new URL(request.url);
  const publicBaseUrl = process.env["VOICE_STUDIO_PUBLIC_BASE_URL"];
  if (!publicBaseUrl) return requestUrl;

  const publicUrl = new URL(publicBaseUrl);
  publicUrl.pathname = requestUrl.pathname;
  publicUrl.search = "";
  publicUrl.hash = "";
  return publicUrl;
}

export function validateVobizCallback(request: Request): boolean {
  const authToken = getEffectiveProviderCredentials().vobiz?.authToken;
  if (!authToken) return false;

  const callbackUrl = getPublicRequestUrl(request);
  callbackUrl.search = "";
  const baseUrl = callbackUrl.toString();
  const v3Signature = request.headers.get("x-vobiz-signature-v3");
  const v3Nonce = request.headers.get("x-vobiz-signature-v3-nonce");
  if (
    v3Signature &&
    v3Nonce &&
    signatureMatches(v3Signature, `${baseUrl}.${v3Nonce}`, authToken)
  ) {
    return true;
  }

  const v2Signature = request.headers.get("x-vobiz-signature-v2");
  const v2Nonce = request.headers.get("x-vobiz-signature-v2-nonce");
  return Boolean(
    v2Signature &&
      v2Nonce &&
      signatureMatches(v2Signature, `${baseUrl}${v2Nonce}`, authToken),
  );
}

export function createMediaAccessToken(callId: string): string {
  const secret =
    process.env["VOICE_STUDIO_MEDIA_TOKEN_SECRET"]?.trim() ??
    getEffectiveProviderCredentials().vobiz?.authToken;
  if (!secret) {
    throw new Error("A media-token secret is required.");
  }
  const expiresAt = Math.floor(Date.now() / 1000) + 5 * 60;
  const payload = `${callId}.${expiresAt}`;
  const signature = createHmac("sha256", secret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

export async function startVobizCall(
  input: VobizCallRequest,
  configuration: Extract<VobizConfiguration, { configured: true }>,
): Promise<{ readonly providerCallId: string }> {
  const response = await fetch(configuration.callEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Auth-ID": configuration.authId,
      "X-Auth-Token": configuration.authToken,
    },
    body: JSON.stringify({
      from: input.from,
      to: input.to,
      answer_url: configuration.answerUrl,
      answer_method: "POST",
      hangup_url: configuration.hangupUrl,
      hangup_method: "POST",
    }),
    signal: AbortSignal.timeout(12_000),
  });

  if (!response.ok) {
    throw new Error(`Vobiz rejected the request with status ${response.status}`);
  }

  const body: unknown = await response.json();
  const parsed = z
    .object({
      request_uuid: z.string().optional(),
      call_uuid: z.string().optional(),
    })
    .parse(body);
  const providerCallId = parsed.call_uuid ?? parsed.request_uuid;

  if (!providerCallId) {
    throw new Error("Vobiz response did not include a call identifier");
  }

  return { providerCallId };
}
