import * as Speech from 'expo-speech';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';

async function openAndroidVoiceSettings() {
  try {
    await Linking.sendIntent('android.speech.tts.engine.INSTALL_TTS_DATA');
  } catch {
    Alert.alert('설정에서 한국어 음성을 찾아 주세요',
      '휴대전화 설정에서 ‘텍스트 음성 변환’을 검색해 한국어 음성 데이터를 설치해 주세요. 앱으로 돌아와 읽기 버튼을 다시 누르면 돼요.',
      [{ text: '닫기' }]);
  }
}

type SpeechStatus = 'idle' | 'preparing' | 'speaking';
type ReadRequest = { submitted: boolean; started: boolean; timer?: ReturnType<typeof setTimeout> };

export function useBubbleSpeech(text: string) {
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>('idle');
  const active = useRef<ReadRequest | null>(null);
  const pendingStop = useRef<Promise<void> | undefined>(undefined);

  const stopReading = useCallback(() => {
    const request = active.current;
    if (!request) return;
    clearTimeout(request.timer);
    active.current = null;
    setSpeechStatus('idle');
    if (request.submitted) {
      pendingStop.current = Speech.stop().catch(() => {
        // The native speech engine may already have shut down with the activity.
      });
    }
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') stopReading();
    });
    return () => {
      subscription.remove();
      stopReading();
    };
  }, [stopReading]);

  async function readBubble() {
    if (active.current) {
      stopReading();
      return;
    }
    const request: ReadRequest = { submitted: false, started: false };
    active.current = request;
    setSpeechStatus('preparing');

    // 음성 엔진이 응답하지 않을 때만 준비를 취소한다. 실제 낭독 시간은 제한하지 않는다.
    request.timer = setTimeout(() => {
      if (active.current !== request || request.started) return;
      stopReading();
      Alert.alert('읽기를 시작하지 못했어요', '기기 음성의 준비가 늦어지고 있어요. 잠시 뒤 읽기 버튼을 다시 눌러 주세요.',
        [{ text: '닫기' }]);
    }, 90_000);

    function markSpeaking() {
      if (active.current !== request || request.started) return;
      request.started = true;
      clearTimeout(request.timer);
      setSpeechStatus('speaking');
    }

    function finish() {
      if (active.current !== request) return;
      clearTimeout(request.timer);
      active.current = null;
      setSpeechStatus('idle');
    }

    function reportError() {
      if (active.current !== request) return;
      finish();
      if (Platform.OS === 'android') {
        Alert.alert('한국어로 읽을 수 없어요',
          '음성 설정에서 한국어 음성을 설치한 뒤, 돌아와서 읽기 버튼을 다시 눌러 주세요.',
          [
            { text: '닫기', style: 'cancel' },
            { text: '음성 설정 열기', onPress: openAndroidVoiceSettings },
          ]);
      } else {
        Alert.alert('한국어로 읽을 수 없어요', '기기의 음성 설정에서 한국어 읽기 음성을 확인한 뒤 다시 눌러 주세요.',
          [{ text: '닫기' }]);
      }
    }

    try {
      await pendingStop.current;
      if (active.current !== request) return;
      const options: Speech.SpeechOptions = { language: 'ko-KR' };
      if (Platform.OS === 'android') {
        const voices = await Speech.getAvailableVoicesAsync();
        if (active.current !== request) return;
        const korean = voices.filter(voice => /^ko(?:[-_]|$)/i.test(voice.language));
        const voice = korean.find(item => item.identifier.endsWith('-local')) ?? korean[0];
        if (!voice) {
          reportError();
          return;
        }
        // SDK 58's Android implementation passes this field to Locale.Builder.setLanguage.
        options.language = 'ko';
        options.voice = voice.identifier;
      }

      request.submitted = true;
      Speech.speak(text, { ...options, onStart: markSpeaking, onBoundary: markSpeaking, onDone: finish, onStopped: finish, onError: reportError });
    } catch {
      reportError();
    }
  }

  return { speechStatus, readBubble, stopReading };
}
