"use client";

import { BookOpenCheck, ChevronRight, Flame, GraduationCap, House, Layers, LogOut, MessageCircle, Mic, Plane, Route, Star, Target, Trophy, type LucideIcon } from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useLevelTestStatus } from "@/components/level-test/level-test-api";
import { AppSheet, AppSheetContent } from "@/components/ui/app-sheet";
import { notifyLearnSummaryChanged, type LearnerSummary } from "@/hooks/use-learn-summary";
import { DAILY_XP_GOAL_OPTIONS } from "@/lib/gamification";
import { GoalPicker } from "./goal-picker";
import { LevelDialog } from "./level-dialog";
import { useDailyGoal } from "./use-daily-goal";
import { WeekChart } from "./week-chart";

export type LearnerSheet = "more" | "account" | "goal" | "streak" | "level";

const OPEN_EVENT = "flucent:open-sheet";

/** Opens one of the header's panels from anywhere on the page. */
export function openLearnerSheet(sheet: LearnerSheet) {
  window.dispatchEvent(new CustomEvent<LearnerSheet>(OPEN_EVENT, { detail: sheet }));
}

const rowClass =
  "flex min-h-[60px] w-full items-center gap-3.5 border-t border-[#dedbe1] px-1 py-2.5 text-left transition-colors hover:text-ink-500 focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[-1px] focus-visible:outline-[#302184]";

function RowBody({ icon: Icon, label, detail }: { icon: LucideIcon; label: string; detail?: ReactNode }) {
  return (
    <>
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#e9e3ff] text-ink-500">
        <Icon className="h-5 w-5" strokeWidth={2.2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[17px] font-bold leading-tight">{label}</span>
        {detail && <span className="mt-0.5 block text-[15px] font-medium leading-snug text-[#625e74]">{detail}</span>}
      </span>
      <ChevronRight aria-hidden className="h-5 w-5 shrink-0" strokeWidth={2.4} />
    </>
  );
}

/** Everything beyond the four main tabs. On pages without the tab bar it lists those as well. */
function MoreSheet({ language, withTabs, onNavigate }: { language: string; withTabs: boolean; onNavigate: () => void }) {
  const lang = encodeURIComponent(language);
  const tabs: Array<{ href: string; icon: LucideIcon; label: string; detail?: string }> = [
    { href: "/dashboard", icon: House, label: "Home" },
    { href: `/learn/journey?lang=${lang}`, icon: Route, label: "Path" },
    { href: `/flashcards?lang=${lang}`, icon: Layers, label: "Review" },
    { href: `/learn/${lang}`, icon: MessageCircle, label: "Tutor" },
  ];
  const links = [
    { href: `/learn/conversation?lang=${lang}`, icon: Mic, label: "Voice conversation", detail: "Speak out loud, live" },
    { href: `/mission?lang=${lang}`, icon: Target, label: "Missions", detail: "Role-plays with a goal to reach" },
    { href: `/practice?lang=${lang}`, icon: BookOpenCheck, label: "Smart practice", detail: "Five minutes on what needs work" },
    { href: `/flashcards?lang=${lang}&tab=words`, icon: Star, label: "My words", detail: "Every word you've met, and how well you know it" },
    { href: `/travel?lang=${lang}`, icon: Plane, label: "Travel interpreter", detail: "Hear what's said and get a reply to say back" },
  ];
  return (
    <AppSheetContent title="More">
      <nav aria-label="More">
        <ul>
          {[...(withTabs ? tabs : []), ...links].map((link) => (
            <li key={link.label}>
              <Link href={link.href} onClick={onNavigate} className={rowClass}>
                <RowBody {...link} />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </AppSheetContent>
  );
}

function AccountSheet({ summary, onOpen }: { summary: LearnerSummary | null; onOpen: (sheet: LearnerSheet) => void }) {
  const { data: session } = useSession();
  return (
    <AppSheetContent title={session?.user?.name ?? "Your account"} description={session?.user?.email}>
      {summary?.hasProgress && (
        <>
          <button type="button" className={rowClass} onClick={() => onOpen("goal")}>
            <RowBody icon={Trophy} label="Daily goal" detail={`${summary.today.goal} XP a day`} />
          </button>
          <button type="button" className={rowClass} onClick={() => onOpen("level")}>
            <RowBody icon={GraduationCap} label={`${summary.languageName} level`} detail={`Level ${summary.level} · ${summary.cefr} ${summary.levelLabel}`} />
          </button>
          <button type="button" className={rowClass} onClick={() => onOpen("streak")}>
            <RowBody icon={Flame} label="Streak" detail={summary.streak.current === 1 ? "1 day" : `${summary.streak.current} days`} />
          </button>
        </>
      )}
      <button type="button" className={rowClass} onClick={() => void signOut({ callbackUrl: "/" })}>
        <RowBody icon={LogOut} label="Sign out" />
      </button>
      <p className="mt-3 flex gap-5 px-1 text-[15px] text-[#625e74]">
        <Link href="/terms" className="py-1.5 underline underline-offset-2">
          Terms
        </Link>
        <Link href="/privacy" className="py-1.5 underline underline-offset-2">
          Privacy
        </Link>
      </p>
    </AppSheetContent>
  );
}

function GoalSheet({ summary, onDone }: { summary: LearnerSummary; onDone: () => void }) {
  const goal = useDailyGoal();
  const { xp } = summary.today;
  return (
    <AppSheetContent title="Your daily goal" description={summary.today.goalReached ? `Done for today, with ${xp} XP.` : `${xp} of ${summary.today.goal} XP today.`}>
      <GoalPicker
        options={goal.data?.options ?? [...DAILY_XP_GOAL_OPTIONS]}
        current={goal.data?.goal ?? summary.today.goal}
        saving={goal.saving}
        error={goal.error}
        onPick={(value) => void goal.setGoal(value).then((saved) => saved && onDone())}
      />
    </AppSheetContent>
  );
}

function StreakSheet({ summary }: { summary: LearnerSummary }) {
  const goal = useDailyGoal();
  const { current, longest, todayDone, atRisk } = summary.streak;
  const title = current === 0 ? "Start your streak" : `${current}-day streak`;
  const description = todayDone
    ? "Today counts. See you tomorrow."
    : atRisk
      ? "Finish one lesson or review today to keep it."
      : "Finish one lesson or review today and it begins.";
  return (
    <AppSheetContent title={title} description={longest > current ? `${description} Your best is ${longest} days.` : description}>
      <h3 className="text-[17px] font-bold">Last 7 days</h3>
      <WeekChart history={goal.data?.history ?? null} goal={summary.today.goal} />
    </AppSheetContent>
  );
}

function LevelSheet({ summary, onOpenChange }: { summary: LearnerSummary; onOpenChange: (open: boolean) => void }) {
  const test = useLevelTestStatus(summary.language, summary.level);
  return (
    <LevelDialog
      open
      onOpenChange={onOpenChange}
      language={summary.language}
      languageName={summary.languageName}
      currentLevel={summary.level}
      testStatus={test.status}
      onChanged={notifyLearnSummaryChanged}
    />
  );
}

/** The panels behind the header's buttons. Rendered once, next to the header. */
export function LearnerSheets({ language, summary, tabBar }: { language: string; summary: LearnerSummary | null; tabBar: boolean }) {
  const [open, setOpen] = useState<LearnerSheet | null>(null);
  const close = () => setOpen(null);
  const learner = summary?.hasProgress ? summary : null;

  useEffect(() => {
    const onOpen = (event: Event) => setOpen((event as CustomEvent<LearnerSheet>).detail);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  if (open === "level" && learner) return <LevelSheet summary={learner} onOpenChange={(next) => !next && close()} />;

  return (
    <AppSheet open={open !== null && open !== "level"} onOpenChange={(next) => !next && close()}>
      {open === "more" && <MoreSheet language={language} withTabs={!tabBar} onNavigate={close} />}
      {open === "account" && <AccountSheet summary={summary} onOpen={setOpen} />}
      {open === "goal" && learner && <GoalSheet summary={learner} onDone={close} />}
      {open === "streak" && learner && <StreakSheet summary={learner} />}
    </AppSheet>
  );
}
