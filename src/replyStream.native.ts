import { AudioContext } from 'react-native-audio-api';

export const replyAudioMime = 'audio/wav';
const sampleRate = 32_000;
const invalidAudio = '캐릭터 음성의 형식을 확인하지 못했어요.';

function joinBytes(left: Uint8Array, right: Uint8Array): Uint8Array {
  if (!left.byteLength) return right;
  const joined = new Uint8Array(left.length + right.length);
  joined.set(left);
  joined.set(right, left.length);
  return joined;
}

// Typecast는 길이 미정(0xffffffff)인 WAV를 보낸다. HTTP 조각은 헤더나 샘플 중간에서 갈릴 수 있다.
function readWaveHeader(bytes: Uint8Array) {
  if (bytes.length < 12) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error(invalidAudio);
  let hasFormat = false;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const name = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (name === 'data') {
      if (!hasFormat) throw new Error(invalidAudio);
      return { start, remaining: size === 0xffffffff ? Infinity : size };
    }
    const next = start + size + (size % 2);
    if (next > 65_536) throw new Error(invalidAudio);
    if (next > bytes.length) return;
    if (name === 'fmt ') {
      if (size < 16 || view.getUint16(start, true) !== 1 || view.getUint16(start + 2, true) !== 1 ||
          view.getUint32(start + 4, true) !== sampleRate || view.getUint16(start + 14, true) !== 16) {
        throw new Error(invalidAudio);
      }
      hasFormat = true;
    }
    offset = next;
  }
}

async function* readPcm(reader: ReadableStreamDefaultReader<Uint8Array>) {
  let pending: Uint8Array = new Uint8Array();
  let remaining: number | undefined;
  while (true) {
    const result = await reader.read().catch(() => { throw new Error('캐릭터 음성을 끝까지 받지 못했어요.'); });
    if (result.done) break;
    let bytes = joinBytes(pending, result.value);
    if (remaining === undefined) {
      const header = readWaveHeader(bytes);
      if (!header) {
        pending = bytes;
        continue;
      }
      bytes = bytes.subarray(header.start);
      remaining = header.remaining;
    }
    const size = Math.min(bytes.length, remaining);
    const aligned = size - size % 2;
    remaining -= aligned;
    pending = bytes.slice(aligned, size);
    if (aligned) yield new DataView(bytes.buffer, bytes.byteOffset, aligned);
  }
  if (remaining === undefined || pending.length || (Number.isFinite(remaining) && remaining > 0)) {
    throw new Error('캐릭터 음성을 끝까지 받지 못했어요.');
  }
}

export async function playReplyStream(response: Response, signal: AbortSignal, onStart: () => void, volume: number) {
  if (!response.body) throw new Error('캐릭터 음성을 끝까지 받지 못했어요.');
  const compressed = response.headers.get('content-type')?.split(';')[0].trim() === 'audio/mpeg';
  const reader = compressed ? undefined : response.body.getReader();
  const context = new AudioContext({ sampleRate });
  const queue = context.createBufferQueueSource();
  let started = false;
  let announced = false;
  let sourceFinished = false;
  let outputFailed = false;
  let lastQueued: string | undefined;
  let lastRendered: string | undefined;
  let drainTimer: ReturnType<typeof setTimeout> | undefined;
  let finish!: () => void;
  const playbackDone = new Promise<void>(resolve => { finish = resolve; });

  function announceStart() {
    if (!announced && !signal.aborted && !outputFailed) {
      announced = true;
      onStart();
    }
  }
  function finishWhenDrained() {
    if (sourceFinished && lastQueued === lastRendered) {
      // 렌더 콜백은 출력 장치보다 앞선다. 마지막 음절까지 스피커로 나간 뒤 장치를 닫는다.
      drainTimer = setTimeout(finish, (context.baseLatency + context.outputLatency) * 1000);
    }
  }
  function stop() {
    if (started) {
      queue.stop();
      started = false;
    }
    void reader?.cancel().catch(() => {});
    finish();
  }
  try {
    queue.connect(context.destination);
    queue.onpositionchangedInterval = 30;
    queue.onpositionchanged = announceStart;
    queue.onbufferended = ({ bufferId }) => {
      announceStart();
      lastRendered = bufferId;
      finishWhenDrained();
    };
    context.onerror = () => { outputFailed = true; stop(); };
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) return;
    await context.resume();
    async function* buffers() {
      if (!reader) {
        // 이전 API의 MP3도 합성을 다시 요청하지 않고 같은 응답을 사용한다.
        const bytes = await response.arrayBuffer();
        if (!signal.aborted && !outputFailed) yield await context.decodeAudioData(bytes);
        return;
      }
      for await (const pcm of readPcm(reader)) {
        const buffer = context.createBuffer(1, pcm.byteLength / 2, sampleRate);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = pcm.getInt16(i * 2, true) / 32768;
        yield buffer;
      }
    }
    for await (const buffer of buffers()) {
      if (signal.aborted || outputFailed) break;
      if (volume !== 1) {
        for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
          const samples = buffer.getChannelData(channel);
          for (let i = 0; i < samples.length; i++) samples[i] *= volume;
        }
      }
      lastQueued = queue.enqueueBuffer(buffer);
      if (!started) {
        queue.start();
        started = true;
      }
    }
    if (!signal.aborted && !outputFailed) {
      if (!started) throw new Error('캐릭터 음성을 받지 못했어요.');
      sourceFinished = true;
      finishWhenDrained();
      await playbackDone;
    }
  } catch (error) {
    if (!signal.aborted && !outputFailed) throw error;
  } finally {
    signal.removeEventListener('abort', stop);
    context.onerror = null;
    queue.onpositionchanged = null;
    queue.onbufferended = null;
    if (drainTimer) clearTimeout(drainTimer);
    stop();
    reader?.releaseLock();
    await context.close();
  }
  if (outputFailed && !signal.aborted) throw new Error('캐릭터 음성을 재생하지 못했어요.');
}
