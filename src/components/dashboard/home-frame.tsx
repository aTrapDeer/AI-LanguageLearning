import type { ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import { cn } from "@/lib/utils";
import styles from "./home.module.css";

/** The home page's background and column, coloured for the language. */
export function HomeFrame({ language, children }: { language?: string | null; children: ReactNode }) {
  return (
    <div className={brand.page} data-field={language ?? undefined}>
      <div className={cn(brand.wrap, styles.main)}>{children}</div>
    </div>
  );
}

/** Holds the page's shape while the learner's progress loads. */
export function HomeSkeleton({ heading = true }: { heading?: boolean }) {
  return (
    <div aria-busy="true" aria-label="Loading your home page">
      {heading && <div className={cn(styles.block, "mb-4 h-10 w-44 !rounded-xl")} />}
      <div className={cn(styles.block, "h-[420px] min-[760px]:h-[400px]")} />
      <div className={cn(styles.block, "mt-10 h-8 w-40 !rounded-xl")} />
      <div className={cn(styles.block, "mt-4 h-[72px] !rounded-2xl")} />
      <div className={cn(styles.block, "mt-3 h-[72px] !rounded-2xl")} />
    </div>
  );
}
