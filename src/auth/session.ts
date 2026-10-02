export const sessionCookieName = "voice_studio_session";

export interface SessionPayload {
  readonly userId: string;
  readonly email: string;
  readonly name: string;
  readonly role: "owner" | "member";
  readonly expiresAt: number;
}

function sessionSecret(): string {
  const configured =
    process.env["VOICE_STUDIO_AUTH_SECRET"]?.trim() ??
    process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") {
    return "voice-studio-local-development-secret-change-before-production";
  }
  throw new Error("VOICE_STUDIO_AUTH_SECRET is required in production.");
}

function encodeBase64Url(value: string | Uint8Array): string {
  const bytes =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

function decodeBase64Url(value: string): string {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );
  return atob(padded);
}

async function signingKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(sessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function createSessionToken(
  payload: SessionPayload,
): Promise<string> {
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const signature = await crypto.subtle.sign(
    "HMAC",
    await signingKey(),
    new TextEncoder().encode(encodedPayload),
  );
  return `${encodedPayload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function verifySessionToken(
  token: string | undefined,
): Promise<SessionPayload | null> {
  if (!token) return null;
  const [payloadPart, signaturePart] = token.split(".");
  if (!payloadPart || !signaturePart) return null;
  try {
    const signature = Uint8Array.from(
      decodeBase64Url(signaturePart),
      (character) => character.charCodeAt(0),
    );
    const valid = await crypto.subtle.verify(
      "HMAC",
      await signingKey(),
      signature,
      new TextEncoder().encode(payloadPart),
    );
    if (!valid) return null;
    const parsed: unknown = JSON.parse(decodeBase64Url(payloadPart));
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("userId" in parsed) ||
      typeof parsed.userId !== "string" ||
      !("email" in parsed) ||
      typeof parsed.email !== "string" ||
      !("name" in parsed) ||
      typeof parsed.name !== "string" ||
      !("role" in parsed) ||
      (parsed.role !== "owner" && parsed.role !== "member") ||
      !("expiresAt" in parsed) ||
      typeof parsed.expiresAt !== "number" ||
      parsed.expiresAt <= Date.now()
    ) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

export function readSessionTokenFromCookieHeader(
  cookieHeader: string | null,
): string | undefined {
  return cookieHeader
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${sessionCookieName}=`))
    ?.slice(sessionCookieName.length + 1);
}
