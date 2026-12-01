import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from shutil import which

from config import CLOUD_VOICES, OUTPUT, ROOT
from src.candidates import make_candidate_page
from src.cloud_tts import read_keys, run_model, save_json


def main(env_file=None):
    if not which("ffmpeg"):
        raise SystemExit("WAV 음성을 저장하려면 ffmpeg가 필요합니다.")
    keys = read_keys(Path(env_file) if env_file else ROOT / ".env")
    for name in ("TYPECAST_API_KEY", "ELEVENLABS_API_KEY", "GEMINI_API_KEY"):
        if not keys.get(name):
            raise SystemExit(f".env에 {name} 값을 입력하세요.")
    local = json.loads((OUTPUT / "qwen_samples.json").read_text())
    with ThreadPoolExecutor(max_workers=len(CLOUD_VOICES)) as pool:
        jobs = [pool.submit(run_model, model, keys) for model in CLOUD_VOICES]
        results = [job.result() for job in jobs]
    save_json(OUTPUT / "api_samples.json", results)
    make_candidate_page(local["samples"])


if __name__ == "__main__":
    main()
