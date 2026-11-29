import type { CurriculumUnit } from "@/lib/curriculum";
import { listKnownWords, listRecentMistakes, listWeakestVocabulary } from "@/lib/database";
import { generateJson, StructuredOutputError } from "@/lib/openai";
import { generatedLessonContentSchema, validateLessonContent, type LessonContent } from "./content";
import { buildLessonPrompt } from "./prompt";
import { createRng, pickSome, randomSeed } from "./rng";

/**
 * One new lesson's content for a unit from the text model (two tries, the second with the validation
 * errors of the first). `userId` tailors it to that learner's known and weak words; a maintenance
 * script passes null for a generic lesson. Server-only.
 */
export async function generateLessonContent(params: { userId: string | null; language: string; unit: CurriculumUnit }): Promise<LessonContent> {
  const { userId, language, unit } = params;
  const [known, weakest, mistakes] = userId
    ? await Promise.all([
        listKnownWords(userId, language, 200),
        listWeakestVocabulary(userId, language, 8),
        listRecentMistakes({ userId, language, limit: 8 }),
      ])
    : [[], [], []];
  const rng = createRng(randomSeed());

  let retryFeedback: string[] | undefined;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const prompt = buildLessonPrompt({
      language,
      unit,
      knownWords: pickSome(known, 40, rng),
      weakWords: weakest.map((item) => item.word),
      recentMistakes: mistakes.map((mistake) => `${mistake.incorrect} → ${mistake.correction}`),
      retryFeedback,
    });

    const raw = await generateJson({
      schema: generatedLessonContentSchema,
      schemaName: "lesson_content",
      system: prompt.system,
      user: prompt.user,
      temperature: 0.7,
      // Word tags roughly double the reply.
      maxTokens: 6000,
    });

    const validation = validateLessonContent(raw, language);
    if (validation.ok) {
      return { ...validation.content, title: validation.content.title || unit.title };
    }
    retryFeedback = validation.errors;
  }

  throw new StructuredOutputError("schema_mismatch", "Generated lesson content failed validation", {
    attempts: 2,
    issues: retryFeedback,
  });
}
