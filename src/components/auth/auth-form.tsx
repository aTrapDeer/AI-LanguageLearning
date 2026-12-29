"use client";

import { Loader2 } from "lucide-react";
import { signIn } from "next-auth/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import brand from "@/components/brand/brand.module.css";
import { CafeScene } from "@/components/brand/cafe-scene";
import { Flag } from "@/components/brand/flag";
import { TargetText } from "@/components/brand/target-text";
import { getLanguageConfig, plainLanguageName } from "@/lib/language-config";
import { readStarterChoice, STARTER_LESSONS } from "@/lib/starter-lesson";
import { cn } from "@/lib/utils";
import { AuthLayout } from "./auth-layout";
import ClearAuthButton from "./ClearAuthButton";

const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters for your password")
  .regex(/[A-Z]/, "Add a capital letter to your password")
  .regex(/[a-z]/, "Add a lowercase letter to your password")
  .regex(/[0-9]/, "Add a number to your password");

export interface AuthFormProps {
  mode: "login" | "register";
  googleEnabled: boolean;
}

function getAuthErrorMessage(error: string) {
  switch (error) {
    case "OAuthSignin":
    case "OAuthCallback":
    case "Callback":
      return "Google sign-in didn't finish. Please try again.";
    case "OAuthAccountNotLinked":
      return "That email already signs in another way. Use the method you signed up with.";
    case "CredentialsSignin":
    case "Invalid credentials":
      return "That email and password don't match. Please try again.";
    case "Please sign in with Google":
      return "This account signs in with Google. Use “Continue with Google”.";
    case "AccessDenied":
      return "Sign-in was cancelled. Please try again.";
    default:
      return "We couldn't sign you in. Please try again.";
  }
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
    </svg>
  );
}

function Field({ label, hint, ...input }: { label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="text-[15px] font-bold">{label}</span>
      <input
        {...input}
        required
        aria-describedby={hint ? `${input.name}-hint` : undefined}
        className="mt-1.5 block h-[52px] w-full rounded-[14px] border-[1.5px] border-[#8d889e] bg-white px-3.5 text-[17px] text-ink-900 focus:border-ink-500"
      />
      {hint && (
        <span id={`${input.name}-hint`} className="mt-1.5 block text-sm text-[#625e74]">
          {hint}
        </span>
      )}
    </label>
  );
}

export function AuthForm({ mode, googleEnabled }: AuthFormProps) {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl");
  const urlError = searchParams.get("error");
  const [busy, setBusy] = useState<"google" | "email" | null>(null);
  const [error, setError] = useState<string | null>(urlError ? getAuthErrorMessage(urlError) : null);

  const isLogin = mode === "login";
  const query = callbackUrl ? `?callbackUrl=${encodeURIComponent(callbackUrl)}` : "";
  const postLoginPath = `/auth/post-login${query}`;
  const otherHref = `${isLogin ? "/register" : "/login"}${query}`;

  // What the visitor learned on the landing page, waiting for an account to be kept in.
  const choice = readStarterChoice(callbackUrl);
  const words = choice ? choice.words.map((index) => STARTER_LESSONS[choice.language].words[index].text) : [];
  const languageName = choice ? plainLanguageName(getLanguageConfig(choice.language)?.name ?? "") : null;

  let title = isLogin ? "Welcome back." : "Create your account.";
  if (!isLogin && words.length > 0) title = words.length === 1 ? "Keep your first word." : `Keep your ${words.length} ${languageName} phrases.`;
  else if (!isLogin && languageName) title = `Start learning ${languageName}.`;

  async function handleGoogle() {
    setBusy("google");
    setError(null);
    try {
      await signIn("google", { callbackUrl: new URL(postLoginPath, window.location.origin).toString() }, { prompt: "select_account" });
    } catch (caught) {
      console.error("Google sign-in error:", caught);
      setError(getAuthErrorMessage("OAuthSignin"));
      setBusy(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    setError(null);

    if (!isLogin) {
      const checked = passwordSchema.safeParse(password);
      if (!checked.success) {
        setError(checked.error.issues[0].message);
        return;
      }
    }

    setBusy("email");
    try {
      if (!isLogin) {
        const response = await fetch("/api/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: form.get("name"), email, password }),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error === "Email already exists" ? "That email already has an account. Sign in instead." : body?.error ?? "We couldn't create your account. Please try again.");
        }
      }

      // Stays on this page when it fails, so what was typed is not lost.
      const result = await signIn("credentials", { email, password, redirect: false });
      if (!result?.ok || result.error) throw new Error(getAuthErrorMessage(result?.error ?? ""));
      window.location.assign(postLoginPath);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : getAuthErrorMessage(""));
      setBusy(null);
    }
  }

  return (
    <AuthLayout
      language={choice?.language}
      action={
        <Link href={otherHref} className={brand.textlink}>
          {isLogin ? "Create account" : "Sign in"}
        </Link>
      }
      scene={<CafeScene fill={words.length} served={isLogin} className="mx-auto -mb-1.5 w-[min(52%,190px)] sm:w-[250px]" />}
    >
      <h1 className="text-balance text-center text-[30px] font-extrabold leading-[1.08] sm:text-[38px]">{title}</h1>
      {!isLogin && words.length > 0 && choice && (
        <ul className="mt-4 flex flex-wrap justify-center gap-2" aria-label={`Your ${languageName} words`}>
          {words.map((word) => (
            <li key={word} className="flex min-h-9 items-center gap-2 rounded-[11px] bg-[#f1eeff] px-3 py-1 text-[17px] font-bold">
              <Flag language={choice.language} className="h-[13px] w-[18px]" />
              <TargetText language={choice.language}>{word}</TargetText>
            </li>
          ))}
        </ul>
      )}

      {googleEnabled && (
        <>
          <button
            type="button"
            onClick={handleGoogle}
            disabled={busy !== null}
            className="mt-6 flex min-h-[54px] w-full items-center justify-center gap-3 rounded-2xl border-[1.5px] border-[#8d889e] bg-white px-4 text-[18px] font-bold hover:bg-[#f7f5ff] disabled:opacity-60 [&_svg]:h-[22px] [&_svg]:w-[22px]"
          >
            {busy === "google" ? <Loader2 aria-hidden className="animate-spin" /> : <GoogleIcon />}
            Continue with Google
          </button>
          <p className="my-4 flex items-center gap-3 text-[15px] text-[#625e74] before:h-px before:flex-1 before:bg-[#dedbe1] after:h-px after:flex-1 after:bg-[#dedbe1]">or use email</p>
        </>
      )}

      <form onSubmit={handleSubmit} className={cn("space-y-4", !googleEnabled && "mt-6")}>
        {!isLogin && <Field label="Name" name="name" type="text" autoComplete="name" minLength={2} maxLength={80} />}
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={isLogin ? "current-password" : "new-password"}
          hint={isLogin ? undefined : "8 or more characters, with a capital letter and a number"}
        />
        {error && (
          <p role="alert" className="rounded-[14px] bg-[#ffe3da] px-4 py-3 text-[15px] font-semibold text-[#8e2d1a]">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy !== null} className={cn(brand.cta, "w-full")}>
          {busy === "email" && <Loader2 aria-hidden className="animate-spin" />}
          {isLogin ? "Sign in" : words.length > 0 ? "Create account and save" : "Create account"}
        </button>
      </form>
      <ClearAuthButton />
      {!isLogin && <p className="mt-4 text-center text-[15px]">Free to start. No card needed.</p>}
      <p className="mt-3 flex justify-center gap-5 text-sm text-[#625e74]">
        <Link href="/terms" className="py-1 underline underline-offset-2">
          Terms
        </Link>
        <Link href="/privacy" className="py-1 underline underline-offset-2">
          Privacy
        </Link>
      </p>
    </AuthLayout>
  );
}
