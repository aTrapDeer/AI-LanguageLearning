import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getAccountSetupStatus } from "@/lib/database";
import { readStarterChoice, starterSetupPath } from "@/lib/starter-lesson";

function resolveCallbackPath(callbackUrl: string | undefined) {
  if (!callbackUrl) {
    return "/dashboard";
  }

  // "//host" and "/\\host" look like paths but leave the site.
  if (/^\/(?![/\\])/.test(callbackUrl)) {
    return callbackUrl;
  }

  try {
    const url = new URL(callbackUrl);
    return url.pathname.startsWith("//") ? "/dashboard" : `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/dashboard";
  }
}

export default async function PostLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect("/login");
  }

  const { callbackUrl } = await searchParams;
  const targetPath = resolveCallbackPath(callbackUrl);

  if (targetPath.startsWith("/login") || targetPath.startsWith("/register") || targetPath.startsWith("/auth/post-login")) {
    redirect("/dashboard");
  }

  // Web sign-in for the iOS app: the app runs its own onboarding, so hand straight back to it.
  if (targetPath.startsWith("/api/mobile/auth/complete?")) {
    redirect(targetPath);
  }

  const isAccountSetupComplete = await getAccountSetupStatus(session.user.id);

  if (!isAccountSetupComplete) {
    // The language and words picked on the landing page come along.
    const choice = readStarterChoice(targetPath);
    redirect(choice ? starterSetupPath(choice) : "/account-setup");
  }

  redirect(targetPath);
}
