import { getLanguageConfig, isSupportedLanguageCode, type SupportedLanguageCode } from "./language-config";

/**
 * The café lesson on the landing page: four things to say in each language, before any account exists.
 * What a visitor learned travels through sign-up as a language and word numbers (never free text), and
 * account setup turns it back into review cards. Pure module, safe for server and client.
 */

export interface StarterWord {
  /** As shown and read aloud. */
  text: string;
  meaning: string;
  romanization?: string;
  /** A short usage note shown under the word. */
  note?: string;
}

export interface StarterLesson {
  /** Hello, please, thank you, then the whole order. */
  words: readonly [StarterWord, StarterWord, StarterWord, StarterWord];
  /** The order cut into tiles; joined they give the sentence. */
  parts: readonly string[];
  /** The other form of a word that depends on who says it, saved along with word `of`. */
  alternative?: StarterWord & { of: number };
  /** A learner's slip and the tutor's fix. `reason` marks target-language bits with *asterisks*. */
  correction: { attempt: string; fixed: string; reason: string };
}

export const STARTER_WORD_COUNT = 4;
/** The word numbers that are asked as "What does this mean?"; the last one is built from tiles. */
export const STARTER_ORDER_STEP = 3;

export const STARTER_LESSONS: Readonly<Record<SupportedLanguageCode, StarterLesson>> = {
  de: {
    words: [
      { text: "Hallo", meaning: "Hello" },
      { text: "bitte", meaning: "Please" },
      { text: "danke", meaning: "Thank you" },
      { text: "Einen Kaffee, bitte.", meaning: "A coffee, please." },
    ],
    parts: ["Einen", "Kaffee,", "bitte."],
    correction: { attempt: "in die Kino", fixed: "ins Kino", reason: "*Kino* is neuter, so *in + das* becomes *ins*." },
  },
  "pt-BR": {
    words: [
      { text: "Olá", meaning: "Hello" },
      { text: "por favor", meaning: "Please" },
      { text: "obrigado", meaning: "Thank you", note: "Said by a man" },
      { text: "Um café, por favor.", meaning: "A coffee, please." },
    ],
    parts: ["Um", "café,", "por", "favor."],
    alternative: { of: 2, text: "obrigada", meaning: "Thank you", note: "Said by a woman" },
    correction: { attempt: "Um café, favor.", fixed: "Um café, por favor.", reason: "Use *por favor* together to say “please”." },
  },
  zh: {
    words: [
      { text: "你好", meaning: "Hello", romanization: "nǐ hǎo" },
      { text: "请", meaning: "Please", romanization: "qǐng" },
      { text: "谢谢", meaning: "Thank you", romanization: "xièxie" },
      { text: "请给我一杯咖啡。", meaning: "A coffee, please.", romanization: "qǐng gěi wǒ yì bēi kāfēi" },
    ],
    parts: ["请", "给我", "一杯", "咖啡。"],
    correction: { attempt: "请给我杯一咖啡。", fixed: "请给我一杯咖啡。", reason: "Put *一* before *杯* for “one cup”." },
  },
  no: {
    words: [
      { text: "Hei", meaning: "Hello" },
      { text: "vær så snill", meaning: "Please" },
      { text: "takk", meaning: "Thank you" },
      { text: "En kaffe, takk.", meaning: "A coffee, please." },
    ],
    parts: ["En", "kaffe,", "takk."],
    correction: { attempt: "Kaffe en, takk.", fixed: "En kaffe, takk.", reason: "Put *en* before *kaffe*." },
  },
  ko: {
    words: [
      { text: "안녕하세요", meaning: "Hello", romanization: "annyeonghaseyo" },
      { text: "주세요", meaning: "Please give me", romanization: "juseyo" },
      { text: "감사합니다", meaning: "Thank you", romanization: "gamsahamnida" },
      { text: "커피 한 잔 주세요.", meaning: "A coffee, please.", romanization: "keopi han jan juseyo" },
    ],
    parts: ["커피", "한", "잔", "주세요."],
    correction: { attempt: "커피 잔 주세요.", fixed: "커피 한 잔 주세요.", reason: "Use *한 잔* for “one cup”." },
  },
  ar: {
    words: [
      { text: "مرحبا", meaning: "Hello", romanization: "marḥaban" },
      { text: "من فضلك", meaning: "Please", romanization: "min faḍlik" },
      { text: "شكرا", meaning: "Thank you", romanization: "shukran" },
      { text: "قهوة من فضلك.", meaning: "A coffee, please.", romanization: "qahwa min faḍlik" },
    ],
    parts: ["قهوة", "من", "فضلك."],
    correction: { attempt: "قهوة فضلك.", fixed: "قهوة من فضلك.", reason: "Use both words in *من فضلك* to say “please”." },
  },
};

/** The order in which the landing page offers the languages. */
export const STARTER_LANGUAGES: readonly SupportedLanguageCode[] = ["de", "zh", "no", "ko", "ar", "pt-BR"];

/** Recorded audio of a starter word (built by src/scripts/build-starter-audio.ts). */
export function starterAudioUrl(language: SupportedLanguageCode, index: number): string {
  return `/audio/starter/${language.toLowerCase()}-${index}.mp3`;
}

/** Tiles joined back into text: Chinese is written without spaces. */
export function joinStarterParts(language: SupportedLanguageCode, parts: readonly string[]): string {
  return parts.join(language === "zh" ? "" : " ");
}

/** Word numbers from a URL value such as "013": known numbers only, once each, in order. */
export function parseStarterWords(value: string | null | undefined): number[] {
  const found = new Set<number>();
  for (const char of (value ?? "").slice(0, 16)) {
    const index = "0123".indexOf(char);
    if (index !== -1) found.add(index);
  }
  return Array.from(found).sort((a, b) => a - b);
}

export interface StarterChoice {
  language: SupportedLanguageCode;
  words: number[];
}

/** Where sign-up continues for a visitor who picked a language (and maybe learned some words) first. */
export function starterSetupPath({ language, words }: StarterChoice): string {
  const params = new URLSearchParams({ lang: language });
  if (words.length > 0) params.set("words", words.join(""));
  return `/account-setup?${params}`;
}

/** The choice carried by a `/account-setup?lang=…&words=…` path (e.g. a sign-in callback), or null. */
export function readStarterChoice(path: string | null | undefined): StarterChoice | null {
  if (!path || !path.startsWith("/account-setup?")) return null;
  const params = new URLSearchParams(path.slice("/account-setup?".length));
  const language = params.get("lang");
  if (!isSupportedLanguageCode(language)) return null;
  return { language, words: parseStarterWords(params.get("words")) };
}

export interface StarterVocabulary {
  word: string;
  translation: string;
  romanization: string | null;
  exampleSentence: string | null;
  exampleTranslation: string | null;
  partOfSpeech: string | null;
}

/** The learned words as review cards, each with the order as its example where the word is part of it. */
export function starterVocabulary({ language, words }: StarterChoice): StarterVocabulary[] {
  const lesson = STARTER_LESSONS[language];
  const order = lesson.words[STARTER_ORDER_STEP];
  const locale = getLanguageConfig(language)?.speechLocale;
  const chosen: StarterWord[] = [];
  for (const index of words) {
    const word = lesson.words[index];
    if (!word) continue;
    chosen.push(word);
    if (lesson.alternative?.of === index) chosen.push(lesson.alternative);
  }

  return chosen.map((word) => {
    const isOrder = word === order;
    // Cards hold the phrase itself; the full stop belongs to the sentence.
    const text = isOrder ? word.text.replace(/[.。]$/u, "") : word.text;
    const inOrder = !isOrder && order.text.toLocaleLowerCase(locale).includes(text.toLocaleLowerCase(locale));
    const meaning = word.meaning.replace(/\.$/, "").toLowerCase();
    return {
      word: text,
      translation: word.note ? `${meaning} (${word.note.toLowerCase()})` : meaning,
      romanization: word.romanization ?? null,
      exampleSentence: inOrder ? order.text : null,
      exampleTranslation: inOrder ? order.meaning : null,
      partOfSpeech: isOrder || text.includes(" ") ? "phrase" : null,
    };
  });
}
