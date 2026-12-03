import type { GeneratedStory } from "../content";

/** Model-shaped stories (as the text model returns them) for tests, in several languages and levels. */

type Line = GeneratedStory["lines"][number];
type Tag = Line["tags"][number];
type Question = GeneratedStory["questions"][number];

const content = (surface: string, lemma = surface, gloss = "word", partOfSpeech = "noun", romanization: string | null = null): Tag => ({ surface, lemma, gloss, partOfSpeech, romanization, kind: "content" });
const glue = (surface: string): Tag => ({ surface, lemma: surface, gloss: "", partOfSpeech: "", romanization: null, kind: "function" });
const name = (surface: string): Tag => ({ surface, lemma: surface, gloss: "", partOfSpeech: "name", romanization: null, kind: "name" });

/** Tags for a space-separated line: every word a content word with itself as lemma (enough to line up). */
function autoTags(text: string, names: string[] = [], glueWords: string[] = []): Tag[] {
  return text
    .split(/\s+/)
    .map((word) => word.replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, ""))
    .filter(Boolean)
    .map((word) => (names.includes(word) ? name(word) : glueWords.includes(word.toLowerCase()) ? glue(word) : content(word, word.toLowerCase())));
}

function line(speaker: string, text: string, translation: string, extra: { romanization?: string | null; words?: string[]; tags?: Tag[]; names?: string[] } = {}): Line {
  return {
    speaker,
    text,
    translation,
    romanization: extra.romanization ?? null,
    words: extra.words ?? [],
    tags: extra.tags ?? (extra.words ? extra.words.map((word) => (extra.names?.includes(word) ? name(word) : content(word, word, "word", "noun", "x"))) : autoTags(text, extra.names, ["und", "mit", "für", "im", "an", "e", "o", "a", "de"])),
  };
}

function question(kind: Question["kind"], text: string, answer: string, wrong: string[], lines: number[], translations?: { question: string; answer: string; wrong: string[] }): Question {
  return {
    kind,
    question: text,
    questionTranslation: translations?.question ?? null,
    answer: { text: answer, translation: translations?.answer ?? null },
    wrongAnswers: wrong.map((option, index) => ({ text: option, translation: translations?.wrong[index] ?? null })),
    lines,
  };
}

/** German, level 5 (unit "Work & Study"): questions in German with English translations. */
export function germanWorkStory(): GeneratedStory {
  const names = ["Markus", "Sabine", "Hamburg"];
  return {
    title: "A New Project",
    setting: "Sabine meets her friend Markus after work.",
    speakers: [
      { name: "Sabine", romanization: null, gender: "female" },
      { name: "Markus", romanization: null, gender: "male" },
    ],
    lines: [
      line("Sabine", "Hallo Markus, du siehst müde aus. Hast du viel gearbeitet?", "Hi Markus, you look tired. Have you been working a lot?", { names }),
      line("Markus", "Ja, ich arbeite seit Montag an einem neuen Projekt.", "Yes, I've been working on a new project since Monday.", { names }),
      line("Sabine", "Was für ein Projekt ist das?", "What kind of project is it?", { names }),
      line("Markus", "Wir bauen eine App für ein Krankenhaus in Hamburg.", "We're building an app for a hospital in Hamburg.", { names }),
      line("Sabine", "Das klingt spannend! Arbeitest du allein?", "That sounds exciting! Are you working alone?", { names }),
      line("Markus", "Nein, mit drei Kollegen. Aber mein Chef ist im Urlaub.", "No, with three colleagues. But my boss is on holiday.", { names }),
      line("Sabine", "Und wann ist das Projekt fertig?", "And when will the project be finished?", { names }),
      line("Markus", "Hoffentlich im Juni. Danach mache ich Urlaub!", "Hopefully in June. After that I'm going on holiday!", { names }),
    ],
    questions: [
      question("gist", "Worüber sprechen Sabine und Markus?", "Über die Arbeit von Markus", ["Über einen Film", "Über das Wetter", "Über ein Restaurant"], [2], {
        question: "What are Sabine and Markus talking about?",
        answer: "About Markus's work",
        wrong: ["About a film", "About the weather", "About a restaurant"],
      }),
      question("detail", "Seit wann arbeitet Markus an dem Projekt?", "Seit Montag", ["Seit Freitag", "Seit einem Jahr", "Seit gestern"], [2], {
        question: "Since when has Markus been working on the project?",
        answer: "Since Monday",
        wrong: ["Since Friday", "For a year", "Since yesterday"],
      }),
      question("detail", "Für wen ist die App?", "Für ein Krankenhaus", ["Für eine Schule", "Für ein Hotel", "Für eine Bank"], [4], {
        question: "Who is the app for?",
        answer: "For a hospital",
        wrong: ["For a school", "For a hotel", "For a bank"],
      }),
      question("detail", "Mit wie vielen Kollegen arbeitet Markus?", "Mit drei Kollegen", ["Mit zwei Kollegen", "Mit fünf Kollegen", "Allein"], [6], {
        question: "How many colleagues does Markus work with?",
        answer: "With three colleagues",
        wrong: ["With two colleagues", "With five colleagues", "Alone"],
      }),
      question("detail", "Was macht Markus nach dem Projekt?", "Er macht Urlaub", ["Er sucht eine neue Arbeit", "Er zieht nach Hamburg", "Er lernt Englisch"], [8], {
        question: "What will Markus do after the project?",
        answer: "He goes on holiday",
        wrong: ["He looks for a new job", "He moves to Hamburg", "He learns English"],
      }),
    ],
  };
}

/** Mandarin, level 3 (unit "At the Restaurant"): English questions, Pinyin on every line. */
export function chineseRestaurantStory(): GeneratedStory {
  return {
    title: "Dumplings or Noodles",
    setting: "Xiaomei and David sit down for dinner.",
    speakers: [
      { name: "小美", romanization: "Xiǎoměi", gender: "female" },
      { name: "大卫", romanization: "Dàwèi", gender: "male" },
    ],
    lines: [
      line("大卫", "你想吃什么？", "What do you want to eat?", { romanization: "Nǐ xiǎng chī shénme?", words: ["你", "想", "吃", "什么"] }),
      line("小美", "我想吃饺子。你呢？", "I want dumplings. And you?", { romanization: "Wǒ xiǎng chī jiǎozi. Nǐ ne?", words: ["我", "想", "吃", "饺子", "你", "呢"] }),
      line("大卫", "我不吃肉。我要一碗面条。", "I don't eat meat. I'll have a bowl of noodles.", {
        romanization: "Wǒ bù chī ròu. Wǒ yào yì wǎn miàntiáo.",
        words: ["我", "不", "吃", "肉", "我", "要", "一", "碗", "面条"],
      }),
      line("小美", "好。喝茶还是喝咖啡？", "OK. Tea or coffee?", { romanization: "Hǎo. Hē chá háishi hē kāfēi?", words: ["好", "喝", "茶", "还是", "喝", "咖啡"] }),
      line("大卫", "喝茶吧。", "Tea, I think.", { romanization: "Hē chá ba.", words: ["喝", "茶", "吧"] }),
      line("小美", "服务员，我们点菜！", "Waiter, we'd like to order!", { romanization: "Fúwùyuán, wǒmen diǎn cài!", words: ["服务员", "我们", "点菜"] }),
      line("大卫", "这里的饺子很好吃。", "The dumplings here are delicious.", { romanization: "Zhèlǐ de jiǎozi hěn hǎochī.", words: ["这里", "的", "饺子", "很", "好吃"] }),
      line("小美", "那下次我请你！", "Then next time it's my treat!", { romanization: "Nà xià cì wǒ qǐng nǐ!", words: ["那", "下次", "我", "请", "你"] }),
    ],
    questions: [
      question("gist", "Where are Xiaomei and David?", "At a restaurant", ["At a supermarket", "At school", "At home"], [6]),
      question("detail", "What does Xiaomei want to eat?", "Dumplings", ["Noodles", "Rice", "Soup"], [2]),
      question("detail", "Why doesn't David order dumplings?", "He doesn't eat meat", ["He isn't hungry", "He doesn't like them", "They are too expensive"], [3]),
      question("detail", "What will David drink?", "Tea", ["Coffee", "Water", "Juice"], [5]),
    ],
  };
}

/** Modern Standard Arabic, level 4 (unit "At the Hotel"): English questions, transliteration on every line. */
export function arabicHotelStory(): GeneratedStory {
  const names = ["يوسف"];
  return {
    title: "Checking In",
    setting: "Yusuf arrives in the evening and talks to Layla.",
    speakers: [
      { name: "ليلى", romanization: "Layla", gender: "female" },
      { name: "يوسف", romanization: "Yusuf", gender: "male" },
    ],
    lines: [
      line("يوسف", "مساء الخير، عندي حجز باسم يوسف.", "Good evening, I have a reservation under the name Yusuf.", { romanization: "masa' al-khayr, indi hajz bi-ism Yusuf.", names }),
      line("ليلى", "أهلًا وسهلًا. غرفة لشخص واحد لليلتين، صحيح؟", "Welcome. A room for one person for two nights, right?", { romanization: "ahlan wa sahlan. ghurfa li-shakhs wahid li-laylatayn, sahih?" }),
      line("يوسف", "نعم. هل في الغرفة إنترنت؟", "Yes. Is there internet in the room?", { romanization: "na'am. hal fi al-ghurfa internet?" }),
      line("ليلى", "نعم، وكلمة السر على المفتاح.", "Yes, and the password is on the key.", { romanization: "na'am, wa kalimat as-sirr ala al-miftah." }),
      line("يوسف", "متى الفطور؟", "When is breakfast?", { romanization: "mata al-futur?" }),
      line("ليلى", "من السابعة إلى العاشرة صباحًا.", "From seven to ten in the morning.", { romanization: "min as-sabi'a ila al-ashira sabahan." }),
      line("يوسف", "شكرًا جزيلًا.", "Thank you very much.", { romanization: "shukran jazilan." }),
    ],
    questions: [
      question("gist", "Where does this conversation take place?", "At a hotel", ["At an airport", "At a bank", "At a hospital"], [1, 2]),
      question("detail", "How many nights is Yusuf staying?", "Two nights", ["One night", "Three nights", "A whole week"], [2]),
      question("detail", "Where is the internet password?", "On the key", ["On the door", "At the front desk", "In an email"], [4]),
      question("detail", "When does breakfast start?", "At seven", ["At six", "At eight", "At ten"], [6]),
      question("detail", "Who is the room for?", "One person", ["Two people", "A family", "Three friends"], [2]),
    ],
  };
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
