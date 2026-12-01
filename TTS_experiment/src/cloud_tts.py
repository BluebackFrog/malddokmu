import base64
import hashlib
import json
import os
import subprocess
import tempfile
import time
import wave
from pathlib import Path

import httpx

from config import CHARACTERS, CLOUD_VOICES, COMMON_LINES, OUTPUT, QWEN_VOICE_PROMPTS


def read_keys(path):
    keys = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            name, value = line.split("=", 1)
            keys[name.strip()] = value.strip().strip('"').strip("'")
    return keys


def make_request(model, voice, text, character, keys):
    if model == "ssfm-v31":
        return (
            "https://api.typecast.ai/v1/text-to-speech",
            {"X-API-KEY": keys["TYPECAST_API_KEY"]},
            {"model": model, "voice_id": voice, "text": text, "language": "kor",
             "output": {"audio_format": "wav"}},
        )
    if model == "eleven_v4_turbo":
        return (
            f"https://api.elevenlabs.io/v1/text-to-speech/{voice}?output_format=mp3_44100_128",
            {"xi-api-key": keys["ELEVENLABS_API_KEY"]},
            {"text": text, "model_id": model, "language_code": "ko"},
        )
    style = QWEN_VOICE_PROMPTS[character]
    turn = {"type": "text", "text": text, "annotations": [{"type": "speech_metadata", "style": style}]}
    return (
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        {"x-goog-api-key": keys["GEMINI_API_KEY"]},
        {"model": model, "input": [{"type": "user_input", "content": [turn]}],
         "response_format": {"type": "audio", "mime_type": "audio/wav"},
         "generation_config": {"speech_config": [{"voice": voice}]}},
    )


def get_audio(model, response):
    if not model.startswith("gemini-"):
        return response.content
    parts = [part for step in response.json().get("steps", []) if step["type"] == "model_output"
             for part in step.get("content", []) if part["type"] == "audio"]
    if len(parts) != 1:
        raise ValueError(f"단일 음성이 필요한 응답에 오디오 {len(parts)}개가 있습니다.")
    return base64.b64decode(parts[0]["data"], validate=True)


def api_error(response, keys):
    # 제공자가 전달한 실패 이유만 남기고 요청 헤더와 키는 기록하지 않습니다.
    try:
        body = response.json()
    except ValueError:
        return f"HTTP {response.status_code}"
    error = body.get("error", body.get("detail", {}))
    if isinstance(error, dict):
        message = str(error.get("message", error.get("status", "")))
    else:
        message = str(error)
    for name in ("TYPECAST_API_KEY", "ELEVENLABS_API_KEY", "GEMINI_API_KEY"):
        if keys.get(name):
            message = message.replace(keys[name], "[key]")
    return f"HTTP {response.status_code} {message[:450]}"


def save_json(path, value):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf-8", delete=False) as f:
        json.dump(value, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(f.name, path)


def synthesize(client, model, character, line_id, text, keys):
    label, voice = CLOUD_VOICES[model][character]
    url, headers, payload = make_request(model, voice, text, character, keys)
    fingerprint = hashlib.sha256(json.dumps([url, payload], sort_keys=True).encode()).hexdigest()[:12]
    folder = OUTPUT / "audio" / "api" / model
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / f"{character}-{line_id}-{fingerprint}.wav"
    record = path.with_suffix(".json")
    if path.exists() and record.exists():
        return json.loads(record.read_text()), True
    if path.exists() or record.exists():
        raise RuntimeError("기존 WAV와 실행 기록이 짝을 이루지 않아 재호출을 중단했습니다.")

    start = time.perf_counter()
    response = client.post(url, headers=headers, json=payload)
    elapsed = time.perf_counter() - start
    if not response.is_success:
        raise RuntimeError(api_error(response, keys))
    audio = get_audio(model, response)
    # 재생과 받아쓰기에서 동일한 WAV를 사용합니다. 속도나 음량은 바꾸지 않습니다.
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        wav = Path(tmp) / "generated.wav"
        subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-i", "pipe:0", "-c:a", "pcm_s16le",
                        str(wav)], input=audio, check=True)
        with wave.open(str(wav), "rb") as f:
            frames = f.getnframes()
            duration = frames / f.getframerate()
            if not frames or not any(f.readframes(frames)):
                raise ValueError("음성 신호가 없습니다.")
        wav.replace(path)
    entry = {"model": model, "character": character, "line_id": line_id, "text": text,
             "voice": label, "voice_id": voice, "request": payload,
             "path": path.relative_to(OUTPUT).as_posix(),
             "duration_s": round(duration, 3), "api_seconds": round(elapsed, 3)}
    save_json(record, entry)
    return entry, False


def run_model(model, keys):
    results = {"model": model, "samples": [], "error": None}
    last_call = 0.0
    with httpx.Client(timeout=75, follow_redirects=False) as client:
        for char in ("boksoon", "deoksu"):
            for line_id, text in (("walk", COMMON_LINES["walk"][1]), (char, CHARACTERS[char][3])):
                # 무료 Gemini 프로젝트의 분당 호출 한도를 고려해 요청을 나누어 보냅니다.
                if model.startswith("gemini-") and last_call:
                    time.sleep(max(0, 61 - (time.monotonic() - last_call)))
                try:
                    entry, cached = synthesize(client, model, char, line_id, text, keys)
                except (httpx.HTTPError, RuntimeError, ValueError, subprocess.CalledProcessError) as e:
                    results["error"] = {"character": char, "line_id": line_id, "reason": str(e)}
                    print(model, char, line_id, "중단", str(e), flush=True)
                    return results
                last_call = 0 if cached else time.monotonic()
                results["samples"].append(entry)
                print(model, char, line_id, entry["duration_s"], "초", flush=True)
    return results
