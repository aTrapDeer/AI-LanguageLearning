import type { ReactNode } from "react";
import { getLanguageConfig, type SupportedLanguageCode } from "@/lib/language-config";
import { cn } from "@/lib/utils";

const FLAGS: Record<SupportedLanguageCode, ReactNode> = {
  de: (
    <>
      <path fill="#17151c" d="M0 0h30v20H0z"/>
      <path fill="#e23227" d="M0 7h30v13H0z"/>
      <path fill="#ffcf30" d="M0 13h30v7H0z"/>
    </>
  ),
  "pt-BR": (
    <>
      <path fill="#099654" d="M0 0h30v20H0z"/>
      <path fill="#ffe345" d="M2 10 15 2 28 10 15 18Z"/>
      <circle fill="#294898" cx="15" cy="10" r="5"/>
      <path fill="none" stroke="#fff" d="M10 9q6-1 10 3"/>
    </>
  ),
  zh: (
    <>
      <path fill="#ed3535" d="M0 0h30v20H0z"/>
      <path fill="#ffde46" d="m6 2 1 3h3L7.6 7l1 3L6 8l-2.6 2 1-3L2 5h3zm6 0h2v2h-2zm3 3h2v2h-2zm0 4h2v2h-2zm-3 3h2v2h-2z"/>
    </>
  ),
  no: (
    <>
      <path fill="#df2642" d="M0 0h30v20H0z"/>
      <path stroke="white" strokeWidth="6" d="M10 0v20M0 10h30"/>
      <path stroke="#123263" strokeWidth="3" d="M10 0v20M0 10h30"/>
    </>
  ),
  ko: (
    <>
      <path fill="#fff" d="M0 0h30v20H0z"/>
      <circle cx="15" cy="10" r="5" fill="#1c4a9a"/>
      <path fill="#ed3542" d="M10 10a5 5 0 0 1 10 0q-2-4-5 0t-5 0"/>
      <path stroke="#151531" d="m3 7 4-5M5 8l4-5M21 17l4-5M23 18l4-5M3 13l4 5M5 12l4 5M21 3l4 5M23 2l4 5"/>
    </>
  ),
  ar: (
    <>
      <path fill="#08865c" d="M0 0h30v20H0z"/>
      <path fill="none" stroke="white" strokeWidth="1.2" d="M6 14h17l-1-1m-2-1v4M6 6v3q2 2 3-3l1 4 2-1V5m2 1v4l3-2V5m2 0v5l2-1 1-4 1 5"/>
    </>
  ),
};

/** Drawn flags: emoji flags do not exist on Windows. Decorative, so always next to the language's name. */
export function Flag({ language, className }: { language: string; className?: string }) {
  const code = getLanguageConfig(language)?.code;
  if (!code) return null;
  return (
    <svg viewBox="0 0 30 20" preserveAspectRatio="none" aria-hidden className={cn("h-[17px] w-6 shrink-0 overflow-hidden rounded", className)}>
      {FLAGS[code]}
      {/* A hairline edge, so white flags do not vanish on white. */}
      <rect x="0.5" y="0.5" width="29" height="19" rx="4.5" fill="none" stroke="#18123f" strokeOpacity="0.16" />
    </svg>
  );
}
