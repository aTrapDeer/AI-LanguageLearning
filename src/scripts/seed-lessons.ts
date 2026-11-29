import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { getUnitById, getUnitsForLevel, type CurriculumUnit } from "../lib/curriculum";
import { findSpeechClips, getLessonGeneration } from "../lib/database";
import { SUPPORTED_LANGUAGE_CODES, isSupportedLanguageCode } from "../lib/language-config";
import { MIN_PLAYABLE_CONTENT_VERSION, validateStoredContent } from "../lib/lesson/content";
import { lessonSpeechRequests, prepareLesson } from "../lib/lesson/prepare";
import { findAnyLessonForUnit } from "../lib/lesson/store";
import { isOpenAIConfigured } from "../lib/openai";
import { resolveClipRequest } from "../lib/speech/service";

/**
 * Pre-builds the shared lesson pool: for each chosen (language, unit) makes sure a lesson exists and
 * generates its pictures and audio, through the same preparation the app runs in the background.
 * Safe to re-run: existing lessons, pictures and clips are reused, only what is missing is generated.
 *
 *   npm run lessons:seed -- --languages=de,pt-BR --levels=1-2 [--units=l1-cafe] [--limit=6] [--dry-run] [--no-media]
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "../../.env.local") });

interface Options {
  languages: string[];
  levels: number[];
  units: string[] | null;
  limit: number;
  dryRun: boolean;
  media: boolean;
}

function parseLevels(value: string): number[] {
  const levels = new Set<number>();
  for (const part of value.split(",")) {
    const [from, to] = part.split("-").map((item) => Number.parseInt(item, 10));
    if (!Number.isFinite(from)) continue;
    for (let level = from; level <= (Number.isFinite(to) ? to : from); level += 1) {
      if (level >= 1 && level <= 10) levels.add(level);
    }
  }
  return Array.from(levels).sort((a, b) => a - b);
}

function parseArgs(argv: string[]): Options {
  const options: Options = { languages: [...SUPPORTED_LANGUAGE_CODES], levels: [1, 2], units: null, limit: Infinity, dryRun: false, media: true };
  for (const arg of argv) {
    const [name, value = ""] = arg.replace(/^--/, "").split("=");
    if (name === "languages") options.languages = value.split(",").map((item) => item.trim()).filter(Boolean);
    else if (name === "levels") options.levels = parseLevels(value);
    else if (name === "units") options.units = value.split(",").map((item) => item.trim()).filter(Boolean);
    else if (name === "limit") options.limit = Math.max(0, Number.parseInt(value, 10) || 0);
    else if (name === "dry-run") options.dryRun = true;
    else if (name === "no-media") options.media = false;
    else if (name === "help" || name === "h") {
      console.log("Usage: npm run lessons:seed -- [--languages=de,pt-BR] [--levels=1-2] [--units=id,...] [--limit=N] [--dry-run] [--no-media]");
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  const unknown = options.languages.filter((language) => !isSupportedLanguageCode(language));
  if (unknown.length > 0) throw new Error(`Unsupported language(s): ${unknown.join(", ")} (supported: ${SUPPORTED_LANGUAGE_CODES.join(", ")})`);
  return options;
}

function chosenUnits(options: Options): CurriculumUnit[] {
  if (options.units) {
    return options.units.map((id) => {
      const unit = getUnitById(id);
      if (!unit) throw new Error(`Unknown unit: ${id}`);
      return unit;
    });
  }
  return options.levels.flatMap((level) => getUnitsForLevel(level));
}

/** What already exists for a unit: a pooled lesson and how many of its clips are stored. */
async function describe(language: string, unit: CurriculumUnit) {
  const lesson = await findAnyLessonForUnit({ language, unitId: unit.id, minContentVersion: MIN_PLAYABLE_CONTENT_VERSION });
  const content = lesson ? validateStoredContent(lesson.content, language) : null;
  if (!content) {
    const generation = await getLessonGeneration(language, unit.id);
    return `no lesson yet${generation?.status === "pending" ? " (a generation is in progress)" : ""}`;
  }
  const keys = lessonSpeechRequests(content, language)
    .map((request) => resolveClipRequest(request)?.clipKey)
    .filter((key): key is string => Boolean(key));
  const clips = await findSpeechClips(keys);
  const ready = Array.from(new Set(keys)).filter((key) => clips.get(key)?.status === "ready").length;
  return `lesson ${lesson!.id.slice(0, 8)}, audio ${ready}/${new Set(keys).size} clips`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!process.env.TURSO_DATABASE_URL) {
    throw new Error("TURSO_DATABASE_URL is not set in .env.local");
  }
  if (!options.dryRun && !isOpenAIConfigured()) {
    console.log("OPENAI_API_KEY is not set: nothing can be generated. Showing what exists instead (--dry-run).");
    options.dryRun = true;
  }

  const work = options.languages.flatMap((language) => chosenUnits(options).map((unit) => ({ language, unit }))).slice(0, options.limit);
  console.log(`${options.dryRun ? "Dry run" : "Preparing"}: ${work.length} unit(s) in ${options.languages.join(", ")}${options.media ? "" : " (no pictures or audio)"}`);

  const totals = { ready: 0, generated: 0, failed: 0, clipsGenerated: 0, clipsFailed: 0, pictures: 0 };
  for (const [index, { language, unit }] of work.entries()) {
    const label = `[${index + 1}/${work.length}] ${language} ${unit.id}`;
    if (options.dryRun) {
      console.log(`${label}: ${await describe(language, unit)}`);
      continue;
    }

    const started = Date.now();
    const result = await prepareLesson({ userId: null, language, unitId: unit.id, deadline: Date.now() + 10 * 60 * 1000, media: options.media });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (result.status === "ready") {
      totals.ready += 1;
      if (result.source === "generated") totals.generated += 1;
      totals.clipsGenerated += result.clips?.generated ?? 0;
      totals.clipsFailed += result.clips?.failed ?? 0;
      totals.pictures += result.picturesStarted;
      const clips = result.clips
        ? `audio ${result.clips.existing} existing + ${result.clips.generated} new${result.clips.failed ? `, ${result.clips.failed} failed` : ""}${result.clips.skipped ? `, ${result.clips.skipped} skipped` : ""}`
        : "no audio";
      console.log(`${label}: ${result.source === "generated" ? "generated" : "already pooled"}, ${clips}, ${result.picturesStarted} new picture(s) (${seconds}s)`);
    } else {
      totals.failed += 1;
      console.log(`${label}: ${result.status}${"reason" in result ? ` (${result.reason})` : ""}${"error" in result ? `: ${result.error}` : ""} (${seconds}s)`);
    }
  }

  if (!options.dryRun) {
    console.log(
      `\nDone: ${totals.ready}/${work.length} unit(s) ready (${totals.generated} newly generated), ${totals.clipsGenerated} clip(s) and ${totals.pictures} picture(s) generated` +
        `${totals.clipsFailed ? `, ${totals.clipsFailed} clip(s) failed (retried on the next run after a back-off)` : ""}` +
        `${totals.failed ? `, ${totals.failed} unit(s) not ready` : ""}.`
    );
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
);
