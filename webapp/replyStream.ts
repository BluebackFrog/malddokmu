export const replyAudioMime = 'audio/mpeg';
const playbackError = '캐릭터 음성을 재생하지 못했어요.';
const downloadError = '캐릭터 음성을 끝까지 받지 못했어요.';

// iPhone Safari는 표준 MediaSource 대신 ManagedMediaSource를 제공한다.
declare const ManagedMediaSource: typeof MediaSource | undefined;

function createMp3Source(audio: HTMLAudioElement): MediaSource | undefined {
  if (typeof MediaSource === 'function' && MediaSource.isTypeSupported?.(replyAudioMime)) {
    return new MediaSource();
  }
  if (typeof ManagedMediaSource === 'function' && ManagedMediaSource.isTypeSupported?.(replyAudioMime)) {
    audio.disableRemotePlayback = true;
    return new ManagedMediaSource();
  }
}

function streamMp3(
  source: MediaSource, reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>,
  lifetime: AbortSignal, fail: (error: Error) => void,
) {
  let buffer: SourceBuffer;
  try {
    buffer = source.addSourceBuffer(replyAudioMime);
  } catch {
    fail(new Error(playbackError));
    return;
  }

  // 브라우저가 이전 조각을 처리한 뒤에만 다음 조각을 넣는다.
  async function appendNext() {
    let chunk: ReadableStreamReadResult<Uint8Array<ArrayBuffer>>;
    try {
      chunk = await reader.read();
    } catch {
      fail(new Error(downloadError));
      return;
    }
    if (lifetime.aborted) return;
    try {
      if (chunk.done) source.endOfStream();
      else buffer.appendBuffer(chunk.value);
    } catch {
      fail(new Error(playbackError));
    }
  }
  buffer.onupdateend = appendNext;
  buffer.onerror = () => fail(new Error(playbackError));
  void appendNext();
}

export async function playReplyStream(response: Response, signal: AbortSignal, onStart: () => void, volume: number) {
  const stream = response.body;
  const audio = new Audio();
  const source = stream ? createMp3Source(audio) : undefined;

  let uri: string;
  if (source) {
    uri = URL.createObjectURL(source);
  } else {
    // MP3 스트리밍을 지원하지 않는 브라우저도 같은 합성 응답을 한 번만 받아 재생한다.
    let blob: Blob;
    try {
      blob = await response.blob();
    } catch {
      if (signal.aborted) return;
      throw new Error(downloadError);
    }
    if (signal.aborted) return;
    uri = URL.createObjectURL(blob);
  }

  const lifetime = new AbortController();
  const reader = source ? stream?.getReader() : undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => {
        audio.pause();
        resolve();
      }, { once: true, signal: lifetime.signal });
      audio.addEventListener('playing', onStart, { once: true, signal: lifetime.signal });
      audio.onended = () => resolve();
      const failPlayback = () => reject(new Error(playbackError));
      audio.onerror = failPlayback;
      if (source && reader) {
        source.addEventListener('sourceopen', () => streamMp3(source, reader, lifetime.signal, reject),
          { once: true, signal: lifetime.signal });
      }
      audio.volume = volume;
      audio.src = uri;
      void audio.play().catch(failPlayback);
    });
  } finally {
    lifetime.abort();
    void reader?.cancel().catch(() => {});
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    URL.revokeObjectURL(uri);
  }
}
