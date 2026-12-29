import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getLanguageConfig, plainLanguageName, SUPPORTED_LANGUAGE_CODES } from "../language-config";
import {
  joinStarterParts,
  parseStarterWords,
  readStarterChoice,
  STARTER_LANGUAGES,
  STARTER_LESSONS,
  STARTER_ORDER_STEP,
  STARTER_WORD_COUNT,
  starterAudioUrl,
  starterSetupPath,
  starterVocabulary,
} from "../starter-lesson";

const ALL = [0, 1, 2, 3];

describe("starter lessons", () => {
  it("covers every language the site teaches", () => {
    expect([...STARTER_LANGUAGES].sort()).toEqual([...SUPPORTED_LANGUAGE_CODES].sort());
  });

  it.each(STARTER_LANGUAGES)("has a complete %s lesson with a recording for each word", (language) => {
    const lesson = STARTER_LESSONS[language];
    expect(lesson.words).toHaveLength(STARTER_WORD_COUNT);
    expect(joinStarterParts(language, lesson.parts)).toBe(lesson.words[STARTER_ORDER_STEP].text);
    expect(new Set(lesson.words.map((word) => word.meaning)).size).toBe(STARTER_WORD_COUNT);
    for (const index of ALL) expect(existsSync(join(process.cwd(), "public", starterAudioUrl(language, index)))).toBe(true);
  });
});

describe("carrying the lesson through sign-up", () => {
  it("keeps only known word numbers, once each and in order", () => {
    expect(parseStarterWords("310")).toEqual([0, 1, 3]);
    expect(parseStarterWords("0099x<1")).toEqual([0, 1]);
    expect(parseStarterWords(null)).toEqual([]);
  });

  it("reads back what it wrote", () => {
    for (const choice of [{ language: "pt-BR" as const, words: [0, 2] }, { language: "ar" as const, words: [] }]) {
      expect(readStarterChoice(starterSetupPath(choice))).toEqual(choice);
    }
  });

  it("ignores other addresses and unknown languages", () => {
    for (const path of [null, "", "/dashboard", "/account-setup", "/account-setup?lang=xx&words=01", "https://example.com/account-setup?lang=de"]) {
      expect(readStarterChoice(path)).toBeNull();
    }
  });
});

describe("starterVocabulary", () => {
  it("turns the words into review cards with the order as their example", () => {
    const cards = starterVocabulary({ language: "de", words: ALL });
    expect(cards.map((card) => card.word)).toEqual(["Hallo", "bitte", "danke", "Einen Kaffee, bitte"]);
    expect(cards[1].exampleSentence).toBe("Einen Kaffee, bitte.");
    expect(cards[0].exampleSentence).toBeNull();
    expect(cards[3].partOfSpeech).toBe("phrase");
  });

  it("saves both forms of a word that depends on the speaker", () => {
    const words = starterVocabulary({ language: "pt-BR", words: [2] }).map((card) => card.word);
    expect(words).toHaveLength(2);
    expect(new Set(words).size).toBe(2);
  });

  it("skips numbers that are not in the lesson", () => {
    expect(starterVocabulary({ language: "de", words: [9] })).toEqual([]);
  });
});

describe("plainLanguageName", () => {
  it("puts the variety first", () => {
    expect(plainLanguageName(getLanguageConfig("pt-BR")?.name ?? "")).toBe("Brazilian Portuguese");
    expect(plainLanguageName("German")).toBe("German");
  });
});
