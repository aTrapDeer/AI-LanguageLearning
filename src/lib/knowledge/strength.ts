import { MATURE_INTERVAL_DAYS } from "@/lib/srs";
import { hasOpenMiss, isMeasured, knowledgeStatus, type WordEvidence } from "./rules";

/**
 * How firmly one word is held, 0–5, for the word trainer and "My words". Pure and client-safe. A finer
 * view of the same evidence as the knowledge status (4 and 5 are exactly the "known" words):
 *
 *   0 New         never asked about on its own
 *   1 Shaky       missed, and not yet put right by recalling it in a later session
 *   2 Recognised  its meaning was picked correctly
 *   3 Recalled    the word itself was produced from its meaning
 *   4 Known       recalled on separate days, and recently enough
 *   5 Solid       known, and holding over long gaps
 */
export type WordStrength = 0 | 1 | 2 | 3 | 4 | 5;

export const MAX_STRENGTH = 5;
export const STRENGTH_LABELS: Record<WordStrength, string> = { 0: "New", 1: "Shaky", 2: "Recognised", 3: "Recalled", 4: "Known", 5: "Solid" };
/** Counted recall days that make a known word solid even before its review interval gets long. */
const SOLID_STRONG_DAYS = 4;

export function wordStrength(evidence: WordEvidence, now: Date, intervalDays = 0): WordStrength {
  if (!isMeasured(evidence)) return 0;
  if (hasOpenMiss(evidence)) return 1;
  if (knowledgeStatus(evidence, now, intervalDays) === "known") {
    return intervalDays >= MATURE_INTERVAL_DAYS || evidence.strongDays >= SOLID_STRONG_DAYS ? 5 : 4;
  }
  return evidence.recallCorrect > 0 ? 3 : 2;
}
