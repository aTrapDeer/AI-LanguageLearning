import { getUnitsForLevel } from "@/lib/curriculum";
import type { SupportedLanguageCode } from "@/lib/language-config";
import type { GeneratedLessonContent } from "./content";

/**
 * Hand-written lessons for the very first unit (greetings) in every language, so a brand-new learner
 * always gets a complete, correct lesson even when generation is unavailable.
 *
 * Every sentence is tagged by hand with each word's dictionary form, so the very first lesson already
 * credits the words learners meet inside sentences (names and glue words are marked as such).
 *
 * No item has a picture: greetings and courtesy phrases can't be drawn without either text or a
 * scene that could mean several of them, and a misleading picture is worse than none.
 */

export const STARTER_UNIT_ID = getUnitsForLevel(1)[0].id;

type Vocab = GeneratedLessonContent["vocabulary"][number];
type Sentence = GeneratedLessonContent["sentences"][number];

function v(
  word: string,
  translation: string,
  partOfSpeech: string,
  example: [string, string, string?],
  extra: { romanization?: string; alternatives?: string[]; picture?: string } = {}
): Vocab {
  return {
    word,
    translation,
    romanization: extra.romanization ?? null,
    partOfSpeech,
    alternatives: extra.alternatives ?? [],
    example: example[0],
    exampleTranslation: example[1],
    exampleRomanization: example[2] ?? null,
    picture: extra.picture ?? null,
  };
}

type Tag = Sentence["tags"][number];

/** A content word: surface as written, dictionary form, English gloss, part of speech, reading aid. */
function c(surface: string, lemma: string, gloss: string, partOfSpeech: string, romanization: string | null = null): Tag {
  return { surface, lemma, romanization, gloss, partOfSpeech, kind: "content" };
}

/** A glue word (article, preposition, conjunction, particle): never tracked as vocabulary. */
function f(surface: string): Tag {
  return { surface, lemma: surface, romanization: null, gloss: "", partOfSpeech: "", kind: "function" };
}

/** A name. */
function n(surface: string): Tag {
  return { surface, lemma: surface, romanization: null, gloss: "", partOfSpeech: "name", kind: "name" };
}

function s(
  text: string,
  translation: string,
  focusWord: string | null,
  tags: Tag[],
  extra: { romanization?: string; words?: string[] } = {}
): Sentence {
  return { text, translation, romanization: extra.romanization ?? null, words: extra.words ?? [], focusWord, alternatives: [], tags };
}

const STARTER_CONTENT: Record<SupportedLanguageCode, GeneratedLessonContent> = {
  de: {
    title: "Hello & Goodbye",
    vocabulary: [
      v("Hallo", "hello", "interjection", ["Hallo, Anna!", "Hi, Anna!"]),
      v("Guten Morgen", "good morning", "phrase", ["Guten Morgen, Frau Schmidt!", "Good morning, Mrs. Schmidt!"]),
      v("Tschüss", "bye (casual)", "interjection", ["Danke und tschüss!", "Thanks and bye!"], { alternatives: ["Tschüs"] }),
      v("Auf Wiedersehen", "goodbye (formal)", "phrase", ["Auf Wiedersehen, Herr Weber!", "Goodbye, Mr. Weber!"]),
      v("Danke", "thank you", "interjection", ["Danke, das ist nett!", "Thanks, that's kind!"]),
      v("Bitte", "please", "adverb", ["Einen Kaffee, bitte.", "A coffee, please."]),
      v("Entschuldigung", "excuse me", "interjection", ["Entschuldigung, Herr Weber!", "Excuse me, Mr. Weber!"]),
    ],
    sentences: [
      s("Hallo, Anna!", "Hi, Anna!", "Hallo", [c("Hallo", "Hallo", "hello", "interjection"), n("Anna")]),
      s("Guten Morgen, Frau Schmidt!", "Good morning, Mrs. Schmidt!", "Guten Morgen", [
        c("Guten", "Guten Morgen", "good morning", "phrase"),
        c("Morgen", "Guten Morgen", "good morning", "phrase"),
        c("Frau", "Frau", "Mrs, woman", "noun"),
        n("Schmidt"),
      ]),
      s("Danke und tschüss!", "Thanks and bye!", "Tschüss", [
        c("Danke", "Danke", "thank you", "interjection"),
        f("und"),
        c("tschüss", "Tschüss", "bye (casual)", "interjection"),
      ]),
      s("Einen Kaffee, bitte.", "A coffee, please.", "Bitte", [f("Einen"), c("Kaffee", "Kaffee", "coffee", "noun"), c("bitte", "Bitte", "please", "adverb")]),
      s("Entschuldigung, Herr Weber!", "Excuse me, Mr. Weber!", "Entschuldigung", [
        c("Entschuldigung", "Entschuldigung", "excuse me", "interjection"),
        c("Herr", "Herr", "Mr, gentleman", "noun"),
        n("Weber"),
      ]),
      s("Auf Wiedersehen und danke!", "Goodbye and thank you!", "Auf Wiedersehen", [
        c("Auf", "Auf Wiedersehen", "goodbye (formal)", "phrase"),
        c("Wiedersehen", "Auf Wiedersehen", "goodbye (formal)", "phrase"),
        f("und"),
        c("danke", "Danke", "thank you", "interjection"),
      ]),
    ],
    tip: {
      title: "Formal or casual?",
      body: "Use Hallo and Tschüss with friends. With strangers, in shops or at work, say Guten Morgen or Guten Tag and Auf Wiedersehen, and address people as Herr or Frau plus their last name.",
    },
    culture:
      "Germans usually greet shop staff with “Guten Tag” when they walk in and say “Tschüss” or “Auf Wiedersehen” on the way out — leaving without a word can come across as rude.",
  },
  "pt-BR": {
    title: "Hello & Goodbye",
    vocabulary: [
      v("Oi", "hi", "interjection", ["Oi, Ana! Tudo bem?", "Hi, Ana! How are you?"]),
      v("Bom dia", "good morning", "phrase", ["Bom dia, dona Maria!", "Good morning, Mrs. Maria!"]),
      v("Boa noite", "good evening", "phrase", ["Boa noite, pessoal!", "Good evening, everyone!"]),
      v("Tchau", "bye (casual)", "interjection", ["Obrigado e tchau!", "Thanks and bye!"]),
      v("Obrigado", "thank you", "interjection", ["Muito obrigado!", "Thank you very much!"], { alternatives: ["Obrigada"] }),
      v("Por favor", "please", "phrase", ["Um café, por favor.", "A coffee, please."]),
      v("Desculpa", "sorry", "interjection", ["Desculpa, Pedro!", "Sorry, Pedro!"]),
    ],
    sentences: [
      s("Oi, Ana! Tudo bem?", "Hi, Ana! How are you?", "Oi", [
        c("Oi", "Oi", "hi", "interjection"),
        n("Ana"),
        c("Tudo", "tudo bem", "all good, how are you", "phrase"),
        c("bem", "tudo bem", "all good, how are you", "phrase"),
      ]),
      s("Bom dia, dona Maria!", "Good morning, Mrs. Maria!", "Bom dia", [
        c("Bom", "Bom dia", "good morning", "phrase"),
        c("dia", "Bom dia", "good morning", "phrase"),
        c("dona", "dona", "Mrs, madam", "noun"),
        n("Maria"),
      ]),
      s("Boa noite, pessoal!", "Good evening, everyone!", "Boa noite", [
        c("Boa", "Boa noite", "good evening", "phrase"),
        c("noite", "Boa noite", "good evening", "phrase"),
        c("pessoal", "pessoal", "everyone, folks", "noun"),
      ]),
      s("Obrigado e tchau!", "Thanks and bye!", "Tchau", [
        c("Obrigado", "Obrigado", "thank you", "interjection"),
        f("e"),
        c("tchau", "Tchau", "bye (casual)", "interjection"),
      ]),
      s("Um café, por favor.", "A coffee, please.", "Por favor", [
        f("Um"),
        c("café", "café", "coffee", "noun"),
        c("por", "Por favor", "please", "phrase"),
        c("favor", "Por favor", "please", "phrase"),
      ]),
      s("Desculpa, Pedro!", "Sorry, Pedro!", "Desculpa", [c("Desculpa", "Desculpa", "sorry", "interjection"), n("Pedro")]),
    ],
    tip: {
      title: "Obrigado or obrigada?",
      body: "“Thank you” agrees with the speaker: men say obrigado, women say obrigada. Oi and tchau are casual; bom dia, boa tarde and boa noite work with anyone.",
    },
    culture:
      "Brazilians often greet friends with a hug or a kiss on the cheek, and “Tudo bem?” (all good?) is used almost like hello — the usual answer is simply “Tudo!”",
  },
  zh: {
    title: "Hello & Goodbye",
    vocabulary: [
      v("你好", "hello", "phrase", ["你好，请喝茶。", "Hi, please have some tea.", "Nǐ hǎo, qǐng hē chá."], { romanization: "nǐ hǎo" }),
      v("您好", "hello (polite)", "phrase", ["老师，您好！", "Hello, teacher!", "Lǎoshī, nín hǎo!"], { romanization: "nín hǎo" }),
      v("早上好", "good morning", "phrase", ["王老师，早上好！", "Good morning, Teacher Wang!", "Wáng lǎoshī, zǎoshang hǎo!"], {
        romanization: "zǎoshang hǎo",
      }),
      v("再见", "goodbye", "phrase", ["再见，明天见！", "Goodbye, see you tomorrow!", "Zàijiàn, míngtiān jiàn!"], { romanization: "zàijiàn" }),
      v("谢谢", "thank you", "verb", ["谢谢你！", "Thank you!", "Xièxie nǐ!"], { romanization: "xièxie" }),
      v("不客气", "you're welcome", "phrase", ["谢谢！不客气。", "Thank you! — You're welcome.", "Xièxie! Bú kèqi."], { romanization: "bú kèqi" }),
      v("对不起", "sorry", "phrase", ["对不起！没关系。", "Sorry! — That's okay.", "Duìbuqǐ! Méi guānxi."], { romanization: "duìbuqǐ" }),
      v("请", "please", "verb", ["请坐。", "Please sit down.", "Qǐng zuò."], { romanization: "qǐng" }),
    ],
    sentences: [
      s("老师，您好！", "Hello, teacher!", "您好", [c("老师", "老师", "teacher", "noun", "lǎoshī"), c("您好", "您好", "hello (polite)", "phrase", "nín hǎo")], {
        romanization: "Lǎoshī, nín hǎo!",
        words: ["老师", "您好"],
      }),
      s("王老师，早上好！", "Good morning, Teacher Wang!", "早上好", [n("王"), c("老师", "老师", "teacher", "noun", "lǎoshī"), c("早上好", "早上好", "good morning", "phrase", "zǎoshang hǎo")], {
        romanization: "Wáng lǎoshī, zǎoshang hǎo!",
        words: ["王", "老师", "早上好"],
      }),
      s("谢谢！不客气。", "Thank you! — You're welcome.", "不客气", [c("谢谢", "谢谢", "thank you", "verb", "xièxie"), c("不客气", "不客气", "you're welcome", "phrase", "bú kèqi")], {
        romanization: "Xièxie! Bú kèqi.",
        words: ["谢谢", "不客气"],
      }),
      s("对不起！没关系。", "Sorry! — That's okay.", "对不起", [c("对不起", "对不起", "sorry", "phrase", "duìbuqǐ"), c("没关系", "没关系", "it's okay", "phrase", "méi guānxi")], {
        romanization: "Duìbuqǐ! Méi guānxi.",
        words: ["对不起", "没关系"],
      }),
      s("再见，明天见！", "Goodbye, see you tomorrow!", "再见", [c("再见", "再见", "goodbye", "phrase", "zàijiàn"), c("明天", "明天", "tomorrow", "noun", "míngtiān"), c("见", "见", "to see", "verb", "jiàn")], {
        romanization: "Zàijiàn, míngtiān jiàn!",
        words: ["再见", "明天", "见"],
      }),
      s("你好，请喝茶。", "Hi, please have some tea.", "请", [c("你好", "你好", "hello", "phrase", "nǐ hǎo"), c("请", "请", "please", "verb", "qǐng"), c("喝", "喝", "to drink", "verb", "hē"), c("茶", "茶", "tea", "noun", "chá")], {
        romanization: "Nǐ hǎo, qǐng hē chá.",
        words: ["你好", "请", "喝", "茶"],
      }),
      s("谢谢你，再见！", "Thank you, goodbye!", "谢谢", [c("谢谢", "谢谢", "thank you", "verb", "xièxie"), c("你", "你", "you", "pronoun", "nǐ"), c("再见", "再见", "goodbye", "phrase", "zàijiàn")], {
        romanization: "Xièxie nǐ, zàijiàn!",
        words: ["谢谢", "你", "再见"],
      }),
    ],
    tip: {
      title: "Be polite with 您",
      body: "Use 您 (nín) instead of 你 (nǐ) to show respect to elders, teachers and strangers: 您好 is the respectful hello. Titles come after the surname: 王老师 is “Teacher Wang”.",
    },
    culture:
      "Chinese speakers often greet people by their title — 老师 (teacher), 医生 (doctor) — and a traditional friendly greeting is 你吃了吗？ “Have you eaten?”",
  },
  no: {
    title: "Hello & Goodbye",
    vocabulary: [
      v("Hei", "hi", "interjection", ["Hei, Kari!", "Hi, Kari!"]),
      v("God morgen", "good morning", "phrase", ["God morgen, Ola!", "Good morning, Ola!"]),
      v("God kveld", "good evening", "phrase", ["God kveld, alle sammen!", "Good evening, everyone!"]),
      v("Ha det", "bye", "phrase", ["Ha det, vi ses!", "Bye, see you!"], { alternatives: ["Ha det bra"] }),
      v("Takk", "thanks", "interjection", ["Takk for maten!", "Thanks for the food!"]),
      v("Tusen takk", "thank you very much", "phrase", ["Tusen takk, Lise!", "Thank you so much, Lise!"]),
      v("Unnskyld", "excuse me", "interjection", ["Unnskyld, snakker du engelsk?", "Excuse me, do you speak English?"]),
    ],
    sentences: [
      s("Hei, Kari!", "Hi, Kari!", "Hei", [c("Hei", "Hei", "hi", "interjection"), n("Kari")]),
      s("God morgen, Ola!", "Good morning, Ola!", "God morgen", [c("God", "God morgen", "good morning", "phrase"), c("morgen", "God morgen", "good morning", "phrase"), n("Ola")]),
      s("Takk for maten!", "Thanks for the food!", "Takk", [c("Takk", "Takk", "thanks", "interjection"), f("for"), c("maten", "mat", "food", "noun")]),
      s("Unnskyld, snakker du engelsk?", "Excuse me, do you speak English?", "Unnskyld", [
        c("Unnskyld", "Unnskyld", "excuse me", "interjection"),
        c("snakker", "snakke", "to speak", "verb"),
        c("du", "du", "you", "pronoun"),
        c("engelsk", "engelsk", "English", "noun"),
      ]),
      s("Ha det, vi ses!", "Bye, see you!", "Ha det", [
        c("Ha", "Ha det", "bye", "phrase"),
        c("det", "Ha det", "bye", "phrase"),
        c("vi", "vi", "we", "pronoun"),
        c("ses", "ses", "to see each other", "verb"),
      ]),
      s("Tusen takk, Lise!", "Thank you so much, Lise!", "Tusen takk", [c("Tusen", "Tusen takk", "thank you very much", "phrase"), c("takk", "Tusen takk", "thank you very much", "phrase"), n("Lise")]),
      s("En kaffe, takk.", "A coffee, please.", "Takk", [f("En"), c("kaffe", "kaffe", "coffee", "noun"), c("takk", "Takk", "thanks", "interjection")]),
    ],
    tip: {
      title: "Takk does the job of “please”",
      body: "Norwegian has no everyday word for “please”. When you order, just add takk: “En kaffe, takk.” Norwegians use first names and the informal du with almost everyone.",
    },
    culture:
      "After a meal Norwegians thank the host with “Takk for maten” (thanks for the food) — children say it to their parents at home, too.",
  },
  ko: {
    title: "Hello & Goodbye",
    vocabulary: [
      v("안녕하세요", "hello (polite)", "phrase", ["선생님, 안녕하세요!", "Hello, teacher!", "Seonsaengnim, annyeonghaseyo!"], {
        romanization: "annyeonghaseyo",
      }),
      v("안녕", "hi (casual)", "interjection", ["민수야, 안녕!", "Hi, Minsu!", "Minsuya, annyeong!"], { romanization: "annyeong" }),
      v("감사합니다", "thank you (polite)", "phrase", ["정말 감사합니다!", "Thank you so much!", "Jeongmal gamsahamnida!"], {
        romanization: "gamsahamnida",
      }),
      v("고마워", "thanks (casual)", "phrase", ["민수야, 고마워!", "Thanks, Minsu!", "Minsuya, gomawo!"], { romanization: "gomawo" }),
      v("죄송합니다", "I'm sorry (polite)", "phrase", ["늦어서 죄송합니다.", "I'm sorry I'm late.", "Neujeoseo joesonghamnida."], {
        romanization: "joesonghamnida",
      }),
      v("안녕히 가세요", "goodbye (to someone leaving)", "phrase", ["선생님, 안녕히 가세요!", "Goodbye, teacher! (as the teacher leaves)", "Seonsaengnim, annyeonghi gaseyo!"], {
        romanization: "annyeonghi gaseyo",
      }),
      v("안녕히 계세요", "goodbye (when you leave)", "phrase", ["안녕히 계세요!", "Goodbye! (as you leave)", "Annyeonghi gyeseyo!"], {
        romanization: "annyeonghi gyeseyo",
      }),
      v("주세요", "please give me", "verb", ["커피 주세요.", "Coffee, please.", "Keopi juseyo."], { romanization: "juseyo" }),
    ],
    sentences: [
      s("선생님, 안녕하세요!", "Hello, teacher!", "안녕하세요", [c("선생님", "선생님", "teacher", "noun", "seonsaengnim"), c("안녕하세요", "안녕하세요", "hello (polite)", "phrase", "annyeonghaseyo")], {
        romanization: "Seonsaengnim, annyeonghaseyo!",
      }),
      s("민수야, 안녕!", "Hi, Minsu!", "안녕", [n("민수야"), c("안녕", "안녕", "hi (casual)", "interjection", "annyeong")], { romanization: "Minsuya, annyeong!" }),
      s("정말 감사합니다!", "Thank you so much!", "감사합니다", [c("정말", "정말", "really", "adverb", "jeongmal"), c("감사합니다", "감사합니다", "thank you (polite)", "phrase", "gamsahamnida")], {
        romanization: "Jeongmal gamsahamnida!",
      }),
      s("늦어서 죄송합니다.", "I'm sorry I'm late.", "죄송합니다", [c("늦어서", "늦다", "to be late", "verb", "neutda"), c("죄송합니다", "죄송합니다", "I'm sorry (polite)", "phrase", "joesonghamnida")], {
        romanization: "Neujeoseo joesonghamnida.",
      }),
      s("커피 주세요.", "Coffee, please.", "주세요", [c("커피", "커피", "coffee", "noun", "keopi"), c("주세요", "주세요", "please give me", "verb", "juseyo")], {
        romanization: "Keopi juseyo.",
      }),
      s("민수야, 고마워!", "Thanks, Minsu!", "고마워", [n("민수야"), c("고마워", "고마워", "thanks (casual)", "phrase", "gomawo")], { romanization: "Minsuya, gomawo!" }),
      s("선생님, 안녕히 가세요!", "Goodbye, teacher! (as the teacher leaves)", "안녕히 가세요", [
        c("선생님", "선생님", "teacher", "noun", "seonsaengnim"),
        c("안녕히", "안녕히 가세요", "goodbye (to someone leaving)", "phrase", "annyeonghi gaseyo"),
        c("가세요", "안녕히 가세요", "goodbye (to someone leaving)", "phrase", "annyeonghi gaseyo"),
      ], {
        romanization: "Seonsaengnim, annyeonghi gaseyo!",
      }),
    ],
    tip: {
      title: "Polite endings",
      body: "Korean shows politeness in the word ending. 안녕하세요, 감사합니다 and 죄송합니다 are polite — use them with anyone you don't know well. Casual 안녕 and 고마워 are for close friends and people younger than you.",
    },
    culture:
      "Koreans say goodbye based on who is leaving: 안녕히 가세요 (“go in peace”) to the person who leaves, 안녕히 계세요 (“stay in peace”) to the person who stays. A small bow usually goes with a greeting.",
  },
  ar: {
    title: "Hello & Goodbye",
    vocabulary: [
      v("مرحبًا", "hello", "interjection", ["مرحبًا يا أحمد!", "Hello, Ahmad!", "marhaban ya Ahmad!"], { romanization: "marhaban" }),
      v("السلام عليكم", "peace be upon you", "phrase", ["السلام عليكم! وعليكم السلام.", "Peace be upon you! — And upon you be peace.", "as-salamu alaykum! wa alaykum as-salam."], {
        romanization: "as-salamu alaykum",
      }),
      v("صباح الخير", "good morning", "phrase", ["صباح الخير يا سارة!", "Good morning, Sara!", "sabah al-khayr ya Sara!"], {
        romanization: "sabah al-khayr",
      }),
      v("مع السلامة", "goodbye", "phrase", ["مع السلامة يا صديقي!", "Goodbye, my friend!", "ma'a as-salama ya sadiqi!"], {
        romanization: "ma'a as-salama",
      }),
      v("شكرًا", "thank you", "interjection", ["شكرًا يا سارة!", "Thank you, Sara!", "shukran ya Sara!"], { romanization: "shukran" }),
      v("عفوًا", "you're welcome", "interjection", ["شكرًا! عفوًا.", "Thank you! — You're welcome.", "shukran! afwan."], { romanization: "afwan" }),
      v("من فضلك", "please", "phrase", ["قهوة، من فضلك.", "Coffee, please.", "qahwa, min fadlak."], { romanization: "min fadlak" }),
    ],
    sentences: [
      s("مرحبًا يا أحمد!", "Hello, Ahmad!", "مرحبًا", [c("مرحبًا", "مرحبًا", "hello", "interjection", "marhaban"), f("يا"), n("أحمد")], { romanization: "marhaban ya Ahmad!" }),
      s("صباح الخير يا سارة!", "Good morning, Sara!", "صباح الخير", [
        c("صباح", "صباح الخير", "good morning", "phrase", "sabah al-khayr"),
        c("الخير", "صباح الخير", "good morning", "phrase", "sabah al-khayr"),
        f("يا"),
        n("سارة"),
      ], { romanization: "sabah al-khayr ya Sara!" }),
      s("السلام عليكم! وعليكم السلام.", "Peace be upon you! — And upon you be peace.", "السلام عليكم", [
        c("السلام", "السلام عليكم", "peace be upon you", "phrase", "as-salamu alaykum"),
        c("عليكم", "السلام عليكم", "peace be upon you", "phrase", "as-salamu alaykum"),
        c("وعليكم", "وعليكم السلام", "and upon you be peace", "phrase", "wa alaykum as-salam"),
        c("السلام", "وعليكم السلام", "and upon you be peace", "phrase", "wa alaykum as-salam"),
      ], {
        romanization: "as-salamu alaykum! wa alaykum as-salam.",
      }),
      s("شكرًا! عفوًا.", "Thank you! — You're welcome.", "عفوًا", [c("شكرًا", "شكرًا", "thank you", "interjection", "shukran"), c("عفوًا", "عفوًا", "you're welcome", "interjection", "afwan")], {
        romanization: "shukran! afwan.",
      }),
      s("قهوة، من فضلك.", "Coffee, please.", "من فضلك", [
        c("قهوة", "قهوة", "coffee", "noun", "qahwa"),
        c("من", "من فضلك", "please", "phrase", "min fadlak"),
        c("فضلك", "من فضلك", "please", "phrase", "min fadlak"),
      ], { romanization: "qahwa, min fadlak." }),
      s("مع السلامة يا صديقي!", "Goodbye, my friend!", "مع السلامة", [
        c("مع", "مع السلامة", "goodbye", "phrase", "ma'a as-salama"),
        c("السلامة", "مع السلامة", "goodbye", "phrase", "ma'a as-salama"),
        f("يا"),
        c("صديقي", "صديق", "friend", "noun", "sadiq"),
      ], { romanization: "ma'a as-salama ya sadiqi!" }),
      s("شكرًا يا سارة!", "Thank you, Sara!", "شكرًا", [c("شكرًا", "شكرًا", "thank you", "interjection", "shukran"), f("يا"), n("سارة")], { romanization: "shukran ya Sara!" }),
    ],
    tip: {
      title: "Answer peace with peace",
      body: "When someone says السلام عليكم (as-salamu alaykum), reply وعليكم السلام (wa alaykum as-salam) — “and upon you be peace”. مرحبًا (marhaban) is a friendly hello you can use with anyone.",
    },
    culture:
      "In much of the Arab world greetings take time: people ask about your health and family before getting down to business, and a handshake is given with the right hand.",
  },
};

/** Starter content for (language, unit), or null when there is none for that unit. */
export function getStarterContent(language: string, unitId: string): GeneratedLessonContent | null {
  if (unitId !== STARTER_UNIT_ID) {
    return null;
  }
  return (STARTER_CONTENT as Record<string, GeneratedLessonContent>)[language] ?? null;
}
