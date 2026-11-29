import { afterEach, describe, expect, it } from "vitest";
import { encodeMp3, findSpeech, levelGain, pcmToClip, prepareSpeech, readMp3Info } from "../audio";
import { assessTake, buildSpeechInstructions, classifySpeechText, estimateSyllables, maxSpeechMs, transcriptSimilarity } from "../instructions";
import { resolveClipRequest, speechVoiceVersion } from "../service";
import { normaliseRomanization, normaliseSpeechText, SPEECH_CLIP_FORMAT, speechClipUrl } from "../text";

const RATE = 24_000;

afterEach(() => {
  delete process.env.OPENAI_TTS_VOICE;
  delete process.env.OPENAI_TTS_MODEL;
});

/** `seconds` of a 220 Hz tone at `amplitude` (0..1), with `padding` seconds of silence on both sides. */
function tone(seconds: number, amplitude = 0.3, padding = 0): Int16Array {
  const pad = Math.round(padding * RATE);
  const length = Math.round(seconds * RATE);
  const out = new Int16Array(pad * 2 + length);
  for (let i = 0; i < length; i += 1) out[pad + i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / RATE) * amplitude * 32767);
  return out;
}

function toPcmBytes(samples: Int16Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  samples.forEach((value, index) => new DataView(bytes.buffer).setInt16(index * 2, value, true));
  return bytes;
}

describe("clip identity", () => {
  it("normalises text without losing what changes the reading", () => {
    expect(normaliseSpeechText("  Minha  mãe\n é Ana. ")).toBe("Minha mãe é Ana.");
    expect(normaliseSpeechText("mãe")).toBe("mãe");
    expect(normaliseSpeechText("Wo​her?")).toBe("Woher?");
    // Case and punctuation stay: "Sie" vs "sie", a question vs a statement.
    expect(normaliseSpeechText("Sie?")).not.toBe(normaliseSpeechText("sie."));
  });

  it("keeps a reading aid only for languages that show one", () => {
    expect(normaliseRomanization("zh", "  Nǐ  hǎo ")).toBe("nǐ hǎo");
    expect(normaliseRomanization("ar", "marḥaban")).toBe("marḥaban");
    expect(normaliseRomanization("de", "irrelevant")).toBeNull();
    expect(normaliseRomanization("zh", "")).toBeNull();
  });

  it("builds a stable URL with the format version", () => {
    const url = speechClipUrl({ language: "pt-BR", text: " mãe ", romanization: "ignored" });
    expect(url).toBe(`/api/speech?l=pt-BR&t=m%C3%A3e&v=${SPEECH_CLIP_FORMAT}`);
    expect(speechClipUrl({ language: "zh", text: "你好", romanization: "Nǐ hǎo" })).toContain("r=n%C7%90+h%C7%8Eo");
  });

  it("keys clips by language, normalised text, reading aid and voice version", () => {
    const key = (language: string, text: string, romanization?: string | null) => resolveClipRequest({ language, text, romanization })?.clipKey;
    expect(key("pt-BR", "mãe")).toMatch(/^[0-9a-f]{40}$/);
    expect(key("pt-BR", " mãe ")).toBe(key("pt-BR", "mãe"));
    expect(key("pt-BR", "mãe", "whatever")).toBe(key("pt-BR", "mãe"));
    expect(key("de", "Hallo")).not.toBe(key("no", "Hallo"));
    expect(key("zh", "行", "xíng")).not.toBe(key("zh", "行", "háng"));

    const before = key("de", "Hallo");
    process.env.OPENAI_TTS_VOICE = "cedar";
    expect(speechVoiceVersion()).toBe(`gpt-realtime-2.1-mini|cedar|${SPEECH_CLIP_FORMAT}`);
    expect(key("de", "Hallo")).not.toBe(before);
  });

  it("refuses what the app never reads aloud", () => {
    expect(resolveClipRequest({ language: "fr", text: "Bonjour" })).toBeNull();
    expect(resolveClipRequest({ language: "de", text: "   " })).toBeNull();
    expect(resolveClipRequest({ language: "de", text: "1234 !!" })).toBeNull();
    expect(resolveClipRequest({ language: "de", text: "a".repeat(601) })).toBeNull();
  });
});

describe("speech instructions", () => {
  it("tells words, questions and sentences apart", () => {
    expect(classifySpeechText("mãe", "pt-BR")).toBe("word");
    expect(classifySpeechText("Freut mich, Anna!", "de")).toBe("word");
    expect(classifySpeechText("Woher kommst du?", "de")).toBe("question");
    expect(classifySpeechText("你叫什么名字？", "zh")).toBe("question");
    expect(classifySpeechText("كيف حالك؟", "ar")).toBe("question");
    expect(classifySpeechText("Minha mãe é Ana.", "pt-BR")).toBe("sentence");
    expect(classifySpeechText("谢谢", "zh")).toBe("word");
    expect(classifySpeechText("我喜欢喝咖啡。", "zh")).toBe("sentence");
  });

  it("asks for the right native accent and ends with the text alone", () => {
    const pt = buildSpeechInstructions({ text: "mãe", language: "pt-BR" });
    expect(pt).toContain("Speak only Portuguese (Brazilian), with a neutral Brazilian Portuguese accent");
    expect(pt).toContain("never a European Portuguese accent");
    expect(pt).toContain("single word or a short phrase");
    expect(pt).toContain("do not switch to English");
    expect(pt.endsWith("# Text\nmãe")).toBe(true);

    expect(buildSpeechInstructions({ text: "Hei", language: "no" })).toContain("Norwegian Bokmål with a standard Eastern Norwegian (Oslo) accent");
    expect(buildSpeechInstructions({ text: "Hallo", language: "de" })).toContain("Hochdeutsch");
    expect(buildSpeechInstructions({ text: "안녕하세요", language: "ko" })).toContain("standard Seoul Korean");
    expect(buildSpeechInstructions({ text: "مرحبا", language: "ar" })).toContain("Modern Standard Arabic (fuṣḥā)");
  });

  it("reads questions without answering and uses the reading aid silently", () => {
    const question = buildSpeechInstructions({ text: "Woher kommst du?", language: "de" });
    expect(question).toContain("Do not answer it.");
    expect(question).not.toContain("single word");

    const zh = buildSpeechInstructions({ text: "你好", language: "zh", romanization: "nǐ hǎo" });
    expect(zh).toContain('Pinyin for the text: "nǐ hǎo". It shows the intended pronunciation, including the tones.');
    expect(zh).toContain("do not read it out");
    expect(zh).toContain("never Cantonese");
    // Nothing but the text follows the Text heading.
    expect(zh.split("# Text\n")[1]).toBe("你好");
  });
});

describe("take assessment", () => {
  it("estimates syllables per writing system", () => {
    expect(estimateSyllables("mãe", "pt-BR")).toBe(1);
    expect(estimateSyllables("Minha mãe é Ana.", "pt-BR")).toBe(6);
    expect(estimateSyllables("你好吗", "zh")).toBe(3);
    expect(estimateSyllables("감사합니다", "ko")).toBe(5);
  });

  it("accepts a plausible reading and rejects wrong lengths or a different transcript", () => {
    expect(assessTake({ text: "mãe", language: "pt-BR", speechMs: 600, transcript: "Mãe." }).ok).toBe(true);
    expect(assessTake({ text: "mãe", language: "pt-BR", speechMs: 600, transcript: null }).ok).toBe(true);
    expect(assessTake({ text: "mãe", language: "pt-BR", speechMs: 100, transcript: "mãe" })).toMatchObject({ ok: false, lengthPlausible: false });
    expect(assessTake({ text: "mãe", language: "pt-BR", speechMs: maxSpeechMs("mãe", "pt-BR") + 1, transcript: "mãe" }).reason).toContain("too long");
    // Said the word and its translation, or answered the question.
    expect(assessTake({ text: "mãe", language: "pt-BR", speechMs: 1200, transcript: "Mãe. Mother." })).toMatchObject({ ok: false, lengthPlausible: true });
    expect(assessTake({ text: "Woher kommst du?", language: "de", speechMs: 2000, transcript: "Ich komme aus Berlin." }).ok).toBe(false);
  });

  it("compares transcripts loosely", () => {
    expect(transcriptSimilarity("Ich bin 20 Jahre alt.", "Ich bin zwanzig Jahre alt.", "de")).toBeGreaterThan(0.6);
    expect(transcriptSimilarity("مَرْحَبًا", "مرحبا", "ar")).toBe(1);
    // Traditional transcript of Simplified text is the same reading; English is not.
    expect(transcriptSimilarity("谢谢", "謝謝", "zh")).toBe(1);
    expect(transcriptSimilarity("谢谢", "Thank you", "zh")).toBeLessThan(0.6);
    expect(transcriptSimilarity("谢谢", "謝謝你的幫助", "zh")).toBeLessThan(0.6);
    expect(transcriptSimilarity("你好！", "你好", "zh")).toBe(1);
  });
});

describe("audio processing", () => {
  it("finds the speech and levels it modestly", () => {
    const samples = tone(1, 0.05, 0.5);
    const span = findSpeech(samples);
    expect(span.start / RATE).toBeCloseTo(0.5, 1);
    expect(span.end / RATE).toBeCloseTo(1.5, 1);
    expect(levelGain(span)).toBeGreaterThan(2);
    expect(levelGain({ rms: 0.5, peak: 0.99 })).toBeLessThan(1);
    expect(levelGain({ rms: 0.0001, peak: 0.001 })).toBe(4);
  });

  it("trims long silences to short pads", () => {
    const prepared = prepareSpeech(tone(0.8, 0.3, 1.5));
    expect(prepared.speechMs).toBeGreaterThan(750);
    expect(prepared.speechMs).toBeLessThan(850);
    expect(prepared.samples.length / RATE).toBeCloseTo(0.8 + 0.12 + 0.22, 1);
    expect(prepareSpeech(new Int16Array(RATE)).samples.length).toBe(0);
  });

  it("encodes a compact MP3 whose frames add up to the input length", () => {
    const mp3 = encodeMp3(tone(2));
    expect(mp3[0]).toBe(0xff);
    const info = readMp3Info(mp3)!;
    expect(info).toMatchObject({ version: 2, sampleRate: 24_000, bitrateKbps: 48 });
    expect(Math.abs(info.durationMs - 2000)).toBeLessThan(120);
    expect(mp3.byteLength / 2).toBeLessThan(8 * 1024);
    expect(readMp3Info(new Uint8Array([1, 2, 3, 4]))).toBeNull();
  });

  it("turns raw model PCM into a finished clip", () => {
    const clip = pcmToClip(toPcmBytes(tone(1.2, 0.2, 0.7)))!;
    expect(clip.mimeType).toBe("audio/mpeg");
    expect(clip.speechMs).toBeGreaterThan(1100);
    expect(clip.durationMs).toBeGreaterThan(1400);
    expect(clip.durationMs).toBeLessThan(1700);
    expect(clip.data.byteLength).toBeLessThan(12_000);
    expect(pcmToClip(new Uint8Array(4800))).toBeNull();
  });
});

describe("short words", () => {
  it("accepts a lone short vowel", () => {
    expect(assessTake({ text: "e", language: "pt-BR", speechMs: 160, transcript: "e" }).ok).toBe(true);
    expect(assessTake({ text: "und", language: "de", speechMs: 200, transcript: "und" }).ok).toBe(true);
  });
});
