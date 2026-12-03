import type { SupportedLanguageCode } from "@/lib/language-config";
import { getStarterContent, STARTER_UNIT_ID } from "@/lib/lesson/starter-content";
import { validateStoryContent, type GeneratedStory, type StoryContent } from "./content";

/**
 * Hand-written stories for the first unit (greetings) in every language, so listening works for a new
 * learner with no text model at all. Each is a short exchange at a café or with a teacher that reuses
 * the unit's lesson words, with four English questions for a level-1 learner. Every word is tagged by
 * hand, like the starter lessons.
 */

type Line = GeneratedStory["lines"][number];
type Tag = Line["tags"][number];
type Question = GeneratedStory["questions"][number];

function c(surface: string, lemma: string, gloss: string, partOfSpeech: string, romanization: string | null = null): Tag {
  return { surface, lemma, romanization, gloss, partOfSpeech, kind: "content" };
}
function f(surface: string): Tag {
  return { surface, lemma: surface, romanization: null, gloss: "", partOfSpeech: "", kind: "function" };
}
function n(surface: string): Tag {
  return { surface, lemma: surface, romanization: null, gloss: "", partOfSpeech: "name", kind: "name" };
}
function line(speaker: string, text: string, translation: string, tags: Tag[], extra: { romanization?: string; words?: string[] } = {}): Line {
  return { speaker, text, translation, romanization: extra.romanization ?? null, words: extra.words ?? [], tags };
}
function q(kind: Question["kind"], question: string, answer: string, wrong: string[], lines: number[]): Question {
  return { kind, question, questionTranslation: null, answer: { text: answer, translation: null }, wrongAnswers: wrong.map((text) => ({ text, translation: null })), lines };
}

const STARTER_STORIES: Record<SupportedLanguageCode, GeneratedStory> = {
  de: {
    title: "A Coffee, Please",
    setting: "Jonas walks up to the counter one morning. Lena works there.",
    speakers: [
      { name: "Lena", romanization: null, gender: "female" },
      { name: "Jonas", romanization: null, gender: "male" },
    ],
    lines: [
      line("Lena", "Guten Morgen!", "Good morning!", [c("Guten", "Guten Morgen", "good morning", "phrase"), c("Morgen", "Guten Morgen", "good morning", "phrase")]),
      line("Jonas", "Hallo! Einen Kaffee, bitte.", "Hi! A coffee, please.", [c("Hallo", "Hallo", "hello", "interjection"), f("Einen"), c("Kaffee", "Kaffee", "coffee", "noun"), c("bitte", "Bitte", "please", "adverb")]),
      line("Lena", "Gern. Und ein Wasser?", "Sure. And a water?", [c("Gern", "gern", "gladly", "adverb"), f("Und"), f("ein"), c("Wasser", "Wasser", "water", "noun")]),
      line("Jonas", "Nein, danke.", "No, thanks.", [c("Nein", "nein", "no", "interjection"), c("danke", "Danke", "thank you", "interjection")]),
      line("Lena", "Hier, bitte.", "Here you go.", [c("Hier", "hier", "here", "adverb"), c("bitte", "Bitte", "please", "adverb")]),
      line("Jonas", "Danke! Tschüss!", "Thanks! Bye!", [c("Danke", "Danke", "thank you", "interjection"), c("Tschüss", "Tschüss", "bye (casual)", "interjection")]),
      line("Lena", "Tschüss, bis morgen!", "Bye, see you tomorrow!", [c("Tschüss", "Tschüss", "bye (casual)", "interjection"), f("bis"), c("morgen", "morgen", "tomorrow", "adverb")]),
    ],
    questions: [
      q("gist", "What is the conversation about?", "Ordering a drink", ["Asking for directions", "Buying a train ticket", "Meeting a new teacher"], [2]),
      q("detail", "What does Jonas ask for?", "A coffee", ["A tea", "A water", "A sandwich"], [2]),
      q("detail", "What does Jonas say when Lena offers water?", "No, thanks", ["Yes, please", "A big one", "Later, maybe"], [4]),
      q("detail", "When will they see each other again?", "Tomorrow", ["Tonight", "Next week", "On Monday"], [7]),
    ],
  },
  "pt-BR": {
    title: "Breakfast at the Counter",
    setting: "It's early. Lucas walks up to the counter where Carla works.",
    speakers: [
      { name: "Carla", romanization: null, gender: "female" },
      { name: "Lucas", romanization: null, gender: "male" },
    ],
    lines: [
      line("Carla", "Bom dia! Tudo bem?", "Good morning! How are you?", [c("Bom", "Bom dia", "good morning", "phrase"), c("dia", "Bom dia", "good morning", "phrase"), c("Tudo", "tudo bem", "all good, how are you", "phrase"), c("bem", "tudo bem", "all good, how are you", "phrase")]),
      line("Lucas", "Tudo bem! Um café, por favor.", "All good! A coffee, please.", [
        c("Tudo", "tudo bem", "all good, how are you", "phrase"),
        c("bem", "tudo bem", "all good, how are you", "phrase"),
        f("Um"),
        c("café", "café", "coffee", "noun"),
        c("por", "Por favor", "please", "phrase"),
        c("favor", "Por favor", "please", "phrase"),
      ]),
      line("Carla", "Com açúcar?", "With sugar?", [f("Com"), c("açúcar", "açúcar", "sugar", "noun")]),
      line("Lucas", "Não, obrigado. E um pão de queijo.", "No, thanks. And a cheese bread.", [
        c("Não", "não", "no", "adverb"),
        c("obrigado", "Obrigado", "thank you", "interjection"),
        f("E"),
        f("um"),
        c("pão", "pão", "bread", "noun"),
        f("de"),
        c("queijo", "queijo", "cheese", "noun"),
      ]),
      line("Carla", "Aqui está. Bom apetite!", "Here you go. Enjoy!", [c("Aqui", "aqui", "here", "adverb"), c("está", "estar", "to be", "verb"), c("Bom", "bom", "good", "adjective"), c("apetite", "apetite", "appetite", "noun")]),
      line("Lucas", "Obrigado! Tchau!", "Thanks! Bye!", [c("Obrigado", "Obrigado", "thank you", "interjection"), c("Tchau", "Tchau", "bye (casual)", "interjection")]),
      line("Carla", "Tchau, até amanhã!", "Bye, see you tomorrow!", [c("Tchau", "Tchau", "bye (casual)", "interjection"), f("até"), c("amanhã", "amanhã", "tomorrow", "adverb")]),
    ],
    questions: [
      q("gist", "What is Lucas doing?", "Ordering breakfast", ["Asking for directions", "Buying a bus ticket", "Calling a friend"], [2, 4]),
      q("detail", "What does Lucas want to drink?", "A coffee", ["A juice", "A tea", "A glass of milk"], [2]),
      q("detail", "Does Lucas want sugar?", "No, thanks", ["Yes, a lot", "Yes, a little", "Only milk"], [4]),
      q("detail", "What does Lucas order to eat?", "A cheese bread", ["A cake", "A sandwich", "A banana"], [4]),
    ],
  },
  zh: {
    title: "Good Morning, Teacher",
    setting: "Li Ming meets Wang Li one morning.",
    speakers: [
      { name: "王丽", romanization: "Wáng Lì", gender: "female" },
      { name: "李明", romanization: "Lǐ Míng", gender: "male" },
    ],
    lines: [
      line("李明", "王老师，早上好！", "Good morning, Teacher Wang!", [n("王"), c("老师", "老师", "teacher", "noun", "lǎoshī"), c("早上好", "早上好", "good morning", "phrase", "zǎoshang hǎo")], {
        romanization: "Wáng lǎoshī, zǎoshang hǎo!",
        words: ["王", "老师", "早上好"],
      }),
      line("王丽", "早上好！请喝茶。", "Good morning! Please have some tea.", [c("早上好", "早上好", "good morning", "phrase", "zǎoshang hǎo"), c("请", "请", "please", "verb", "qǐng"), c("喝", "喝", "to drink", "verb", "hē"), c("茶", "茶", "tea", "noun", "chá")], {
        romanization: "Zǎoshang hǎo! Qǐng hē chá.",
        words: ["早上好", "请", "喝", "茶"],
      }),
      line("李明", "谢谢老师！", "Thank you, teacher!", [c("谢谢", "谢谢", "thank you", "verb", "xièxie"), c("老师", "老师", "teacher", "noun", "lǎoshī")], {
        romanization: "Xièxie lǎoshī!",
        words: ["谢谢", "老师"],
      }),
      line("王丽", "不客气。", "You're welcome.", [c("不客气", "不客气", "you're welcome", "phrase", "bú kèqi")], { romanization: "Bú kèqi.", words: ["不客气"] }),
      line("李明", "对不起，我明天不来。", "Sorry, I'm not coming tomorrow.", [
        c("对不起", "对不起", "sorry", "phrase", "duìbuqǐ"),
        c("我", "我", "I", "pronoun", "wǒ"),
        c("明天", "明天", "tomorrow", "noun", "míngtiān"),
        c("不", "不", "not", "adverb", "bù"),
        c("来", "来", "to come", "verb", "lái"),
      ], { romanization: "Duìbuqǐ, wǒ míngtiān bù lái.", words: ["对不起", "我", "明天", "不", "来"] }),
      line("王丽", "没关系。再见！", "That's okay. Goodbye!", [c("没关系", "没关系", "it's okay", "phrase", "méi guānxi"), c("再见", "再见", "goodbye", "phrase", "zàijiàn")], {
        romanization: "Méi guānxi. Zàijiàn!",
        words: ["没关系", "再见"],
      }),
      line("李明", "老师再见！", "Goodbye, teacher!", [c("老师", "老师", "teacher", "noun", "lǎoshī"), c("再见", "再见", "goodbye", "phrase", "zàijiàn")], {
        romanization: "Lǎoshī zàijiàn!",
        words: ["老师", "再见"],
      }),
    ],
    questions: [
      q("gist", "Who is Li Ming talking to?", "His teacher", ["His mother", "A waiter", "A doctor"], [1]),
      q("detail", "What does Ms. Wang offer Li Ming?", "Some tea", ["Some coffee", "A book", "Some water"], [2]),
      q("detail", "What does Li Ming say about tomorrow?", "He isn't coming", ["He will be late", "He will come early", "He has a test"], [5]),
      q("detail", "How does Ms. Wang answer his apology?", "That's okay", ["Thank you", "Good morning", "You're welcome"], [6]),
    ],
  },
  no: {
    title: "Coffee and a Bun",
    setting: "Lars walks up to the counter where Ingrid works.",
    speakers: [
      { name: "Ingrid", romanization: null, gender: "female" },
      { name: "Lars", romanization: null, gender: "male" },
    ],
    lines: [
      line("Ingrid", "God morgen!", "Good morning!", [c("God", "God morgen", "good morning", "phrase"), c("morgen", "God morgen", "good morning", "phrase")]),
      line("Lars", "Hei! En kaffe, takk.", "Hi! A coffee, please.", [c("Hei", "Hei", "hi", "interjection"), f("En"), c("kaffe", "kaffe", "coffee", "noun"), c("takk", "Takk", "thanks", "interjection")]),
      line("Ingrid", "Og en bolle?", "And a bun?", [f("Og"), f("en"), c("bolle", "bolle", "bun", "noun")]),
      line("Lars", "Ja, takk!", "Yes, please!", [c("Ja", "ja", "yes", "interjection"), c("takk", "Takk", "thanks", "interjection")]),
      line("Ingrid", "Vær så god.", "Here you go.", [c("Vær", "vær så god", "here you go", "phrase"), c("så", "vær så god", "here you go", "phrase"), c("god", "vær så god", "here you go", "phrase")]),
      line("Lars", "Tusen takk! Ha det!", "Thank you so much! Bye!", [c("Tusen", "Tusen takk", "thank you very much", "phrase"), c("takk", "Tusen takk", "thank you very much", "phrase"), c("Ha", "Ha det", "bye", "phrase"), c("det", "Ha det", "bye", "phrase")]),
      line("Ingrid", "Ha det bra!", "Bye, take care!", [c("Ha", "Ha det", "bye", "phrase"), c("det", "Ha det", "bye", "phrase"), c("bra", "bra", "good, well", "adverb")]),
    ],
    questions: [
      q("gist", "What is Lars doing?", "Ordering food and a drink", ["Asking the way", "Booking a hotel room", "Meeting an old friend"], [2, 4]),
      q("detail", "What does Lars order to drink?", "A coffee", ["A tea", "A juice", "A glass of milk"], [2]),
      q("detail", "What does Ingrid offer him?", "A bun", ["A sandwich", "Some water", "A cake"], [3]),
      q("detail", "What does Lars say to the offer?", "Yes, please", ["No, thanks", "Maybe later", "Only half"], [4]),
    ],
  },
  ko: {
    title: "No Milk Today",
    setting: "Minho walks up to the counter where Jisu works.",
    speakers: [
      { name: "지수", romanization: "Jisu", gender: "female" },
      { name: "민호", romanization: "Minho", gender: "male" },
    ],
    lines: [
      line("지수", "안녕하세요!", "Hello!", [c("안녕하세요", "안녕하세요", "hello (polite)", "phrase", "annyeonghaseyo")], { romanization: "Annyeonghaseyo!" }),
      line("민호", "안녕하세요. 커피 주세요.", "Hello. A coffee, please.", [
        c("안녕하세요", "안녕하세요", "hello (polite)", "phrase", "annyeonghaseyo"),
        c("커피", "커피", "coffee", "noun", "keopi"),
        c("주세요", "주세요", "please give me", "verb", "juseyo"),
      ], { romanization: "Annyeonghaseyo. Keopi juseyo." }),
      line("지수", "네, 여기 있어요.", "Sure, here you are.", [c("네", "네", "yes", "interjection", "ne"), c("여기", "여기", "here", "pronoun", "yeogi"), c("있어요", "있다", "to be there", "verb", "itda")], {
        romanization: "Ne, yeogi isseoyo.",
      }),
      line("민호", "감사합니다!", "Thank you!", [c("감사합니다", "감사합니다", "thank you (polite)", "phrase", "gamsahamnida")], { romanization: "Gamsahamnida!" }),
      line("지수", "아, 죄송합니다. 우유가 없어요.", "Oh, I'm sorry. We have no milk.", [
        c("아", "아", "oh", "interjection", "a"),
        c("죄송합니다", "죄송합니다", "I'm sorry (polite)", "phrase", "joesonghamnida"),
        c("우유가", "우유", "milk", "noun", "uyu"),
        c("없어요", "없다", "to not have", "verb", "eopda"),
      ], { romanization: "A, joesonghamnida. Uyuga eopseoyo." }),
      line("민호", "괜찮아요. 안녕히 계세요!", "That's fine. Goodbye!", [
        c("괜찮아요", "괜찮다", "to be okay", "adjective", "gwaenchanta"),
        c("안녕히", "안녕히 계세요", "goodbye (when you leave)", "phrase", "annyeonghi gyeseyo"),
        c("계세요", "안녕히 계세요", "goodbye (when you leave)", "phrase", "annyeonghi gyeseyo"),
      ], { romanization: "Gwaenchanayo. Annyeonghi gyeseyo!" }),
      line("지수", "안녕히 가세요!", "Goodbye!", [
        c("안녕히", "안녕히 가세요", "goodbye (to someone leaving)", "phrase", "annyeonghi gaseyo"),
        c("가세요", "안녕히 가세요", "goodbye (to someone leaving)", "phrase", "annyeonghi gaseyo"),
      ], { romanization: "Annyeonghi gaseyo!" }),
    ],
    questions: [
      q("gist", "Where does this conversation happen?", "At a café", ["At a school", "At a bank", "At a hospital"], [2]),
      q("detail", "What does Minho ask for?", "A coffee", ["A tea", "A juice", "Some water"], [2]),
      q("detail", "Why does Jisu say sorry?", "There is no milk", ["The coffee is cold", "The shop is closing", "She is late"], [5]),
      q("detail", "What does Minho say about the milk?", "That's fine", ["Then tea, please", "I'm sorry", "Thank you very much"], [6]),
    ],
  },
  ar: {
    title: "Coffee Without Sugar",
    setting: "Omar walks up to the counter and talks to Sara.",
    speakers: [
      { name: "سارة", romanization: "Sara", gender: "female" },
      { name: "عمر", romanization: "Omar", gender: "male" },
    ],
    lines: [
      line("عمر", "صباح الخير!", "Good morning!", [c("صباح", "صباح الخير", "good morning", "phrase", "sabah al-khayr"), c("الخير", "صباح الخير", "good morning", "phrase", "sabah al-khayr")], {
        romanization: "sabah al-khayr!",
      }),
      line("سارة", "صباح النور!", "Good morning to you!", [c("صباح", "صباح النور", "good morning (reply)", "phrase", "sabah an-nur"), c("النور", "صباح النور", "good morning (reply)", "phrase", "sabah an-nur")], {
        romanization: "sabah an-nur!",
      }),
      line("عمر", "قهوة، من فضلك.", "A coffee, please.", [c("قهوة", "قهوة", "coffee", "noun", "qahwa"), c("من", "من فضلك", "please", "phrase", "min fadlak"), c("فضلك", "من فضلك", "please", "phrase", "min fadlak")], {
        romanization: "qahwa, min fadliki.",
      }),
      line("سارة", "بالسكر؟", "With sugar?", [c("بالسكر", "سكر", "sugar", "noun", "sukkar")], { romanization: "bis-sukkar?" }),
      line("عمر", "لا، شكرًا.", "No, thank you.", [c("لا", "لا", "no", "particle", "la"), c("شكرًا", "شكرًا", "thank you", "interjection", "shukran")], { romanization: "la, shukran." }),
      line("سارة", "تفضل.", "Here you are.", [c("تفضل", "تفضل", "here you are", "verb", "tafaddal")], { romanization: "tafaddal." }),
      line("عمر", "شكرًا! مع السلامة.", "Thank you! Goodbye.", [
        c("شكرًا", "شكرًا", "thank you", "interjection", "shukran"),
        c("مع", "مع السلامة", "goodbye", "phrase", "ma'a as-salama"),
        c("السلامة", "مع السلامة", "goodbye", "phrase", "ma'a as-salama"),
      ], { romanization: "shukran! ma'a as-salama." }),
      line("سارة", "مع السلامة!", "Goodbye!", [c("مع", "مع السلامة", "goodbye", "phrase", "ma'a as-salama"), c("السلامة", "مع السلامة", "goodbye", "phrase", "ma'a as-salama")], {
        romanization: "ma'a as-salama!",
      }),
    ],
    questions: [
      q("gist", "Where are Omar and Sara?", "At a café", ["At a school", "At a hotel", "At a train station"], [3]),
      q("detail", "What does Omar ask for?", "A coffee", ["A tea", "A juice", "Some water"], [3]),
      q("detail", "Does Omar want sugar?", "No, thank you", ["Yes, a lot", "Yes, a little", "Only milk"], [5]),
      q("detail", "What time of day is it?", "Morning", ["Afternoon", "Evening", "Night"], [1]),
    ],
  },
};

/** The raw hand-written story for (language, unit), or null when there is none. */
export function getStarterStory(language: string, unitId: string): GeneratedStory | null {
  if (unitId !== STARTER_UNIT_ID) return null;
  return (STARTER_STORIES as Record<string, GeneratedStory>)[language] ?? null;
}

const validated = new Map<string, StoryContent | null>();

/** The starter story validated like a generated one (against the starter lesson's words). */
export function starterStoryContent(language: string, unitId: string): StoryContent | null {
  const raw = getStarterStory(language, unitId);
  if (!raw) return null;
  if (validated.has(language)) return validated.get(language) ?? null;
  const lesson = getStarterContent(language, unitId);
  const vocabulary = (lesson?.vocabulary ?? []).map((item) => ({ word: item.word, translation: item.translation, romanization: item.romanization, partOfSpeech: item.partOfSpeech }));
  const result = validateStoryContent(raw, { language, level: 1, vocabulary });
  validated.set(language, result.ok ? result.content : null);
  return result.ok ? result.content : null;
}
