import type { ReactNode } from "react";
import brand from "@/components/brand/brand.module.css";
import { BrandBar } from "@/components/brand/brand-bar";
import { cn } from "@/lib/utils";

/** One white card on the language's colour: sign in, sign up and choosing a language. */
export function AuthLayout({ language, action, scene, wide, children }: { language?: string; action?: ReactNode; scene?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className={brand.page} data-field={language}>
      <div className={cn(brand.field, "flex min-h-[100dvh] flex-col pb-10")}>
        <BrandBar>{action}</BrandBar>
        <div className={cn("mx-auto flex w-full flex-1 flex-col justify-center px-[18px]", wide ? "max-w-[560px]" : "max-w-[470px]")}>
          {scene}
          <div className="rounded-3xl bg-white px-5 pb-6 pt-6 sm:rounded-[30px] sm:px-9 sm:pb-9 sm:pt-8">{children}</div>
        </div>
      </div>
    </div>
  );
}
