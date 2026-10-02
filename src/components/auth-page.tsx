"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { VoiceMark } from "@/components/voice-mark";
import styles from "./auth-page.module.css";

export function AuthPage({ mode }: { readonly mode: "login" | "signup" }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(mode === "signup" ? { name } : {}),
          email,
          password,
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const code = (payload as { readonly error?: string } | null)?.error;
        throw new Error(
          code === "email_already_registered"
            ? "An account already exists for this email."
            : code === "too_many_attempts"
              ? "Too many attempts. Try again in 15 minutes."
              : mode === "login"
                ? "Email or password is incorrect."
                : "Check your details and use a 10+ character password with a number and symbol.",
        );
      }
      router.push("/");
      router.refresh();
    } catch (submitError: unknown) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Authentication failed.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className={styles["page"]}>
      <section className={styles["formSide"]}>
        <Link className={styles["brand"]} href="/">
          <VoiceMark />
          <span>Voice Studio</span>
        </Link>
        <div className={styles["formWrap"]}>
          <div className={styles["eyebrow"]}>
            {mode === "login" ? "Workspace access" : "Create your workspace"}
          </div>
          <h1>
            {mode === "login"
              ? "Sign in to Voice Studio"
              : "Build your voice operations workspace"}
          </h1>
          <p>
            {mode === "login"
              ? "Continue to agents, calls, numbers, and the conversation pipeline."
              : "Create the owner account for this local Voice Studio installation."}
          </p>

          <form onSubmit={(event) => void submit(event)}>
            {mode === "signup" ? (
              <label>
                <span>Name</span>
                <input
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Your name"
                />
              </label>
            ) : null}
            <label>
              <span>Email</span>
              <input
                autoComplete="email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
              />
            </label>
            <label>
              <span>Password</span>
              <div className={styles["passwordField"]}>
                <input
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={mode === "signup" ? 10 : 1}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={
                    mode === "signup"
                      ? "10+ characters, number and symbol"
                      : "Enter your password"
                  }
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </label>
            {error ? (
              <p className={styles["error"]} role="alert">
                {error}
              </p>
            ) : null}
            <button
              className={styles["submit"]}
              type="submit"
              disabled={submitting}
            >
              {submitting
                ? "Please wait"
                : mode === "login"
                  ? "Continue"
                  : "Create workspace"}
            </button>
          </form>
          <p className={styles["switch"]}>
            {mode === "login" ? "New to Voice Studio?" : "Already have access?"}{" "}
            <Link href={mode === "login" ? "/signup" : "/login"}>
              {mode === "login" ? "Create an account" : "Sign in"}
            </Link>
          </p>
        </div>
        <footer>
          <span>Voice Studio © 2026</span>
          <span>Local-first voice operations</span>
        </footer>
      </section>

      <aside className={styles["preview"]} aria-label="Voice Studio preview">
        <div className={styles["previewGlow"]} />
        <div className={styles["previewWindow"]}>
          <div className={styles["previewTopbar"]}>
            <VoiceMark compact />
            <span>Operations</span>
            <i />
            <small>Vobiz connected</small>
          </div>
          <nav>
            <strong>Overview</strong>
            <span>Agents</span>
            <span>Pipeline</span>
            <span>Calls</span>
          </nav>
          <div className={styles["previewBody"]}>
            <header>
              <div>
                <small>Production workspace</small>
                <h2>Every call, one operating view.</h2>
              </div>
              <button type="button">Create agent</button>
            </header>
            <div className={styles["network"]}>
              <article>
                <span className={styles["nodeIcon"]}>01</span>
                <div>
                  <strong>Vobiz trunk</strong>
                  <small>Inbound & outbound</small>
                </div>
                <em>Live</em>
              </article>
              <article>
                <span className={styles["nodeIcon"]}>02</span>
                <div>
                  <strong>Front Desk</strong>
                  <small>Deepgram · Groq · Rumik</small>
                </div>
                <em>Ready</em>
              </article>
              <article>
                <span className={styles["nodeIcon"]}>03</span>
                <div>
                  <strong>Conversation CRM</strong>
                  <small>Rules & stage history</small>
                </div>
                <em>Synced</em>
              </article>
            </div>
            <div className={styles["previewTable"]}>
              <span>Latest activity</span>
              <div>
                <i />
                <strong>Inbound conversation completed</strong>
                <small>12 sec ago</small>
              </div>
              <div>
                <i />
                <strong>Lead moved to Qualified</strong>
                <small>3 min ago</small>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </main>
  );
}
