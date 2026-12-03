import type { KnowledgeSessionSummary } from "@/lib/knowledge/evidence";
import type { SentenceTag } from "@/lib/knowledge/lemma";
import type { ActivityResult } from "@/lib/db/activity";
import type { BuildStep, BuildTile, ChoiceOption, ChoiceStep, LessonAnswer, TargetText, TypeStep } from "@/lib/lesson/types";
import type { CefrBand } from "@/lib/levels";
import type { SpeakerGender } from "@/lib/story/content";
import type { PublicStoryQuestion, StoryQuestionItem } from "@/lib/story/questions";

/**
 * Shapes of the level test. The server keeps a sitting's whole plan (answer keys included) in its own
 * row; a client only ever receives the `Public*` shapes below, which carry prompts and options only.
 */

/** What the results break a stage down by. */
export type TestSkill = "words" | "sentences" | "story";

/**
 *   type     English → type the word (Latin-script languages)
 *   build    build the sentence from tiles
 *   recall   English → pick the word
 *   meaning  word → pick its English
 *   listen   hear the word → pick its English
 *   story    a question about the stage's listening story
 */
export type TestItemFormat = "type" | "build" | "recall" | "meaning" | "listen" | "story";

/** The word an item asks about, so a right answer can be credited to it. */
export interface TestItemWord {
  word: string;
  translation: string;
  romanization: string | null;
  partOfSpeech: string | null;
}

export interface TestItem {
  /** "i1", "i2", … in the order shown. */
  id: string;
  unitId: string;
  skill: TestSkill;
  format: TestItemFormat;
  /** Graded with the lesson grader (every format but "story"). */
  step?: ChoiceStep | TypeStep | BuildStep;
  word?: TestItemWord;
  /** "listen": the clip to play (served by the test's own audio route, so the text never reaches the client). */
  audio?: TargetText;
  /** "story": which of the stage story's questions. */
  questionId?: string;
}

export interface StageStoryLine {
  speaker: 0 | 1;
  text: string;
  romanization: string | null;
  translation: string;
  voice: string;
  words: string[];
  tags: SentenceTag[] | null;
  /** A stored clip existed when the stage was built. */
  hasClip: boolean;
}

/** A snapshot of the story a stage uses, so later edits to the pooled story can't change a sitting. */
export interface StageStory {
  storyId: string;
  unitId: string;
  title: string;
  setting: string;
  speakers: Array<{ name: string; romanization: string | null; gender: SpeakerGender; voice: string }>;
  lines: StageStoryLine[];
  questions: StoryQuestionItem[];
  /** Whether the transcript is on screen while listening (lower levels) or audio only. */
  showText: boolean;
}

export type TestAnswer = LessonAnswer | { type: "story"; optionId: string } | null;

export interface ItemOutcome {
  itemId: string;
  correct: boolean;
  /** What was expected and given, for the end-of-test review. */
  expected: string;
  given: string;
}

export interface StageResult {
  level: number;
  correct: number;
  total: number;
  required: number;
  passed: boolean;
  /** The stage ran out of time (unanswered items count as wrong). */
  timedOut: boolean;
  outcomes: ItemOutcome[];
  completedAt: string;
}

export interface StagePlan {
  level: number;
  seed: number;
  items: TestItem[];
  story: StageStory | null;
  /** When its first item was shown (ISO); the stage time limit runs from here. */
  startedAt: string;
  /** Answers by item id, in the order given; null = "I don't know". */
  answers: Record<string, TestAnswer>;
  result: StageResult | null;
}

export interface SittingState {
  v: 1;
  stages: StagePlan[];
  /** The learner's local date when they last answered (for the day's activity). */
  localDate: string | null;
}

export type SittingStatus = "in_progress" | "awaiting_continue" | "completed" | "expired";

// --- What a client receives --------------------------------------------------------------------------

export type PublicTestItem =
  | { id: string; format: "type"; prompt: string }
  | { id: string; format: "build"; translation: string; tiles: BuildTile[] }
  | { id: string; format: "recall"; prompt: string; options: ChoiceOption[] }
  | { id: string; format: "meaning"; prompt: TargetText; options: ChoiceOption[] }
  | { id: string; format: "listen"; audioUrl: string; options: ChoiceOption[] }
  | { id: string; format: "story"; question: PublicStoryQuestion; number: number; count: number };

export interface PublicStoryLine {
  index: number;
  speaker: 0 | 1;
  /** Empty when the transcript is hidden at this level and the line has a clip. */
  text: string;
  romanization: string | null;
  /** The test's own clip URL for the line, or null when it has no clip. */
  audioUrl: string | null;
}

export interface PublicStageStory {
  title: string;
  setting: string;
  speakers: Array<{ name: string; romanization: string | null; gender: SpeakerGender; voice: string }>;
  lines: PublicStoryLine[];
  showText: boolean;
}

export interface SkillScore {
  correct: number;
  total: number;
}

export interface StageReport {
  level: number;
  cefr: CefrBand;
  label: string;
  correct: number;
  total: number;
  required: number;
  passed: boolean;
  timedOut: boolean;
  bySkill: Record<TestSkill, SkillScore>;
  byUnit: Array<{ unitId: string; title: string; emoji: string; correct: number; total: number }>;
  /** Items answered wrong (or skipped), with the right answer. */
  missed: Array<{ format: TestItemFormat; prompt: string; expected: string; given: string; unitId: string }>;
}

export interface TestResult {
  startLevel: number;
  finalLevel: number;
  levelChanged: boolean;
  passMark: number;
  stages: StageReport[];
  /** Levels whose units opened through this sitting (they show as "tested out" on the path). */
  testedOutLevels: number[];
  xpAwarded: number;
  activity: ActivityResult | null;
  knowledge: KnowledgeSessionSummary | null;
  nextAvailableAt: string | null;
  endedBy: "failed" | "finished" | "top" | "expired";
}

export interface SittingView {
  id: string;
  language: string;
  status: SittingStatus;
  startLevel: number;
  passMark: number;
  /** The stage being taken, or the one just finished while waiting to continue. */
  stage: {
    level: number;
    number: number;
    itemCount: number;
    /** Items answered so far in this stage. */
    position: number;
    /** When the stage times out (ISO). */
    expiresAt: string;
  } | null;
  item: PublicTestItem | null;
  /** The unit the item comes from (context for its prompt). */
  itemUnit: { title: string; emoji: string } | null;
  /** Sent with story questions (so a reload can hear the conversation again). */
  story: PublicStageStory | null;
  showRomanization: boolean;
  /** Stages finished so far: whether each was passed and its score (no per-item detail until the end). */
  finishedStages: Array<{ level: number; correct: number; total: number; passed: boolean }>;
  /** Set while waiting to continue: the next stage on offer and when the offer lapses. */
  next: { level: number; expiresAt: string } | null;
  result: TestResult | null;
}

export type ContentStatus =
  | { status: "ready" }
  /** Some of the level's lessons or its story still have to be written. */
  | { status: "missing"; lessons: number; story: boolean }
  | { status: "preparing" }
  | { status: "unavailable"; reason: "no_model" | "quota" | "failed" };

export interface LevelTestStatus {
  language: string;
  hasProgress: boolean;
  learnerLevel: number;
  passMark: number;
  cooldownDays: number;
  /** About how long a stage takes, in minutes. */
  minutesPerStage: number;
  state: "no_progress" | "max_level" | "in_progress" | "cooldown" | "available";
  /** The running sitting (state "in_progress"). */
  sittingId: string | null;
  /** When the next sitting can start (state "cooldown"), else null. */
  nextAvailableAt: string | null;
  /** The level the next sitting would start at. */
  stageLevel: number | null;
  /** Readiness of that level's test content (state "available"). */
  content: ContentStatus | null;
  /** The previous sitting's outcome, for the intro screen. */
  last: { finishedAt: string; startLevel: number; finalLevel: number } | null;
}

export type LevelTestErrorCode =
  | "invalid_request"
  | "language_not_setup"
  | "max_level"
  | "cooldown"
  | "content_unavailable"
  | "content_preparing"
  | "sitting_not_found"
  | "sitting_closed"
  | "out_of_order";
