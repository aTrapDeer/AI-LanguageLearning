# Laingfy - AI-Powered Language Learning

Laingfy is a language-learning web app (mobile-first) that uses OpenAI models to generate practice
content and hold conversations in the language you are learning.

Languages: German, Brazilian Portuguese, Chinese (Mandarin), Norwegian, Korean and Arabic
(defined once in `src/lib/language-config.ts`).

## What's in the app today

- **Onboarding** – pick languages and a starting level; levels use one 1–10 scale mapped to CEFR bands (A1–C2).
- **Lesson path** (`/learn/journey`) – 60 curriculum units, six per level. Each lesson teaches new words,
  then tests them with choice, listening, matching, fill-in, sentence-building and typed-recall exercises.
  Missed exercises come back at the end; finishing awards stars and XP and adds the words to your review deck.
- **Vocabulary pictures** – words that can be drawn (objects, food, animals, places, simple actions) get a
  small text-free illustration on their intro card, on "How do you say this?" questions and on the answer
  side of review cards. Each picture is generated once per English concept with the OpenAI Images API,
  stored as a ~512 px WebP in the database and shared by every learner and language ("der Apfel",
  "a maçã" and "苹果" all use one "apple" picture). Lessons never wait for them and work the same
  without them.
- **Native-speaker audio** – every word, example and sentence in lessons and review, and every tutor reply,
  is read by a generated voice in the language's standard accent (Brazilian Portuguese, Bokmål, Mandarin,
  Modern Standard Arabic, standard German, Seoul Korean). Each clip is generated once with the OpenAI
  Realtime API, checked (length and transcript), stored as a small MP3 (48 kbit/s, ~6 KB per second) and
  shared by every learner; slow playback slows the same clip. The device's own voice is only a fallback.
- **Lessons ready before you open them** – the next lesson (and its pictures and audio) is prepared in the
  background when you finish a lesson, start one, set up a language, or see "Continue" on the dashboard or
  path. Lessons never wait for pictures; a first-ever lesson for a unit shows what it will teach while it
  is written, and joins a preparation that is already running instead of starting another.
- **Word knowledge** – every answer is credited to the words in it, by dictionary form ("gatos" counts for
  "gato"), at the strength of the evidence: building or filling a sentence is weak, picking a meaning is
  medium, producing or picking the word itself on its own is strong. A word is **known** only after strong
  answers on two separate days; words only ever met inside sentences are **unverified** and get short
  "Quick check" questions in lessons and review instead of becoming flashcards straight away. The rules
  live in `src/lib/knowledge/rules.ts`.
- **Smart practice** (`/practice?lang=<code>`) – a 4–6 minute session built from your unverified and
  weakest words: quick checks plus sentences that use several of them together. It reuses stored sentences
  (from pooled lessons and earlier practice) whose other words you already know, and only asks the model
  for new ones when none fit; those are stored for every learner with the same gaps. Without a model it
  is quick checks only.
- **Listening stories** (`/learn/story?lang=<code>&unit=<unitId>`) – after passing a unit's lesson, a short
  dialogue between two named people on the unit's topic, built mostly from that lesson's words and voiced
  in two different voices (a woman and a man), followed by 4–5 multiple-choice comprehension questions.
  Transcript support fades with level: shown with tap-to-translate at levels 1–2, shown with English after
  the questions at 3–4, hidden but one tap away at 5–6, and hidden until the questions are done from 7.
  After each answer the line that answers it is shown with its English. One story per unit and language is
  written once (prepared in the background with the unit's lesson) and shared by everyone, with one stored
  clip per line; grading is done by the server, XP is paid once per story (a replay only pays for beating
  your best), and the words of correctly answered lines count as weak "seen in context" evidence. The first
  unit has hand-written stories in every language, so it works without a model.
- **Level test** (`/level-test?lang=<code>`) – "Test out of Level N" from the dashboard, the level dialog and the
  path header. A sitting runs level by level from the learner's level: each level is a stage of about 16 questions
  from all six of its units (typed words, sentence building, "how do you say" and "what does it mean" with six
  options, listening, and every question of one of the level's stories; Chinese, Korean and Arabic build sentences
  instead of typing). 85% passes a stage, moves the learner up at once and offers the next level; the learner lands
  one level above the last stage passed in a row and never moves down. No right/wrong until the end, no going back,
  "I don't know" counts as wrong; the answer key stays on the server, and passing by guessing is impossible for
  typed languages and about 10⁻¹⁷ for the others. One sitting per language per rolling week, claimed atomically when
  it starts; a stage times out after 30 minutes. The results show each stage by skill and unit, what was missed and
  the next test date. Material comes from the pooled lessons and stories (anything missing is written once, text
  only, and shared); preparing never uses the weekly attempt. Units of a level passed this way show as "tested out"
  on the path. Moving down in the level dialog stays free; moving up is only by finishing units or by the test.
- **Review** (`/flashcards`) – spaced repetition over your own words (Again / Hard / Good / Easy), with
  quick checks mixed in, plus a "My words" view showing each word as known, learning or unverified.
- **Chat tutor** (`/learn/<language>`) – remembers the conversation, adapts to your level and current unit,
  corrects mistakes gently, suggests replies, and lets you save words to the deck. Audio is generated on demand.
- **Missions** (`/mission?lang=<code>`) – short, graded role-plays with a goal: the briefing (in English) says
  who you're talking to, where, and the 3–5 things you must get done in the language (e.g. greet → ask for a
  one-way ticket to Munich → ask the price → pay and say goodbye). Two per level, each unlocked by passing a
  unit (`src/lib/mission/catalogue.ts`). You speak (mic → transcription) or type; the character answers in
  the language at the mission's level, the goal checklist ticks off as you go, a hint shows a line you could
  say (the goal then counts a little less), and the mission ends when every goal is met or the turns run out.
  The grade (`src/lib/mission/grading.ts`): 60 % goals (hinted 0.6, missed 0), 30 % language (corrections and
  lines that weren't understood cost), 10 % pace; passing means reaching the end, stars come with a pass.
  The tutor's scenario picker and the dashboard link to them.
- **Voice conversation** (`/learn/conversation`) – live speech practice over the OpenAI Realtime API, with
  instructions built from your level and weak words.
- **Travel mode** (`/travel`) – live speech translation and reply suggestions for real-world situations.
- **Dashboard** – streak, daily XP goal, level progress, reviews due, words you know and the next lesson.

Without an `OPENAI_API_KEY` the first lesson of each language still works from built-in starter content;
other AI features show an "unavailable" state.

## Tech stack

- Next.js 15 (App Router) with React 18 and TypeScript
- Tailwind CSS 3, shadcn-style components (`src/components/ui`), framer-motion
- NextAuth v4 (credentials, optional Google OAuth) with JWT sessions
- Turso / libSQL via `@libsql/client` (hand-written queries, schema auto-migrated)
- OpenAI (Chat Completions with `gpt-6-luna`, the Realtime API for voice and read-aloud audio, `gpt-transcribe`, Images API)
- sharp for normalising generated pictures to WebP
- Vitest for unit and database tests

## Getting started

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and fill in:
   - `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` – or, for local development, a SQLite file:
     `TURSO_DATABASE_URL="file:/absolute/path/to/dev.db"` (no token needed)
   - `AUTH_SECRET` and `NEXTAUTH_SECRET` (same value), `NEXTAUTH_URL`
   - `OPENAI_API_KEY` for any AI feature
3. Start the dev server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

The database schema is created automatically on first use; see [TURSO-SETUP.md](./TURSO-SETUP.md).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js dev server |
| `npm run build` / `npm start` | Production build / serve it |
| `npm run lint` | ESLint (Next.js config) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Run the Vitest suite once (`npm run test:watch` to watch) |
| `npm run db:init` | Create/migrate the database schema and print table counts |
| `npm run lessons:seed -- [--languages=de,pt-BR] [--levels=1-2] [--units=id,…] [--limit=N] [--dry-run] [--no-media]` | Pre-build the shared lesson pool (lessons, pictures, audio) from `.env.local`; safe to re-run, only what is missing is generated |

## Notes

- Every API route except NextAuth, `/api/register` and `/api/images/:id` requires a signed-in session
  (`src/lib/api-auth.ts`); the user id always comes from the session. `/api/images/:id` serves only the
  shared vocabulary pictures (random UUIDs, cached as immutable) and no user data.
- AI routes are protected by a per-user daily quota stored in the database. Defaults can be changed
  with `AI_DAILY_LIMIT_TEXT`, `AI_DAILY_LIMIT_SPEECH`, `AI_DAILY_LIMIT_TRANSCRIPTION`,
  `AI_DAILY_LIMIT_REALTIME` and `AI_DAILY_LIMIT_IMAGE` (a value of 0 or less removes the cap).
- Model names can be overridden with `OPENAI_TEXT_MODEL`, `OPENAI_TTS_MODEL`,
  `OPENAI_TRANSCRIPTION_MODEL`, `OPENAI_IMAGE_MODEL` and the `OPENAI_REALTIME_*` variables (defaults in
  `.env.example`). A value OpenAI lists as deprecated or shut down is swapped for its successor with a
  warning in the server log, so an old deployment setting can't keep the app on a retired model.
- Read-aloud clips (`GET /api/speech?l=&t=&r=&v=`) are generated through a short Realtime API session
  (`gpt-realtime-2.1-mini`, because every model on OpenAI's speech endpoint is being retired), keyed by
  language, normalised text, reading aid (Pinyin etc.) and voice, and stored in `speech_clips`. Stored
  clips are served with immutable caching and byte ranges; a missing clip is generated only for text the
  app showed that learner (a pooled lesson, their own words, their tutor replies) and counts against the
  `speech` quota. A failed clip is retried after a back-off (5 minutes, doubling, at most 12 hours).
  Configuration: `OPENAI_TTS_MODEL`, `OPENAI_TTS_VOICE`, `LESSON_AUDIO_PREPARE`, `LESSON_AUDIO_CONCURRENCY`,
  `SPEECH_TRANSCRIPT_CHECK` (see `.env.example`).
- Smart practice: `POST /api/practice/session { language }` starts or resumes a session,
  `PATCH /api/practice/sessions/:id` saves progress and `POST /api/practice/sessions/:id/complete` re-grades
  the answers, pays XP once (`practice` activity) and credits the words. New sentences cost one `text`
  quota unit per start; `practice_generations` makes sure each word is written for only once at a time
  across learners, and `practice_sentences` holds the shared pool (lesson sentences join it when a lesson
  is pooled, or lazily for lessons pooled before it existed). No extra configuration.
- Missions: `GET /api/missions?language=` (list, or `&id=` for one mission and its running attempt),
  `POST /api/missions/attempts { language, missionId, restart? }`, then `POST /api/missions/attempts/:id/turn
  { message }`, `/hint` and `/end`. One `text` call per learner turn (the character's opening line is
  generated once per language and mission and pooled in `mission_openings`); the server decides which goals
  a line met (only open, known goals whose prerequisites are met, and nothing for a line that wasn't
  understandable target language), so the model's claims are never taken as-is. A failed call saves nothing
  and costs no turn; state changes are compare-and-set so two tabs can't spend the same turn. XP (`scenario`
  activity) is paid once per attempt, at most the improvement over the best already paid for that mission.
  Conversations are stored as `chat_sessions` with mode `mission`, so the character's lines get read-aloud
  clips like tutor replies. `MISSION_DAILY_ATTEMPTS` (default 10 per UTC day) caps starts per learner.
- Level test: `GET /api/level-test?language=` (status: available with content readiness, in progress, weekly wait or
  top level), `POST /api/level-test/prepare { language }` (writes what the learner's level is missing; call again
  while it says `preparing`), `POST /api/level-test/sittings { language }` (start; returns the running sitting if
  there is one), `GET /api/level-test/sittings/:id`, `POST …/:id/answer { itemId, answer }` (`answer: null` is "I
  don't know"), `POST …/:id/continue`, `POST …/:id/finish`, and `GET …/:id/audio?item=|line=` (stored clips by
  reference, so listening items never name their text). Tables `level_test_sittings`, `level_test_locks` and
  `level_test_placements` are created by `src/lib/level-test/store.ts`. XP (`placement` activity) is paid once per
  sitting: 10 plus 10 per stage passed, at most 40. Correct stand-alone answers credit their words (typed and "how
  do you say" as recall, meanings and listening as recognition, built sentences and story answers as context); a
  miss only counts against words the learner already has. `LEVEL_TEST_PASS_MARK` (default 0.85; 50–100% accepted)
  and `LEVEL_TEST_COOLDOWN_DAYS` (default 7; 0 lets a new sitting start as soon as one ends) change the rules.
  `PATCH /api/user/progress` only moves a learner down (`403 level_test_required` for up).
- Lesson preparation (`POST /api/lessons/prepare`, and after starting, completing or setting up a
  language) runs after the response within the route's 60-second limit; `lesson_generations` makes sure
  only one generation per unit runs at a time (a crashed one is taken over after 90 seconds).
- Vocabulary pictures: `LESSON_IMAGES=off` turns them off completely (nothing generated or shown). By
  default a lesson starts up to `LESSON_IMAGES_PER_LESSON` (4) pictures and does not wait for them
  (`LESSON_IMAGES_WAIT_MS`, default 0); they appear as they finish and later lessons fill in what is
  missing. Requests use `OPENAI_IMAGE_MODEL` (`gpt-image-2.6-flare`), `OPENAI_IMAGE_QUALITY`
  (`low`) and `OPENAI_IMAGE_SIZE` (`1024x1024`); `OPENAI_IMAGE_COMPLEXITY` defaults to `low` for 2.6 models (`off` disables it). A failed
  picture is retried later with back-off (10 minutes, doubling, at most daily).

## License

Copyright © 2024 Laingfy. All rights reserved.
