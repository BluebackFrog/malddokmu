import hashlib
import time

import numpy as np
import soundfile as sf

import config


def record(engine, voices, *, common_lines=None):
    if common_lines is None:
        common_lines = config.COMMON_LINES
    folder = config.OUTPUT / "audio" / engine.key
    folder.mkdir(parents=True, exist_ok=True)
    samples = {}
    for character, voice in voices.items():
        name, _, _, line = config.CHARACTERS[character]
        lines = {**common_lines, character: ("캐릭터 대사", line)}
        for line_id, (label, text) in lines.items():
            key = (voice, line_id)
            if key in samples:
                samples[key]["characters"].append(character)
                continue

            start = time.perf_counter()
            audio, rate = engine.generate(text, voice)
            elapsed = time.perf_counter() - start
            audio = np.asarray(audio, dtype=np.float32)
            if audio.ndim != 1 or not audio.size or not np.isfinite(audio).all():
                raise ValueError(f"{name} · {text}: 올바른 단일 채널 음성이 아닙니다.")
            if np.max(np.abs(audio)) < 0.001:
                raise ValueError(f"{name} · {text}: 무음입니다.")

            # 원본 음량·속도를 유지하고, 기존 듣기 페이지의 파일은 덮어쓰지 않습니다.
            digest = hashlib.sha256(audio.tobytes()).hexdigest()[:12]
            path = folder / f"{line_id}-{voice}-{digest}.wav"
            sf.write(path, audio, rate, subtype="PCM_16")
            samples[key] = {
                "engine": engine.key, "model": engine.name, "weights": engine.weights,
                "voice": voice, "characters": [character], "line_id": line_id,
                "label": label, "text": text, "path": path.relative_to(config.OUTPUT).as_posix(),
                "rate_hz": rate, "duration_s": round(len(audio) / rate, 3),
                "synthesis_s": round(elapsed, 3),
            }
            print(f"{engine.name} · {voice} · {label} · {elapsed:.2f}초", flush=True)
    return list(samples.values())
