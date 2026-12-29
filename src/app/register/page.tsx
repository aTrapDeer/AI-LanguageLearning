import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth/auth-form";
import { AuthLayout } from "@/components/auth/auth-layout";
import { authOptions, googleSignInEnabled } from "@/lib/auth";

export const metadata: Metadata = { title: "Create your account - Flucent" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    const { callbackUrl } = await searchParams;
    redirect(callbackUrl ? `/auth/post-login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/auth/post-login");
  }

  return (
    <Suspense fallback={<AuthLayout>Loading…</AuthLayout>}>
      <AuthForm mode="register" googleEnabled={googleSignInEnabled} />
    </Suspense>
  );
}
