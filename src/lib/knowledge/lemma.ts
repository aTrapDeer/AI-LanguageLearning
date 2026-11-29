import { collapseSpaces, findPhraseSpans, isInTargetScript, isLatinText, normalizeForCompare, stripEdgePunctuation, tokenizeSentence, type TextToken } from "@/lib/lesson/text";

/**
 * Words are tracked by dictionary form ("gatos" credits "gato"). Lesson and practice sentences carry a
 * tag per word — lemma, short English gloss, part of speech and kind — written by the model at
 * generation time (or by hand for the starter lessons). Tags are checked defensively: a tag that does
 * not line up with the sentence, or looks wrong, is dropped rather than turned into evidence. Pure and
 * client-safe.
 */

/** Kinds the model may give. Only content words are vocabulary; names and numbers never are. */
export const GENERATED_TAG_KINDS = ["content", "function", "name", "number"] as const;
/** "unknown": a tag that was dropped; the word may still match a word the learner already has. */
export type TagKind = (typeof GENERATED_TAG_KINDS)[number] | "unknown";

export interface SentenceTag {
  surface: string;
  lemma: string;
  romanization: string | null;
  gloss: string;
  partOfSpeech: string;
  kind: TagKind;
}

/** A vocabulary word found in a sentence, as evidence is credited to it. */
export interface SentenceWord {
  lemma: string;
  gloss: string;
  romanization: string | null;
  partOfSpeech: string | null;
  /** `learning.id`, when the word is known to be a particular row of the learner's (practice targets). */
  vocabId?: string;
}

export interface VocabularyRef {
  word: string;
  translation: string;
  romanization: string | null;
  partOfSpeech: string | null;
  vocabId?: string;
}

/** Articles and particles that lead a dictionary headword ("der Apfel", "a maçã", "å spise"). */
const LEADING_ARTICLES: Record<string, string[]> = {
  de: ["der", "die", "das", "ein", "eine"],
  "pt-BR": ["o", "a", "os", "as", "um", "uma"],
  no: ["en", "ei", "et", "å"],
};

/**
 * Glue words that are never vocabulary, whatever a tag says (a safety net; tags mark them too).
 * Pronouns are left to the tags: beginners learn them as words.
 */
const FUNCTION_WORDS: Record<string, string[]> = {
  de: ["der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer", "eines", "und", "oder", "aber", "im", "am", "ans", "ins", "zum", "zur", "vom", "beim", "zu", "von", "mit", "bei", "aus", "nach", "für", "um", "an", "auf", "in"],
  "pt-BR": ["o", "a", "os", "as", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas", "por", "pelo", "pela", "pelos", "pelas", "para", "pra", "com", "e", "ou", "mas", "ao", "aos", "à", "às", "num", "numa"],
  no: ["en", "ei", "et", "og", "eller", "men", "i", "på", "til", "fra", "med", "av", "for", "om", "å", "som"],
  zh: ["的", "了", "吗", "呢", "吧", "啊", "着", "过", "地", "得"],
  ko: [],
  ar: ["في", "من", "الي", "علي", "عن", "و", "يا", "ثم", "او"],
};

const MAX_LEMMA_LENGTH = 40;
const MAX_GLOSS_LENGTH = 50;
/** More unmatched tokens than this share means the tags describe some other sentence. */
const MAX_UNALIGNED_SHARE = 1 / 3;

/**
 * Key that identifies a dictionary form for one language: comparison-normal (case, punctuation, Arabic
 * vowel marks), without a leading article, and for Arabic without the attached definite article.
 */
export function lemmaKey(word: string, language: string): string {
  let key = normalizeForCompare(word, language);
  const articles = LEADING_ARTICLES[language];
  if (articles) {
    const [first, ...rest] = key.split(" ");
    if (rest.length > 0 && articles.includes(first)) key = rest.join(" ");
  }
  if (language === "ar") {
    key = key
      .split(" ")
      .map((part) => (Array.from(part).length > 3 && part.startsWith("ال") ? part.slice(2) : part))
      .join(" ");
  }
  return key;
}

export function isFunctionWord(token: string, language: string): boolean {
  const list = FUNCTION_WORDS[language];
  return Boolean(list && list.includes(normalizeForCompare(token, language)));
}

/** Numbers written as digits are not vocabulary. */
export function isNumberToken(token: string): boolean {
  return /^[\p{N}]+([.,:/][\p{N}]+)*%?$/u.test(stripEdgePunctuation(token.trim()));
}

function cleanText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const collapsed = stripEdgePunctuation(collapseSpaces(value));
  return collapsed && collapsed.length <= maxLength ? collapsed : null;
}

export interface TagValidation {
  /** One tag per sentence token, in order; null when the tags could not be lined up with the sentence. */
  tags: SentenceTag[] | null;
  issues: string[];
}

/** Lines raw tags up with tokens by surface form, tolerating a few extra or missing tags. */
function align(tokens: TextToken[], raw: Array<Record<string, unknown>>, language: string): Array<Record<string, unknown> | null> | null {
  const usable = raw.filter((tag) => typeof tag?.surface === "string" && normalizeForCompare(String(tag.surface), language) !== "");
  const result: Array<Record<string, unknown> | null> = [];
  let cursor = 0;
  let unmatched = 0;
  for (const token of tokens) {
    let found = -1;
    for (let index = cursor; index < Math.min(usable.length, cursor + 3); index += 1) {
      if (normalizeForCompare(String(usable[index].surface), language) === token.norm) {
        found = index;
        break;
      }
    }
    if (found === -1) {
      unmatched += 1;
      result.push(null);
    } else {
      result.push(usable[found]);
      cursor = found + 1;
    }
  }
  return tokens.length === 0 || unmatched / tokens.length > MAX_UNALIGNED_SHARE ? null : result;
}

function unknownTag(surface: string): SentenceTag {
  return { surface, lemma: "", romanization: null, gloss: "", partOfSpeech: "", kind: "unknown" };
}

function vocabularyByKey(vocabulary: VocabularyRef[], language: string) {
  const byKey = new Map<string, VocabularyRef>();
  for (const item of vocabulary) {
    const key = lemmaKey(item.word, language);
    if (key && !byKey.has(key)) byKey.set(key, item);
  }
  return byKey;
}

/**
 * Validates and repairs a sentence's tags:
 *   - every token gets exactly one tag, matched by surface form; when too many tokens have no matching
 *     tag the whole set is dropped (null);
 *   - a content tag needs a lemma in the language's script and a short English gloss, and its lemma must
 *     not just be the English gloss; otherwise it becomes "unknown";
 *   - digits are numbers and known glue words are function words, whatever the tag said;
 *   - a lesson vocabulary item that appears in the sentence (as written, or as a tagged inflected form of
 *     the same dictionary form) takes the vocabulary's own headword and meaning, so evidence lands on the
 *     word the learner was taught.
 */
export function validateSentenceTags(params: {
  text: string;
  words?: string[] | null;
  tags: unknown;
  language: string;
  vocabulary: VocabularyRef[];
}): TagValidation {
  const { text, language, vocabulary } = params;
  const issues: string[] = [];
  const raw = Array.isArray(params.tags) ? (params.tags as Array<Record<string, unknown>>) : [];
  if (raw.length === 0) return { tags: null, issues };

  const tokens = tokenizeSentence(text, language, params.words);
  const aligned = align(tokens, raw, language);
  if (!aligned) {
    issues.push(`tags for "${text}" do not match its words`);
    return { tags: null, issues };
  }

  const byKey = vocabularyByKey(vocabulary, language);
  const tags: SentenceTag[] = tokens.map((token, index) => {
    const tag = aligned[index];
    if (!tag) {
      issues.push(`"${token.core}" in "${text}" has no tag`);
      return unknownTag(token.core);
    }

    const kind = (GENERATED_TAG_KINDS as readonly string[]).includes(String(tag.kind)) ? (String(tag.kind) as TagKind) : "unknown";
    if (isNumberToken(token.core)) return { ...unknownTag(token.core), kind: "number" };
    if (kind === "function" || kind === "name" || kind === "number") return { ...unknownTag(token.core), kind };
    if (kind === "unknown") return unknownTag(token.core);
    if (isFunctionWord(token.core, language)) return { ...unknownTag(token.core), kind: "function" };

    const lemma = cleanText(tag.lemma, MAX_LEMMA_LENGTH);
    const gloss = cleanText(tag.gloss, MAX_GLOSS_LENGTH);
    if (!lemma || !gloss || !isInTargetScript(lemma, language) || !isLatinText(gloss)) {
      issues.push(`"${token.core}" in "${text}": unusable lemma or gloss`);
      return unknownTag(token.core);
    }
    // English in the lemma field: the "lemma" is the gloss and not the word itself.
    if (normalizeForCompare(lemma, "en") === normalizeForCompare(gloss, "en") && normalizeForCompare(lemma, language) !== token.norm) {
      issues.push(`"${token.core}" in "${text}": lemma is the English gloss`);
      return unknownTag(token.core);
    }

    const romanization = cleanText(tag.romanization, 80);
    const partOfSpeech = cleanText(tag.partOfSpeech, 30)?.toLowerCase() ?? "";
    const vocab = byKey.get(lemmaKey(lemma, language));
    if (vocab) {
      return {
        surface: token.core,
        lemma: vocab.word,
        romanization: vocab.romanization,
        gloss: vocab.translation,
        partOfSpeech: vocab.partOfSpeech ?? partOfSpeech,
        kind: "content",
      };
    }
    return {
      surface: token.core,
      lemma,
      romanization: romanization && isLatinText(romanization) ? romanization : null,
      gloss,
      partOfSpeech,
      kind: "content",
    };
  });

  // Vocabulary phrases spelled out in the sentence ("Bom dia", "안녕히 가세요") override token tags; a
  // longer phrase wins over a word inside it ("Tusen takk" over "Takk").
  for (const item of byPhraseLength(vocabulary, language, "ascending")) {
    for (const [start, end] of findPhraseSpans(tokens, item.word, language)) {
      for (let index = start; index <= end; index += 1) {
        tags[index] = {
          surface: tokens[index].core,
          lemma: item.word,
          romanization: item.romanization,
          gloss: item.translation,
          partOfSpeech: item.partOfSpeech ?? "",
          kind: "content",
        };
      }
    }
  }

  return { tags, issues };
}

export interface SentenceWords {
  /** Vocabulary words in the sentence, one per dictionary form. */
  words: SentenceWord[];
  /** Tokens whose dictionary form is not known: credited only if the learner already has the word. */
  untracked: string[];
}

/**
 * The words a sentence gives evidence about. With tags: every content tag. Without tags (content from
 * before tagging, or dropped tags): the vocabulary items found in the sentence, and the remaining
 * tokens (minus glue words and numbers) for matching against the learner's own words.
 */
export function sentenceWords(params: {
  text: string;
  words?: string[] | null;
  tags: SentenceTag[] | null;
  language: string;
  vocabulary: VocabularyRef[];
}): SentenceWords {
  const { language, vocabulary } = params;
  const tokens = tokenizeSentence(params.text, language, params.words);
  const result = new Map<string, SentenceWord>();
  const untracked: string[] = [];
  const covered = new Set<number>();
  const add = (word: SentenceWord) => {
    const key = lemmaKey(word.lemma, language);
    if (key && !result.has(key)) result.set(key, word);
  };

  const tags = params.tags && params.tags.length === tokens.length ? params.tags : null;
  if (tags) {
    tags.forEach((tag, index) => {
      if (tag.kind === "content" && tag.lemma) {
        const vocab = vocabulary.find((item) => lemmaKey(item.word, language) === lemmaKey(tag.lemma, language));
        add({ lemma: tag.lemma, gloss: tag.gloss, romanization: tag.romanization, partOfSpeech: tag.partOfSpeech || null, ...(vocab?.vocabId ? { vocabId: vocab.vocabId } : {}) });
      } else if (tag.kind === "unknown" && !isFunctionWord(tokens[index].core, language) && !isNumberToken(tokens[index].core)) {
        untracked.push(tokens[index].core);
      }
    });
    return { words: Array.from(result.values()), untracked };
  }

  const byKey = vocabularyByKey(vocabulary, language);
  for (const item of byPhraseLength(vocabulary, language, "descending")) {
    const spans = findPhraseSpans(tokens, item.word, language).filter(([start, end]) => {
      for (let index = start; index <= end; index += 1) if (covered.has(index)) return false;
      return true;
    });
    for (const [start, end] of spans) for (let index = start; index <= end; index += 1) covered.add(index);
    if (spans.length > 0) add(toWord(item));
  }
  tokens.forEach((token, index) => {
    if (covered.has(index) || isFunctionWord(token.core, language) || isNumberToken(token.core)) return;
    const vocab = byKey.get(lemmaKey(token.core, language));
    if (vocab) add(toWord(vocab));
    else untracked.push(token.core);
  });
  return { words: Array.from(result.values()), untracked };
}

function byPhraseLength(vocabulary: VocabularyRef[], language: string, order: "ascending" | "descending") {
  const length = (item: VocabularyRef) => tokenizeSentence(item.word, language).length;
  return [...vocabulary].sort((a, b) => (order === "ascending" ? length(a) - length(b) : length(b) - length(a)));
}

function toWord(item: VocabularyRef): SentenceWord {
  return {
    lemma: item.word,
    gloss: item.translation,
    romanization: item.romanization,
    partOfSpeech: item.partOfSpeech,
    ...(item.vocabId ? { vocabId: item.vocabId } : {}),
  };
}

/** Lemma keys a sentence covers, for finding stored sentences that use a word. */
export function sentenceLemmaKeys(words: SentenceWord[], language: string): string[] {
  return Array.from(new Set(words.map((word) => lemmaKey(word.lemma, language)).filter(Boolean)));
}

/** "|apfel|essen|" — the form stored for LIKE lookups. */
export function packLemmaKeys(keys: string[]): string {
  return keys.length > 0 ? `|${keys.join("|")}|` : "";
}
