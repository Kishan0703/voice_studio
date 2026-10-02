import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { dirname, join } from "node:path";
import { z } from "zod";

const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  role: z.enum(["owner", "member"]),
  passwordSalt: z.string(),
  passwordHash: z.string(),
  createdAt: z.string(),
});

const authStateSchema = z.object({
  version: z.literal(1),
  users: z.array(userSchema),
});

export const signupInputSchema = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().toLowerCase().email().max(160),
  password: z
    .string()
    .min(10)
    .max(128)
    .regex(/[a-zA-Z]/, "Password must include a letter.")
    .regex(/[0-9]/, "Password must include a number.")
    .regex(/[^a-zA-Z0-9]/, "Password must include a symbol."),
});

export const loginInputSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(1).max(128),
});

type AuthState = z.infer<typeof authStateSchema>;
type StoredUser = z.infer<typeof userSchema>;

export interface PublicUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: "owner" | "member";
  readonly createdAt: string;
}

function authPath(): string {
  return join(process.cwd(), ".voice-studio", "auth.json");
}

function loadState(): AuthState {
  const path = authPath();
  if (!existsSync(path)) return { version: 1, users: [] };
  return authStateSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

function saveState(state: AuthState): void {
  const path = authPath();
  const temporaryPath = `${path}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(temporaryPath, JSON.stringify(state, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  renameSync(temporaryPath, path);
}

function publicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

function passwordHash(password: string, salt: string): Buffer {
  return scryptSync(password, salt, 64, {
    N: 16_384,
    r: 8,
    p: 1,
  });
}

class AuthStore {
  private state = loadState();

  createUser(input: z.infer<typeof signupInputSchema>): PublicUser {
    const parsed = signupInputSchema.parse(input);
    if (this.state.users.some((user) => user.email === parsed.email)) {
      throw new Error("email_already_registered");
    }
    const salt = randomBytes(24).toString("base64url");
    const user: StoredUser = {
      id: crypto.randomUUID(),
      name: parsed.name,
      email: parsed.email,
      role: this.state.users.length === 0 ? "owner" : "member",
      passwordSalt: salt,
      passwordHash: passwordHash(parsed.password, salt).toString("base64url"),
      createdAt: new Date().toISOString(),
    };
    this.state.users.push(user);
    saveState(this.state);
    return publicUser(user);
  }

  authenticate(
    input: z.infer<typeof loginInputSchema>,
  ): PublicUser | null {
    const parsed = loginInputSchema.parse(input);
    const user = this.state.users.find((item) => item.email === parsed.email);
    if (!user) {
      passwordHash(parsed.password, "invalid-user-timing-salt");
      return null;
    }
    const actual = passwordHash(parsed.password, user.passwordSalt);
    const expected = Buffer.from(user.passwordHash, "base64url");
    return actual.length === expected.length && timingSafeEqual(actual, expected)
      ? publicUser(user)
      : null;
  }

  findUser(userId: string): PublicUser | null {
    const user = this.state.users.find((item) => item.id === userId);
    return user ? publicUser(user) : null;
  }
}

const globalAuth = globalThis as typeof globalThis & {
  voiceStudioAuthStore?: AuthStore;
};

export const authStore = globalAuth.voiceStudioAuthStore ?? new AuthStore();
globalAuth.voiceStudioAuthStore = authStore;
