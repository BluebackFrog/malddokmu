import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { File as AudioFile, Paths } from 'expo-file-system';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

import { invalidateSession } from './auth/state';
import { conversationHeaders } from './chat';
import type { FriendId } from './conversation';

export type SpokenReply = { id: string; friend: FriendId; text: string; deviceOnly: boolean; guest: boolean; voiceTicket?: string };

async function temporaryAudio(id: string, bytes: ArrayBuffer) {
  if (Platform.OS === 'web') {
    const uri = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
    return { uri, clear: () => URL.revokeObjectURL(uri) };
  }
  const file = new AudioFile(Paths.cache, 'malddokmu-' + id + '.mp3');
  try {
    await file.write(bytes);
  } catch (error) {
    if (file.exists) file.delete();
    throw error;
  }
  return { uri: file.uri, clear: () => file.delete() };
}

async function playFile(uri: string, signal: AbortSignal, onStart: () => void, volume: number) {
  if (signal.aborted) return;
  await setAudioModeAsync({ playsInSilentMode: true });
  if (signal.aborted) return;
  const player = createAudioPlayer(uri, { updateInterval: 100 });
  let finish!: () => void;
  function cancel() {
    player.pause();
    finish();
  }
  try {
    player.volume = volume;
    await new Promise<void>((resolve, reject) => {
      finish = resolve;
      signal.addEventListener('abort', cancel, { once: true });
      player.addListener('playbackStatusUpdate', status => {
        if (status.error) reject(new Error('캐릭터 음성을 재생하지 못했어요.'));
        else if (status.didJustFinish) resolve();
        else if (status.playing && !signal.aborted) onStart();
      });
      player.play();
    });
  } finally {
    signal.removeEventListener('abort', cancel);
    player.release();
  }
}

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
      headers: { ...headers, 'Content-Type': 'application/json' },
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
  let bytes: ArrayBuffer;
  try { bytes = await response.arrayBuffer(); }
  catch {
    if (signal.aborted) return;
    throw new Error('캐릭터 음성을 끝까지 받지 못했어요.');
  }
  if (signal.aborted) return;
  const audio = await temporaryAudio(reply.id, bytes);
  try {
    await playFile(audio.uri, signal, onStart, volume);
  } finally {
    audio.clear();
  }
}
