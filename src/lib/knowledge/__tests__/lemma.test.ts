import { describe, expect, it } from "vitest";
import { isFunctionWord, isNumberToken, lemmaKey, sentenceWords, validateSentenceTags, type SentenceTag, type VocabularyRef } from "../lemma";

type Raw = Partial<SentenceTag> & { surface: string };
const c = (surface: string, lemma: string, gloss: string, partOfSpeech = "noun", romanization: string | null = null): Raw => ({
  surface,
  lemma,
  gloss,
  partOfSpeech,
  romanization,
  kind: "content",
});
const f = (surface: string): Raw => ({ surface, lemma: surface, gloss: "", partOfSpeech: "", romanization: null, kind: "function" });
const n = (surface: string): Raw => ({ surface, lemma: surface, gloss: "", partOfSpeech: "name", romanization: null, kind: "name" });
const v = (word: string, translation: string, partOfSpeech = "noun", romanization: string | null = null): VocabularyRef => ({
  word,
  translation,
  partOfSpeech,
  romanization,
});

function check(language: string, text: string, tags: Raw[], vocabulary: VocabularyRef[] = [], words?: string[]) {
  const result = validateSentenceTags({ text, words, tags, language, vocabulary });
  const tracked = result.tags ? sentenceWords({ text, words, tags: result.tags, language, vocabulary }) : null;
  return { ...result, lemmas: tracked?.words.map((word) => word.lemma) ?? null, untracked: tracked?.untracked ?? null };
}

describe("lemmaKey", () => {
  it("drops articles, case, punctuation and Arabic vowel marks and the definite article", () => {
    expect(lemmaKey("der Apfel", "de")).toBe("apfel");
    expect(lemmaKey("Apfel", "de")).toBe("apfel");
    expect(lemmaKey("a maçã", "pt-BR")).toBe("maçã");
    expect(lemmaKey("å spise", "no")).toBe("spise");
    expect(lemmaKey("الكتاب", "ar")).toBe(lemmaKey("كتاب", "ar"));
    expect(lemmaKey("شكرًا", "ar")).toBe(lemmaKey("شكرا", "ar"));
    // A lone article stays a word.
    expect(lemmaKey("die", "de")).toBe("die");
    expect(lemmaKey("你 好", "zh")).toBe("你好");
  });

  it("knows glue words and digits", () => {
    expect(isFunctionWord("Na", "pt-BR")).toBe(true);
    expect(isFunctionWord("zum", "de")).toBe(true);
    expect(isFunctionWord("Katze", "de")).toBe(false);
    expect(isFunctionWord("إلى", "ar")).toBe(true);
    expect(isNumberToken("2026")).toBe(true);
    expect(isNumberToken("7,50")).toBe(true);
    expect(isNumberToken("sete")).toBe(false);
  });
});

describe("validateSentenceTags", () => {
  it("German: plurals, verb forms and separable verbs credit dictionary forms; articles and contractions are glue", () => {
    const vocabulary = [v("der Apfel", "apple"), v("aufstehen", "to get up", "verb")];
    const apples = check("de", "Wir essen die Äpfel im Garten.", [
      c("Wir", "wir", "we", "pronoun"),
      c("essen", "essen", "to eat", "verb"),
      f("die"),
      c("Äpfel", "Apfel", "apple"),
      f("im"),
      c("Garten", "Garten", "garden"),
    ], vocabulary);
    expect(apples.lemmas).toEqual(["wir", "essen", "der Apfel", "Garten"]);
    // The plural took the lesson's own headword and meaning.
    expect(apples.tags?.[3]).toMatchObject({ lemma: "der Apfel", gloss: "apple" });

    const separable = check("de", "Ich stehe um sieben Uhr auf.", [
      c("Ich", "ich", "I", "pronoun"),
      c("stehe", "aufstehen", "to get up", "verb"),
      f("um"),
      c("sieben", "sieben", "seven", "number"),
      c("Uhr", "Uhr", "o'clock"),
      c("auf", "aufstehen", "to get up", "verb"),
    ], vocabulary);
    // "auf" alone is a preposition, so the safety net calls it glue; the verb is still credited once.
    expect(separable.lemmas).toEqual(["ich", "aufstehen", "sieben", "Uhr"]);
  });

  it("Portuguese: conjugations, gender and plural, and contractions such as na = em + a", () => {
    const result = check("pt-BR", "As gatas dormem na cama vermelha.", [
      f("As"),
      c("gatas", "gato", "cat"),
      c("dormem", "dormir", "to sleep", "verb"),
      // The model wrongly calls the contraction a content word: the glue list overrides it.
      c("na", "em", "in", "preposition"),
      c("cama", "cama", "bed"),
      c("vermelha", "vermelho", "red", "adjective"),
    ], [v("o gato", "cat")]);
    expect(result.lemmas).toEqual(["o gato", "dormir", "cama", "vermelho"]);
    expect(result.tags?.[3].kind).toBe("function");
  });

  it("Norwegian: definite suffixes go back to the indefinite noun", () => {
    const result = check("no", "Boka ligger på bordet.", [
      c("Boka", "bok", "book"),
      c("ligger", "ligge", "to lie", "verb"),
      f("på"),
      c("bordet", "bord", "table"),
    ]);
    expect(result.lemmas).toEqual(["bok", "ligge", "bord"]);
  });

  it("Korean: particles and endings stay on the word, the lemma drops them", () => {
    const result = check("ko", "저는 학교에 가요.", [
      c("저는", "저", "I (polite)", "pronoun", "jeo"),
      c("학교에", "학교", "school", "noun", "hakgyo"),
      c("가요", "가다", "to go", "verb", "gada"),
    ], [v("학교", "school", "noun", "hakgyo")]);
    expect(result.lemmas).toEqual(["저", "학교", "가다"]);
    expect(result.tags?.[1]).toMatchObject({ lemma: "학교", romanization: "hakgyo" });
  });

  it("Arabic: clitics and the article come off; separate particles are glue; a Latin lemma is dropped", () => {
    const result = check("ar", "قرأت الكتاب في البيت مع صديقي.", [
      c("قرأت", "قرأ", "to read", "verb", "qara'a"),
      c("الكتاب", "كتاب", "book", "noun", "kitab"),
      f("في"),
      // Transliteration put in the lemma field: not Arabic script, so it is not used.
      c("البيت", "bayt", "house", "noun", "bayt"),
      f("مع"),
      c("صديقي", "صديق", "friend", "noun", "sadiq"),
    ], [v("كتاب", "book", "noun", "kitab")]);
    expect(result.lemmas).toEqual(["قرأ", "كتاب", "صديق"]);
    expect(result.tags?.[3].kind).toBe("unknown");
    expect(result.untracked).toEqual(["البيت"]);
  });

  it("Chinese: tags follow the segmentation in `words`; particles are glue", () => {
    const words = ["我", "喜欢", "喝", "茶", "吗"];
    const result = check("zh", "我喜欢喝茶吗？", [
      c("我", "我", "I", "pronoun", "wǒ"),
      c("喜欢", "喜欢", "to like", "verb", "xǐhuan"),
      c("喝", "喝", "to drink", "verb", "hē"),
      c("茶", "茶", "tea", "noun", "chá"),
      c("吗", "吗", "question particle", "particle", "ma"),
    ], [], words);
    expect(result.lemmas).toEqual(["我", "喜欢", "喝", "茶"]);
  });

  it("drops a whole set of tags that describes some other sentence", () => {
    const result = check("de", "Das Brot ist frisch.", [c("Der", "der", "the"), c("Kaffee", "Kaffee", "coffee"), c("ist", "sein", "to be", "verb"), c("heiß", "heiß", "hot")]);
    expect(result.tags).toBeNull();
    expect(result.issues[0]).toMatch(/do not match/);
  });

  it("tolerates a punctuation tag and one missing tag, marking only that word unknown", () => {
    const result = check("pt-BR", "Eu como pão.", [c("Eu", "eu", "I", "pronoun"), c("pão", "pão", "bread"), { surface: ".", lemma: ".", gloss: "", kind: "function" }]);
    expect(result.tags?.map((tag) => tag.kind)).toEqual(["content", "unknown", "content"]);
    expect(result.untracked).toEqual(["como"]);
  });

  it("rejects an English gloss copied into the lemma, and keeps an identical cognate", () => {
    const english = check("de", "Wir trinken Wasser.", [c("Wir", "wir", "we", "pronoun"), c("trinken", "drink", "drink", "verb"), c("Wasser", "Wasser", "water")]);
    expect(english.tags?.[1].kind).toBe("unknown");
    const cognate = check("de", "Das Hotel ist groß.", [f("Das"), c("Hotel", "Hotel", "hotel"), c("ist", "sein", "to be", "verb"), c("groß", "groß", "big", "adjective")]);
    expect(cognate.lemmas).toEqual(["Hotel", "sein", "groß"]);
  });

  it("never tracks names or numbers written as digits", () => {
    const result = check("pt-BR", "Ana tem 25 anos.", [n("Ana"), c("tem", "ter", "to have", "verb"), c("25", "25", "twenty-five", "number"), c("anos", "ano", "year")]);
    expect(result.lemmas).toEqual(["ter", "ano"]);
    expect(result.tags?.map((tag) => tag.kind)).toEqual(["name", "content", "number", "content"]);
  });

  it("gives a vocabulary phrase spelled out in the sentence its own headword, longest phrase first", () => {
    const vocabulary = [v("Takk", "thanks", "interjection"), v("Tusen takk", "thank you very much", "phrase")];
    const result = check("no", "Tusen takk, Lise!", [c("Tusen", "tusen", "thousand", "number"), c("takk", "takk", "thanks", "interjection"), n("Lise")], vocabulary);
    expect(result.lemmas).toEqual(["Tusen takk"]);
  });
});

describe("sentenceWords without tags (older content)", () => {
  it("credits the lesson's own words, longest phrase first, and leaves other tokens to match the learner's words", () => {
    const vocabulary = [v("Takk", "thanks"), v("Tusen takk", "thank you very much"), v("kaffe", "coffee")];
    const result = sentenceWords({ text: "Tusen takk for kaffe, Lise!", tags: null, language: "no", vocabulary });
    expect(result.words.map((word) => word.lemma)).toEqual(["Tusen takk", "kaffe"]);
    expect(result.untracked).toEqual(["Lise"]);
  });

  it("matches a bare noun to the lesson's article headword", () => {
    const result = sentenceWords({ text: "Wir essen Brot.", tags: null, language: "de", vocabulary: [v("das Brot", "bread")] });
    expect(result.words.map((word) => word.lemma)).toEqual(["das Brot"]);
    expect(result.untracked).toEqual(["Wir", "essen"]);
  });
});
