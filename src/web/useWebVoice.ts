import { useCallback, useEffect, useRef, useState } from 'react';
import type { SpokenReply } from '../replyAudio';

type Recognition = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};
type VoiceWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

export function useWebVoice() {
  const recognizer = useRef<Recognition | null>(null);
  const actorRequest = useRef<AbortController | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState('');

  const cancel = useCallback(() => {
    actorRequest.current?.abort();
    actorRequest.current = null;
    const active = recognizer.current;
    recognizer.current = null;
    if (active) {
      active.onend = active.onerror = active.onresult = null;
      active.abort();
    }
    window.speechSynthesis?.cancel();
    setListening(false);
  }, []);
  useEffect(() => cancel, [cancel]);

  function dictate(onWords: (words: string) => void) {
    if (recognizer.current) { recognizer.current.stop(); return; }
    cancel();
    const browser = window as VoiceWindow;
    const Recognizer = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Recognizer) { setVoiceNotice('이 브라우저에서는 받아쓰기를 지원하지 않아요. 아래에 글을 써 주세요.'); return; }
    const active = new Recognizer();
    recognizer.current = active;
    active.lang = 'ko-KR';
    active.interimResults = false;
    active.onresult = event => {
      const words = Array.from(event.results, result => result[0]?.transcript ?? '').join(' ').trim();
      if (words) { onWords(words); setVoiceNotice('받아쓴 내용을 확인하고 보내세요.'); }
    };
    active.onerror = event => setVoiceNotice(event.error === 'not-allowed'
      ? '마이크 사용을 허용하거나 아래에 글을 써 주세요.' : '말을 인식하지 못했어요. 다시 말하거나 글을 써 주세요.');
    active.onend = () => { recognizer.current = null; setListening(false); };
    setVoiceNotice('');
    try { active.start(); setListening(true); }
    catch { cancel(); setVoiceNotice('마이크를 열 수 없어요. 아래에 글을 써 주세요.'); }
  }

  const read = useCallback((text: string, volume: number) => {
    actorRequest.current?.abort();
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setVoiceNotice('이 브라우저에서는 답변 읽기를 지원하지 않아요.');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'ko-KR';
    utterance.volume = volume;
    utterance.onerror = event => {
      if (event.error !== 'canceled' && event.error !== 'interrupted') setVoiceNotice('한국어 기기 음성을 사용할 수 없어요.');
    };
    window.speechSynthesis.speak(utterance);
  }, []);

  const readReply = useCallback(async (reply: SpokenReply, volume: number) => {
    if (reply.deviceOnly) { read(reply.text, volume); return; }
    cancel();
    const controller = new AbortController();
    actorRequest.current = controller;
    try {
      const { playReply } = await import('../replyAudio');
      if (!controller.signal.aborted) await playReply(reply, controller.signal, () => {});
    } catch {
      if (!controller.signal.aborted) {
        setVoiceNotice('캐릭터 음성을 받지 못해 기기 음성으로 읽어요.');
        read(reply.text, volume);
      }
    } finally {
      if (actorRequest.current === controller) actorRequest.current = null;
    }
  }, [cancel, read]);
  return { cancel, dictate, listening, read, readReply, voiceNotice, setVoiceNotice };
}
