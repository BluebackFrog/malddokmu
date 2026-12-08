import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

import { invalidateSession } from './auth/state';
import { conversationHeaders } from './chat';
import type { FriendId } from './conversation';
import { playReplyStream, replyAudioMime } from './replyStream';

export type SpokenReply = { id: string; friend: FriendId; text: string; deviceOnly: boolean; guest: boolean; voiceTicket?: string };

// 이전 낭독의 네이티브 중지 요청이 다음 기기 음성을 중간에 끊지 않게 한다.
let deviceStop: Promise<void> | undefined;

async function readOnDevice(text: string, signal: AbortSignal, onStart: () => void, volume: number) {
  await deviceStop;
  if (signal.aborted) return;
  const options: Speech.SpeechOptions = { language: 'ko-KR', volume };
  if (Platform.OS === 'android') {
    const voices = await Speech.getAvailableVoicesAsync().catch(() => {
      throw new Error('기기에서 음성 목록을 불러오지 못했어요. 음성 설정을 확인해 주세요.');
    });
    if (signal.aborted) return;
    const korean = voices.filter(voice => /^ko(?:[-_]|$)/i.test(voice.language));
    const voice = korean.find(item => item.identifier.endsWith('-local')) ?? korean[0];
    if (!voice) throw new Error('기기 음성 설정에서 한국어 음성을 설치해 주세요.');
    options.language = 'ko';
    options.voice = voice.identifier;
  }
  await new Promise<void>((resolve, reject) => {
    signal.addEventListener('abort', () => {
      deviceStop = Speech.stop().catch(() => {});
      resolve();
    }, { once: true });
    Speech.speak(text, { ...options, onStart, onBoundary: onStart, onDone: resolve, onStopped: resolve,
      onError: () => reject(new Error('기기 음성 설정에서 한국어 음성을 확인해 주세요.')) });
  });
}

export async function playReply(reply: SpokenReply, signal: AbortSignal, onStart: () => void, volume = 1): Promise<void> {
  if (signal.aborted || volume === 0) return;
  if (reply.deviceOnly) return readOnDevice(reply.text, signal, onStart, volume);

  const headers = conversationHeaders(reply.guest);
  let response: Response;
  try {
    response = await fetch('/api/tts', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', Accept: replyAudioMime },
      body: JSON.stringify({ friend: reply.friend, text: reply.text, voiceTicket: reply.voiceTicket }),
      signal,
    });
  } catch {
    if (signal.aborted) return;
    throw new Error('캐릭터 음성에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
  if (signal.aborted) return;
  if (response.status === 401 && !reply.guest) invalidateSession(headers.Authorization);
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const message = typeof body?.error === 'string' && body.error.trim() ? body.error : '캐릭터 음성에 연결하지 못했어요.';
    throw new Error(message);
  }
  await playReplyStream(response, signal, onStart, volume);
}
