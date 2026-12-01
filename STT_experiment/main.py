import hashlib

from filelock import FileLock, Timeout

import config
from src.benchmark import load_dataset, report_completed, run_model
from src.models import API_MODEL, LOCAL_MODELS


def main():
    samples = load_dataset(config.MANIFEST, config.SAMPLE_LIMIT, check_audio=not config.SCORE_ONLY)
    fingerprint = hashlib.sha256(config.MANIFEST.read_bytes()).hexdigest()[:12]
    folder = config.OUTPUT_DIR / f"{config.MANIFEST.parent.name}-{len(samples)}-{fingerprint}"
    prompt = config.ROLE_PROMPT.strip()
    if prompt:
        if not config.SCORE_ONLY and "nemotron" in config.MODELS:
            raise ValueError(
                "역할 프롬프트 실험의 MODELS에는 qwen3 또는 gpt-transcribe를 지정하세요."
            )
        prompt_id = hashlib.sha256(prompt.encode("utf-8")).hexdigest()[:12]
        folder = folder.with_name(f"{folder.name}-prompt-{prompt_id}")
    folder.mkdir(parents=True, exist_ok=True)
    print(f"결과 폴더 {folder}", flush=True)
    try:
        with FileLock(str(folder / ".run.lock"), timeout=0):
            if config.SCORE_ONLY:
                report_completed(samples, folder)
                return
            names = config.MODELS
            if (
                not names
                or len(set(names)) != len(names)
                or set(names) - {*LOCAL_MODELS, API_MODEL}
            ):
                raise ValueError(
                    "MODELS에는 nemotron, qwen3, gpt-transcribe 중 실행할 모델을 한 번씩 지정하세요."
                )
            if config.CPU_THREADS < 1:
                raise ValueError("CPU_THREADS는 양의 정수여야 합니다.")
            completed = False
            try:
                for name in names:
                    run_model(
                        name, samples, folder / name, config.MODEL_CACHE, config.CPU_THREADS, prompt
                    )
                    completed = True
            finally:
                # 다음 모델에서 중단되어도 이미 마친 모델의 성적은 남긴다.
                if completed:
                    report_completed(samples, folder)
    except Timeout:
        raise SystemExit("같은 결과 폴더에서 다른 실험이 실행 중입니다.") from None


if __name__ == "__main__":
    main()
