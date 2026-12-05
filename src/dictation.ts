import type { IntentLauncherResult } from 'expo-intent-launcher';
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

// Android RecognizerIntent가 인식 실패 원인을 activity 결과 코드로 전달한다.
const noMatch = 1;
const networkError = 4;

function recognitionFailure(resultCode: number): DictationError {
  if (resultCode === noMatch) return new DictationError('empty', emptyResultMessage);
  if (resultCode === networkError) {
    if (Platform.OS === 'android') return new DictationError('android-service', '음성 서비스에 연결하지 못했어요. 연결을 확인하거나 음성 입력 설정에서 한국어 서비스를 선택해 주세요.');
    return new DictationError('failed', '음성 서비스에 연결하지 못했어요. 연결을 확인하고 다시 받아써 주세요.');
  }
  return new DictationError('failed', '음성을 인식하지 못했어요. 받아쓰기를 다시 눌러 말씀해 주세요.');
}

async function dictateWithAndroidActivity(): Promise<string | null> {
  let launcher: typeof import('expo-intent-launcher');
  let result: IntentLauncherResult;
  try {
    // Load on demand so a build without the native module can still offer typed input.
    launcher = await import('expo-intent-launcher');
    result = await launcher.startActivityAsync('android.speech.action.RECOGNIZE_SPEECH', {
      extra: {
        'android.speech.extra.LANGUAGE': 'ko-KR',
        'android.speech.extra.LANGUAGE_MODEL': 'free_form',
        'android.speech.extra.MAX_RESULTS': 1,
      },
    });
  } catch {
    throw new DictationError('android-service', androidServiceMessage);
  }

  if (result.resultCode === launcher.ResultCode.Canceled) return null;
  if (result.resultCode !== launcher.ResultCode.Success) {
    throw recognitionFailure(result.resultCode);
  }

  const key = 'android.speech.extra.RESULTS';
  const extras = result.extra;
  const candidates = extras && typeof extras === 'object' && key in extras ? extras[key] : undefined;
  if (Array.isArray(candidates)) {
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    }
  }
  throw new DictationError('empty', emptyResultMessage);
}

type SpeechService = typeof ExpoSpeechRecognitionModule;
type Options = {
  signal?: AbortSignal;
  onListening?: (stop: () => void) => void;
  onPartial?: (words: string) => void;
  onSwitchToDevice?: () => void;
};

function serviceError(code: ExpoSpeechRecognitionErrorCode) {
  if (code === 'no-speech' || code === 'speech-timeout') return new DictationError('empty', emptyResultMessage);
  if (code === 'not-allowed') return new DictationError('unavailable', '받아쓰기를 사용하려면 마이크와 음성 인식 권한을 허용해 주세요.');
  if (Platform.OS === 'android' && (code === 'language-not-supported' || code === 'service-not-allowed')) {
    return new DictationError('android-service', androidServiceMessage);
  }
  if (code === 'language-not-supported') return new DictationError('unavailable', '이 기기의 음성 서비스에서 한국어를 사용할 수 없어요. 글자로 써 주세요.');
  if (code === 'network') return recognitionFailure(networkError);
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
    if (Platform.OS === 'android') return dictateWithAndroidActivity();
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
    return installed ? listen(service, options, true) : dictateWithAndroidActivity();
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

function listen(recognizer: SpeechService, { signal, onListening, onPartial }: Options, onDevice = false): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const listeners: { remove: () => void }[] = [];
    let words = '';
    let finished = false;
    let started = false;
    let timeout = setTimeout(expire, 12_000);
    function abortMicrophone() {
      try { recognizer.abort(); } catch { /* The system may already have closed the recognizer. */ }
    }
    function expire() {
      if (finished) return;
      settle(words || new DictationError('empty', emptyResultMessage));
      abortMicrophone();
    }
    function settle(result: string | null | DictationError) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort', cancel);
      for (const listener of listeners) listener.remove();
      if (result instanceof DictationError) reject(result);
      else resolve(result);
    }
    function cancel() {
      settle(null);
      abortMicrophone();
    }
    signal?.addEventListener('abort', cancel, { once: true });
    try {
      listeners.push(recognizer.addListener('start', () => {
        if (finished) return;
        started = true;
        clearTimeout(timeout);
        timeout = setTimeout(expire, 60_000);
        onListening?.(() => {
          if (finished) return;
          clearTimeout(timeout);
          timeout = setTimeout(expire, 4_000);
          try { recognizer.stop(); } catch { expire(); }
        });
      }));
      listeners.push(recognizer.addListener('result', event => {
        if (finished) return;
        const text = event.results[0]?.transcript.trim();
        if (text) {
          words = text;
          onPartial?.(text);
        }
      }));
      listeners.push(recognizer.addListener('error', event => settle(event.error === 'aborted' ? null : serviceError(event.error))));
      listeners.push(recognizer.addListener('end', () => {
        if (started || words) settle(words || new DictationError('empty', emptyResultMessage));
      }));
      recognizer.start({
        lang: 'ko-KR', continuous: false, interimResults: true, maxAlternatives: 1,
        ...(onDevice && { requiresOnDeviceRecognition: true }),
      });
    } catch {
      settle(serviceError('client'));
    }
  });
}
