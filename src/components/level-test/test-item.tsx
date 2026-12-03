"use client";

import { ChevronDown, Loader2, Play, Square, Volume2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { BuildExercise } from "@/components/lesson/exercises/build-exercise";
import { ChoiceExercise } from "@/components/lesson/exercises/choice-exercise";
import { OptionList } from "@/components/lesson/exercises/option-list";
import { PromptHeader } from "@/components/lesson/exercises/prompt-header";
import { TypeExercise } from "@/components/lesson/exercises/type-exercise";
import { DialogueView } from "@/components/story/dialogue-view";
import { useStoryAudio } from "@/components/story/use-story-audio";
import type { BuildStep, ChoiceStep, LessonAnswer, TypeStep } from "@/lib/lesson/types";
import type { PublicStageStory, PublicTestItem, TestAnswer } from "@/lib/level-test/types";
import { getServerSnapshot, getSnapshot, installAudioUnlock, playClip, stopClip, subscribe } from "@/lib/speech/player";
import type { StoryLineView } from "@/lib/story/api-types";
import { cn } from "@/lib/utils";

/**
 * One test item, drawn with the lesson's own exercise components but never revealed: the exercises get
 * steps rebuilt from the public item (prompts and options only), so there is nothing to reveal anyway.
 */

const NO_REF = { kind: "sentence" as const, index: 0 };

function typeStep(item: Extract<PublicTestItem, { format: "type" }>): TypeStep {
  return {
    id: item.id,
    kind: "type",
    graded: true,
    prompt: item.prompt,
    answer: "",
    accepted: [],
    ref: NO_REF,
    explanation: null,
  };
}

function buildStep(item: Extract<PublicTestItem, { format: "build" }>): BuildStep {
  return {
    id: item.id,
    kind: "build",
    graded: true,
    translation: item.translation,
    sentence: { text: "", romanization: null },
    tiles: item.tiles,
    solutions: [],
    ref: NO_REF,
    explanation: null,
  };
}

function choiceStep(item: Extract<PublicTestItem, { format: "recall" | "meaning" }>): ChoiceStep {
  return {
    id: item.id,
    kind: "choice",
    graded: true,
    direction: item.format === "recall" ? "toTarget" : "toEnglish",
    prompt: item.format === "recall" ? { text: item.prompt, romanization: null } : item.prompt,
    options: item.options,
    answerId: "",
    isReview: false,
    ref: NO_REF,
    explanation: null,
  };
}

function usePlayer() {
  useEffect(() => installAudioUnlock(), []);
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Hear a word, pick its meaning. The clip comes from the test's own URL, which names no text. */
function ListenItem({
  item,
  language,
  showRomanization,
  onDraft,
}: {
  item: Extract<PublicTestItem, { format: "listen" }>;
  language: string;
  showRomanization: boolean;
  onDraft: (answer: TestAnswer | null) => void;
}) {
  const snapshot = usePlayer();
  const [failed, setFailed] = useState(false);
  const [heard, setHeard] = useState(false);
  const key = `test-listen:${item.id}`;
  const status = snapshot.key === key ? snapshot.status : "idle";

  useEffect(() => () => stopClip(key), [key]);

  const listen = (slow: boolean) => {
    setHeard(true);
    setFailed(false);
    playClip(key, item.audioUrl, {
      rate: slow ? 0.75 : 1,
      onFail: () => setFailed(true),
    });
  };

  return (
    <div className="flex flex-1 flex-col gap-6">
      <PromptHeader>What did you hear?</PromptHeader>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-2">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => listen(false)}
            aria-label={heard ? "Play the audio again" : "Tap to listen"}
            aria-busy={status === "loading"}
            className={cn(
              "inline-flex h-24 w-24 items-center justify-center rounded-3xl bg-sky-400 text-white shadow-lg shadow-sky-900/40 transition hover:bg-sky-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60",
              status === "playing" && "motion-safe:animate-pulse"
            )}
          >
            {status === "loading" ? <Loader2 aria-hidden className="h-10 w-10 animate-spin" /> : <Volume2 aria-hidden className="h-10 w-10" />}
          </button>
          <button
            type="button"
            onClick={() => listen(true)}
            aria-label="Play slowly"
            className="inline-flex h-14 items-center justify-center rounded-2xl bg-white/15 px-4 text-sm font-bold text-white transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/60"
          >
            Slower
          </button>
        </div>
        <p className="text-sm font-semibold text-white/75" role="status">
          {failed ? "The audio didn't play. Tap to try again, or skip this one." : heard ? "Tap to hear it again" : "Tap to listen"}
        </p>
      </div>
      <OptionList
        stepId={item.id}
        options={item.options}
        answerId=""
        language={language}
        showRomanization={showRomanization}
        revealed={null}
        retry={0}
        onSelect={(optionId) => onDraft(optionId ? { type: "choice", optionId } : null)}
      />
    </div>
  );
}

/** The stage's conversation: played from the test's own clip URLs, text shown where the level shows it. */
export function TestStory({
  story,
  storyKey,
  language,
  showRomanization,
}: {
  story: PublicStageStory;
  storyKey: string;
  language: string;
  showRomanization: boolean;
}) {
  const lines: StoryLineView[] = useMemo(
    () =>
      story.lines.map((line) => ({
        index: line.index,
        speaker: line.speaker,
        text: line.text,
        romanization: line.romanization,
        translation: "",
        voice: story.speakers[line.speaker]?.voice ?? "",
      })),
    [story]
  );
  const urls = useMemo(() => new Map(story.lines.map((line) => [line.index, line.audioUrl])), [story]);
  const clipUrl = useCallback((line: StoryLineView) => urls.get(line.index) ?? null, [urls]);
  const speakers = story.speakers as [PublicStageStory["speakers"][number], PublicStageStory["speakers"][number]];
  const audio = useStoryAudio({ storyKey, language, lines, speakers, clipUrl });
  const playing = audio.activeIndex !== null && audio.sequence;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (playing ? audio.stop() : audio.playAll(0))}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white/15 px-4 font-bold text-white transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          {playing ? <Square aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4" />}
          {playing ? "Stop" : audio.heardAll ? "Play again" : "Play the conversation"}
        </button>
        <button
          type="button"
          onClick={() => audio.setSlow(!audio.slow)}
          aria-pressed={audio.slow}
          className={cn(
            "inline-flex h-11 items-center justify-center rounded-xl px-4 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
            audio.slow ? "bg-amber-300 text-amber-950" : "bg-white/15 text-white hover:bg-white/25"
          )}
        >
          Slow
        </button>
      </div>
      {audio.mode === "text" && <p className="text-sm text-amber-100">Some lines can&apos;t be played right now; read them instead.</p>}
      {audio.blocked && <p className="text-sm text-amber-100">Your browser paused the audio. Tap Play to start it.</p>}
      {/* Kept to part of the screen so the question stays in reach on a phone. */}
      <div className="max-h-[38dvh] overflow-y-auto overscroll-contain pr-1">
        <DialogueView
          language={language}
          lines={lines}
          speakers={speakers}
          activeIndex={audio.activeIndex}
          status={audio.status}
          showText={(index) => Boolean(lines[index]?.text)}
          showRomanization={showRomanization}
          translations="none"
          openTranslations={new Set()}
          onToggleTranslation={() => undefined}
          onPlayLine={audio.playLine}
        />
      </div>
    </div>
  );
}

function StoryQuestionItem({
  item,
  story,
  sittingId,
  language,
  showRomanization,
  onDraft,
}: {
  item: Extract<PublicTestItem, { format: "story" }>;
  story: PublicStageStory | null;
  sittingId: string;
  language: string;
  showRomanization: boolean;
  onDraft: (answer: TestAnswer | null) => void;
}) {
  // The conversation is open for the first question and one tap away after that.
  const [open, setOpen] = useState(item.number === 1);
  const question = item.question;
  const target = question.language === "target";
  const options = question.options.map((option) => ({
    id: option.id,
    text: option.text,
    romanization: null,
    isTarget: target,
  }));

  return (
    <div className="flex flex-1 flex-col gap-5">
      {story && (
        <section className="rounded-3xl border border-white/15 bg-white/[0.06] p-3 sm:p-4" aria-label="The conversation">
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 text-left">
            <span className="min-w-0">
              <span className="block text-xs font-bold uppercase tracking-widest text-amber-200">Listening · {story.title}</span>
              <span className="block text-sm text-white/80">{story.setting}</span>
            </span>
            <ChevronDown aria-hidden className={cn("h-5 w-5 shrink-0 transition", open && "rotate-180")} />
          </button>
          {open && (
            <div className="mt-3">
              <TestStory story={story} storyKey={`${sittingId}:story`} language={language} showRomanization={showRomanization} />
            </div>
          )}
        </section>
      )}
      <PromptHeader>
        Question {item.number} of {item.count}
      </PromptHeader>
      <p className="text-center text-xl font-bold leading-snug sm:text-2xl" lang={target ? language : "en"}>
        {question.prompt}
      </p>
      <OptionList
        stepId={item.id}
        options={options}
        answerId=""
        language={language}
        showRomanization={showRomanization}
        revealed={null}
        retry={0}
        onSelect={(optionId) => onDraft(optionId ? { type: "story", optionId } : null)}
      />
    </div>
  );
}

export interface TestItemViewProps {
  item: PublicTestItem;
  story: PublicStageStory | null;
  sittingId: string;
  language: string;
  showRomanization: boolean;
  onDraft: (answer: TestAnswer | null) => void;
}

export function TestItemView({ item, story, sittingId, language, showRomanization, onDraft }: TestItemViewProps) {
  const lessonDraft = useCallback((answer: LessonAnswer | null) => onDraft(answer), [onDraft]);
  const common = {
    language,
    showRomanization,
    revealed: null,
    retry: 0,
    onDraft: lessonDraft,
    onSubmit: lessonDraft,
  };
  switch (item.format) {
    case "type":
      return <TypeExercise step={typeStep(item)} {...common} />;
    case "build":
      return <BuildExercise step={buildStep(item)} {...common} />;
    case "recall":
    case "meaning":
      return <ChoiceExercise step={choiceStep(item)} {...common} />;
    case "listen":
      return <ListenItem item={item} language={language} showRomanization={showRomanization} onDraft={onDraft} />;
    case "story":
      return <StoryQuestionItem item={item} story={story} sittingId={sittingId} language={language} showRomanization={showRomanization} onDraft={onDraft} />;
    default:
      return null;
  }
}
