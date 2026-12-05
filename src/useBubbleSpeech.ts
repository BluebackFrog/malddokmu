import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { playReply, type SpokenReply } from './replyAudio';
import type { VoiceSettings } from './useVoiceSettings';

type SpeechStatus = 'idle' | 'preparing' | 'speaking';

export function useBubbleSpeech(reply: SpokenReply | undefined, { autoRead, volume }: VoiceSettings, visible: boolean) {
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>('idle');
  const [failure, setFailure] = useState<{ message: string; replyId: string; deviceOnly: boolean }>();
  const handled = useRef<string | undefined>(undefined);
  const active = useRef<AbortController | null>(null);
  const enabled = autoRead && volume > 0 && visible;

  const stopReading = useCallback(() => {
    const request = active.current;
    active.current = null;
    request?.abort();
    setSpeechStatus('idle');
    setFailure(undefined);
  }, []);

  useEffect(() => {
    if (!enabled && active.current) stopReading();
  }, [enabled, stopReading]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active' && active.current) stopReading();
    });
    return () => {
      subscription.remove();
      stopReading();
    };
  }, [stopReading]);

  const startReading = useCallback((next: SpokenReply, playbackVolume: number) => {
    const request = new AbortController();
    active.current = request;
    const source = { replyId: next.id, deviceOnly: next.deviceOnly };
    const timer = setTimeout(() => {
      if (active.current !== request) return;
      stopReading();
      setFailure({ ...source, message: '음성 준비가 늦어지고 있어요.' });
    }, 45_000);

    function onStart() {
      if (request.signal.aborted) return;
      clearTimeout(timer);
      setSpeechStatus('speaking');
    }
    request.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    // A screen change can cancel this reply before a native player or paid TTS request starts.
    void Promise.resolve().then(() => {
      if (request.signal.aborted) return;
      setSpeechStatus('preparing');
      return playReply(next, request.signal, onStart, playbackVolume);
    }).catch(error => {
      if (!request.signal.aborted) setFailure({ ...source, message: error instanceof Error ? error.message : '답변을 읽지 못했어요.' });
    }).finally(() => {
      clearTimeout(timer);
      if (active.current !== request) return;
      active.current = null;
      setSpeechStatus('idle');
    });
  }, [stopReading]);

  useEffect(() => {
    if (!reply || handled.current === reply.id) return;
    // 음소거되었거나 화면이 닫혀 있던 답변도 처리한 것으로 남겨, 나중에 다시 합성하지 않는다.
    handled.current = reply.id;
    stopReading();
    if (!enabled || (AppState.currentState && AppState.currentState !== 'active')) return;
    startReading(reply, volume);
  }, [reply, enabled, volume, startReading, stopReading]);

  function readOnDevice() {
    if (!reply || failure?.replyId !== reply.id || handled.current !== reply.id || active.current || !enabled ||
        (AppState.currentState && AppState.currentState !== 'active')) return;
    stopReading();
    startReading({ ...reply, deviceOnly: true }, volume);
  }

  const currentFailure = enabled && reply && failure?.replyId === reply.id ? failure : undefined;
  return { speechStatus, speechError: currentFailure?.message ?? '', stopReading,
    deviceSpeechFailed: currentFailure?.deviceOnly === true, readOnDevice: currentFailure ? readOnDevice : undefined };
}
