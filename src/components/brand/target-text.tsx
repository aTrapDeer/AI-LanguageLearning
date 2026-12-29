import type { ReactNode } from "react";
import { getLanguageConfig } from "@/lib/language-config";

/** Text in the learner's target language: right script direction, right font, right screen-reader voice. */
export function TargetText({ language, children }: { language: string; children: ReactNode }) {
  const config = getLanguageConfig(language);
  return (
    <span lang={config?.speechLocale ?? language} dir={config?.rtl ? "rtl" : "ltr"}>
      {children}
    </span>
  );
}
