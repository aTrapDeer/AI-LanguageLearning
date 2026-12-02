import { z } from "zod";

/**
 * What the model returns for a mission. Strict structured outputs: every property is required and
 * optional values are `.nullable()`. The judgement fields come before `reply` so the reply follows
 * from them. Nothing here is trusted as-is: the engine re-checks every objective id.
 */

export const MISSION_MISTAKE_KINDS = ["grammar", "vocabulary", "spelling", "word_order", "pronunciation", "other"] as const;

// A refinement rather than .min(1) so the JSON schema stays strict-compatible (see tutor/schema.ts).
const nonEmpty = () => z.string().refine((value) => value.trim().length > 0, "must not be empty");

const phraseFields = {
  objectiveId: z.string().describe("Id of the objective this phrase accomplishes."),
  text: nonEmpty().describe("A short line the learner could say, in the target language, at their level."),
  romanization: z.string().nullable(),
  translation: nonEmpty().describe("English meaning."),
};

export const MissionPhraseSchema = z.object(phraseFields);

export const MissionCorrectionSchema = z.object({
  original: nonEmpty().describe("The learner's wrong words, quoted exactly from their latest message."),
  corrected: nonEmpty().describe("The corrected version."),
  explanation: nonEmpty().describe("One short English sentence explaining why."),
  kind: z.enum(MISSION_MISTAKE_KINDS),
});

export const MissionTurnOutputSchema = z.object({
  understood: z.boolean().describe("The latest learner message is understandable target-language dialogue."),
  completed: z.array(z.string()).describe("Ids of open objectives the latest learner message accomplished."),
  correction: MissionCorrectionSchema.nullable(),
  reply: nonEmpty().describe("Your next line in character, only in the target language."),
  romanization: z.string().nullable(),
  translation: nonEmpty().describe("English translation of reply."),
  hint: z.object(phraseFields).nullable(),
});

export const MissionOpeningOutputSchema = z.object({
  reply: nonEmpty().describe("Your first line in character, only in the target language."),
  romanization: z.string().nullable(),
  translation: nonEmpty().describe("English translation of reply."),
  phrases: z.array(z.object(phraseFields)).describe("One model line per objective, in objective order."),
});

export type MissionPhrase = z.infer<typeof MissionPhraseSchema>;
export type MissionCorrection = z.infer<typeof MissionCorrectionSchema>;
export type MissionTurnOutput = z.infer<typeof MissionTurnOutputSchema>;
export type MissionOpeningOutput = z.infer<typeof MissionOpeningOutputSchema>;

/** Longest learner message a turn accepts (characters). */
export const MAX_MISSION_MESSAGE_LENGTH = 280;
const MAX_REPLY_LENGTH = 600;
const MAX_FIELD_LENGTH = 300;

function clean(value: string | null | undefined, max = MAX_FIELD_LENGTH): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function normalizePhrase(phrase: MissionPhrase, needsRomanization: boolean): MissionPhrase {
  return {
    objectiveId: phrase.objectiveId.trim(),
    text: phrase.text.trim().slice(0, MAX_FIELD_LENGTH),
    romanization: needsRomanization ? clean(phrase.romanization) : null,
    translation: phrase.translation.trim().slice(0, MAX_FIELD_LENGTH),
  };
}

/** Trims and caps fields, drops romanization where the language doesn't use it and no-op corrections. */
export function normalizeTurnOutput(output: MissionTurnOutput, options: { needsRomanization: boolean }): MissionTurnOutput {
  const correction =
    output.correction && output.correction.original.trim().toLocaleLowerCase() !== output.correction.corrected.trim().toLocaleLowerCase()
      ? {
          original: output.correction.original.trim().slice(0, MAX_FIELD_LENGTH),
          corrected: output.correction.corrected.trim().slice(0, MAX_FIELD_LENGTH),
          explanation: output.correction.explanation.trim().slice(0, MAX_FIELD_LENGTH),
          kind: output.correction.kind,
        }
      : null;
  return {
    understood: output.understood,
    completed: Array.from(new Set(output.completed.map((id) => id.trim()).filter(Boolean))).slice(0, 10),
    correction,
    reply: output.reply.trim().slice(0, MAX_REPLY_LENGTH),
    romanization: options.needsRomanization ? clean(output.romanization, MAX_REPLY_LENGTH) : null,
    translation: output.translation.trim().slice(0, MAX_REPLY_LENGTH),
    hint: output.hint ? normalizePhrase(output.hint, options.needsRomanization) : null,
  };
}

export function normalizeOpeningOutput(output: MissionOpeningOutput, options: { needsRomanization: boolean }): MissionOpeningOutput {
  return {
    reply: output.reply.trim().slice(0, MAX_REPLY_LENGTH),
    romanization: options.needsRomanization ? clean(output.romanization, MAX_REPLY_LENGTH) : null,
    translation: output.translation.trim().slice(0, MAX_REPLY_LENGTH),
    phrases: output.phrases.slice(0, 10).map((phrase) => normalizePhrase(phrase, options.needsRomanization)),
  };
}

/** Defensive read of a stored opening (rows written by older code may differ). */
export function readOpening(value: unknown): MissionOpeningOutput | null {
  const parsed = MissionOpeningOutputSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
