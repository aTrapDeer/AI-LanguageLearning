import { z } from "zod";
import { packLemmaKeys, sentenceLemmaKeys, sentenceWords, validateSentenceTags, type VocabularyRef } from "@/lib/knowledge/lemma";
import { getLanguageConfig } from "@/lib/language-config";
import { sentenceTagSchema } from "@/lib/lesson/content";
import { LEMMA_NOTES } from "@/lib/lesson/prompt";
import { collapseSpaces, isInTargetScript, isLatinText, tokenizeSentence } from "@/lib/lesson/text";
import { describeLevelForPrompt } from "@/lib/levels";
import type { PracticeSentenceInput } from "@/lib/db/practice";

/**
 * New practice sentences for words no stored sentence covers. One request writes a couple of short
 * sentences per word, using several of the words together where natural and otherwise words the learner
 * already knows; every sentence is tagged like lesson sentences and checked the same way before it is
 * stored in the shared pool.
 */

export const practiceSentencesSchema = z.object({
  sentences: z.array(
    z.object({
      text: z.string(),
      translation: z.string(),
      romanization: z.string().nullable(),
      words: z.array(z.string()),
      tags: z.array(sentenceTagSchema),
    })
  ),
});

export type GeneratedPracticeSentences = z.infer<typeof practiceSentencesSchema>;

const MAX_TOKENS = 12;

export function buildPracticePrompt(params: { language: string; level: number; targets: VocabularyRef[]; knownWords: string[] }): { system: string; user: string } {
  const config = getLanguageConfig(params.language);
  const name = config?.name ?? params.language;
  const system = [
    `You write short practice sentences for an adult English speaker learning ${name}.`,
    "Each sentence must be correct, natural and at the learner's level, 3–9 words, with one natural word order.",
    "Use each target word (in any inflected form) in two different sentences; combine two or three target words in one sentence where it is natural.",
    "Build the rest of each sentence from very common words and the words the learner already knows. No names of people.",
    `\`romanization\`: ${config?.needsRomanization ? `the whole sentence in ${config.romanizationName}.` : "always null."}`,
    "`words`: the sentence split into words in order, without punctuation.",
    "`tags`: one entry per word, in order, punctuation left out. `surface` is the word as written, `lemma` its dictionary form, `gloss` a short English meaning of the lemma, `partOfSpeech`, and `kind`: \"content\" for words worth learning, \"function\" for glue words (articles, prepositions, conjunctions, particles), \"name\" for names, \"number\" for digits. When a word is a form of a target word, its lemma is exactly the target word as given.",
    config && LEMMA_NOTES[config.code] ? LEMMA_NOTES[config.code] : "",
  ]
    .filter(Boolean)
    .join("\n");
  const user = [
    `Language: ${name}`,
    `Learner level: ${describeLevelForPrompt(params.level)}`,
    `Target words: ${params.targets.map((target) => `${target.word} (${target.translation})`).join("; ")}`,
    params.knownWords.length > 0 ? `Words the learner already knows (use them): ${params.knownWords.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user };
}

/**
 * Keeps the sentences that are in the right scripts, short enough, and use at least one target word
 * (by validated tag, or spelled out); returns them ready for the pool.
 */
export function validatePracticeSentences(params: {
  raw: unknown;
  language: string;
  level: number;
  targets: VocabularyRef[];
  createdBy: string | null;
}): { sentences: PracticeSentenceInput[]; issues: string[] } {
  const parsed = practiceSentencesSchema.safeParse(params.raw);
  if (!parsed.success) return { sentences: [], issues: ["schema mismatch"] };
  const { language, targets } = params;
  const needsRomanization = Boolean(getLanguageConfig(language)?.needsRomanization);
  const issues: string[] = [];
  const seen = new Set<string>();
  const sentences: PracticeSentenceInput[] = [];
  for (const sentence of parsed.data.sentences.slice(0, 20)) {
    const text = collapseSpaces(sentence.text ?? "");
    const translation = collapseSpaces(sentence.translation ?? "");
    if (!text || text.length > 160 || !translation || translation.length > 200 || !isInTargetScript(text, language) || !isLatinText(translation) || seen.has(text)) {
      issues.push(`"${text}": unusable`);
      continue;
    }
    const words = (sentence.words ?? []).map(collapseSpaces).filter(Boolean);
    const tokens = tokenizeSentence(text, language, words);
    if (tokens.length < 2 || tokens.length > MAX_TOKENS) {
      issues.push(`"${text}": ${tokens.length} words`);
      continue;
    }
    const tagged = validateSentenceTags({ text, words, tags: sentence.tags, language, vocabulary: targets });
    issues.push(...tagged.issues.slice(0, 2));
    const found = sentenceWords({ text, words, tags: tagged.tags, language, vocabulary: targets });
    const keys = sentenceLemmaKeys(found.words, language);
    const targetKeys = new Set(sentenceLemmaKeys(targets.map((target) => ({ lemma: target.word, gloss: "", romanization: null, partOfSpeech: null })), language));
    if (!keys.some((key) => targetKeys.has(key))) {
      issues.push(`"${text}": uses no target word`);
      continue;
    }
    seen.add(text);
    const romanization = needsRomanization && sentence.romanization && isLatinText(sentence.romanization) ? collapseSpaces(sentence.romanization) : null;
    sentences.push({
      language,
      level: params.level,
      text,
      translation,
      romanization,
      words,
      tags: tagged.tags,
      lemmaKeys: packLemmaKeys(keys),
      source: "generated",
      createdBy: params.createdBy,
    });
  }
  return { sentences, issues };
}
