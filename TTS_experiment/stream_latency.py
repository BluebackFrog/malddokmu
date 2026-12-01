import json
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx

from config import OUTPUT, ROOT
from src.cloud_tts import read_keys, save_json
from src.stream_latency import measure_sample


def main(result_root=None):
    keys = read_keys(ROOT / ".env")
    prior = json.loads((OUTPUT / "api_samples.json").read_text())
    models = [run["samples"] for run in prior if run["model"].startswith("gemini-")]
    if len(models) != 2 or any(len(rows) != 4 for rows in models):
        raise ValueError("이전 Gemini 비교의 모델별 대사 4개가 필요합니다.")
    for pair in zip(*models):
        if pair[0]["text"] != pair[1]["text"] or pair[0]["voice_id"] != pair[1]["voice_id"]:
            raise ValueError("모델 간 대사 또는 음색이 다릅니다.")
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ")
    folder = (Path(result_root) if result_root else OUTPUT / "streaming") / stamp
    folder.mkdir(parents=True)
    print(folder, flush=True)
    report = {"sample_rate": 24000, "onset_rule": "first of two consecutive 10 ms windows over -40 dBFS RMS",
              "samples": [], "errors": []}
    last_start = {}
    failed = set()
    endpoint = "https://generativelanguage.googleapis.com/v1beta/interactions"
    with httpx.Client(timeout=75) as client:
        for index, pair in enumerate(zip(*models)):
            # 순서에 따른 영향을 줄이기 위해 대사마다 먼저 호출하는 모델을 바꿉니다.
            for sample in pair[::(-1 if index % 2 else 1)]:
                model = sample["model"]
                if model in failed:
                    continue
                if model in last_start:
                    time.sleep(max(0, last_start[model] + 61 - time.monotonic()))
                last_start[model] = time.monotonic()
                path = folder / f"{model}_{sample['character']}_{sample['line_id']}.wav"
                try:
                    result = measure_sample(client, endpoint, keys, sample, path)
                except (RuntimeError, ValueError, httpx.HTTPError) as exc:
                    failed.add(model)
                    report["errors"].append({"model": model, "line_id": sample["line_id"], "reason": str(exc)})
                    print(model, str(exc), flush=True)
                else:
                    report["samples"].append(result)
                    print(model, sample["character"], sample["line_id"],
                          round(result["first_pcm_s"], 3), round(result["first_speech_output_s"], 3),
                          round(result["received_all_s"], 3), flush=True)
                save_json(folder / "timing.json", report)


if __name__ == "__main__":
    main()
