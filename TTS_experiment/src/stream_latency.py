import base64
import json
import time
import wave
from collections import deque
from copy import deepcopy

import numpy as np
import sounddevice as sd

from src.cloud_tts import api_error

SAMPLE_RATE = 24000
# 10 ms 두 구간이 연속으로 -40 dBFS를 넘을 때 첫 구간의 시작을 발화 시작으로 봅니다.
WINDOW = SAMPLE_RATE // 100
SPEECH_RMS = 32768 * 10 ** (-40 / 20)


def speech_onset(pcm):
    signal = np.frombuffer(pcm, dtype="<i2")
    frames = signal[:len(signal) // WINDOW * WINDOW].reshape(-1, WINDOW).astype(float)
    active = np.mean(frames**2, axis=1) > SPEECH_RMS**2
    positions = np.flatnonzero(active[:-1] & active[1:])
    if not len(positions):
        raise ValueError("측정 기준을 넘는 발화가 없습니다.")
    return int(positions[0]) * WINDOW


class OutputMonitor:
    """수신한 PCM 프레임과 Mac 출력 장치가 보고하는 출력 예정 시각을 연결합니다."""

    def __init__(self):
        self.pending = deque()
        self.spans = []
        self.played = 0
        self.underflows = 0

    def render(self, out, frames, timing, status):
        out.fill(0)
        self.underflows += bool(status.output_underflow)
        written = 0
        while self.pending and written < frames:
            data = self.pending[0]
            count = min(len(data), frames - written)
            # 시스템 볼륨은 그대로 두고 점검 음성만 작게 재생합니다.
            out[written:written + count, 0] = np.floor_divide(data[:count], 5)
            if count == len(data):
                self.pending.popleft()
            else:
                self.pending[0] = data[count:]
            written += count
        if written:
            self.spans.append((self.played, written, float(timing.outputBufferDacTime)))
            self.played += written

    def time_for(self, frame):
        for first, count, dac_time in self.spans:
            if first <= frame < first + count:
                return dac_time + (frame - first) / SAMPLE_RATE
        raise ValueError("발화 위치가 출력 장치 기록에 없습니다.")


def sse_events(lines):
    event_name = ""
    parts = []
    for line in lines:
        if line.startswith("event:"):
            event_name = line[6:].strip()
        elif line.startswith("data:"):
            parts.append(line[5:].lstrip(" "))
        elif not line:
            if parts:
                yield event_name, "\n".join(parts)
            event_name, parts = "", []
    if parts:
        yield event_name, "\n".join(parts)


def measure_sample(client, url, keys, sample, wav_path):
    payload = deepcopy(sample["request"])
    payload.update(stream=True, response_format={"type": "audio", "mime_type": "audio/l16",
                                                "sample_rate": SAMPLE_RATE})
    chunks = []
    monitor = OutputMonitor()
    finished = False
    event_names = set()
    with sd.OutputStream(channels=1, samplerate=SAMPLE_RATE, dtype="int16",
                         latency="low", callback=monitor.render) as device:
        # PortAudio와 perf_counter의 시계를 맞춘 다음 요청 전송부터 잽니다.
        t0 = time.perf_counter()
        audio_clock = device.time
        t1 = time.perf_counter()
        clock_difference = audio_clock - (t0 + t1) / 2
        start = time.perf_counter()
        with client.stream("POST", url, headers={"x-goog-api-key": keys["GEMINI_API_KEY"]},
                           json=payload) as response:
            if not response.is_success:
                response.read()
                raise RuntimeError(api_error(response, keys))
            for name, raw in sse_events(response.iter_lines()):
                if raw == "[DONE]":
                    finished = True
                    continue
                event = json.loads(raw)
                name = event.get("event_type") or name
                event_names.add(name)
                if "error" in event or name in {"error", "interaction.failed", "interaction.cancelled"}:
                    raise RuntimeError(f"스트림이 오류로 종료되었습니다 ({name}).")
                if name in {"interaction.complete", "interaction.completed"}:
                    finished = True
                delta = event.get("delta") or {}
                if delta.get("type") == "audio" and delta.get("data"):
                    pcm = base64.b64decode(delta["data"], validate=True)
                    samples = np.frombuffer(pcm, dtype="<i2")
                    if not len(samples):
                        continue
                    ready = time.perf_counter() - start
                    monitor.pending.append(samples)
                    chunks.append((ready, pcm))
        received = time.perf_counter() - start
        if not chunks:
            raise ValueError(f"오디오 응답이 없습니다. 이벤트: {sorted(event_names)}")
        if not finished:
            raise RuntimeError("완료 이벤트 없이 오디오 스트림이 종료되었습니다.")
        pcm = b"".join(block for _, block in chunks)
        total_frames = len(pcm) // 2
        deadline = time.monotonic() + total_frames / SAMPLE_RATE + 3
        while monitor.played < total_frames and time.monotonic() < deadline:
            time.sleep(0.01)
        if monitor.played != total_frames:
            raise RuntimeError("출력 콜백이 모든 PCM 프레임을 처리하지 못했습니다.")
        onset = speech_onset(pcm)
        first_output = monitor.time_for(onset) - clock_difference - start
        first_pcm_output = monitor.time_for(0) - clock_difference - start
        latency = device.latency
    with wave.open(str(wav_path), "wb") as wav:
        wav.setparams((1, 2, SAMPLE_RATE, 0, "NONE", ""))
        wav.writeframes(pcm)
    return {
        "model": sample["model"], "character": sample["character"], "line_id": sample["line_id"],
        "voice": sample["voice"], "text": sample["text"], "file": wav_path.name,
        "previous_unary_s": sample["api_seconds"], "first_pcm_s": chunks[0][0],
        "first_pcm_output_s": first_pcm_output, "speech_onset_in_wav_s": onset / SAMPLE_RATE,
        "first_speech_output_s": first_output, "received_all_s": received,
        "duration_s": total_frames / SAMPLE_RATE, "device_latency_s": latency,
        "clock_sync_window_s": t1 - t0, "device_underflows": monitor.underflows,
        "completed_event": finished, "event_types": sorted(event_names),
        "chunks": [{"ready_s": t, "frames": len(data) // 2} for t, data in chunks],
    }
