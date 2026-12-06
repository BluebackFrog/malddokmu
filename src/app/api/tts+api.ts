import type { FriendId } from '../../conversation';
import { authorizeVoice, trialOwner } from '../../server/trial';
import { ApiError, apiError, readJson } from '../../server/sheets';

const voices: Record<FriendId, string> = {
  boksil: 'tc_6a98d65b0402016f616a7ac3',
  hodam: 'tc_68662745779b66ba84fc4d84',
  dodam: 'tc_67ad583c7848a19031f798f7',
  boksoon: 'tc_6a867e7a0e6ddfd2f2dd17b6',
  deoksu: 'tc_675a73eb789ff3ea6cc80235',
};

export async function POST(request: Request): Promise<Response> {
  try {
    const owner = await trialOwner(request);
    const { friend, text, voiceTicket } = await readJson(request);
    if (typeof friend !== 'string' || !Object.hasOwn(voices, friend) ||
        typeof text !== 'string' || !text.trim() || text.length > 1400) {
      throw new ApiError(400, '말동무와 읽을 답변을 확인해 주세요.');
    }
    const key = process.env.TYPECAST_API_KEY?.trim();
    if (!key) throw new ApiError(503, '캐릭터 음성 연결을 준비하고 있어요.');
    request.signal.throwIfAborted();
    const voiceId = voices[friend as FriendId];
    await authorizeVoice(owner, friend as FriendId, text, voiceTicket);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
    signal.throwIfAborted();
    const response = await fetch('https://api.typecast.ai/v1/text-to-speech/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': key },
      body: JSON.stringify({ model: 'ssfm-v31', voice_id: voiceId, language: 'kor', text,
        output: { audio_format: 'mp3' } }),
      signal,
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new ApiError(502, '캐릭터 음성을 만들지 못했어요.');
    }
    return new Response(response.body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(error);
  }
}
