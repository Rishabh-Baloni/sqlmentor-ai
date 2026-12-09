'use client';

/** Optional, browser-native voice. No audio leaves the app except via the browser's own speech service. */
interface RecognitionLike {
  lang: string; interimResults: boolean; continuous: boolean; maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error?: string }) => void) | null;
  start(): void; stop(): void; abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

const ctor = (): RecognitionCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export const canListen = () => ctor() !== null;
export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/** One utterance per click (never continuous). Resolves with the transcript or rejects with a short reason. */
export function listenOnce(): { result: Promise<string>; stop: () => void } {
  const C = ctor();
  if (!C) return { result: Promise.reject(new Error('unsupported')), stop: () => {} };
  const rec = new C();
  rec.lang = navigator.language || 'en-US';
  rec.interimResults = false; rec.continuous = false; rec.maxAlternatives = 1;
  const result = new Promise<string>((resolve, reject) => {
    let text = '';
    rec.onresult = (e) => { text = e.results[0]?.[0]?.transcript ?? ''; };
    rec.onerror = (e) => reject(new Error(e.error ?? 'error'));
    rec.onend = () => resolve(text);
    rec.start();
  });
  return { result, stop: () => rec.stop() };
}

export function speak(text: string) {
  if (!canSpeak()) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/[`*#_]/g, ''));
  window.speechSynthesis.speak(u);
}
export const stopSpeaking = () => { if (canSpeak()) window.speechSynthesis.cancel(); };
