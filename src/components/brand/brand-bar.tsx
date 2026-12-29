import Link from "next/link";
import type { ReactNode } from "react";
import { LogoMark } from "@/components/ui/logo-mark";
import { cn } from "@/lib/utils";
import styles from "./brand.module.css";

/** Logo on the left, at most one link on the right: the top of every page a visitor sees before signing in. */
export function BrandBar({ children }: { children?: ReactNode }) {
  return (
    <div className={cn(styles.bar, styles.wrap)}>
      <Link href="/" className={styles.brand}>
        <LogoMark />
        Flucent
      </Link>
      {children}
    </div>
  );
}
