import type { IntentLauncherResult } from 'expo-intent-launcher';
import { Platform } from 'react-native';

export class DictationError extends Error {
  constructor(readonly code: 'unavailable' | 'failed' | 'empty', message: string) {
    super(message);
    this.name = 'DictationError';
  }
}

const emptyResultMessage = '들린 말이 없어요. 다시 말씀하시거나 글자로 써 주세요.';

// Android RecognizerIntent가 인식 실패 원인을 activity 결과 코드로 전달한다.
const noMatch = 1;
const networkError = 4;

function recognitionFailure(resultCode: number): DictationError {
  if (resultCode === noMatch) return new DictationError('empty', emptyResultMessage);
  if (resultCode === networkError) {
    return new DictationError('failed', '음성 서비스에 연결하지 못했어요. 다시 말하거나 글자로 써 주세요.');
  }
  return new DictationError('failed', '음성을 인식하지 못했어요. 다시 말씀하시거나 글자로 써 주세요.');
}

export async function dictateKorean(): Promise<string | null> {
  if (Platform.OS !== 'android') {
    throw new DictationError('unavailable', '이 기기에서는 키보드로 입력해 주세요.');
  }

  let launcher: typeof import('expo-intent-launcher');
  let result: IntentLauncherResult;
  try {
    // Load on demand so a build without the native module can still offer typed input.
    launcher = await import('expo-intent-launcher');
    result = await launcher.startActivityAsync('android.speech.action.RECOGNIZE_SPEECH', {
      extra: {
        'android.speech.extra.LANGUAGE': 'ko-KR',
        'android.speech.extra.LANGUAGE_MODEL': 'free_form',
        'android.speech.extra.PREFER_OFFLINE': true,
        'android.speech.extra.MAX_RESULTS': 1,
      },
    });
  } catch {
    throw new DictationError('unavailable', '음성 입력을 열 수 없어요. 입력칸에 글로 써 주세요.');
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
