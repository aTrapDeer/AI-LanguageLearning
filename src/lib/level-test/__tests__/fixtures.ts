import { getUnitsForLevel, type CurriculumUnit } from "@/lib/curriculum";
import { validateLessonContent, type GeneratedLessonContent, type LessonContent } from "@/lib/lesson/content";
import { validateStoryContent, type StoryContent } from "@/lib/story/content";
import { chineseRestaurantStory, germanWorkStory } from "@/lib/story/__tests__/fixtures";
import type { UnitMaterial } from "../compose";

/** Distinct, valid lesson content for as many units of a level as a test needs, in German or Chinese. */

/** The level's first units: just enough material for a stage. */
export function testUnits(level: number): CurriculumUnit[] {
  return getUnitsForLevel(level).slice(0, 6);
}

const GERMAN: Array<[string, string]> = [
  ["Apfel", "apple"], ["Brot", "bread"], ["Kaffee", "coffee"], ["Tisch", "table"], ["Stuhl", "chair"], ["Lampe", "lamp"], ["Hund", "dog"], ["Katze", "cat"],
  ["Schule", "school"], ["Krankenhaus", "hospital"], ["Bank", "bank"], ["Laden", "shop"], ["Park", "park"], ["Bahnhof", "station"], ["Flughafen", "airport"], ["Restaurant", "restaurant"],
  ["Reis", "rice"], ["Nudeln", "noodles"], ["Milch", "milk"], ["Saft", "juice"], ["Ei", "egg"], ["Melone", "melon"], ["Banane", "banana"], ["Trauben", "grapes"],
  ["Kleid", "dress"], ["Hose", "trousers"], ["Hut", "hat"], ["Schuh", "shoe"], ["Tasche", "bag"], ["Handy", "phone"], ["Computer", "computer"], ["Fernseher", "television"],
  ["Fenster", "window"], ["Zimmer", "room"], ["Küche", "kitchen"], ["Garten", "garden"], ["Lehrer", "teacher"], ["Schüler", "pupil"], ["Arzt", "doctor"], ["Freund", "friend"],
  ["Mutter", "mother"], ["Vater", "father"], ["Bruder", "brother"], ["Schwester", "sister"], ["Onkel", "uncle"], ["Tante", "aunt"], ["Opa", "grandpa"], ["Oma", "grandma"],
];

const CHINESE: Array<[string, string, string]> = [
  ["苹果", "apple", "píngguǒ"], ["面包", "bread", "miànbāo"], ["咖啡", "coffee", "kāfēi"], ["桌子", "table", "zhuōzi"], ["椅子", "chair", "yǐzi"], ["电灯", "lamp", "diàndēng"], ["小狗", "puppy", "xiǎogǒu"], ["小猫", "kitten", "xiǎomāo"],
  ["学校", "school", "xuéxiào"], ["医院", "hospital", "yīyuàn"], ["银行", "bank", "yínháng"], ["商店", "shop", "shāngdiàn"], ["公园", "park", "gōngyuán"], ["车站", "station", "chēzhàn"], ["机场", "airport", "jīchǎng"], ["饭店", "restaurant", "fàndiàn"],
  ["米饭", "rice", "mǐfàn"], ["面条", "noodles", "miàntiáo"], ["牛奶", "milk", "niúnǎi"], ["果汁", "juice", "guǒzhī"], ["鸡蛋", "egg", "jīdàn"], ["西瓜", "watermelon", "xīguā"], ["香蕉", "banana", "xiāngjiāo"], ["葡萄", "grapes", "pútáo"],
  ["衣服", "clothes", "yīfu"], ["裤子", "trousers", "kùzi"], ["帽子", "hat", "màozi"], ["鞋子", "shoes", "xiézi"], ["书包", "schoolbag", "shūbāo"], ["手机", "phone", "shǒujī"], ["电脑", "computer", "diànnǎo"], ["电视", "television", "diànshì"],
  ["窗户", "window", "chuānghu"], ["房间", "room", "fángjiān"], ["厨房", "kitchen", "chúfáng"], ["花园", "garden", "huāyuán"], ["老师", "teacher", "lǎoshī"], ["学生", "student", "xuésheng"], ["医生", "doctor", "yīshēng"], ["朋友", "friend", "péngyou"],
  ["妈妈", "mum", "māma"], ["爸爸", "dad", "bàba"], ["哥哥", "older brother", "gēge"], ["姐姐", "older sister", "jiějie"], ["叔叔", "uncle", "shūshu"], ["阿姨", "aunt", "āyí"], ["爷爷", "grandpa", "yéye"], ["奶奶", "grandma", "nǎinai"],
];

function germanContent(unitIndex: number): GeneratedLessonContent {
  const words = GERMAN.slice(unitIndex * 8, unitIndex * 8 + 8);
  return {
    title: `Unit ${unitIndex + 1}`,
    vocabulary: words.map(([word, translation]) => ({
      word,
      translation,
      romanization: null,
      partOfSpeech: "noun",
      alternatives: [],
      example: `Ich sehe ${word}.`,
      exampleTranslation: `I see the ${translation}.`,
      exampleRomanization: null,
      picture: null,
    })),
    sentences: words.slice(0, 5).map(([word, translation], index) => ({
      text: `${["Ich", "Du", "Wir", "Sie", "Ihr"][index]} ${["sehe", "siehst", "sehen", "sehen", "seht"][index]} heute ${word}.`,
      translation: `${["I", "You", "We", "They", "You all"][index]} see the ${translation} today.`,
      romanization: null,
      words: [],
      focusWord: word,
      alternatives: [],
      tags: [],
    })),
    tip: { title: "Tip", body: "Nouns are capitalised." },
    culture: "",
  };
}

function chineseContent(unitIndex: number): GeneratedLessonContent {
  const words = CHINESE.slice(unitIndex * 8, unitIndex * 8 + 8);
  const subjects: Array<[string, string, string]> = [["我", "I", "wǒ"], ["你", "you", "nǐ"], ["他", "he", "tā"], ["她", "she", "tā"], ["我们", "we", "wǒmen"]];
  return {
    title: `Unit ${unitIndex + 1}`,
    vocabulary: words.map(([word, translation, romanization]) => ({
      word,
      translation,
      romanization,
      partOfSpeech: "noun",
      alternatives: [],
      example: `我有${word}。`,
      exampleTranslation: `I have a ${translation}.`,
      exampleRomanization: `wǒ yǒu ${romanization}`,
      picture: null,
    })),
    sentences: words.slice(0, 5).map(([word, translation, romanization], index) => {
      const [subject, english, subjectPinyin] = subjects[index];
      return {
        text: `${subject}今天看见${word}了。`,
        translation: `${english} saw the ${translation} today.`,
        romanization: `${subjectPinyin} jīntiān kànjiàn ${romanization} le`,
        words: [subject, "今天", "看见", word, "了"],
        focusWord: word,
        alternatives: [],
        tags: [],
      };
    }),
    tip: { title: "Tip", body: "了 marks a completed action." },
    culture: "",
  };
}

export function lessonFor(language: "de" | "zh", unitIndex: number): LessonContent {
  const raw = language === "de" ? germanContent(unitIndex) : chineseContent(unitIndex);
  const result = validateLessonContent(raw, language);
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.content;
}

export function levelMaterial(language: "de" | "zh", level: number): UnitMaterial[] {
  return testUnits(level).map((unit, index) => ({ unit: { id: unit.id, title: unit.title }, lessons: [lessonFor(language, index)] }));
}

export function storyFor(language: "de" | "zh", level = 3): StoryContent {
  const result = validateStoryContent(language === "de" ? germanWorkStory() : chineseRestaurantStory(), { language, level });
  if (!result.ok) throw new Error(result.errors.join("; "));
  return result.content;
}
