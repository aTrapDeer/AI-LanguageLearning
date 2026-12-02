import { generateJson, type JsonChatClient } from "@/lib/openai";
import type { LocalizedMission } from "./catalogue";
import type { MissionState } from "./engine";
import {
  boundHistory,
  buildOpeningSystemPrompt,
  buildTurnSystemPrompt,
  OPENING_USER_MESSAGE,
  type MissionHistoryEntry,
  type PromptLanguage,
} from "./prompt";
import {
  MissionOpeningOutputSchema,
  MissionTurnOutputSchema,
  normalizeOpeningOutput,
  normalizeTurnOutput,
  type MissionOpeningOutput,
  type MissionTurnOutput,
} from "./schema";

/** One model call per learner turn; the opening is generated once per language and mission and pooled. */

export async function generateMissionOpening(options: {
  mission: LocalizedMission;
  language: PromptLanguage;
  client?: JsonChatClient;
}): Promise<MissionOpeningOutput> {
  const output = await generateJson({
    schema: MissionOpeningOutputSchema,
    schemaName: "mission_opening",
    system: buildOpeningSystemPrompt(options.mission, options.language),
    user: OPENING_USER_MESSAGE,
    temperature: 0.6,
    maxTokens: 700,
    client: options.client,
  });
  return normalizeOpeningOutput(output, { needsRomanization: options.language.needsRomanization });
}

/** `history` ends with the learner's new message. */
export async function generateMissionTurn(options: {
  mission: LocalizedMission;
  language: PromptLanguage;
  state: MissionState;
  history: MissionHistoryEntry[];
  client?: JsonChatClient;
}): Promise<MissionTurnOutput> {
  const output = await generateJson({
    schema: MissionTurnOutputSchema,
    schemaName: "mission_turn",
    system: buildTurnSystemPrompt(options.mission, options.language, options.state),
    user: boundHistory(options.history).map((entry) => ({ role: entry.role, content: entry.content })),
    temperature: 0.5,
    maxTokens: 500,
    client: options.client,
  });
  return normalizeTurnOutput(output, { needsRomanization: options.language.needsRomanization });
}
