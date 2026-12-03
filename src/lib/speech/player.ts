/**
 * The app's one audio element for read-aloud clips (browser only).
 *
 * iOS (Safari and every other iOS browser, which all use WebKit) only lets media start from inside a tap,
 * and treats an element that has played once from a tap as allowed afterwards. So: one shared element,
 * unlocked by the first tap anywhere, whose `play()` is always called synchronously in the tap handler
 * with the clip's URL as `src` (never after awaiting a fetch). Clips are fetched by the element itself;
 * ones already downloaded are kept as blob URLs for instant replays.
 */

export type ClipStatus = "idle" | "loading" | "playing";

export interface PlayerSnapshot {
  key: string | null;
  status: ClipStatus;
}

export interface PlayOptions {
  /** 0.5–1; slower playback keeps the pitch. */
  rate?: number;
  /** The clip could not be played (network, server error, unsupported); called once. */
  onFail?: () => void;
  /** The browser refused to start audio without a tap (autoplay); called once. */
  onBlocked?: () => void;
  /**
   * The clip played to its end (not stopped or replaced). Starting the next clip from here keeps using
   * the element a tap already unlocked, which is how a sequence plays on iOS.
   */
  onEnded?: () => void;
}

/** Long enough for a first-time generation (a few seconds) on a slow connection. */
const LOAD_TIMEOUT_MS = 30_000;
/** After this many failures in a row, clips are skipped for the rest of the page's life (device voice instead). */
const FAILURES_BEFORE_GIVING_UP = 3;
const MAX_BLOBS = 80;

let element: HTMLAudioElement | null = null;
let snapshot: PlayerSnapshot = { key: null, status: "idle" };
let current: { key: string; url: string; options: PlayOptions; token: number } | null = null;
let token = 0;
let loadTimer: ReturnType<typeof setTimeout> | null = null;
let consecutiveFailures = 0;
const failedUrls = new Set<string>();
const blobs = new Map<string, string>();
const prefetching = new Set<string>();
const listeners = new Set<() => void>();

function setSnapshot(next: PlayerSnapshot) {
  if (next.key === snapshot.key && next.status === snapshot.status) return;
  snapshot = next;
  listeners.forEach((listener) => listener());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSnapshot(): PlayerSnapshot {
  return snapshot;
}

const IDLE: PlayerSnapshot = { key: null, status: "idle" };
export function getServerSnapshot(): PlayerSnapshot {
  return IDLE;
}

function clearLoadTimer() {
  if (loadTimer) clearTimeout(loadTimer);
  loadTimer = null;
}

function setRate(audio: HTMLAudioElement, rate: number) {
  const media = audio as HTMLAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean };
  media.preservesPitch = true;
  media.webkitPreservesPitch = true;
  media.mozPreservesPitch = true;
  // Safari resets playbackRate to defaultPlaybackRate whenever a new source loads.
  audio.defaultPlaybackRate = rate;
  audio.playbackRate = rate;
}

function fail(failedToken: number) {
  if (!current || current.token !== failedToken) return;
  const { url, options } = current;
  current = null;
  clearLoadTimer();
  failedUrls.add(url);
  consecutiveFailures += 1;
  element?.pause();
  setSnapshot({ key: null, status: "idle" });
  options.onFail?.();
}

function getElement(): HTMLAudioElement {
  if (element) return element;
  const audio = new Audio();
  audio.preload = "auto";
  audio.setAttribute("playsinline", "");
  audio.addEventListener("playing", () => {
    if (!current) return;
    clearLoadTimer();
    consecutiveFailures = 0;
    setRate(audio, audio.defaultPlaybackRate);
    setSnapshot({ key: current.key, status: "playing" });
  });
  audio.addEventListener("waiting", () => {
    if (current) setSnapshot({ key: current.key, status: "loading" });
  });
  audio.addEventListener("ended", () => {
    if (!current) return;
    const { url, options } = current;
    current = null;
    setSnapshot({ key: null, status: "idle" });
    void keepForReplay(url);
    options.onEnded?.();
  });
  audio.addEventListener("error", () => {
    if (current && audio.src && audio.src === (blobs.get(current.url) ?? absolute(current.url))) fail(current.token);
  });
  element = audio;
  return audio;
}

function absolute(url: string): string {
  return new URL(url, window.location.href).href;
}

/** Whether clips are worth trying for this URL (it has not failed, and clips have not kept failing). */
export function canPlayClip(url: string): boolean {
  return typeof window !== "undefined" && consecutiveFailures < FAILURES_BEFORE_GIVING_UP && !failedUrls.has(url);
}

/** Starts the clip at `url` under `key`, replacing whatever was playing. Call it inside the tap handler. */
export function playClip(key: string, url: string, options: PlayOptions = {}): void {
  const audio = getElement();
  window.speechSynthesis?.cancel();
  clearLoadTimer();

  const source = blobs.get(url) ?? absolute(url);
  const myToken = ++token;
  current = { key, url, options, token: myToken };
  setRate(audio, Math.min(1, Math.max(0.5, options.rate ?? 1)));
  if (audio.src === source) {
    audio.currentTime = 0;
  } else {
    audio.src = source;
  }
  setSnapshot({ key, status: "loading" });
  loadTimer = setTimeout(() => fail(myToken), LOAD_TIMEOUT_MS);

  audio.play().catch((error: unknown) => {
    if (!current || current.token !== myToken) return;
    const name = error instanceof DOMException ? error.name : "";
    if (name === "AbortError") return;
    if (name === "NotAllowedError") {
      current = null;
      clearLoadTimer();
      setSnapshot({ key: null, status: "idle" });
      options.onBlocked?.();
      return;
    }
    fail(myToken);
  });
}

export function stopClip(key?: string): void {
  if (key !== undefined && snapshot.key !== key) return;
  current = null;
  clearLoadTimer();
  element?.pause();
  setSnapshot({ key: null, status: "idle" });
}

/** Marks a key as playing on the device voice, so buttons show one shared state. */
export function setDeviceSpeaking(key: string | null): void {
  if (key) {
    current = null;
    clearLoadTimer();
    element?.pause();
    setSnapshot({ key, status: "playing" });
  } else {
    setSnapshot({ key: null, status: "idle" });
  }
}

async function download(url: string, init: RequestInit): Promise<void> {
  if (blobs.has(url) || prefetching.has(url)) return;
  prefetching.add(url);
  try {
    const response = await fetch(url, { credentials: "same-origin", ...init });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("audio/")) return;
    const blob = await response.blob();
    if (blobs.size >= MAX_BLOBS) {
      const [oldest, objectUrl] = blobs.entries().next().value as [string, string];
      blobs.delete(oldest);
      URL.revokeObjectURL(objectUrl);
    }
    blobs.set(url, URL.createObjectURL(blob));
  } catch {
    // Only an optimisation.
  } finally {
    prefetching.delete(url);
  }
}

/** Downloads a clip that already exists (never asks the server to generate one), for an instant first tap. */
export function prefetchClip(url: string): void {
  if (typeof window === "undefined" || !canPlayClip(url)) return;
  void download(url, { headers: { "X-Clip-Prefetch": "1" } });
}

function keepForReplay(url: string) {
  return download(url, { headers: { "X-Clip-Prefetch": "1" } });
}

/** 10 ms of silence as a WAV blob URL. */
function silenceUrl(): string {
  const samples = 240;
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const ascii = (offset: number, text: string) => Array.from(text).forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24_000, true);
  view.setUint32(28, 48_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  return URL.createObjectURL(new Blob([view.buffer], { type: "audio/wav" }));
}

let unlockInstalled = false;

/**
 * On the first tap anywhere, plays a silent sound on the shared element (and an empty utterance for the
 * device voice) so later playback that starts outside a tap, like an intro card reading its word when it
 * appears, is allowed on iOS.
 */
export function installAudioUnlock(): void {
  if (unlockInstalled || typeof document === "undefined") return;
  unlockInstalled = true;
  const events = ["touchend", "click", "keydown"] as const;
  const unlock = () => {
    events.forEach((name) => document.removeEventListener(name, unlock, true));
    const audio = getElement();
    if (!audio.src && !current) {
      audio.src = silenceUrl();
      audio.play().then(
        () => audio.pause(),
        () => undefined
      );
    }
    try {
      const synth = window.speechSynthesis;
      if (synth && !synth.speaking) synth.speak(new SpeechSynthesisUtterance(""));
    } catch {
      // Device voice is only a fallback.
    }
  };
  events.forEach((name) => document.addEventListener(name, unlock, true));
}
