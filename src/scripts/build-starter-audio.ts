import dotenv from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { getSpeechClipData } from "../lib/database";
import { ensureClip, resolveClipRequest } from "../lib/speech/service";
import { STARTER_LANGUAGES, STARTER_LESSONS, starterAudioUrl } from "../lib/starter-lesson";

/**
 * Records the landing page's starter words into public/audio/starter, so visitors without an account
 * (and phones without a voice for the language) hear them too. Run it again after changing the words:
 *
 *   npx tsx src/scripts/build-starter-audio.ts
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: path.join(root, ".env.local") });

async function main() {
  const jobs = STARTER_LANGUAGES.flatMap((language) => STARTER_LESSONS[language].words.map((word, index) => ({ language, word, index })));
  await mkdir(path.join(root, "public/audio/starter"), { recursive: true });
  let failed = 0;

  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { language, word, index } = job;
      const request = resolveClipRequest({ language, text: word.text, romanization: word.romanization });
      const result = request ? await ensureClip({ request, userId: null, waitMs: 30_000 }) : null;
      const clip = result?.status === "ready" && request ? await getSpeechClipData(request.clipKey) : null;
      if (!clip?.data) {
        failed += 1;
        console.error(`${language} ${index} "${word.text}": ${result?.status ?? "invalid"}`);
        continue;
      }
      await writeFile(path.join(root, "public", starterAudioUrl(language, index)), clip.data);
      console.log(`${language} ${index} "${word.text}": ${clip.data.byteLength} bytes`);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  if (failed > 0) process.exitCode = 1;
}

void main();
