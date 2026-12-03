import { CURRICULUM, type CurriculumUnit } from "@/lib/curriculum";
import type { VocabularyRef } from "@/lib/knowledge/lemma";
import { MIN_PLAYABLE_CONTENT_VERSION, validateStoredContent, type LessonContent } from "@/lib/lesson/content";
import { findAnyLessonForUnit } from "@/lib/lesson/store";
import { generateJson, StructuredOutputError } from "@/lib/openai";
import { generatedStorySchema, validateStoryContent, type StoryContent } from "./content";
import { storyShape } from "./policy";
import { buildStoryPrompt } from "./prompt";

/** Writing one unit's story with the text model. Server-only. */

/** Earlier units whose lesson words the story may reuse. */
const EARLIER_UNITS = 4;
const MAX_EARLIER_WORDS = 30;

export interface StoryVocabulary {
  /** The unit's own lesson words (empty when no lesson is pooled yet). */
  unitWords: VocabularyRef[];
  earlierWords: string[];
}

async function lessonFor(language: string, unitId: string): Promise<LessonContent | null> {
  const lesson = await findAnyLessonForUnit({ language, unitId, minContentVersion: MIN_PLAYABLE_CONTENT_VERSION });
  return lesson ? validateStoredContent(lesson.content, language) : null;
}

/** The words a unit's story is built from: its pooled lesson's vocabulary and that of a few earlier units. */
export async function loadStoryVocabulary(language: string, unit: CurriculumUnit, unitLesson?: LessonContent | null): Promise<StoryVocabulary> {
  const own = unitLesson ?? (await lessonFor(language, unit.id));
  const index = CURRICULUM.findIndex((candidate) => candidate.id === unit.id);
  const earlierUnits = index > 0 ? CURRICULUM.slice(Math.max(0, index - EARLIER_UNITS), index) : [];
  const earlier = await Promise.all(earlierUnits.map((candidate) => lessonFor(language, candidate.id).catch(() => null)));
  const earlierWords = Array.from(new Set(earlier.flatMap((content) => content?.vocabulary.map((item) => item.word) ?? []))).slice(-MAX_EARLIER_WORDS);
  return {
    unitWords: (own?.vocabulary ?? []).map((item) => ({ word: item.word, translation: item.translation, romanization: item.romanization, partOfSpeech: item.partOfSpeech })),
    earlierWords,
  };
}

/**
 * One story for a unit (two tries, the second told why the first was rejected). Throws
 * {@link StructuredOutputError} when neither validates.
 */
export async function generateStoryContent(params: {
  language: string;
  unit: CurriculumUnit;
  vocabulary: StoryVocabulary;
  /** Replaces the text model call (tests). */
  complete?: (prompt: { system: string; user: string }) => Promise<unknown>;
}): Promise<StoryContent> {
  const { language, unit, vocabulary } = params;
  const shape = storyShape(unit.level);
  let retryFeedback: string[] | undefined;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const prompt = buildStoryPrompt({ language, unit, shape, unitWords: vocabulary.unitWords, earlierWords: vocabulary.earlierWords, retryFeedback });
    const raw = params.complete
      ? await params.complete(prompt)
      : await generateJson({
          schema: generatedStorySchema,
          schemaName: "story_content",
          system: prompt.system,
          user: prompt.user,
          temperature: 0.7,
          // Word tags make up most of the reply.
          maxTokens: 6000,
        });
    const validation = validateStoryContent(raw, { language, level: unit.level, vocabulary: vocabulary.unitWords });
    if (validation.ok) return { ...validation.content, title: validation.content.title || unit.title };
    retryFeedback = validation.errors;
  }
  throw new StructuredOutputError("schema_mismatch", "Generated story failed validation", { attempts: 2, issues: retryFeedback });
}
