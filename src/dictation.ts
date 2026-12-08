import type { ExpoSpeechRecognitionErrorCode, ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { Platform } from 'react-native';

export class DictationError extends Error {
  constructor(readonly code: 'unavailable' | 'failed' | 'empty' | 'android-service', message: string) {
    super(message);
    this.name = 'DictationError';
  }
}

const emptyResultMessage = Platform.OS === 'android' ? '들린 말이 없어요. 받아쓰기를 다시 눌러 말씀해 주세요.' : '들린 말이 없어요. 다시 말씀하시거나 글자로 써 주세요.';
const androidServiceMessage = '현재 음성 서비스에서 한국어를 인식할 수 없어요. 음성 입력 설정에서 한국어를 지원하는 서비스를 선택하고 다시 받아써 주세요.';

// 말을 잠깐 쉬어도 같은 메시지로 이어 말할 수 있는 시간.
const endOfSpeechMs = 2_000;

type SpeechService = typeof ExpoSpeechRecognitionModule;
type Options = {
  signal?: AbortSignal;
  onListening?: (stop: () => void) => void;
  onSwitchToDevice?: () => void;
};

function serviceError(code: ExpoSpeechRecognitionErrorCode) {
  if (code === 'no-speech' || code === 'speech-timeout') return new DictationError('empty', emptyResultMessage);
  if (code === 'not-allowed') return new DictationError('unavailable', '받아쓰기를 사용하려면 마이크와 음성 인식 권한을 허용해 주세요.');
  if (Platform.OS === 'android' && (code === 'language-not-supported' || code === 'service-not-allowed')) {
    return new DictationError('android-service', androidServiceMessage);
  }
  if (code === 'language-not-supported') return new DictationError('unavailable', '이 기기의 음성 서비스에서 한국어를 사용할 수 없어요. 글자로 써 주세요.');
  if (code === 'network') {
    if (Platform.OS === 'android') return new DictationError('android-service', '음성 서비스에 연결하지 못했어요. 연결을 확인하거나 음성 입력 설정에서 한국어 서비스를 선택해 주세요.');
    return new DictationError('failed', '음성 서비스에 연결하지 못했어요. 연결을 확인하고 다시 받아써 주세요.');
  }
  return new DictationError('failed', '받아쓰기를 시작하거나 마치지 못했어요. 다시 말하거나 글자로 써 주세요.');
}

function loadSpeechService(): SpeechService | undefined {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Preserve the web tap's microphone activation while allowing builds without the native module.
    const speech = require('expo-speech-recognition') as typeof import('expo-speech-recognition');
    return speech.ExpoSpeechRecognitionModule;
  } catch { /* The installed app may predate the native module. */ }
}

export function canDownloadKoreanDictationPack(service = loadSpeechService()): boolean {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return false;
  try { return service?.supportsOnDeviceRecognition() === true; } catch { return false; }
}

export async function downloadKoreanDictationPack(): Promise<string> {
  const service = loadSpeechService();
  if (!service || !canDownloadKoreanDictationPack(service)) throw new Error('이 기기에서는 음성 입력 설정에서 한국어 서비스를 선택해 주세요.');
  const { status } = await service.androidTriggerOfflineModelDownload({ locale: 'ko-KR' });
  if (status === 'download_success') return '한국어 음성 팩이 준비됐어요. 다시 받아써 주세요.';
  if (status === 'download_scheduled') return '한국어 음성 팩 다운로드가 예약됐어요. 설치가 끝난 뒤 다시 받아써 주세요.';
  return '시스템 창에서 한국어 음성 팩 설치를 마치고 다시 받아써 주세요.';
}

export async function openAndroidDictationSettings() {
  const launcher = await import('expo-intent-launcher');
  await launcher.startActivityAsync(launcher.ActivityAction.VOICE_INPUT_SETTINGS);
}

async function hasInstalledKorean(service: SpeechService) {
  if (!canDownloadKoreanDictationPack(service)) return false;
  // Some vendor services never call Android's recognition-support callback.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const support = await Promise.race([
    service.getSupportedLocales({}).catch(() => undefined),
    new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 2_000); }),
  ]).finally(() => clearTimeout(timer));
  return support?.installedLocales.some(locale => /^ko(?:[-_]|$)/i.test(locale)) ?? false;
}

export async function dictateKorean(options: Options = {}): Promise<string | null> {
  const { signal } = options;
  if (signal?.aborted) return null;
  const service = loadSpeechService();
  const defaultAvailable = service?.isRecognitionAvailable();
  if (!service || (!defaultAvailable && !canDownloadKoreanDictationPack(service))) {
    if (Platform.OS === 'android') throw new DictationError('android-service', androidServiceMessage);
    throw new DictationError('unavailable', '이 기기나 브라우저에서 한국어 받아쓰기를 사용할 수 없어요. 글자로 써 주세요.');
  }
  if (Platform.OS !== 'web') {
    const permission = await service.requestPermissionsAsync().catch(() => undefined);
    if (signal?.aborted) return null;
    if (!permission?.granted) throw serviceError('not-allowed');
  }
  if (!defaultAvailable) {
    const installed = await hasInstalledKorean(service);
    if (signal?.aborted) return null;
    if (!installed) throw new DictationError('android-service', androidServiceMessage);
    return listen(service, options, true);
  }
  try {
    // Let the chosen Android service decide between network and local recognition.
    return await listen(service, options);
  } catch (error) {
    if (!(error instanceof DictationError) || error.code !== 'android-service') throw error;
    const installed = await hasInstalledKorean(service);
    if (signal?.aborted) return null;
    if (!installed) throw error;
    options.onSwitchToDevice?.();
    return listen(service, options, true);
  }
}

function listen(recognizer: SpeechService, { signal, onListening }: Options, onDevice = false): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const listeners: { remove: () => void }[] = [];
    const android = Platform.OS === 'android';
    const confirmed: string[] = [];
    let finished = false;
    let started = false;
    let stopping = false;
    let heardSpeech = false;
    let silenceTimer: ReturnType<typeof setTimeout> | undefined;
    let timeout = setTimeout(expire, 12_000);

    function abortMicrophone() {
      try { recognizer.abort(); } catch { /* The system may already have closed the recognizer. */ }
    }
    function finishWithConfirmedWords() {
      const words = confirmed.join(' ');
      settle(words || new DictationError('empty', emptyResultMessage));
    }
    function expire() {
      if (finished) return;
      finishWithConfirmedWords();
      abortMicrophone();
    }
    function settle(result: string | null | DictationError) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      clearTimeout(silenceTimer);
      signal?.removeEventListener('abort', cancel);
      for (const listener of listeners) listener.remove();
      if (result instanceof DictationError) reject(result);
      else resolve(result);
    }
    function cancel() {
      settle(null);
      abortMicrophone();
    }
    function stop() {
      if (finished || stopping) return;
      stopping = true;
      clearTimeout(timeout);
      clearTimeout(silenceTimer);
      timeout = setTimeout(expire, 4_000);
      try { recognizer.stop(); } catch { expire(); }
    }
    function markSpeech() {
      if (finished || stopping) return;
      heardSpeech = true;
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(stop, endOfSpeechMs);
    }

    signal?.addEventListener('abort', cancel, { once: true });
    try {
      listeners.push(recognizer.addListener('start', () => {
        if (finished) return;
        started = true;
        clearTimeout(timeout);
        timeout = setTimeout(stop, 60_000);
        onListening?.(stop);
      }));
      if (!android) {
        // iOS와 웹은 짧은 멈춤 사이에 확정된 구절도 같은 대화에 모은다.
        listeners.push(recognizer.addListener('speechstart', () => {
          heardSpeech = true;
          clearTimeout(silenceTimer);
          silenceTimer = undefined;
        }));
        if (Platform.OS === 'web') {
          listeners.push(recognizer.addListener('speechend', () => {
            if (heardSpeech && !silenceTimer) markSpeech();
          }));
        }
        if (Platform.OS === 'ios') {
          listeners.push(recognizer.addListener('volumechange', ({ value }) => {
            if (heardSpeech && value > 0) markSpeech();
          }));
        }
      }
      listeners.push(recognizer.addListener('result', event => {
        if (finished) return;
        const transcript = event.results[0]?.transcript.trim();
        if (!transcript) {
          if (android && event.isFinal) {
            clearTimeout(timeout);
            timeout = setTimeout(expire, 1_200);
          }
          return;
        }
        if (!android && (!event.isFinal || !silenceTimer)) markSpeech();
        if (!event.isFinal) return;
        confirmed.push(transcript);
        if (android) {
          // Android는 단일 발화가 확정되면 종료 이벤트를 더 기다리지 않는다.
          finishWithConfirmedWords();
          abortMicrophone();
        }
      }));
      listeners.push(recognizer.addListener('error', event => {
        if (event.error === 'no-speech' && confirmed.length) finishWithConfirmedWords();
        else settle(event.error === 'aborted' ? null : serviceError(event.error));
      }));
      listeners.push(recognizer.addListener('end', () => {
        if (started) finishWithConfirmedWords();
      }));
      recognizer.start({
        lang: 'ko-KR', continuous: !android, interimResults: !android, maxAlternatives: 1,
        ...(android && {
          androidIntentOptions: {
            // 한국어 인식기가 침묵 뒤 확정한 구절을 onSegmentResults로 돌려준다.
            ...(Number(Platform.Version) >= 33 && {
              EXTRA_SEGMENTED_SESSION: 'android.speech.extras.SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS' as const,
            }),
            EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: endOfSpeechMs,
            EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: endOfSpeechMs,
          },
        }),
        ...(Platform.OS === 'ios' && { volumeChangeEventOptions: { enabled: true, intervalMillis: 100 } }),
        ...(onDevice && { requiresOnDeviceRecognition: true }),
      });
    } catch {
      settle(serviceError('client'));
    }
  });
}
