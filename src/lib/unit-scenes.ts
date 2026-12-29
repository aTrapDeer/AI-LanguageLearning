import type { CurriculumUnit } from "./curriculum";

/** The drawings in public/scenes. */
export type SceneName =
  | "cafe" | "room" | "talk" | "family" | "market" | "travel" | "town" | "outdoors" | "work" | "books" | "calendar" | "active" | "ideas";

/** The drawing that stands for each unit on the home page. Units without an entry use `ideas`. */
const UNIT_SCENES: Record<SceneName, readonly string[]> = {
  cafe: ["l1-cafe", "l3-restaurant", "l5-food-culture"],
  room: ["l2-home", "l2-chores", "l5-renting"],
  talk: [
    "l1-greetings", "l1-introductions", "l1-yes-no", "l1-feelings", "l1-languages", "l1-help", "l2-calls-messages", "l4-invitations", "l4-whats-new",
    "l5-opinions", "l5-problems", "l6-hypotheticals", "l7-debate", "l7-idioms", "l8-persuasion", "l8-register", "l8-difficult-talks", "l8-nuance",
    "l9-humor", "l9-negotiation", "l10-regional", "l10-rhetoric",
  ],
  family: [
    "l1-people-jobs", "l2-family", "l4-describing-people", "l4-past-stories", "l6-relationships", "l6-volunteering", "l6-then-now", "l7-regrets",
    "l7-migration",
  ],
  market: ["l2-food", "l2-numbers-prices", "l2-supermarket", "l3-shopping", "l3-cooking", "l3-comparing", "l5-budget", "l7-advertising"],
  travel: ["l1-my-things", "l3-past-weekend", "l4-travel-plans", "l4-hotel", "l4-lost-found", "l5-experiences", "l5-travel-trouble"],
  town: [
    "l1-here-there", "l2-neighbourhood", "l3-directions", "l3-transport", "l3-bank-post", "l4-rules", "l4-city-country", "l7-society", "l7-justice",
    "l8-politics", "l8-cities",
  ],
  outdoors: ["l3-seasons", "l3-outdoors", "l5-environment", "l8-climate"],
  work: [
    "l4-part-time-job", "l4-broken-phone", "l5-work", "l5-interview", "l6-technology", "l6-formal-letter", "l7-workplace", "l7-leadership",
    "l8-economy", "l8-future-work",
  ],
  books: [
    "l1-colors-things", "l5-media", "l5-learning", "l6-news", "l6-storytelling", "l7-education", "l8-arts", "l8-journalism", "l9-academic", "l9-history",
    "l9-media-literacy", "l10-literature", "l10-culture-deep",
  ],
  calendar: ["l1-numbers", "l2-daily-routine", "l2-weekdays", "l2-birthdays", "l3-appointments", "l6-culture"],
  active: ["l2-abilities", "l3-hobbies", "l4-health", "l6-balance", "l8-health-wellbeing"],
  ideas: ["l6-mysteries", "l6-future", "l7-science", "l7-psychology", "l9-ethics", "l10-philosophy", "l10-specialist"],
};

const SCENE_BY_UNIT = new Map(Object.entries(UNIT_SCENES).flatMap(([scene, units]) => units.map((unit) => [unit, scene as SceneName] as const)));

export function sceneForUnit(unit: Pick<CurriculumUnit, "id">): SceneName {
  return SCENE_BY_UNIT.get(unit.id) ?? "ideas";
}

export function sceneUrl(scene: SceneName): string {
  return `/scenes/${scene}.svg`;
}
