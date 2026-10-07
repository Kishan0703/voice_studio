import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

const vobizInputSchema = z.object({
  authId: z.string().trim().min(4).max(160),
  authToken: z.string().trim().min(12).max(500),
  phoneNumber: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{7,14}$/, "Use an E.164 number such as +911234567890"),
});

const apiKeyInputSchema = z.object({
  apiKey: z.string().trim().min(12).max(500),
});

export const providerCredentialInputSchema = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("vobiz"), credentials: vobizInputSchema }),
  z.object({ provider: z.literal("deepgram"), credentials: apiKeyInputSchema }),
  z.object({ provider: z.literal("rumik"), credentials: apiKeyInputSchema }),
]);

export const providerIdSchema = z.enum(["vobiz", "deepgram", "rumik"]);
export type ProviderId = z.infer<typeof providerIdSchema>;
export type ProviderCredentialInput = z.infer<
  typeof providerCredentialInputSchema
>;

const plainCredentialsSchema = z.object({
  vobiz: vobizInputSchema.nullable().default(null),
  deepgram: apiKeyInputSchema.nullable().default(null),
  rumik: apiKeyInputSchema.nullable().default(null),
  updatedAt: z.string(),
});

type PlainCredentials = z.infer<typeof plainCredentialsSchema>;

const encryptedFileSchema = z.object({
  version: z.literal(1),
  algorithm: z.literal("aes-256-gcm"),
  iv: z.string(),
  tag: z.string(),
  ciphertext: z.string(),
});

function credentialsPath(): string {
  return join(process.cwd(), ".voice-studio", "providers.json");
}

function encryptionKey(): Buffer {
  const secret =
    process.env["VOICE_STUDIO_CREDENTIALS_SECRET"]?.trim() ??
    process.env["VOICE_STUDIO_AUTH_SECRET"]?.trim() ??
    process.env["VOICE_STUDIO_BRIDGE_SECRET"]?.trim();
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error("VOICE_STUDIO_CREDENTIALS_SECRET is required in production.");
  }
  return createHash("sha256")
    .update(secret ?? "voice-studio-local-credentials")
    .digest();
}

function emptyCredentials(): PlainCredentials {
  return {
    vobiz: null,
    deepgram: null,
    rumik: null,
    updatedAt: new Date(0).toISOString(),
  };
}

function readSavedCredentials(): PlainCredentials {
  const path = credentialsPath();
  if (!existsSync(path)) return emptyCredentials();
  const envelope = encryptedFileSchema.parse(
    JSON.parse(readFileSync(path, "utf8")) as unknown,
  );
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(envelope.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
  return plainCredentialsSchema.parse(JSON.parse(plaintext) as unknown);
}

function writeSavedCredentials(credentials: PlainCredentials): void {
  const path = credentialsPath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(credentials), "utf8"),
    cipher.final(),
  ]);
  const envelope = {
    version: 1,
    algorithm: "aes-256-gcm",
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  } as const;
  const temporaryPath = `${path}.tmp`;
  writeFileSync(temporaryPath, JSON.stringify(envelope, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  renameSync(temporaryPath, path);
}

function maskSecret(value: string | undefined): string | null {
  if (!value) return null;
  return `••••••••${value.slice(-4)}`;
}

function maskPhone(value: string | undefined): string | null {
  if (!value) return null;
  return `${value.startsWith("+") ? "+" : ""}••••••${value.slice(-4)}`;
}

export interface EffectiveProviderCredentials {
  readonly vobiz: {
    readonly authId: string;
    readonly authToken: string;
    readonly phoneNumber: string;
  } | null;
  readonly deepgram: { readonly apiKey: string } | null;
  readonly rumik: { readonly apiKey: string } | null;
}

export function getEffectiveProviderCredentials(): EffectiveProviderCredentials {
  const saved = readSavedCredentials();
  const environmentVobiz =
    process.env["VOBIZ_AUTH_ID"]?.trim() &&
    process.env["VOBIZ_AUTH_TOKEN"]?.trim() &&
    process.env["VOBIZ_PHONE_NUMBER"]?.trim()
      ? {
          authId: process.env["VOBIZ_AUTH_ID"]!.trim(),
          authToken: process.env["VOBIZ_AUTH_TOKEN"]!.trim(),
          phoneNumber: process.env["VOBIZ_PHONE_NUMBER"]!.trim(),
        }
      : null;
  return {
    vobiz: saved.vobiz ?? environmentVobiz,
    deepgram:
      saved.deepgram ??
      (process.env["DEEPGRAM_API_KEY"]?.trim()
        ? { apiKey: process.env["DEEPGRAM_API_KEY"]!.trim() }
        : null),
    rumik:
      saved.rumik ??
      (process.env["RUMIK_API_KEY"]?.trim()
        ? { apiKey: process.env["RUMIK_API_KEY"]!.trim() }
        : null),
  };
}

export function getProviderCredentialSummary() {
  const saved = readSavedCredentials();
  const effective = getEffectiveProviderCredentials();
  return {
    vobiz: {
      configured: Boolean(effective.vobiz),
      source: saved.vobiz ? "workspace" : effective.vobiz ? "environment" : null,
      accountHint: maskSecret(effective.vobiz?.authId),
      secretHint: maskSecret(effective.vobiz?.authToken),
      phoneHint: maskPhone(effective.vobiz?.phoneNumber),
      updatedAt: saved.vobiz ? saved.updatedAt : null,
    },
    deepgram: {
      configured: Boolean(effective.deepgram),
      source: saved.deepgram
        ? "workspace"
        : effective.deepgram
          ? "environment"
          : null,
      secretHint: maskSecret(effective.deepgram?.apiKey),
      updatedAt: saved.deepgram ? saved.updatedAt : null,
    },
    rumik: {
      configured: Boolean(effective.rumik),
      source: saved.rumik ? "workspace" : effective.rumik ? "environment" : null,
      secretHint: maskSecret(effective.rumik?.apiKey),
      updatedAt: saved.rumik ? saved.updatedAt : null,
    },
  } as const;
}

export function saveProviderCredentials(input: ProviderCredentialInput): void {
  const current = readSavedCredentials();
  writeSavedCredentials({
    ...current,
    [input.provider]: input.credentials,
    updatedAt: new Date().toISOString(),
  });
}

export function removeSavedProviderCredentials(provider: ProviderId): void {
  const current = readSavedCredentials();
  writeSavedCredentials({
    ...current,
    [provider]: null,
    updatedAt: new Date().toISOString(),
  });
}
