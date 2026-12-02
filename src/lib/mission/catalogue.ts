/**
 * Missions: short, goal-directed role-plays with a fixed list of objectives, graded at the end.
 * Definitions are language-agnostic; place names, prices and character names are filled in per
 * language by {@link localizeMission}. Pure and client-safe.
 *
 * Mission and objective ids are stored with attempts and pooled openings: never rename or reuse one.
 * Add missions by appending.
 */

import { getUnitById } from "@/lib/curriculum";
import { getLanguageConfig, type SupportedLanguageCode } from "@/lib/language-config";

export interface MissionObjective {
  /** Stable, short, kebab-case; the model reports these ids. */
  id: string;
  /** Learner-facing English, may contain {tokens}. */
  label: string;
  /** Objectives that must be met before this one can count (the order the mission insists on). */
  requires?: string[];
}

export interface MissionDefinition {
  id: string;
  level: number;
  /** Passing this curriculum unit unlocks the mission. */
  unlockUnitId: string;
  title: string;
  emoji: string;
  character: {
    /** Index into the per-language name list (even = female, odd = male). */
    nameIndex: number;
    /** English, e.g. "a ticket clerk at the central station". */
    role: string;
  };
  /** English: where the scene takes place. */
  setting: string;
  /** English: what the learner has to achieve, shown on the briefing. */
  goal: string;
  /** English facts for the learner (destination, items, times…). */
  details: string[];
  /** Facts only the character knows (prices, times, policies, how to push back). Prompt only. */
  characterNotes: string;
  /** How the character opens the scene. Prompt only. */
  opening: string;
  objectives: MissionObjective[];
  /** Turns allowed beyond one per objective. Default {@link DEFAULT_EXTRA_TURNS}. */
  extraTurns?: number;
}

export const DEFAULT_EXTRA_TURNS = 3;

/** Per-language names, home city and the "other" city used in place of {home} / {city}. */
interface LanguageScene {
  names: readonly string[];
  home: string;
  city: string;
  currency: { singular: string; plural: string };
  /** How many local currency units one "price unit" (roughly a euro) is worth. */
  rate: number;
}

const SCENES: Readonly<Record<SupportedLanguageCode, LanguageScene>> = {
  de: {
    names: ["Lena", "Jonas", "Sophie", "Lukas", "Anna", "Felix", "Marie", "Paul", "Laura", "Tobias"],
    home: "Berlin",
    city: "Munich",
    currency: { singular: "euro", plural: "euros" },
    rate: 1,
  },
  "pt-BR": {
    names: ["Ana", "João", "Beatriz", "Pedro", "Camila", "Lucas", "Juliana", "Rafael", "Mariana", "Thiago"],
    home: "São Paulo",
    city: "Rio de Janeiro",
    currency: { singular: "real", plural: "reais" },
    rate: 5,
  },
  zh: {
    names: ["Li Na", "Wang Wei", "Zhang Min", "Chen Jie", "Liu Fang", "Zhao Lei", "Yang Xue", "Huang Tao", "Zhou Lin", "Wu Hao"],
    home: "Beijing",
    city: "Shanghai",
    currency: { singular: "yuan", plural: "yuan" },
    rate: 7,
  },
  no: {
    names: ["Ingrid", "Lars", "Sofie", "Henrik", "Nora", "Magnus", "Emma", "Ole", "Ida", "Erik"],
    home: "Oslo",
    city: "Bergen",
    currency: { singular: "krone", plural: "kroner" },
    rate: 11,
  },
  ko: {
    names: ["Ji-woo", "Min-jun", "Seo-yeon", "Do-hyun", "Ha-eun", "Ji-ho", "Soo-ah", "Hyun-woo", "Yu-na", "Jae-won"],
    home: "Seoul",
    city: "Busan",
    currency: { singular: "won", plural: "won" },
    rate: 1400,
  },
  ar: {
    names: ["Layla", "Omar", "Fatima", "Youssef", "Mariam", "Khalid", "Noura", "Ahmed", "Huda", "Tariq"],
    home: "Riyadh",
    city: "Jeddah",
    currency: { singular: "riyal", plural: "riyals" },
    rate: 4,
  },
};

export const MISSIONS: readonly MissionDefinition[] = [
  {
    id: "m1-hello-neighbour",
    level: 1,
    unlockUnitId: "l1-greetings",
    title: "Say hello to your neighbour",
    emoji: "👋",
    character: { nameIndex: 0, role: "your friendly new neighbour" },
    setting: "The stairwell of your apartment building in {home}, on a sunny morning.",
    goal: "Greet your new neighbour, ask how they are, answer their question and say goodbye.",
    details: ["It's morning, so “good morning” fits.", "Your neighbour moved in next door yesterday."],
    characterNotes: "You moved in yesterday and are carrying a box. You feel great today. After saying how you are, ask the learner how they are.",
    opening: "Smile, say good morning and introduce yourself with just your first name.",
    objectives: [
      { id: "greet", label: "Say hello or good morning" },
      { id: "ask-how", label: "Ask how they are" },
      { id: "answer-how", label: "Say how you are when they ask" },
      { id: "goodbye", label: "Say goodbye", requires: ["greet", "ask-how", "answer-how"] },
    ],
  },
  {
    id: "m1-cafe-order",
    level: 1,
    unlockUnitId: "l1-cafe",
    title: "Order at the café",
    emoji: "☕",
    character: { nameIndex: 2, role: "the barista at a small café" },
    setting: "A cosy café in {home}.",
    goal: "Order a coffee and something to eat, then pay and say thank you.",
    details: ["You'd like a coffee.", "You'd also like something small to eat."],
    characterNotes: "A coffee costs {price:3} and a croissant or a piece of cake {price:2} each. After the first item ask if they want anything else. Only say the total when the learner asks or is ready to pay.",
    opening: "Greet the customer and ask what they would like.",
    objectives: [
      { id: "greet", label: "Say hello" },
      { id: "order-drink", label: "Ask for a coffee" },
      { id: "order-food", label: "Ask for something to eat" },
      { id: "pay-thanks", label: "Pay and say thank you", requires: ["order-drink"] },
    ],
  },
  {
    id: "m2-family-photos",
    level: 2,
    unlockUnitId: "l2-family",
    title: "Talk about your family",
    emoji: "👨‍👩‍👧",
    character: { nameIndex: 3, role: "a classmate from your language course" },
    setting: "A coffee break at your language school; your classmate is showing photos on their phone.",
    goal: "Tell your classmate about your family and ask about theirs.",
    details: ["Talk about your real family or invent one, e.g. one brother and one sister."],
    characterNotes: "You have two sisters, Mia (12) and Clara (20), and a dog called Max. You are showing a photo of them.",
    opening: "Show the learner a photo of your family and ask if they have brothers or sisters.",
    objectives: [
      { id: "siblings", label: "Say whether you have brothers or sisters" },
      { id: "family-member", label: "Say something about one family member (a name or an age)" },
      { id: "ask-back", label: "Ask a question about their family" },
      { id: "react", label: "Say something nice about their photo" },
    ],
  },
  {
    id: "m2-market",
    level: 2,
    unlockUnitId: "l2-numbers-prices",
    title: "Buy fruit at the market",
    emoji: "🍎",
    character: { nameIndex: 1, role: "a fruit seller at a market stall" },
    setting: "A busy Saturday market in {home}.",
    goal: "Buy a kilo of apples and two bananas, ask what it costs, and pay.",
    details: ["You need one kilo of apples and two bananas.", "You have a {price:10} note."],
    characterNotes: "Apples cost {price:3} a kilo, bananas {price:1} each, so the total is {price:5}. Give change from {price:10}.",
    opening: "Call out a friendly greeting to the customer and ask what they'd like.",
    objectives: [
      { id: "greet", label: "Say hello" },
      { id: "ask-apples", label: "Ask for a kilo of apples" },
      { id: "ask-bananas", label: "Ask for two bananas" },
      { id: "ask-price", label: "Ask how much it costs" },
      { id: "pay-bye", label: "Pay and say goodbye", requires: ["ask-price"] },
    ],
  },
  {
    id: "m3-restaurant",
    level: 3,
    unlockUnitId: "l3-restaurant",
    title: "Dinner for two",
    emoji: "🍽️",
    character: { nameIndex: 5, role: "a waiter at a small local restaurant" },
    setting: "A small restaurant in {home} on a Friday evening.",
    goal: "Get a table for two, order a main course and a drink, and ask for the bill.",
    details: ["There are two of you.", "Choose any main course and drink you like."],
    characterNotes: "Today's special is grilled fish with potatoes for {price:18}. There is a free table by the window. Ask what they'd like to drink if they forget.",
    opening: "Welcome the guests at the door and ask if you can help.",
    objectives: [
      { id: "ask-table", label: "Ask for a table for two" },
      { id: "order-food", label: "Order a main course" },
      { id: "order-drink", label: "Order something to drink" },
      { id: "ask-bill", label: "Ask for the bill", requires: ["order-food"] },
    ],
  },
  {
    id: "m3-train-ticket",
    level: 3,
    unlockUnitId: "l3-transport",
    title: "Buy a train ticket",
    emoji: "🚆",
    character: { nameIndex: 0, role: "a ticket clerk at {home} central station" },
    setting: "The ticket counter at {home} central station.",
    goal: "Buy a one-way ticket to {city} for the next train today.",
    details: ["Destination: {city}, one way (not a return).", "You want the next train today."],
    characterNotes: "The next train to {city} leaves at 14:10 from platform 6. One way costs {price:39}, a return {price:70}. If the learner doesn't say, ask whether they want one way or a return.",
    opening: "Greet the customer at the counter and ask how you can help.",
    objectives: [
      { id: "greet", label: "Say hello" },
      { id: "ask-ticket", label: "Ask for a one-way ticket to {city}" },
      { id: "ask-time", label: "Ask when the train leaves" },
      { id: "ask-price", label: "Ask how much it costs" },
      { id: "pay-bye", label: "Pay and say goodbye", requires: ["ask-price"] },
    ],
  },
  {
    id: "m4-hotel-problem",
    level: 4,
    unlockUnitId: "l4-hotel",
    title: "Fix a problem at your hotel",
    emoji: "🏨",
    character: { nameIndex: 6, role: "the receptionist at a small hotel" },
    setting: "The reception desk of a small hotel in {city}. You checked in an hour ago and have come back down.",
    goal: "Get the shower in your room fixed, and find out when breakfast is.",
    details: ["You're in room 214.", "The shower has no hot water.", "You'd accept a repair today or a different room."],
    characterNotes: "The plumber can only come tomorrow morning, but room 305 is free. Breakfast is from 7 to 10 in the garden room.",
    opening: "Greet the guest at reception and ask how you can help.",
    objectives: [
      { id: "report-problem", label: "Explain that the shower in room 214 has no hot water" },
      { id: "ask-fix", label: "Ask if it can be fixed today or if you can change rooms" },
      { id: "ask-breakfast", label: "Ask what time breakfast is" },
      { id: "thank", label: "Thank them and say goodbye", requires: ["report-problem"] },
    ],
  },
  {
    id: "m4-pharmacy",
    level: 4,
    unlockUnitId: "l4-health",
    title: "At the pharmacy",
    emoji: "🩺",
    character: { nameIndex: 7, role: "a pharmacist" },
    setting: "A pharmacy in {home} on a weekday morning.",
    goal: "Explain your symptoms, get something for them, and find out how to take it.",
    details: ["You have a headache and a sore throat.", "It started two days ago.", "You have no allergies."],
    characterNotes: "Ask about allergies before recommending anything. Recommend throat lozenges and a mild painkiller: one tablet every six hours, at most three a day, with food.",
    opening: "Greet the customer and ask what you can do for them.",
    objectives: [
      { id: "symptoms", label: "Say you have a headache and a sore throat" },
      { id: "duration", label: "Say how long you've had it" },
      { id: "ask-medicine", label: "Ask for something that helps" },
      { id: "ask-dose", label: "Ask how often to take it", requires: ["ask-medicine"] },
    ],
  },
  {
    id: "m5-film-night",
    level: 5,
    unlockUnitId: "l5-media",
    title: "Pick a film for Saturday",
    emoji: "🎬",
    character: { nameIndex: 9, role: "a friend you're planning a film night with" },
    setting: "A video call with a friend, planning Saturday's film night.",
    goal: "Turn down your friend's horror film, recommend another film, explain why, and agree on a time.",
    details: ["Pick any film you like, real or invented.", "You're free on Saturday from 7 pm."],
    characterNotes: "You first want to watch a horror film. You love comedies too. You're free on Saturday after 6 pm. Ask why when the learner recommends something.",
    opening: "Say hi and enthusiastically suggest watching a horror film on Saturday.",
    objectives: [
      { id: "decline", label: "Politely turn down the horror film" },
      { id: "recommend", label: "Recommend a different film" },
      { id: "reason", label: "Explain why it's good" },
      { id: "agree-time", label: "Agree on a time to meet" },
    ],
  },
  {
    id: "m5-refund",
    level: 5,
    unlockUnitId: "l5-problems",
    title: "Return faulty headphones",
    emoji: "🛠️",
    character: { nameIndex: 4, role: "a customer-service assistant at an electronics shop" },
    setting: "The customer-service desk of an electronics shop in {home}.",
    goal: "Explain what's wrong with the headphones you bought and get a refund instead of a repair.",
    details: [
      "You bought wireless headphones here last week for {price:80}.",
      "The left side stopped working after three days.",
      "You have the receipt.",
      "You want your money back, not a repair.",
    ],
    characterNotes: "Policy: you first offer a repair (it takes two weeks). Refunds are possible within 14 days with a receipt. Agree to a refund once the learner asks for it and mentions the receipt.",
    opening: "Greet the customer and ask what the problem is.",
    objectives: [
      { id: "explain-problem", label: "Explain what's wrong with the headphones" },
      { id: "when-bought", label: "Say when you bought them" },
      { id: "receipt", label: "Say you have the receipt" },
      { id: "ask-refund", label: "Ask for a refund instead of a repair" },
      { id: "confirm", label: "Accept the solution and thank them", requires: ["ask-refund"] },
    ],
  },
  {
    id: "m6-advice",
    level: 6,
    unlockUnitId: "l6-relationships",
    title: "Help a friend decide",
    emoji: "❤️",
    character: { nameIndex: 8, role: "a close friend who seems worried" },
    setting: "A park bench in {home} on a quiet afternoon.",
    goal: "Find out what's bothering your friend and help them make a decision.",
    details: ["Your friend has been quiet all day.", "Be a good listener before giving advice."],
    characterNotes: "You've been offered a great job in {city}, but your partner wants to stay in {home}. You can't decide. Reveal it gradually: only say what's wrong when asked, and share details when the learner asks follow-up questions.",
    opening: "Sigh and say you have a lot on your mind today.",
    objectives: [
      { id: "ask-wrong", label: "Ask what's wrong" },
      { id: "follow-up", label: "Ask a follow-up question about the situation" },
      { id: "advise", label: "Give advice (“you should…”)" },
      { id: "hypothetical", label: "Say what you would do in their place (“if I were you…”)" },
    ],
  },
  {
    id: "m6-lost-luggage",
    level: 6,
    unlockUnitId: "l6-storytelling",
    title: "Report lost luggage",
    emoji: "🧳",
    character: { nameIndex: 3, role: "an agent at the airport's lost-baggage desk" },
    setting: "The lost-baggage desk at {city} airport, late at night.",
    goal: "Explain what happened to your suitcase, describe it, and find out when you'll get it back.",
    details: [
      "You flew in from London two hours ago.",
      "Your bag never came out on the belt.",
      "It's a large dark-blue suitcase with a red ribbon on the handle.",
      "You're staying at the Hotel Central until Sunday.",
    ],
    characterNotes: "The bag is probably still in London. It can arrive tomorrow afternoon and be delivered to the hotel. Ask for a description and an address if the learner doesn't give them.",
    opening: "Greet the tired traveller and ask how you can help.",
    objectives: [
      { id: "explain", label: "Explain what happened (your flight, waiting at the belt)" },
      { id: "describe", label: "Describe your suitcase" },
      { id: "give-address", label: "Say where you're staying" },
      { id: "ask-when", label: "Ask when it will arrive" },
    ],
  },
  {
    id: "m7-residents-meeting",
    level: 7,
    unlockUnitId: "l7-debate",
    title: "Speak up at a residents' meeting",
    emoji: "⚖️",
    character: { nameIndex: 2, role: "the neighbour chairing the residents' meeting" },
    setting: "A residents' meeting in your building's courtyard garden.",
    goal: "Argue against turning the garden into a car park, then work towards a compromise.",
    details: ["The proposal: replace the garden with ten parking spaces.", "You use the garden every day and think the street has enough parking."],
    characterNotes: "You support the car park because older residents struggle to find parking. Push back with that argument once. You can be won over by a compromise (a few spaces, keep most of the garden).",
    opening: "Present the car-park proposal briefly and ask the learner for their view.",
    objectives: [
      { id: "position", label: "State your position clearly" },
      { id: "reason", label: "Give a reason for it" },
      { id: "concede", label: "Acknowledge a point from the other side" },
      { id: "compromise", label: "Propose a compromise" },
    ],
  },
  {
    id: "m7-project-delay",
    level: 7,
    unlockUnitId: "l7-workplace",
    title: "Explain a project delay",
    emoji: "📧",
    character: { nameIndex: 1, role: "your manager" },
    setting: "A short video meeting with your manager on Monday morning.",
    goal: "Tell your manager a project is late, explain why, and agree on a new deadline.",
    details: [
      "The website launch planned for Friday will be a week late.",
      "A supplier delivered the photos late.",
      "You can deliver by next Friday if a colleague helps with testing.",
    ],
    characterNotes: "You are polite but a client is waiting. Ask probing questions. Accept a new deadline only after the learner proposes a concrete plan.",
    opening: "Greet the learner formally and ask how the website launch is going.",
    objectives: [
      { id: "report", label: "Tell them politely that the launch will be late" },
      { id: "cause", label: "Explain the reason" },
      { id: "propose", label: "Propose a plan to fix it" },
      { id: "deadline", label: "Agree on a new deadline", requires: ["propose"] },
    ],
  },
  {
    id: "m8-raise",
    level: 8,
    unlockUnitId: "l8-persuasion",
    title: "Ask for a raise",
    emoji: "📈",
    character: { nameIndex: 5, role: "your head of department" },
    setting: "Your head of department's office, at a meeting you requested.",
    goal: "Persuade your boss you deserve a raise and leave with a concrete commitment.",
    details: [
      "You've led two successful projects this year.",
      "You took over a colleague's clients when they left.",
      "You'd like a 10% raise.",
    ],
    characterNotes: "Budgets are tight. Object once: the budget is frozen until the summer. If convinced, you can commit to a salary review in three months or a smaller raise now.",
    opening: "Welcome the learner into your office and ask what they wanted to discuss.",
    objectives: [
      { id: "purpose", label: "State the purpose of the meeting" },
      { id: "achievements", label: "Back it up with your achievements" },
      { id: "counter", label: "Respond to their objection" },
      { id: "commitment", label: "Get a concrete commitment (a date or a figure)", requires: ["counter"] },
    ],
  },
  {
    id: "m8-complaint",
    level: 8,
    unlockUnitId: "l8-register",
    title: "Make a formal complaint",
    emoji: "🎭",
    character: { nameIndex: 4, role: "a customer-relations manager at an airline" },
    setting: "A phone call to the airline's customer-relations line.",
    goal: "Complain formally about a cancelled flight and obtain fair compensation.",
    details: [
      "Your flight to {city} was cancelled with two hours' notice.",
      "You missed a business meeting and paid {price:150} for a hotel.",
      "You want the hotel refunded plus compensation.",
    ],
    characterNotes: "Use formal register. First offer only a {price:50} voucher. Agree to refund the hotel and add compensation if the learner insists politely and formally.",
    opening: "Answer the phone formally with the airline's customer-relations greeting.",
    objectives: [
      { id: "formal-open", label: "Open formally and state why you're calling" },
      { id: "impact", label: "Describe what the cancellation cost you" },
      { id: "demand", label: "Ask for specific compensation" },
      { id: "decline-voucher", label: "Politely turn down the voucher" },
      { id: "next-steps", label: "Confirm the next steps", requires: ["demand"] },
    ],
  },
  {
    id: "m9-interview",
    level: 9,
    unlockUnitId: "l9-ethics",
    title: "Job interview",
    emoji: "🎓",
    character: { nameIndex: 6, role: "the hiring manager at a sustainability consultancy" },
    setting: "An interview for a project-lead role at a sustainability consultancy.",
    goal: "Present yourself well, handle a tough ethical question, and ask a good question yourself.",
    details: ["You have five years of project experience.", "Expect a dilemma question."],
    characterNotes: "Ask about their background and motivation, then pose this dilemma: a major client asks you to play down environmental risks in a report. What do you do?",
    opening: "Welcome the candidate and ask them to tell you about themselves.",
    objectives: [
      { id: "background", label: "Summarise your experience" },
      { id: "motivation", label: "Explain why you want this role" },
      { id: "dilemma", label: "Answer the ethical dilemma with a nuanced position" },
      { id: "question", label: "Ask the interviewer a thoughtful question" },
    ],
  },
  {
    id: "m9-rent",
    level: 9,
    unlockUnitId: "l9-negotiation",
    title: "Negotiate the rent",
    emoji: "🤝",
    character: { nameIndex: 7, role: "a landlord showing a flat" },
    setting: "A bright two-room flat in {home}, at the end of a viewing.",
    goal: "Get the rent down from {price:1400} to around {price:1250} a month.",
    details: ["You like the flat a lot.", "Your budget is {price:1250} a month.", "You could sign for two years instead of one."],
    characterNotes: "You ask {price:1400} a month. Never go below {price:1250}. You value a long, reliable tenancy and will move for a two-year contract.",
    opening: "Ask the learner what they think of the flat.",
    objectives: [
      { id: "interest", label: "Show interest in the flat" },
      { id: "counter-offer", label: "Make a lower offer and justify it" },
      { id: "condition", label: "Offer something in return (a conditional offer)" },
      { id: "close", label: "Close the deal clearly", requires: ["counter-offer"] },
    ],
  },
  {
    id: "m10-contract",
    level: 10,
    unlockUnitId: "l10-specialist",
    title: "Clarify a contract",
    emoji: "⚙️",
    character: { nameIndex: 9, role: "a lawyer reviewing your freelance contract" },
    setting: "A lawyer's office; you're about to sign a contract with a large client.",
    goal: "Understand a risky clause and agree on a change to it.",
    details: ["Clause 7 makes you liable for all damages, without limit.", "You want liability capped at the contract's value."],
    characterNotes: "Use precise legal register. Clause 7 is an unlimited liability clause. Explain it if asked. Suggest wording changes only after the learner raises a concern.",
    opening: "Greet your client and say you've read the contract and have one concern.",
    objectives: [
      { id: "clarify", label: "Ask what clause 7 means in practice" },
      { id: "concern", label: "Explain your concern about the risk" },
      { id: "amendment", label: "Propose a precise amendment" },
      { id: "confirm", label: "Summarise what you've agreed", requires: ["amendment"] },
    ],
  },
  {
    id: "m10-radio",
    level: 10,
    unlockUnitId: "l10-rhetoric",
    title: "Radio interview",
    emoji: "🎤",
    character: { nameIndex: 8, role: "a sharp local radio host" },
    setting: "A live radio studio in {home}; you're interviewed about the community-garden project you founded.",
    goal: "Present your project convincingly and handle a critical question on air.",
    details: ["Your project turns empty lots into community gardens.", "Critics say it costs the city money."],
    characterNotes: "Be a little provocative: after the introduction, challenge the cost to taxpayers. Wrap up the interview when the learner gives a closing message.",
    opening: "Introduce the show and your guest on air, then ask what the project is about.",
    objectives: [
      { id: "pitch", label: "Summarise the project compellingly" },
      { id: "evidence", label: "Give a concrete example or anecdote" },
      { id: "rebut", label: "Handle the critical question about costs" },
      { id: "closing", label: "End with a memorable closing message" },
    ],
  },
];

const BY_ID = new Map(MISSIONS.map((mission) => [mission.id, mission]));

export function getMission(id: unknown): MissionDefinition | null {
  return (typeof id === "string" && BY_ID.get(id)) || null;
}

export function isMissionId(value: unknown): value is string {
  return typeof value === "string" && BY_ID.has(value);
}

export function getMissionsForLevel(level: number): MissionDefinition[] {
  return MISSIONS.filter((mission) => mission.level === level);
}

/** Missions a unit unlocks (zero or one today). */
export function getMissionsUnlockedBy(unitId: string): MissionDefinition[] {
  return MISSIONS.filter((mission) => mission.unlockUnitId === unitId);
}

export function getTurnBudget(mission: MissionDefinition): number {
  return mission.objectives.length + (mission.extraTurns ?? DEFAULT_EXTRA_TURNS);
}

/**
 * Same rule the lesson path uses for units: everything below the learner's level is open (they were
 * placed above it), and at or above it the unlock unit must have been passed.
 */
export function isMissionUnlocked(mission: MissionDefinition, learnerLevel: number, passedUnitIds: Iterable<string>): boolean {
  if (mission.level < learnerLevel) return true;
  const passed = passedUnitIds instanceof Set ? (passedUnitIds as Set<string>) : new Set(passedUnitIds);
  return passed.has(mission.unlockUnitId);
}

/** "Pass “Getting Around” to unlock." */
export function describeUnlock(mission: MissionDefinition): string {
  const unit = getUnitById(mission.unlockUnitId);
  return unit ? `Pass “${unit.title}” to unlock this mission.` : "Keep going on your path to unlock this mission.";
}

function roundPrice(value: number): number {
  if (value >= 10_000) return Math.round(value / 1000) * 1000;
  if (value >= 1000) return Math.round(value / 100) * 100;
  if (value >= 200) return Math.round(value / 10) * 10;
  return Math.round(value);
}

export function formatPrice(amount: number, language: SupportedLanguageCode): string {
  const scene = SCENES[language];
  const value = roundPrice(amount * scene.rate);
  return `${value.toLocaleString("en-US")} ${value === 1 ? scene.currency.singular : scene.currency.plural}`;
}

/** Fills in {home}, {city} and {price:N} for a language. Unknown tokens are left as they are. */
export function localizeText(text: string, language: SupportedLanguageCode): string {
  const scene = SCENES[language];
  return text
    .replace(/\{home\}/g, scene.home)
    .replace(/\{city\}/g, scene.city)
    .replace(/\{price:(\d+(?:\.\d+)?)\}/g, (_, amount: string) => formatPrice(Number(amount), language));
}

export function getCharacterName(mission: MissionDefinition, language: SupportedLanguageCode): string {
  const names = SCENES[language].names;
  return names[mission.character.nameIndex % names.length];
}

/** A mission with every text resolved for one language. */
export interface LocalizedMission {
  id: string;
  level: number;
  unlockUnitId: string;
  title: string;
  emoji: string;
  characterName: string;
  characterRole: string;
  setting: string;
  goal: string;
  details: string[];
  characterNotes: string;
  opening: string;
  objectives: Array<{ id: string; label: string; requires: string[] }>;
  turnBudget: number;
  languageName: string;
}

export function localizeMission(mission: MissionDefinition, language: SupportedLanguageCode): LocalizedMission {
  const text = (value: string) => localizeText(value, language);
  return {
    id: mission.id,
    level: mission.level,
    unlockUnitId: mission.unlockUnitId,
    title: text(mission.title),
    emoji: mission.emoji,
    characterName: getCharacterName(mission, language),
    characterRole: text(mission.character.role),
    setting: text(mission.setting),
    goal: text(mission.goal),
    details: mission.details.map(text),
    characterNotes: text(mission.characterNotes),
    opening: text(mission.opening),
    objectives: mission.objectives.map((objective) => ({ id: objective.id, label: text(objective.label), requires: objective.requires ?? [] })),
    turnBudget: getTurnBudget(mission),
    languageName: getLanguageConfig(language)?.name ?? language,
  };
}
