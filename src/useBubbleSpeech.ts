import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { playReply, type SpokenReply } from './replyAudio';

type SpeechStatus = 'idle' | 'preparing' | 'speaking';

export function useBubbleSpeech(reply: SpokenReply | undefined, initialMuted: boolean, visible: boolean) {
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>('idle');
  const [muted, setMuted] = useState(initialMuted);
  const [speechError, setSpeechError] = useState('');
  const muteRef = useRef(initialMuted);
  const handled = useRef<string | undefined>(undefined);
  const active = useRef<AbortController | null>(null);

  const stopReading = useCallback(() => {
    const request = active.current;
    active.current = null;
    request?.abort();
    setSpeechStatus('idle');
    setSpeechError('');
  }, []);

  function toggleMute() {
    muteRef.current = !muteRef.current;
    setMuted(muteRef.current);
    if (muteRef.current) stopReading();
    return muteRef.current;
  }

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') stopReading();
    });
    return () => {
      subscription.remove();
      stopReading();
    };
  }, [stopReading]);

  useEffect(() => {
    if (!reply || handled.current === reply.id) return;
    // 음소거되었거나 화면이 닫혀 있던 답변도 처리한 것으로 남겨, 나중에 다시 합성하지 않는다.
    handled.current = reply.id;
    stopReading();
    if (!visible || muteRef.current || (AppState.currentState && AppState.currentState !== 'active')) return;

    const request = new AbortController();
    active.current = request;
    setSpeechStatus('preparing');
    const timer = setTimeout(() => {
      if (active.current !== request) return;
      stopReading();
      setSpeechError('음성 준비가 늦어지고 있어요. 답변은 글로 확인해 주세요.');
    }, 45_000);

    function onStart() {
      if (request.signal.aborted) return;
      clearTimeout(timer);
      setSpeechStatus('speaking');
    }
    request.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    void playReply(reply, request.signal, onStart).catch(error => {
      if (!request.signal.aborted) setSpeechError(error instanceof Error ? error.message : '답변을 읽지 못했어요.');
    }).finally(() => {
      clearTimeout(timer);
      if (active.current !== request) return;
      active.current = null;
      setSpeechStatus('idle');
    });
  }, [reply, visible, stopReading]);

  return { speechStatus, speechError, muted, toggleMute, stopReading };
}
