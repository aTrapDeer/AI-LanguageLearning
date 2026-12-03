import { afterEach, describe, expect, it } from "vitest";
import { getStarterContent } from "@/lib/lesson/starter-content";
import { resolveClipRequest } from "@/lib/speech/service";
import { speechClipUrl } from "@/lib/speech/text";
import { answerSupported, meaningStems, readStoredStory, validateStoryContent, type GeneratedStory } from "../content";
import { MAX_STORY_LINES, storyShape, transcriptPolicy } from "../policy";
import { buildStoryQuestionItems, gradeStoryAnswers, toPublicQuestion } from "../questions";
import { STORY_XP, storyXpWorth, xpForStoryCompletion } from "../rules";
import { getStarterStory, starterStoryContent } from "../starter";
import { DEFAULT_STORY_VOICES, isStoryVoice, storyVoices, voiceForSpeaker } from "../voices";
import { arabicHotelStory, chineseRestaurantStory, clone, germanWorkStory } from "./fixtures";

const LANGUAGES = ["de", "pt-BR", "zh", "no", "ko", "ar"] as const;

afterEach(() => {
  delete process.env.OPENAI_STORY_VOICE_FEMALE;
  delete process.env.OPENAI_STORY_VOICE_MALE;
  delete process.env.OPENAI_TTS_VOICE;
});

function validated(raw: GeneratedStory, language: string, level: number, vocabulary: Array<{ word: string; translation: string }> = []) {
  const result = validateStoryContent(raw, { language, level, vocabulary: vocabulary.map((item) => ({ ...item, romanization: null, partOfSpeech: null })) });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result;
}

function errorsOf(raw: unknown, language: string, level: number): string[] {
  const result = validateStoryContent(raw, { language, level });
  return result.ok ? [] : result.errors;
}

describe("starter stories", () => {
  it.each(LANGUAGES)("%s: validates against the starter lesson's words, with tags, voices for two speakers and four English questions", (language) => {
    const story = starterStoryContent(language, "l1-greetings");
    expect(story).not.toBeNull();
    if (!story) return;
    expect(story.level).toBe(1);
    expect(story.speakers.map((speaker) => speaker.gender).sort()).toEqual(["female", "male"]);
    expect(story.lines.length).toBeGreaterThanOrEqual(6);
    expect(story.lines.length).toBeLessThanOrEqual(8);
    expect(story.lines.every((line) => line.tags !== null && line.tags.length > 0)).toBe(true);
    expect(new Set(story.lines.map((line) => line.speaker)).size).toBe(2);
    expect(story.questions).toHaveLength(4);
    expect(story.questions.every((question) => question.language === "en" && question.distractors.length === 3)).toBe(true);
    if (language === "zh" || language === "ko" || language === "ar") {
      expect(story.lines.every((line) => line.romanization)).toBe(true);
      expect(story.speakers.every((speaker) => speaker.romanization)).toBe(true);
    }
    // Built from the unit's words: at least three of the lesson's headwords are tagged in the dialogue.
    const vocabulary = getStarterContent(language, "l1-greetings")!.vocabulary.map((item) => item.word);
    const lemmas = new Set(story.lines.flatMap((line) => (line.tags ?? []).map((tag) => tag.lemma)));
    expect(vocabulary.filter((word) => lemmas.has(word)).length).toBeGreaterThanOrEqual(3);
  });

  it("has no story for other units, and keeps the raw story's questions all valid (none dropped)", () => {
    expect(starterStoryContent("de", "l1-numbers")).toBeNull();
    for (const language of LANGUAGES) {
      expect(starterStoryContent(language, "l1-greetings")?.questions.length).toBe(getStarterStory(language, "l1-greetings")?.questions.length);
    }
  });

  it("tags Korean goodbye forms and Arabic clitics with the lesson's own headwords", () => {
    const ko = starterStoryContent("ko", "l1-greetings")!;
    expect(ko.lines.at(-1)?.tags?.map((tag) => tag.lemma)).toEqual(["안녕히 가세요", "안녕히 가세요"]);
    const ar = starterStoryContent("ar", "l1-greetings")!;
    expect(ar.lines[3].tags?.[0]).toMatchObject({ surface: "بالسكر", lemma: "سكر", kind: "content" });
  });
});

describe("validateStoryContent", () => {
  it("accepts a German level-5 story with German questions, keeping translations and 0-based evidence", () => {
    const { content, warnings } = validated(germanWorkStory(), "de", 5);
    expect(content.questions).toHaveLength(5);
    expect(content.questions.map((question) => question.id)).toEqual(["q1", "q2", "q3", "q4", "q5"]);
    expect(content.questions[1]).toMatchObject({ language: "target", prompt: "Seit wann arbeitet Markus an dem Projekt?", promptTranslation: "Since when has Markus been working on the project?", evidence: [1] });
    expect(content.questions[1].answer).toEqual({ text: "Seit Montag", translation: "Since Monday" });
    expect(content.lines[3].tags?.find((tag) => tag.surface === "Hamburg")?.kind).toBe("name");
    expect(warnings.filter((warning) => warning.startsWith("question"))).toEqual([]);
  });

  it("accepts a Mandarin level-3 story with English questions and Pinyin, segmented by its word lists", () => {
    const { content } = validated(chineseRestaurantStory(), "zh", 3);
    expect(content.speakers[1]).toEqual({ name: "大卫", romanization: "Dàwèi", gender: "male" });
    expect(content.lines[2].words).toEqual(["我", "不", "吃", "肉", "我", "要", "一", "碗", "面条"]);
    expect(content.lines[2].tags).toHaveLength(9);
    expect(content.questions.map((question) => question.answer.text)).toEqual(["At a restaurant", "Dumplings", "He doesn't eat meat", "Tea"]);
  });

  it("accepts an Arabic level-4 story and drops nothing", () => {
    const { content } = validated(arabicHotelStory(), "ar", 4);
    expect(content.lines).toHaveLength(7);
    expect(content.lines[0].romanization).toBe("masa' al-khayr, indi hajz bi-ism Yusuf.");
    expect(content.questions).toHaveLength(5);
    expect(content.questions[3].evidence).toEqual([5]);
  });

  it("repairs duplicate options and drops a question left with too few", () => {
    const raw = clone(chineseRestaurantStory());
    raw.questions[1].wrongAnswers = [{ text: "dumplings!", translation: null }, { text: "Noodles", translation: null }, { text: "noodles", translation: null }, { text: "Rice", translation: null }];
    raw.questions[3].wrongAnswers = [{ text: "TEA", translation: null }, { text: "Coffee", translation: null }];
    const { content, warnings } = validated(raw, "zh", 3);
    expect(content.questions.find((question) => question.answer.text === "Dumplings")?.distractors.map((option) => option.text)).toEqual(["Noodles", "Rice"]);
    expect(content.questions.some((question) => question.answer.text === "Tea")).toBe(false);
    expect(warnings).toContain("question 4: needs 2–3 different wrong answers");
  });

  it("drops a wrong answer that means the same as the right one (two right answers)", () => {
    const raw = clone(germanWorkStory());
    raw.questions[2].wrongAnswers[0] = { text: "Für eine Klinik", translation: "For a hospital" };
    const { content } = validated(raw, "de", 5);
    expect(content.questions[2].distractors.map((option) => option.text)).toEqual(["Für ein Hotel", "Für eine Bank"]);
  });

  it("drops questions that give their answer away, point outside the dialogue, or whose lines don't contain the answer", () => {
    const raw = clone(arabicHotelStory());
    raw.questions[1].question = "Yusuf is staying two nights. How many nights is Yusuf staying?";
    raw.questions[2].lines = [12];
    raw.questions[3].lines = [1];
    const result = validateStoryContent(raw, { language: "ar", level: 4 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toBe("only 2 usable questions (need 3)");
    expect(result.errors.join(" ")).toContain("question 2: the question gives its answer away");
    expect(result.errors.join(" ")).toContain("question 3: must point at 1–3 lines of the dialogue");
    expect(result.errors.join(" ")).toContain('question 4: the lines it points at do not contain the answer "At seven"');
  });

  it("drops an English question with Chinese in it, and a right answer that stands out by its length", () => {
    const script = clone(chineseRestaurantStory());
    script.questions[1].question = "What does 小美 want to eat?";
    const first = validated(script, "zh", 3);
    expect(first.content.questions.map((question) => question.answer.text)).toEqual(["At a restaurant", "He doesn't eat meat", "Tea"]);
    expect(first.warnings).toContain("question 2: must be written in English");

    const long = clone(chineseRestaurantStory());
    long.questions[3].answer.text = "Tea, because David says he wants tea with dinner";
    const second = validated(long, "zh", 3);
    expect(second.content.questions).toHaveLength(3);
    expect(second.warnings).toContain("question 4: the right answer stands out by its length");
  });

  it("keeps inference questions only from level 6", () => {
    const raw = clone(germanWorkStory());
    raw.questions[0] = { ...raw.questions[0], kind: "inference", question: "Wie fühlt sich Markus?", questionTranslation: "How does Markus feel?", answer: { text: "Müde", translation: "Tired" }, wrongAnswers: [{ text: "Glücklich", translation: "Happy" }, { text: "Krank", translation: "Ill" }, { text: "Hungrig", translation: "Hungry" }], lines: [1] };
    expect(validated(raw, "de", 5).content.questions.some((question) => question.kind === "inference")).toBe(false);
    expect(validated(raw, "de", 6).content.questions[0]).toMatchObject({ kind: "inference", answer: { text: "Müde", translation: "Tired" } });
  });

  it("fails a story with a line in the wrong script, an unknown speaker, two women, or one speaker only", () => {
    const english = clone(chineseRestaurantStory());
    english.lines[3].text = "OK. Tea or coffee?";
    expect(errorsOf(english, "zh", 3)).toContain('line 4: "OK. Tea or coffee?" is not written in Chinese');

    const stranger = clone(germanWorkStory());
    stranger.lines[2].speaker = "Thomas";
    expect(errorsOf(stranger, "de", 5)).toContain('line 3: speaker "Thomas" is not one of the two speakers');

    const women = clone(germanWorkStory());
    women.speakers[1].gender = "female";
    expect(errorsOf(women, "de", 5)).toContain("one speaker must be female and the other male");

    const monologue = clone(germanWorkStory());
    monologue.lines.forEach((line) => (line.speaker = "Sabine"));
    expect(errorsOf(monologue, "de", 5)).toContain("both speakers must speak");

    const latinName = clone(chineseRestaurantStory());
    latinName.speakers[0].name = "Xiaomei";
    expect(errorsOf(latinName, "zh", 3)[0]).toBe('speaker name "Xiaomei" must be written in Chinese script');
  });

  it("fails a story that is too long for its audio budget, or too short", () => {
    const long = clone(germanWorkStory());
    while (long.lines.length <= MAX_STORY_LINES) long.lines.push({ ...long.lines[long.lines.length % 8] });
    expect(errorsOf(long, "de", 9)[0]).toMatch(/^too many lines \(13/);
    const short = clone(germanWorkStory());
    short.lines = short.lines.slice(0, 3);
    expect(errorsOf(short, "de", 5).join(" ")).toContain("too few lines (3");
  });

  it("requires the reading aid for beginners only", () => {
    const raw = clone(chineseRestaurantStory());
    raw.lines[1].romanization = null;
    expect(errorsOf(raw, "zh", 3)).toContain("line 2: missing Pinyin");
    const later = validateStoryContent(raw, { language: "zh", level: 6 });
    // At level 6 the questions would have to be in Chinese, so only the line check matters here.
    expect(later.ok ? [] : later.errors).not.toContain("line 2: missing Pinyin");
  });

  it("rejects a story that ignores the unit's words, and maps inflected forms to the lesson's headword", () => {
    const unrelated = [
      { word: "苹果", translation: "apple" },
      { word: "香蕉", translation: "banana" },
      { word: "米饭", translation: "rice" },
      { word: "水", translation: "water" },
    ];
    const result = validateStoryContent(chineseRestaurantStory(), { language: "zh", level: 3, vocabulary: unrelated.map((item) => ({ ...item, romanization: null, partOfSpeech: null })) });
    expect(result.ok).toBe(false);
    const fitting = [...unrelated.slice(0, 2), { word: "饺子", translation: "dumplings" }, { word: "面条", translation: "noodles" }];
    expect(validated(chineseRestaurantStory(), "zh", 3, fitting).content.lines[1].tags?.[3]).toMatchObject({ lemma: "饺子", gloss: "dumplings" });

    const german = clone(germanWorkStory());
    german.lines[5].tags = german.lines[5].tags.map((tag) => (tag.surface === "Kollegen" ? { ...tag, lemma: "Kollege", gloss: "colleague" } : tag));
    const words = [
      { word: "der Kollege", translation: "colleague" },
      { word: "das Projekt", translation: "project" },
      { word: "arbeiten", translation: "to work" },
      { word: "der Chef", translation: "boss" },
    ];
    const tags = validated(german, "de", 5, words).content.lines[5].tags;
    expect(tags?.find((tag) => tag.surface === "Kollegen")).toMatchObject({ lemma: "der Kollege", gloss: "colleague" });
  });

  it("rejects malformed model output with readable reasons", () => {
    expect(validateStoryContent({ title: "x" }, { language: "de", level: 1 })).toMatchObject({ ok: false });
    expect(validateStoryContent(germanWorkStory(), { language: "fr", level: 5 })).toEqual({ ok: false, errors: ["unsupported language fr"] });
  });
});

describe("answer support", () => {
  it("compares meaning-carrying words across inflections, scripts and English", () => {
    expect(meaningStems("He ordered two coffees", "en")).toEqual(["order", "two", "coffe"]);
    expect(meaningStems("我想吃饺子", "zh")).toEqual(["想", "吃", "饺", "子"]);
    expect(meaningStems("우유가 없어요", "ko")).toEqual(["우유", "없어"]);
    expect(meaningStems("والكتاب في البيت", "ar")).toEqual(["كتا", "بيت"]);
    const lines = [{ text: "Wir bauen eine App für ein Krankenhaus.", translation: "We're building an app for a hospital." }];
    expect(answerSupported({ answer: { text: "Für ein Krankenhaus", translation: null }, questionLanguage: "target", lines, language: "de" })).toBe(true);
    expect(answerSupported({ answer: { text: "Für eine Schule", translation: "For a school" }, questionLanguage: "target", lines, language: "de" })).toBe(false);
    expect(answerSupported({ answer: { text: "A hospital", translation: null }, questionLanguage: "en", lines, language: "de" })).toBe(true);
    expect(answerSupported({ answer: { text: "Yes", translation: null }, questionLanguage: "en", lines, language: "de" })).toBe(true);
  });
});

describe("stored stories", () => {
  it("round-trip, and anything broken reads as null", () => {
    const story = validated(arabicHotelStory(), "ar", 4).content;
    expect(readStoredStory(JSON.parse(JSON.stringify(story)))).toEqual(story);
    expect(readStoredStory(null)).toBeNull();
    expect(readStoredStory({ ...story, speakers: [story.speakers[0]] })).toBeNull();
    expect(readStoredStory({ ...story, lines: story.lines.map((line) => ({ ...line, speaker: 2 })) })).toBeNull();
    expect(readStoredStory({ ...story, questions: story.questions.map((question) => ({ ...question, evidence: [99] })) })).toBeNull();
  });
});

describe("transcript policy and story size by level", () => {
  it("fades the transcript as the learner advances", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((level) => `${transcriptPolicy(level).transcript}/${transcriptPolicy(level).translations}`)).toEqual([
      "visible/tap",
      "visible/tap",
      "visible/after_questions",
      "visible/after_questions",
      "revealable/after_questions",
      "revealable/after_questions",
      "after_questions/after_questions",
      "after_questions/after_questions",
      "after_questions/after_questions",
      "after_questions/after_questions",
    ]);
    expect(transcriptPolicy(1).romanization).toBe(true);
    expect(transcriptPolicy(5).romanization).toBe(false);
    expect(transcriptPolicy(0)).toEqual(transcriptPolicy(1));
    expect(transcriptPolicy(99)).toEqual(transcriptPolicy(10));
  });

  it("grows slowly, stays within the audio cap, and moves questions into the target language from level 5", () => {
    expect(storyShape(1)).toMatchObject({ minLines: 6, maxLines: 8, questions: 4, questionLanguage: "en", inference: false });
    expect(storyShape(5)).toMatchObject({ questionLanguage: "target", inference: false });
    expect(storyShape(6).inference).toBe(true);
    for (let level = 1; level <= 10; level += 1) {
      const shape = storyShape(level);
      expect(shape.maxLines).toBeLessThanOrEqual(MAX_STORY_LINES);
      if (level > 1) expect(shape.maxLines).toBeGreaterThanOrEqual(storyShape(level - 1).maxLines);
    }
  });
});

describe("question items and grading", () => {
  const story = validated(germanWorkStory(), "de", 5).content;

  it("shuffles options by seed, reproducibly, and the answer key points at the right answer", () => {
    const items = buildStoryQuestionItems(story, 42);
    expect(buildStoryQuestionItems(story, 42)).toEqual(items);
    const other = buildStoryQuestionItems(story, 7);
    expect(other.map((item) => item.options.map((option) => option.text).join("|"))).not.toEqual(items.map((item) => item.options.map((option) => option.text).join("|")));
    items.forEach((item, index) => {
      expect(item.options.map((option) => option.id)).toEqual(["a", "b", "c", "d"]);
      expect(item.options.find((option) => option.id === item.correctOptionId)?.text).toBe(story.questions[index].answer.text);
      expect(item.evidence).toEqual(story.questions[index].evidence);
    });
    const shown = toPublicQuestion(items[0]);
    expect(shown).not.toHaveProperty("correctOptionId");
    expect(shown).not.toHaveProperty("evidence");
  });

  it("grades chosen options; unknown or missing answers are wrong and leave the grade incomplete", () => {
    const items = buildStoryQuestionItems(story, 3);
    const wrong = (index: number) => items[index].options.find((option) => option.id !== items[index].correctOptionId)!.id;
    const grade = gradeStoryAnswers(items, { q1: items[0].correctOptionId, q2: wrong(1), q3: items[2].correctOptionId, q4: "z", q5: items[4].correctOptionId, q9: "a" });
    expect(grade).toMatchObject({ correct: 3, total: 5, score: 0.6, complete: false });
    expect(grade.results.map((result) => result.correct)).toEqual([true, false, true, false, true]);
    expect(grade.results[3].optionId).toBeNull();
    const all = gradeStoryAnswers(items, Object.fromEntries(items.map((item) => [item.id, item.correctOptionId])));
    expect(all).toMatchObject({ correct: 5, complete: true, score: 1 });
    expect(gradeStoryAnswers([], {})).toMatchObject({ score: 0, complete: true });
  });
});

describe("story XP", () => {
  it("pays a completion bonus plus a little per right answer, once", () => {
    expect(storyXpWorth(5, 5)).toBe(STORY_XP.completion + 5 * STORY_XP.perCorrect);
    expect(xpForStoryCompletion({ correct: 4, total: 5, alreadyEarned: 0 })).toBe(17);
    expect(xpForStoryCompletion({ correct: 4, total: 5, alreadyEarned: 17 })).toBe(0);
  });

  it("pays a replay only what a better score adds, so a story never pays more than a perfect run", () => {
    let earned = 0;
    for (const correct of [2, 1, 4, 4, 5, 5, 3]) {
      const xp = xpForStoryCompletion({ correct, total: 5, alreadyEarned: earned });
      earned += xp;
    }
    expect(earned).toBe(storyXpWorth(5, 5));
  });

  it("is not inflated by nonsense input", () => {
    expect(storyXpWorth(99, 5)).toBe(storyXpWorth(5, 5));
    expect(storyXpWorth(-3, 5)).toBe(STORY_XP.completion);
    expect(storyXpWorth(Number.NaN, Number.POSITIVE_INFINITY)).toBe(STORY_XP.completion);
    expect(xpForStoryCompletion({ correct: 5, total: 5, alreadyEarned: 1000 })).toBe(0);
  });
});

describe("story voices and clip keys", () => {
  it("defaults to a female and a male voice, configurable, and never the same voice twice", () => {
    expect(storyVoices()).toEqual({ female: "marin", male: "cedar" });
    expect(voiceForSpeaker("male")).toBe("cedar");
    process.env.OPENAI_STORY_VOICE_FEMALE = "Coral";
    process.env.OPENAI_STORY_VOICE_MALE = "ash";
    expect(storyVoices()).toEqual({ female: "coral", male: "ash" });
    expect(isStoryVoice("ash")).toBe(true);
    expect(isStoryVoice("cedar")).toBe(false);
    process.env.OPENAI_STORY_VOICE_MALE = "coral";
    expect(storyVoices()).toEqual(DEFAULT_STORY_VOICES);
    process.env.OPENAI_STORY_VOICE_MALE = "nova";
    expect(storyVoices().male).toBe("cedar");
    expect(isStoryVoice(null)).toBe(false);
  });

  it("gives each voice its own clip, shares a clip with the read-aloud voice, and leaves voiceless requests unchanged", () => {
    const plain = resolveClipRequest({ language: "de", text: "Guten Morgen!" });
    const cedar = resolveClipRequest({ language: "de", text: "Guten Morgen!", voice: "cedar" });
    const marin = resolveClipRequest({ language: "de", text: "Guten Morgen!", voice: "Marin" });
    expect(plain?.voice).toBeNull();
    expect(cedar?.voice).toBe("cedar");
    expect(cedar?.clipKey).not.toBe(plain?.clipKey);
    expect(cedar?.voiceVersion).toMatch(/\|cedar\|/);
    // marin is also the default read-aloud voice: the story line reuses the lesson's clip.
    expect(marin?.clipKey).toBe(plain?.clipKey);
    process.env.OPENAI_TTS_VOICE = "cedar";
    expect(resolveClipRequest({ language: "de", text: "Guten Morgen!" })?.clipKey).toBe(cedar?.clipKey);
    expect(resolveClipRequest({ language: "de", text: "Guten Morgen!", voice: "robot" })).toBeNull();
    expect(resolveClipRequest({ language: "de", text: "Guten Morgen!", voice: "voice_1234" })).toBeNull();
  });

  it("puts the voice's name in the clip URL only when one is asked for", () => {
    expect(speechClipUrl({ language: "de", text: "Hallo!" })).toBe("/api/speech?l=de&t=Hallo%21&v=1");
    expect(speechClipUrl({ language: "zh", text: "你好", romanization: "nǐ hǎo", voice: "cedar" })).toBe("/api/speech?l=zh&t=%E4%BD%A0%E5%A5%BD&r=n%C7%90+h%C7%8Eo&vo=cedar&v=1");
    expect(speechClipUrl({ language: "de", text: "Hallo!", voice: "not a voice!" })).toBe("/api/speech?l=de&t=Hallo%21&v=1");
  });
});
