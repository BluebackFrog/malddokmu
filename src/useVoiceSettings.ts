import { useRef, useState } from 'react';
import { saveVoiceSettings, type ConversationArchive } from './conversationStorage';

export type VoiceSettings = { autoRead: boolean; volume: number };

export function useVoiceSettings(userId: string, initial: ConversationArchive, readFailed: boolean) {
  const [settings, setSettings] = useState<VoiceSettings>({ autoRead: !initial.speechMuted, volume: initial.speechVolume ?? 1 });
  const [error, setError] = useState('');
  const latest = useRef(settings);

  function change(next: VoiceSettings) {
    latest.current = next;
    setSettings(next);
    if (readFailed) {
      setError('기기 기록을 읽지 못해 음성 설정은 이번에만 적용돼요.');
      return;
    }
    void saveVoiceSettings(next.autoRead, next.volume, userId).then(
      () => { if (latest.current === next) setError(''); },
      () => { if (latest.current === next) setError('음성 설정을 기기에 저장하지 못했어요.'); },
    );
  }

  function setAutoRead(autoRead: boolean) {
    change({ ...latest.current, autoRead });
  }

  function setVolume(volume: number) {
    if (Number.isFinite(volume)) change({ ...latest.current, volume: Math.max(0, Math.min(1, volume)) });
  }

  return { ...settings, setAutoRead, setVolume, error };
}
