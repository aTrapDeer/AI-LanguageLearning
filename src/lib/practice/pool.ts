import { insertPracticeSentences, type PracticeSentenceInput } from "@/lib/db/practice";
import type { StoredLesson } from "@/lib/db/lessons";
import { packLemmaKeys, sentenceLemmaKeys, sentenceWords } from "@/lib/knowledge/lemma";
import type { LessonContent } from "@/lib/lesson/content";

/** The practice pool's copy of a lesson's sentences, with the lesson's words tracked by dictionary form. */
export function lessonPracticeSentences(lesson: Pick<StoredLesson, "id" | "language" | "level" | "createdBy">, content: LessonContent): PracticeSentenceInput[] {
  return content.sentences.flatMap((sentence) => {
    const found = sentenceWords({ text: sentence.text, words: sentence.words, tags: sentence.tags ?? null, language: lesson.language, vocabulary: content.vocabulary });
    const keys = sentenceLemmaKeys(found.words, lesson.language);
    if (keys.length === 0) return [];
    return [
      {
        language: lesson.language,
        level: lesson.level,
        text: sentence.text,
        translation: sentence.translation,
        romanization: sentence.romanization,
        words: sentence.words,
        tags: sentence.tags ?? null,
        lemmaKeys: packLemmaKeys(keys),
        source: "lesson" as const,
        lessonId: lesson.id,
        createdBy: lesson.createdBy,
      },
    ];
  });
}

/** Puts a pooled lesson's sentences in the practice pool. Never throws. */
export async function indexLessonSentences(lesson: StoredLesson, content: LessonContent): Promise<void> {
  try {
    await insertPracticeSentences(lessonPracticeSentences(lesson, content));
  } catch (error) {
    console.error("[PRACTICE_INDEX]", error);
  }
}

