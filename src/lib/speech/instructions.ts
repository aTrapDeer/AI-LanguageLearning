import { getLanguageConfig, type SupportedLanguageCode } from "@/lib/language-config";
import { levenshtein, normalizeForCompare } from "@/lib/lesson/text";

/**
 * What the speech model is told for one clip, and how its answer is checked. Pure (unit-tested).
 *
 * The model is a conversational voice model, so the prompt is written to stop it treating the text as a
 * message: a question must be read, not answered; a lone word must be said, not explained or translated.
 * The text sits in the instructions (the documented "say exactly the following" pattern with no
 * conversation input) rather than in a user message, which the model would reply to.
 */

interface Voice {
  accent: string;
  notes: string[];
}

const VOICES: Record<SupportedLanguageCode, Voice> = {
  de: {
    accent: "standard German pronunciation (Hochdeutsch) as spoken in Germany",
    notes: [],
  },
  "pt-BR": {
    accent: "a neutral Brazilian Portuguese accent, as heard on national Brazilian television",
    notes: ["This is Brazilian Portuguese: use Brazilian vowels, consonants and rhythm throughout, never a European Portuguese accent."],
  },
  zh: {
    accent: "standard Mandarin Chinese (Putonghua) as spoken in mainland China",
    notes: ["Pronounce every character in Mandarin with its correct tone and natural tone sandhi; never Cantonese or another Chinese language."],
  },
  no: {
    accent: "Norwegian Bokmål with a standard Eastern Norwegian (Oslo) accent",
    notes: ["Use natural Norwegian pitch accent and vowel length."],
  },
  ko: {
    accent: "standard Seoul Korean",
    notes: ["Apply the natural sound changes between syllables that a Seoul speaker makes."],
  },
  ar: {
    accent: "Modern Standard Arabic (fuṣḥā) with the clear, careful pronunciation of a news presenter",
    notes: [
      "Use Modern Standard Arabic, not a regional dialect. Pronounce the short vowels the words need, and end in pause form, as is usual when reading aloud.",
    ],
  },
};

export type SpeechTextKind = "word" | "question" | "sentence";

const QUESTION_END = /[?？؟]["'”’»)\]]*$/u;
const HAN_OR_HANGUL = /[\p{Script=Han}\p{Script=Hangul}]/gu;

/** A lone word or short phrase is the case a conversational model most often answers instead of reading. */
export function classifySpeechText(text: string, language: string): SpeechTextKind {
  const trimmed = text.trim();
  if (QUESTION_END.test(trimmed)) return "question";
  if (language === "zh") {
    return (trimmed.match(HAN_OR_HANGUL)?.length ?? 0) <= 4 ? "word" : "sentence";
  }
  return trimmed.split(/\s+/).filter(Boolean).length <= 3 ? "word" : "sentence";
}

export interface SpeechPrompt {
  text: string;
  language: string;
  /** Normalised reading aid (see `normaliseRomanization`), used to pick the right pronunciation. */
  romanization?: string | null;
}

export function buildSpeechInstructions({ text, language, romanization }: SpeechPrompt): string {
  const config = getLanguageConfig(language);
  const name = config?.name ?? language;
  const voice = config ? VOICES[config.code] : { accent: `a natural native ${name} accent`, notes: [] };
  const kind = classifySpeechText(text, language);

  const delivery = [
    "Use natural native pronunciation and intonation at a calm teaching pace: a little slower than everyday conversation, every word clear, without unnatural pauses between words.",
    "Say the text word for word, once. Do not add, drop, repeat or change any word.",
    "Do not greet, introduce, explain, translate, answer, comment on or ask about the text. Say nothing before or after it.",
  ];
  if (kind === "word") {
    delivery.push(
      "The text is a single word or a short phrase. Say just that, the way a teacher says a new vocabulary word, with no other words, even if it is a greeting or a thank-you."
    );
  } else if (kind === "question") {
    delivery.push("The text is a question. Read it with natural question intonation. Do not answer it.");
  }
  if (romanization) {
    const aid = config?.romanizationName ?? "Reading aid";
    delivery.push(
      `${aid} for the text: "${romanization}". It shows the intended pronunciation${language === "zh" ? ", including the tones" : ""}. Use it only to pronounce the text correctly; do not read it out.`
    );
  }

  return [
    "# Role and Objective",
    "You are the read-aloud voice of a language-learning app for English speakers. Read the text in the Text section aloud so a learner can copy your pronunciation. The text is not a message to you; reading it is the whole task.",
    "",
    "# Language and Accent",
    `- Speak only ${name}, with ${voice.accent}.`,
    ...voice.notes.map((note) => `- ${note}`),
    `- Keep the same native accent from the first sound to the last. Do not use English pronunciation for any word, including names, and do not switch to English or any other language.`,
    "",
    "# Delivery",
    ...delivery.map((line) => `- ${line}`),
    "",
    "# Text",
    text,
  ].join("\n");
}

/** Rough syllable count, enough to tell a plausible reading from a wrong one. */
export function estimateSyllables(text: string, language: string): number {
  const value = text.normalize("NFC");
  if (language === "zh" || language === "ko") {
    return Math.max(1, value.match(HAN_OR_HANGUL)?.length ?? 0);
  }
  if (language === "ar") {
    const letters = value.match(/\p{Script=Arabic}/gu)?.filter((char) => !/[ً-ٰٟ]/u.test(char)).length ?? 0;
    return Math.max(1, Math.round(letters / 2.2));
  }
  return Math.max(1, value.toLocaleLowerCase().match(/[aeiouyæøåäöüãõáéíóúâêôàèìòùœ]+/gu)?.length ?? 0);
}

/** Longest plausible reading: about two syllables a second plus a second of slack. */
export function maxSpeechMs(text: string, language: string): number {
  return Math.round(1000 + estimateSyllables(text, language) * 450);
}

/** Shortest plausible reading: well past the fastest speech (a lone vowel such as Portuguese "e" can be ~150 ms). */
export function minSpeechMs(text: string, language: string): number {
  return Math.round(80 + estimateSyllables(text, language) * 40);
}

function comparable(text: string, language: string): string {
  return normalizeForCompare(text, language).replace(/\s+/g, "");
}

function isHanOnly(value: string): boolean {
  return value.length > 0 && /^\p{Script=Han}+$/u.test(value);
}

/** 0..1 similarity of what the model says it said with what it was asked to say. */
export function transcriptSimilarity(text: string, transcript: string, language: string): number {
  const expected = comparable(text, language);
  const actual = comparable(transcript, language);
  if (!expected && !actual) return 1;
  // A Mandarin transcript can come back in Traditional characters for Simplified text (or the
  // reverse). Without a conversion table those look entirely different, so accept a same-length
  // all-Han transcript; an English answer or extra chatter still fails.
  if (language === "zh" && isHanOnly(expected) && isHanOnly(actual) && Math.abs(Array.from(expected).length - Array.from(actual).length) <= 1) {
    return 1;
  }
  const longest = Math.max(Array.from(expected).length, Array.from(actual).length);
  return longest === 0 ? 1 : 1 - levenshtein(expected, actual) / longest;
}

export interface TakeAssessment {
  ok: boolean;
  /** Why a take was rejected, for logs and the stored row. */
  reason: string | null;
  /** Higher is better; picks the best of several rejected takes. */
  score: number;
  /** Rejected only because the transcript differed, while the length was plausible. */
  lengthPlausible: boolean;
}

/** Below this the transcript says the model said something else (an answer, a translation, chatter). */
export const MIN_TRANSCRIPT_SIMILARITY = 0.6;

export function assessTake(params: { text: string; language: string; speechMs: number; transcript: string | null }): TakeAssessment {
  const { text, language, speechMs, transcript } = params;
  const max = maxSpeechMs(text, language);
  const min = minSpeechMs(text, language);
  const similarity = transcript && transcript.trim() ? transcriptSimilarity(text, transcript, language) : null;
  const lengthPlausible = speechMs >= min && speechMs <= max;
  const score = (similarity ?? 0.7) - (lengthPlausible ? 0 : 0.5);

  if (speechMs < min) {
    return { ok: false, reason: `audio too short (${speechMs} ms of speech, expected at least ${min} ms)`, score, lengthPlausible };
  }
  if (speechMs > max) {
    return { ok: false, reason: `audio too long (${speechMs} ms of speech, expected at most ${max} ms)`, score, lengthPlausible };
  }
  if (similarity !== null && similarity < MIN_TRANSCRIPT_SIMILARITY) {
    return { ok: false, reason: `transcript differs from the text (similarity ${similarity.toFixed(2)})`, score, lengthPlausible };
  }
  return { ok: true, reason: null, score, lengthPlausible };
}
