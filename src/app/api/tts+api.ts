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

async function providerErrorKind(response: Response) {
  // 공급자가 대사나 인증 정보를 되돌려 줄 수 있어 고정된 분류명만 로그에 남긴다.
  const detail = await response.text().catch(() => '');
  if (/allowlist|whitelist|ip (?:address|restriction)|blocked (?:ip|country)|unsupported region/i.test(detail)) return 'network-restriction';
  if (/cloudflare|request blocked|access denied/i.test(detail) && /text\/html/i.test(response.headers.get('content-type') ?? '')) return 'gateway-denied';
  if (/invalid.{0,15}(?:api.?key|credential)|unauthori[sz]ed|api.?key.{0,12}(?:invalid|not found)/i.test(detail)) return 'credentials';
  if (/quota|credit|payment|subscription/i.test(detail)) return 'plan';
  if (/rate.limit|too many requests/i.test(detail)) return 'rate-limit';
  if (/validation|voice.?id|unsupported model/i.test(detail)) return 'request-validation';
  return 'unspecified';
}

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
    const wav = request.headers.get('accept') === 'audio/wav';
    const hold = await authorizeVoice(owner, friend as FriendId, text, voiceTicket);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
    const send = () => fetch('https://api.typecast.ai/v1/text-to-speech/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': key },
      body: JSON.stringify({ model: 'ssfm-v31', voice_id: voiceId, language: 'kor', text,
        output: { audio_format: wav ? 'wav' : 'mp3' } }),
      signal,
    });
    if (!hold) signal.throwIfAborted();
    const response = hold ? await hold.fetch(signal, send) : await send();
    if (!response.ok) {
      // 대사와 키는 기록하지 않는다. 공급자의 상태와 요청 ID로 운영 오류를 대조한다.
      console.warn('Typecast 음성 요청 실패', {
        status: response.status, friend, cause: await providerErrorKind(response),
        requestId: response.headers.get('x-request-id') ?? response.headers.get('cf-ray'),
        contentType: response.headers.get('content-type'),
      });
      if (response.status === 401 || response.status === 403) {
        throw new ApiError(503, '캐릭터 음성 서비스의 연결 권한을 확인하고 있어요.');
      }
      if (response.status === 402) throw new ApiError(503, '캐릭터 음성 서비스의 이용량이 소진됐어요.');
      if (response.status === 429) throw new ApiError(429, '지금 음성 요청이 많아요. 잠시 후 다시 이용해 주세요.');
      throw new ApiError(502, '캐릭터 음성을 만들지 못했어요.');
    }
    if (!response.body) throw new ApiError(502, '캐릭터 음성을 받지 못했어요.');
    // 유료 합성도 도착 즉시 재생하되, 비어 있거나 중단된 스트림은 정산하지 않는다.
    let audio = response.body;
    if (hold) {
      let receivedAudio = false;
      audio = audio.pipeThrough(new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform(chunk, controller) {
          if (chunk.byteLength) {
            receivedAudio = true;
            controller.enqueue(chunk);
          }
        },
        async flush() {
          if (!receivedAudio) throw new ApiError(502, '캐릭터 음성을 받지 못했어요.');
          await hold.record();
        },
      }), { signal });
    }
    return new Response(audio, { headers: { 'Content-Type': wav ? 'audio/wav' : 'audio/mpeg', 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(error);
  }
}
