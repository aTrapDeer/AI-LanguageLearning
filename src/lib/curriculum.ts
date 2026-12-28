/**
 * Language-agnostic learning path. Each level (1–10) has an ordered list of units; lesson content is
 * generated per (language, unit) and pooled, so unit ids are persisted and MUST stay stable.
 * Add units by appending; never rename or reuse an id. A1 to B2 (levels 1–8) have twelve units a level,
 * C1 and C2 six.
 */

import { clampLevel, MAX_LEVEL, MIN_LEVEL } from "./levels";

export interface CurriculumUnit {
  /** Stable id, e.g. "l1-greetings". Stored in lessons/lesson_attempts. */
  id: string;
  level: number;
  /** 1-based position within the level. */
  order: number;
  title: string;
  emoji: string;
  /** Can-do statement the unit builds towards. */
  goal: string;
  vocabularyDomain: string;
  grammarFocus: string;
}

type UnitSeed = Omit<CurriculumUnit, "level" | "order">;

const LEVEL_UNITS: Record<number, UnitSeed[]> = {
  1: [
    { id: "l1-greetings", title: "Hello & Goodbye", emoji: "👋", goal: "I can greet people and say goodbye politely.", vocabularyDomain: "greetings, farewells, please, thank you, sorry", grammarFocus: "fixed expressions; formal vs. informal greetings" },
    { id: "l1-introductions", title: "Nice to Meet You", emoji: "🙋", goal: "I can say my name and where I am from.", vocabularyDomain: "names, countries, nationalities", grammarFocus: "the verb 'to be' / identity sentences; personal pronouns" },
    { id: "l1-numbers", title: "Numbers 0–20", emoji: "🔢", goal: "I can count, give my age and say a phone number.", vocabularyDomain: "numbers 0–20, age", grammarFocus: "number words; 'I am … years old'" },
    { id: "l1-yes-no", title: "Yes, No & Questions", emoji: "❓", goal: "I can answer yes/no questions and ask very simple ones.", vocabularyDomain: "yes, no, maybe, question words (what, who)", grammarFocus: "yes/no question formation; negation basics" },
    { id: "l1-cafe", title: "At the Café", emoji: "☕", goal: "I can order a drink and a snack.", vocabularyDomain: "drinks, snacks, I would like", grammarFocus: "polite requests; indefinite articles or counters" },
    { id: "l1-colors-things", title: "Colours & Things", emoji: "🎨", goal: "I can name everyday objects and their colours.", vocabularyDomain: "colours, classroom and household objects", grammarFocus: "noun + adjective order; 'this is …'" },
    { id: "l1-feelings", title: "How Are You?", emoji: "😊", goal: "I can say how I feel and ask someone else.", vocabularyDomain: "basic feelings and states (happy, tired, hungry, thirsty)", grammarFocus: "'I am' / 'I feel' with adjectives or states; asking 'and you?'" },
    { id: "l1-languages", title: "I Speak a Little", emoji: "🗣️", goal: "I can say which languages I speak and how well.", vocabularyDomain: "languages, speak, understand, learn, a little", grammarFocus: "present tense of common verbs in the I and you forms; adverbs of degree" },
    { id: "l1-help", title: "Help, Please", emoji: "🙏", goal: "I can say I don't understand and ask someone to repeat or speak slowly.", vocabularyDomain: "asking for help, repeat, slowly, mean, word", grammarFocus: "polite requests; negating a verb" },
    { id: "l1-people-jobs", title: "Who Is That?", emoji: "👩‍🍳", goal: "I can point someone out and say what they do.", vocabularyDomain: "people, common jobs", grammarFocus: "'this is' / 'he is' / 'she is'; naming a profession" },
    { id: "l1-my-things", title: "What's in My Bag?", emoji: "🎒", goal: "I can say what I have with me and what I'm missing.", vocabularyDomain: "personal belongings (phone, keys, wallet, bottle)", grammarFocus: "the verb 'to have' or its equivalent; saying what you don't have" },
    { id: "l1-here-there", title: "Here & There", emoji: "📍", goal: "I can ask where something is and understand a short answer.", vocabularyDomain: "here, there, near, toilet, exit, entrance, station", grammarFocus: "'where is …?'; simple location words" },
  ],
  2: [
    { id: "l2-family", title: "My Family", emoji: "👨‍👩‍👧", goal: "I can introduce my family members.", vocabularyDomain: "family members, pets", grammarFocus: "possessives (my, your); plurals" },
    { id: "l2-daily-routine", title: "My Day", emoji: "⏰", goal: "I can describe what I do every day.", vocabularyDomain: "daily activities, times of day", grammarFocus: "present tense of common verbs; telling the time" },
    { id: "l2-food", title: "Food I Like", emoji: "🍎", goal: "I can say what I like and don't like to eat.", vocabularyDomain: "fruit, vegetables, meals", grammarFocus: "like / don't like; negation" },
    { id: "l2-home", title: "Home Sweet Home", emoji: "🏠", goal: "I can describe the rooms and furniture in my home.", vocabularyDomain: "rooms, furniture", grammarFocus: "there is / there are; basic prepositions of place" },
    { id: "l2-numbers-prices", title: "Numbers & Prices", emoji: "💰", goal: "I can understand and ask for prices.", vocabularyDomain: "numbers to 100, money, how much", grammarFocus: "how much / how many; quantities" },
    { id: "l2-weekdays", title: "Days & Weather", emoji: "📅", goal: "I can talk about the days of the week and the weather today.", vocabularyDomain: "weekdays, months, weather", grammarFocus: "time expressions; impersonal weather sentences" },
    { id: "l2-birthdays", title: "Birthdays & Dates", emoji: "🎂", goal: "I can say when my birthday is and give a date.", vocabularyDomain: "birthdays, dates, ordinal numbers, presents", grammarFocus: "dates and ordinal numbers; 'when' questions" },
    { id: "l2-abilities", title: "I Can Do That", emoji: "💪", goal: "I can say what I can and can't do.", vocabularyDomain: "abilities and skills (swim, cook, drive, sing)", grammarFocus: "'can' / 'can't' and 'to know how to'" },
    { id: "l2-supermarket", title: "At the Supermarket", emoji: "🛒", goal: "I can shop for groceries and say how much I need.", vocabularyDomain: "groceries, containers, weights", grammarFocus: "quantities with nouns; 'I need' / 'I'm looking for'" },
    { id: "l2-neighbourhood", title: "My Neighbourhood", emoji: "🏘️", goal: "I can describe what there is near my home.", vocabularyDomain: "places nearby (park, bakery, pharmacy, school)", grammarFocus: "'near', 'far', 'next to'; existence sentences" },
    { id: "l2-calls-messages", title: "Calls & Messages", emoji: "📞", goal: "I can make a short call and leave a simple message.", vocabularyDomain: "phoning, texting, contact details", grammarFocus: "object pronouns in short phrases; 'can I …?'" },
    { id: "l2-chores", title: "Around the House", emoji: "🧹", goal: "I can talk about housework and who does it.", vocabularyDomain: "chores, cleaning, household objects", grammarFocus: "present tense with he, she and they; saying how often" },
  ],
  3: [
    { id: "l3-shopping", title: "Going Shopping", emoji: "🛍️", goal: "I can buy clothes and ask for a size or colour.", vocabularyDomain: "clothes, sizes, shops", grammarFocus: "demonstratives (this/that); adjective agreement" },
    { id: "l3-directions", title: "Finding the Way", emoji: "🧭", goal: "I can ask for and follow simple directions.", vocabularyDomain: "places in town, left/right/straight", grammarFocus: "imperatives; prepositions of movement" },
    { id: "l3-restaurant", title: "At the Restaurant", emoji: "🍽️", goal: "I can order a meal and ask for the bill.", vocabularyDomain: "menu items, cutlery, ordering", grammarFocus: "polite conditional requests (I would like); object pronouns" },
    { id: "l3-hobbies", title: "Free Time", emoji: "⚽", goal: "I can talk about my hobbies and how often I do them.", vocabularyDomain: "sports, hobbies, frequency words", grammarFocus: "adverbs of frequency; verb + infinitive" },
    { id: "l3-past-weekend", title: "Last Weekend", emoji: "📸", goal: "I can say what I did last weekend.", vocabularyDomain: "weekend activities, past time markers", grammarFocus: "first past tense forms of common verbs" },
    { id: "l3-transport", title: "Getting Around", emoji: "🚌", goal: "I can buy a ticket and ask about departure times.", vocabularyDomain: "transport, tickets, stations", grammarFocus: "question words (when, where, how); times and schedules" },
    { id: "l3-bank-post", title: "Bank & Post Office", emoji: "🏦", goal: "I can send a parcel, change money and fill in a simple form.", vocabularyDomain: "post, bank, forms, documents", grammarFocus: "'need to' / 'have to'; indirect objects" },
    { id: "l3-cooking", title: "Cooking Together", emoji: "🍳", goal: "I can follow and explain a simple recipe.", vocabularyDomain: "ingredients, kitchen tools, cooking verbs", grammarFocus: "instructions; sequence words (first, then, finally)" },
    { id: "l3-seasons", title: "Through the Seasons", emoji: "🍂", goal: "I can talk about the seasons and what people do in them.", vocabularyDomain: "seasons, climate, seasonal activities", grammarFocus: "giving reasons with 'because'; 'when' with general habits" },
    { id: "l3-outdoors", title: "A Day Outdoors", emoji: "🥾", goal: "I can plan and describe a trip into nature.", vocabularyDomain: "landscape, hiking, equipment, animals", grammarFocus: "past tense for a sequence of events; movement and place" },
    { id: "l3-comparing", title: "Bigger, Better, Cheaper", emoji: "📏", goal: "I can compare two things and say which one I'd choose.", vocabularyDomain: "qualities of products, prices, preferences", grammarFocus: "comparatives; 'as … as'" },
    { id: "l3-appointments", title: "Making an Appointment", emoji: "🗓️", goal: "I can arrange, move or cancel an appointment.", vocabularyDomain: "appointments, hairdresser, office hours", grammarFocus: "time expressions; asking what is possible" },
  ],
  4: [
    { id: "l4-travel-plans", title: "Travel Plans", emoji: "✈️", goal: "I can describe where I'm going and what I'll do.", vocabularyDomain: "trips, luggage, accommodation", grammarFocus: "future forms; intentions" },
    { id: "l4-hotel", title: "At the Hotel", emoji: "🏨", goal: "I can check in and solve a simple problem with my room.", vocabularyDomain: "hotel, reservations, problems", grammarFocus: "modal verbs (can, must, need to)" },
    { id: "l4-health", title: "At the Doctor", emoji: "🩺", goal: "I can say how I feel and describe simple symptoms.", vocabularyDomain: "body parts, symptoms, pharmacy", grammarFocus: "expressing pain and duration; reflexive or experiencer constructions" },
    { id: "l4-describing-people", title: "Describing People", emoji: "🧑‍🤝‍🧑", goal: "I can describe someone's appearance and personality.", vocabularyDomain: "appearance, personality adjectives", grammarFocus: "comparatives; adjective position" },
    { id: "l4-past-stories", title: "When I Was Young", emoji: "🧸", goal: "I can tell a short story about my childhood.", vocabularyDomain: "childhood, school, memories", grammarFocus: "past habitual vs. completed past; sequencing words" },
    { id: "l4-invitations", title: "Making Plans", emoji: "🎉", goal: "I can invite someone, accept or decline politely.", vocabularyDomain: "events, invitations, excuses", grammarFocus: "suggestions (let's, shall we); polite refusals" },
    { id: "l4-lost-found", title: "Lost & Found", emoji: "🧳", goal: "I can report something lost and describe it.", vocabularyDomain: "lost property, materials, shapes, colours", grammarFocus: "describing with several adjectives; past tense for what happened" },
    { id: "l4-whats-new", title: "What's New?", emoji: "💌", goal: "I can share recent news about my life and react to someone else's.", vocabularyDomain: "life events, congratulations, reactions", grammarFocus: "recent past; 'already', 'just' and 'not yet'" },
    { id: "l4-rules", title: "Rules & Signs", emoji: "🚫", goal: "I can understand signs and say what is allowed.", vocabularyDomain: "signs, rules, public places", grammarFocus: "permission and prohibition (may, must not)" },
    { id: "l4-part-time-job", title: "A Part-Time Job", emoji: "🧾", goal: "I can talk about working hours, tasks and pay.", vocabularyDomain: "jobs, shifts, tasks, wages", grammarFocus: "modal verbs for duties; talking about schedules" },
    { id: "l4-broken-phone", title: "It's Not Working", emoji: "🔌", goal: "I can explain what is wrong with a device and ask for help.", vocabularyDomain: "devices, faults, repairs", grammarFocus: "cause and result (because, so); 'to stop working'" },
    { id: "l4-city-country", title: "City or Country?", emoji: "🌆", goal: "I can compare places to live and say what I prefer.", vocabularyDomain: "city life, country life, advantages", grammarFocus: "preferences ('would rather', 'prefer'); superlatives" },
  ],
  5: [
    { id: "l5-work", title: "Work & Study", emoji: "💼", goal: "I can talk about my job or studies and my responsibilities.", vocabularyDomain: "professions, workplace, studies", grammarFocus: "present perfect / experience forms; duration (for, since)" },
    { id: "l5-opinions", title: "In My Opinion", emoji: "💬", goal: "I can give and justify a simple opinion.", vocabularyDomain: "opinion phrases, agreeing and disagreeing", grammarFocus: "subordinate clauses with 'that' and 'because'" },
    { id: "l5-experiences", title: "Have You Ever…?", emoji: "🌍", goal: "I can talk about experiences and memorable events.", vocabularyDomain: "travel experiences, feelings", grammarFocus: "contrasting past tenses; time clauses" },
    { id: "l5-environment", title: "Nature & Environment", emoji: "🌱", goal: "I can describe landscapes and talk about simple environmental issues.", vocabularyDomain: "nature, weather, recycling", grammarFocus: "superlatives; quantifiers" },
    { id: "l5-media", title: "Films & Books", emoji: "🎬", goal: "I can recommend a film or book and say why.", vocabularyDomain: "genres, plot, recommendations", grammarFocus: "relative clauses (who, which, that)" },
    { id: "l5-problems", title: "Solving Problems", emoji: "🛠️", goal: "I can explain a problem and ask for help or a refund.", vocabularyDomain: "complaints, services, repairs", grammarFocus: "indirect questions; polite complaints" },
    { id: "l5-interview", title: "The Interview", emoji: "🤝", goal: "I can answer common job interview questions.", vocabularyDomain: "applications, strengths, experience", grammarFocus: "formal address; talking about past experience and skills" },
    { id: "l5-renting", title: "Renting a Home", emoji: "🔑", goal: "I can view a flat and ask about the contract.", vocabularyDomain: "rental ads, contracts, bills, neighbours", grammarFocus: "indirect questions; obligations and conditions" },
    { id: "l5-food-culture", title: "Food Culture", emoji: "🥘", goal: "I can explain a dish and the customs around eating it.", vocabularyDomain: "dishes, preparation, table customs", grammarFocus: "impersonal or passive descriptions of how things are done" },
    { id: "l5-travel-trouble", title: "When Trips Go Wrong", emoji: "🧯", goal: "I can deal with delays, cancellations and lost luggage.", vocabularyDomain: "travel problems, announcements, compensation", grammarFocus: "cause ('because of', 'due to'); reporting what happened" },
    { id: "l5-learning", title: "Learning to Learn", emoji: "🧩", goal: "I can describe how I learn and what helps me remember.", vocabularyDomain: "study methods, memory, progress", grammarFocus: "purpose clauses ('in order to', 'so that')" },
    { id: "l5-budget", title: "Saving & Spending", emoji: "🪙", goal: "I can talk about my budget and spending habits.", vocabularyDomain: "budget, savings, bargains, expenses", grammarFocus: "verbs with fixed prepositions or complements; 'instead of'" },
  ],
  6: [
    { id: "l6-hypotheticals", title: "What Would You Do?", emoji: "🤔", goal: "I can talk about hypothetical situations and wishes.", vocabularyDomain: "dreams, choices, wishes", grammarFocus: "conditional sentences (if … would)" },
    { id: "l6-news", title: "In the News", emoji: "📰", goal: "I can summarise a simple news story.", vocabularyDomain: "news, events, reporting verbs", grammarFocus: "reported speech basics" },
    { id: "l6-culture", title: "Traditions & Festivals", emoji: "🏮", goal: "I can describe traditions and compare them with my own culture.", vocabularyDomain: "holidays, customs, celebrations", grammarFocus: "passive voice in descriptions; comparisons" },
    { id: "l6-technology", title: "Digital Life", emoji: "📱", goal: "I can discuss how I use technology and its pros and cons.", vocabularyDomain: "devices, apps, internet", grammarFocus: "connectors of contrast (however, although)" },
    { id: "l6-relationships", title: "Friends & Relationships", emoji: "❤️", goal: "I can talk about relationships and give advice.", vocabularyDomain: "friendship, feelings, advice", grammarFocus: "giving advice (should, if I were you); emotional expressions" },
    { id: "l6-storytelling", title: "Telling a Story", emoji: "📖", goal: "I can narrate a story with a beginning, middle and end.", vocabularyDomain: "narrative phrases, sequence markers", grammarFocus: "past perfect / sequencing tenses; time connectors" },
    { id: "l6-balance", title: "A Balanced Life", emoji: "🥗", goal: "I can discuss habits, stress and how to live well.", vocabularyDomain: "routine, stress, sleep, nutrition", grammarFocus: "real conditions ('if', 'as long as'); 'the more … the more'" },
    { id: "l6-volunteering", title: "Giving Back", emoji: "🤲", goal: "I can talk about volunteering and why people help.", vocabularyDomain: "community, charity, projects", grammarFocus: "reasons and motives; infinitive constructions" },
    { id: "l6-mysteries", title: "What Might Have Happened?", emoji: "🕵️", goal: "I can speculate about an unsolved situation.", vocabularyDomain: "clues, suspicion, evidence", grammarFocus: "speculation ('might', 'must be', 'probably')" },
    { id: "l6-formal-letter", title: "A Formal Letter", emoji: "✉️", goal: "I can write a clear formal letter or complaint.", vocabularyDomain: "formal openings and closings, requests, deadlines", grammarFocus: "formal register; polite conditional requests" },
    { id: "l6-then-now", title: "Then & Now", emoji: "👵", goal: "I can compare how generations live.", vocabularyDomain: "generations, childhood, change", grammarFocus: "past habits ('used to'); 'still' and 'no longer'" },
    { id: "l6-future", title: "The World in 2050", emoji: "🚀", goal: "I can make predictions and say how likely they are.", vocabularyDomain: "future, cities, inventions, risks", grammarFocus: "future forms; degrees of probability" },
  ],
  7: [
    { id: "l7-debate", title: "Pros & Cons", emoji: "⚖️", goal: "I can weigh up advantages and disadvantages of an issue.", vocabularyDomain: "argument language, society", grammarFocus: "concessive clauses; discourse markers" },
    { id: "l7-workplace", title: "Professional Communication", emoji: "📧", goal: "I can write a formal email and take part in a meeting.", vocabularyDomain: "business, meetings, formal phrases", grammarFocus: "formal register; polite indirectness" },
    { id: "l7-society", title: "Society & Change", emoji: "🏙️", goal: "I can discuss social trends and their causes.", vocabularyDomain: "urban life, demographics, change", grammarFocus: "cause and effect structures; passive with modals" },
    { id: "l7-science", title: "Science & Discovery", emoji: "🔬", goal: "I can explain a scientific idea or invention in simple terms.", vocabularyDomain: "science, research, inventions", grammarFocus: "nominalisation; defining relative clauses" },
    { id: "l7-idioms", title: "Everyday Idioms", emoji: "🗝️", goal: "I can understand and use common idiomatic expressions.", vocabularyDomain: "idioms, colloquial phrases", grammarFocus: "fixed expressions and collocations" },
    { id: "l7-regrets", title: "Regrets & Alternatives", emoji: "🔁", goal: "I can talk about past regrets and alternative outcomes.", vocabularyDomain: "decisions, consequences", grammarFocus: "past conditionals (if I had …)" },
    { id: "l7-education", title: "Rethinking School", emoji: "🎒", goal: "I can discuss how education should change.", vocabularyDomain: "education systems, exams, equal opportunity", grammarFocus: "recommendations and demands; 'it is essential that …'" },
    { id: "l7-justice", title: "Crime & Justice", emoji: "🚔", goal: "I can report on a crime and discuss a fair punishment.", vocabularyDomain: "crime, court, punishment", grammarFocus: "passive voice in several tenses; reporting accusations" },
    { id: "l7-advertising", title: "Adverts & Choices", emoji: "🛍️", goal: "I can analyse how advertising influences us.", vocabularyDomain: "advertising, brands, consumer behaviour", grammarFocus: "describing purpose and effect; comparative emphasis" },
    { id: "l7-migration", title: "Between Two Worlds", emoji: "🌉", goal: "I can talk about migration, identity and belonging.", vocabularyDomain: "migration, integration, identity", grammarFocus: "participles as adjectives; extended relative clauses" },
    { id: "l7-psychology", title: "How We Think", emoji: "💭", goal: "I can explain a habit or bias in how people think.", vocabularyDomain: "thinking, behaviour, memory, bias", grammarFocus: "generalising and limiting statements ('tend to', 'to some extent')" },
    { id: "l7-leadership", title: "Teams & Leadership", emoji: "🏆", goal: "I can discuss what makes a team work.", vocabularyDomain: "teamwork, leadership, conflict, motivation", grammarFocus: "expressing conditions and expectations ('provided that', 'unless')" },
  ],
  8: [
    { id: "l8-persuasion", title: "Persuade Me", emoji: "📣", goal: "I can build a persuasive argument and respond to counter-arguments.", vocabularyDomain: "persuasion, rhetoric", grammarFocus: "emphasis and cleft structures; hedging" },
    { id: "l8-economy", title: "Money & Economy", emoji: "📈", goal: "I can discuss economic topics and personal finance.", vocabularyDomain: "economy, finance, consumption", grammarFocus: "complex noun phrases; quantifying trends" },
    { id: "l8-arts", title: "Arts & Criticism", emoji: "🖼️", goal: "I can review a work of art, music or literature.", vocabularyDomain: "art, criticism, aesthetics", grammarFocus: "evaluative adjectives; participle clauses" },
    { id: "l8-politics", title: "Politics & Public Life", emoji: "🏛️", goal: "I can follow and discuss political debates neutrally.", vocabularyDomain: "government, elections, policy", grammarFocus: "reporting verbs; impersonal constructions" },
    { id: "l8-health-wellbeing", title: "Health & Wellbeing", emoji: "🧘", goal: "I can discuss lifestyle, health research and mental wellbeing.", vocabularyDomain: "wellbeing, medicine, research findings", grammarFocus: "expressing probability and certainty" },
    { id: "l8-register", title: "Formal vs. Informal", emoji: "🎭", goal: "I can switch register appropriately for the situation.", vocabularyDomain: "slang vs. formal equivalents", grammarFocus: "register shifts; politeness strategies" },
    { id: "l8-climate", title: "Climate & Energy", emoji: "🌡️", goal: "I can discuss climate policy and weigh up solutions.", vocabularyDomain: "climate, energy, emissions, policy", grammarFocus: "expressing consequence and concession; precise quantities" },
    { id: "l8-future-work", title: "The Future of Work", emoji: "🤖", goal: "I can argue how technology will change jobs.", vocabularyDomain: "automation, skills, labour market", grammarFocus: "future perfect or equivalent; speculation about trends" },
    { id: "l8-journalism", title: "Behind the Headlines", emoji: "🗞️", goal: "I can examine how a story is reported and by whom.", vocabularyDomain: "journalism, sources, headlines", grammarFocus: "reported speech with distancing; 'allegedly', 'according to'" },
    { id: "l8-cities", title: "Designing Cities", emoji: "🏗️", goal: "I can evaluate plans for housing, transport and public space.", vocabularyDomain: "urban planning, housing, infrastructure", grammarFocus: "noun-based formal style; linking complex arguments" },
    { id: "l8-difficult-talks", title: "Difficult Conversations", emoji: "🕊️", goal: "I can give criticism, disagree and resolve a conflict tactfully.", vocabularyDomain: "feedback, conflict, compromise", grammarFocus: "softening and indirectness; mixed conditionals" },
    { id: "l8-nuance", title: "Nuance & Tone", emoji: "🎚️", goal: "I can choose between near-synonyms and catch what is implied.", vocabularyDomain: "near-synonyms, connotation, tone", grammarFocus: "modal particles, adverbs and word order that shift meaning" },
  ],
  9: [
    { id: "l9-ethics", title: "Ethical Dilemmas", emoji: "🧠", goal: "I can argue a position on an ethical dilemma with nuance.", vocabularyDomain: "ethics, values, responsibility", grammarFocus: "subjunctive or irrealis forms where the language has them; nuanced modality" },
    { id: "l9-academic", title: "Academic Language", emoji: "🎓", goal: "I can present and critique an argument in academic style.", vocabularyDomain: "academic vocabulary, citation phrases", grammarFocus: "complex subordination; impersonal academic style" },
    { id: "l9-humor", title: "Humour & Wordplay", emoji: "😄", goal: "I can understand jokes, irony and wordplay.", vocabularyDomain: "humour, irony, puns", grammarFocus: "ambiguity and double meanings" },
    { id: "l9-history", title: "History & Memory", emoji: "📜", goal: "I can discuss historical events and how they are remembered.", vocabularyDomain: "history, heritage, memory", grammarFocus: "narrative tenses in formal writing" },
    { id: "l9-negotiation", title: "Negotiation", emoji: "🤝", goal: "I can negotiate, compromise and close a deal.", vocabularyDomain: "negotiation, conditions, concessions", grammarFocus: "conditional offers; diplomatic softening" },
    { id: "l9-media-literacy", title: "Reading Between the Lines", emoji: "🔍", goal: "I can identify bias and implicit meaning in media.", vocabularyDomain: "media, bias, persuasion techniques", grammarFocus: "inference, implicature and evaluative language" },
  ],
  10: [
    { id: "l10-literature", title: "Literature", emoji: "📚", goal: "I can analyse a literary passage and its style.", vocabularyDomain: "literary devices, style", grammarFocus: "literary and archaic forms" },
    { id: "l10-philosophy", title: "Big Ideas", emoji: "🌌", goal: "I can discuss abstract philosophical questions fluently.", vocabularyDomain: "philosophy, abstraction", grammarFocus: "abstract nominal style; complex argument chains" },
    { id: "l10-regional", title: "Dialects & Regions", emoji: "🗺️", goal: "I can recognise regional variants and colloquialisms.", vocabularyDomain: "regional vocabulary, dialect features", grammarFocus: "regional grammatical variation" },
    { id: "l10-specialist", title: "Specialist Fields", emoji: "⚙️", goal: "I can handle specialist discussions in law, medicine or tech.", vocabularyDomain: "legal, medical and technical terms", grammarFocus: "precision and technical register" },
    { id: "l10-rhetoric", title: "Speeches & Rhetoric", emoji: "🎤", goal: "I can deliver and analyse a compelling speech.", vocabularyDomain: "rhetorical devices, public speaking", grammarFocus: "parallelism, inversion and emphasis" },
    { id: "l10-culture-deep", title: "Culture in Depth", emoji: "🏺", goal: "I can discuss cultural references, proverbs and subtext like a native.", vocabularyDomain: "proverbs, cultural references, allusions", grammarFocus: "idiomatic and figurative mastery" },
  ],
};

export const CURRICULUM: readonly CurriculumUnit[] = Object.entries(LEVEL_UNITS).flatMap(([level, units]) =>
  units.map((unit, index) => ({ ...unit, level: Number(level), order: index + 1 }))
);

const UNIT_BY_ID = new Map(CURRICULUM.map((unit) => [unit.id, unit]));

export function getUnitsForLevel(level: number): CurriculumUnit[] {
  const normalized = clampLevel(level);
  return CURRICULUM.filter((unit) => unit.level === normalized);
}

export function getUnitById(unitId: string): CurriculumUnit | null {
  return UNIT_BY_ID.get(unitId) ?? null;
}

export function isCurriculumUnitId(value: unknown): value is string {
  return typeof value === "string" && UNIT_BY_ID.has(value);
}

/** The unit after `unitId` on the path: the next one in its level, else the first of the next level. */
export function getFollowingUnit(unitId: string): CurriculumUnit | null {
  const index = CURRICULUM.findIndex((unit) => unit.id === unitId);
  return index >= 0 ? (CURRICULUM[index + 1] ?? null) : null;
}

function toSet(ids: Iterable<string>) {
  return ids instanceof Set ? (ids as Set<string>) : new Set(ids);
}

/** First unit of `level` that is not in `completedUnitIds`, or null when the level is finished. */
export function getNextUnit(level: number, completedUnitIds: Iterable<string>): CurriculumUnit | null {
  const completed = toSet(completedUnitIds);
  return getUnitsForLevel(level).find((unit) => !completed.has(unit.id)) ?? null;
}

export function isLevelComplete(level: number, completedUnitIds: Iterable<string>): boolean {
  return getNextUnit(level, completedUnitIds) === null;
}

/** A unit is unlocked when it is the first of its level or the previous unit is completed. */
export function isUnitUnlocked(unitId: string, completedUnitIds: Iterable<string>): boolean {
  const unit = getUnitById(unitId);
  if (!unit) {
    return false;
  }

  if (unit.order === 1) {
    return true;
  }

  const previous = getUnitsForLevel(unit.level)[unit.order - 2];
  return previous ? toSet(completedUnitIds).has(previous.id) : true;
}

export function describeUnitForPrompt(unit: CurriculumUnit): string {
  return [
    `Unit "${unit.title}" (level ${unit.level}, unit ${unit.order}).`,
    `Learning goal: ${unit.goal}`,
    `Vocabulary domain: ${unit.vocabularyDomain}.`,
    `Grammar focus: ${unit.grammarFocus}.`,
  ].join("\n");
}

export const CURRICULUM_LEVELS: readonly number[] = Array.from(
  { length: MAX_LEVEL - MIN_LEVEL + 1 },
  (_, index) => MIN_LEVEL + index
);
