"""완료된 STT 실험의 전사를 Codex 세션으로 정제하고 기준 전사와 대조한다."""

import hashlib
import json
from concurrent.futures import ThreadPoolExecutor

from filelock import FileLock

import config
from src.benchmark import load_dataset
from src.refinement import MODEL, PROMPT, chatgpt_env, make_batches, refine_batch
from src.refinement_scores import read_experiments, compare


def main():
    samples = load_dataset(config.MANIFEST, config.SAMPLE_LIMIT, check_audio=False)
    manifest_hash = hashlib.sha256(config.MANIFEST.read_bytes()).hexdigest()[:12]
    dataset = f"{config.MANIFEST.parent.name}-{len(samples)}-{manifest_hash}"
    sources = read_experiments(dataset, samples)
    prompt_hash = hashlib.sha256(PROMPT.encode()).hexdigest()[:12]
    output = config.OUTPUT_DIR / "codex-refinement" / dataset / f"{MODEL}-{prompt_hash}"
    cache = output / "sessions"
    cache.mkdir(parents=True, exist_ok=True)
    batches = make_batches(sources)
    with FileLock(str(output / ".run.lock"), timeout=0):
        env = None if config.SCORE_ONLY else chatgpt_env()

        def run(texts):
            return refine_batch(texts, cache, env)

        corrections = {}
        session_ids = []
        with ThreadPoolExecutor(max_workers=2) as pool:
            for index, (result, session) in enumerate(pool.map(run, batches), 1):
                corrections.update(result)
                session_ids.append(session)
                print(f"정제 묶음 {index}/{len(batches)}", flush=True)

        compare(sources, corrections, output)
        settings = dict(
            model=MODEL,
            reasoning="low",
            prompt=PROMPT,
            auth="Codex ChatGPT login",
            unique_nonempty_inputs=len(corrections),
            session_ids=session_ids,
            batch_sizes=[len(b) for b in batches],
        )
        path = output / "settings.json"
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(settings, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(path)
        print(output)


if __name__ == "__main__":
    main()
