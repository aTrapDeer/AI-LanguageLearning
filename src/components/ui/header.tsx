"use client";

import { Ellipsis, House, Layers, Menu, MessageCircle, Route, type LucideIcon } from "lucide-react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LearnerSheets, openLearnerSheet } from "@/components/dashboard/learner-sheets";
import { LanguageSelect } from "@/components/ui/language-select";
import { LogoMark } from "@/components/ui/logo-mark";
import { useLanguage } from "@/contexts/language-context";
import { useLearnSummary } from "@/hooks/use-learn-summary";
import { cn } from "@/lib/utils";

/** Pages that bring their own top bar (see components/brand/brand-bar). */
const OWN_BAR = ["/", "/login", "/register", "/account-setup"];
/** Pages with the tab bar on phones. The others keep their own buttons at the bottom of the screen. */
const TAB_BAR = ["/dashboard", "/learn/journey", "/flashcards"];

const focusRing = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#302184]";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  badge?: number;
}

function buildNav(lang: string, pathname: string, dueCount: number): NavItem[] {
  const code = encodeURIComponent(lang);
  const inTutor = pathname.startsWith("/learn/") && !["/learn/journey", "/learn/conversation", "/learn/story"].some((path) => pathname.startsWith(path));
  return [
    { href: "/dashboard", label: "Home", icon: House, active: pathname === "/dashboard" },
    { href: `/learn/journey?lang=${code}`, label: "Path", icon: Route, active: pathname.startsWith("/learn/journey") },
    { href: `/flashcards?lang=${code}`, label: "Review", icon: Layers, active: pathname.startsWith("/flashcards"), badge: dueCount },
    { href: `/learn/${code}`, label: "Tutor", icon: MessageCircle, active: inTutor },
  ];
}

function DueBadge({ count, className }: { count: number; className?: string }) {
  return (
    <span className={cn("min-w-5 rounded-full bg-ember-400 px-1.5 text-center text-[12px] font-bold leading-5 tabular-nums text-ink-900", className)}>
      <span className="sr-only">, </span>
      {count > 99 ? "99+" : count}
      <span className="sr-only"> due</span>
    </span>
  );
}

/**
 * The bar at the top of every page, and on phones the tab bar at the bottom of the main ones. Both sit
 * directly in one <header> under <body>: the iPhone app hides that element on the pages it embeds.
 */
function Header1() {
  const { data: session, status } = useSession();
  const pathname = usePathname() ?? "/";
  const { selectedLanguage } = useLanguage();
  const signedIn = status === "authenticated";
  const lang = selectedLanguage?.code ?? "de";
  const hidden = OWN_BAR.includes(pathname);
  const { summary } = useLearnSummary(selectedLanguage?.code ?? null, {
    enabled: signedIn && !hidden && Boolean(selectedLanguage),
    refreshOnFocus: true,
  });

  if (hidden) return null;

  const tabBar = TAB_BAR.includes(pathname);
  const nav = buildNav(lang, pathname, summary?.review.dueCount ?? 0);
  const initial = session?.user?.name?.trim().charAt(0).toUpperCase() || "?";

  return (
    <header>
      <div className="fixed inset-x-0 top-0 z-30 border-b border-[#dedbe1] bg-[#fcfaf5]">
        <div className="mx-auto flex h-14 w-full max-w-[1108px] items-center px-[18px] sm:px-6 md:h-16">
          <Link
            href={signedIn ? "/dashboard" : "/"}
            aria-label="Flucent home"
            className={cn("flex h-11 shrink-0 items-center gap-[7px] rounded-[10px] text-[24px] font-extrabold leading-none text-ink-900 md:text-[27px]", focusRing)}
          >
            <LogoMark className="h-[27px] w-[26px] md:h-[30px] md:w-[29px]" />
            Flucent
          </Link>

          {signedIn && (
            <nav aria-label="Main" className="mx-auto hidden items-center gap-6 lg:flex xl:gap-8">
              {nav.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  aria-current={item.active ? "page" : undefined}
                  className={cn(
                    "flex h-11 items-center gap-[7px] rounded-[10px] text-[16px] font-bold transition-colors hover:text-ink-500",
                    focusRing,
                    item.active ? "text-ink-500" : "text-[#585663]"
                  )}
                >
                  <item.icon aria-hidden className={cn("h-[21px] w-[21px]", item.active && item.icon === House && "fill-ink-500")} />
                  {item.label}
                  {item.badge ? <DueBadge count={item.badge} /> : null}
                </Link>
              ))}
              <button
                type="button"
                onClick={() => openLearnerSheet("more")}
                className={cn("flex h-11 items-center gap-[7px] rounded-[10px] text-[16px] font-bold text-[#585663] transition-colors hover:text-ink-500", focusRing)}
              >
                <Ellipsis aria-hidden className="h-[21px] w-[21px]" strokeWidth={3} />
                More
              </button>
            </nav>
          )}

          <div className={cn("ml-auto flex items-center gap-1.5 sm:gap-3", signedIn && "lg:ml-0")}>
            {signedIn && (
              <>
                <LanguageSelect />
                <button
                  type="button"
                  onClick={() => openLearnerSheet("account")}
                  aria-label={`${session?.user?.name ?? "Your"} account`}
                  className={cn("grid h-10 w-10 place-items-center rounded-full bg-[#e0d8ff] text-[18px] font-extrabold text-ink-900 transition-colors hover:bg-[#d3c7ff]", focusRing)}
                >
                  {initial}
                </button>
                {!tabBar && (
                  <button
                    type="button"
                    onClick={() => openLearnerSheet("more")}
                    aria-label="Open menu"
                    className={cn("-mr-2.5 grid h-11 w-11 place-items-center rounded-full text-ink-900 lg:hidden", focusRing)}
                  >
                    <Menu aria-hidden className="h-6 w-6" strokeWidth={2.3} />
                  </button>
                )}
              </>
            )}
            {status === "unauthenticated" && (
              <>
                <Link href="/login" className={cn("flex h-11 items-center rounded-[10px] px-2 text-[16px] font-bold text-ink-900 hover:underline", focusRing)}>
                  Sign in
                </Link>
                <Link
                  href="/"
                  className={cn("flex h-10 items-center rounded-xl bg-ink-500 px-4 text-[16px] font-bold text-white shadow-[0_3px_#433687] hover:bg-[#52439f]", focusRing)}
                >
                  Start learning
                </Link>
              </>
            )}
          </div>
        </div>
      </div>

      {signedIn && tabBar && (
        <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-[#dedbe1] bg-[#fcfaf5] pb-[env(safe-area-inset-bottom)] lg:hidden">
          {nav.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              className={cn("relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[13px]", focusRing, item.active ? "font-extrabold text-ink-500" : "font-bold text-[#585663]")}
            >
              <item.icon aria-hidden className={cn("h-[23px] w-[23px]", item.active && item.icon === House && "fill-ink-500")} />
              {item.label}
              {item.badge ? <DueBadge count={item.badge} className="absolute left-1/2 top-1.5 ml-1 !text-[11px] !leading-[18px]" /> : null}
            </Link>
          ))}
          <button
            type="button"
            onClick={() => openLearnerSheet("more")}
            className={cn("flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[13px] font-bold text-[#585663]", focusRing)}
          >
            <Ellipsis aria-hidden className="h-[23px] w-[23px]" strokeWidth={3} />
            More
          </button>
        </nav>
      )}

      {signedIn && <LearnerSheets language={lang} summary={summary} tabBar={tabBar} />}
    </header>
  );
}

export { Header1 };
