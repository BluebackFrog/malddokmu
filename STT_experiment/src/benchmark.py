import csv
import hashlib
import json
import math
import platform
import runpy
import statistics
import time
import unicodedata
import wave
from collections import defaultdict
from importlib.metadata import version
from pathlib import Path

from .models import API_MODEL, LOCAL_MODELS, load_transcriber

# 기존 벤치마크 폴더 이름에는 하이픈이 있다. 원래 채점 함수만 불러온다.
score = runpy.run_path(
    str(Path(__file__).resolve().parents[2] / "benchmarks/senior-ko-100/score.py")
)
normalize = score["normalize"]
edit_distance = score["edit_distance"]


def load_dataset(manifest, limit, *, check_audio=True):
    if limit is not None and (not isinstance(limit, int) or limit <= 0):
        raise ValueError("SAMPLE_LIMIT은 None 또는 양의 정수여야 합니다.")
    with manifest.open(encoding="utf-8-sig", newline="") as source:
        rows = list(csv.DictReader(source))[:limit]
    ids = set()
    for row in rows:
        sample_id = row["id"]
        if not sample_id or sample_id in ids or not normalize(row["reference"]):
            raise ValueError(f"중복 ID 또는 비어 있는 ID·정답: {sample_id!r}")
        ids.add(sample_id)
        if not check_audio:
            continue
        path = manifest.parent / row["audio"]
        if hashlib.sha256(path.read_bytes()).hexdigest() != row["sha256"]:
            raise ValueError(f"{sample_id}: WAV 해시가 목록과 다릅니다.")
        with wave.open(str(path), "rb") as wav:
            if (wav.getnchannels(), wav.getframerate(), wav.getsampwidth()) != (1, 16000, 2):
                raise ValueError(f"{sample_id}: 16 kHz 모노 16비트 PCM WAV가 필요합니다.")
            row["audio_s"] = wav.getnframes() / wav.getframerate()
        row["path"] = path
    if not rows:
        raise ValueError("평가할 음성이 없습니다.")
    return rows


def write_csv(path, rows):
    # 실행 도중 종료되어도 직전에 완료된 파일은 온전히 남는다.
    tmp = path.with_suffix(".tmp")
    with tmp.open("w", encoding="utf-8-sig", newline="") as dest:
        writer = csv.DictWriter(dest, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    tmp.replace(path)


def check_settings(folder, name, threads, prompt=""):
    settings = {
        "model": name,
        "language": "ko",
        "system": platform.system(),
        "architecture": platform.machine(),
        "runtime": version("openai" if name == API_MODEL else "sherpa-onnx"),
    }
    if "{region}" in prompt:
        settings["prompt_template"] = prompt
    elif prompt:
        settings["role_prompt"] = prompt
    if name in LOCAL_MODELS:
        repo, revision, _ = LOCAL_MODELS[name]
        settings.update(weights=repo, revision=revision, device="cpu", threads=threads)
    path = folder / "settings.json"
    if path.exists():
        if json.loads(path.read_text(encoding="utf-8")) != settings:
            raise ValueError(
                f"{folder}: 이전 실행 조건이 다릅니다. 새 실험은 OUTPUT_DIR을 변경하세요."
            )
    else:
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(settings, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp.replace(path)


def run_model(name, samples, folder, cache, threads, prompt=""):
    use_region = "{region}" in prompt
    hints = {}
    for sample in samples:
        region = (sample.get("region") or "").strip()
        if use_region and not region:
            raise ValueError(f'{sample["id"]}: 지역 힌트에 필요한 조사 지역이 없습니다.')
        hints[sample["id"]] = prompt.replace("{region}", region)

    folder.mkdir(exist_ok=True)
    check_settings(folder, name, threads, prompt)
    path = folder / "predictions.csv"
    results = []
    if path.exists():
        with path.open(encoding="utf-8-sig", newline="") as source:
            results = list(csv.DictReader(source))
        # 매번 같은 순서로 처리한다. 다른 목록이나 손상된 체크포인트를 이어 쓰지 않는다.
        expected_ids = [row["id"] for row in samples[: len(results)]]
        if [row["id"] for row in results] != expected_ids:
            raise ValueError(f"{path}: 저장된 결과와 입력 ID가 일치하지 않습니다.")
        if use_region and any(row.get("applied_prompt") != hints[row["id"]] for row in results):
            raise ValueError(f"{path}: 저장된 지역 힌트가 현재 설정과 다릅니다.")
    pending = samples[len(results) :]
    if not pending:
        return results
    print(f"{name} | 완료 {len(results)}/{len(samples)}, 모델 준비 중", flush=True)
    transcribe = load_transcriber(name, cache, threads)
    for sample in pending:
        hint = hints[sample["id"]]
        start = time.perf_counter()
        # 정답 전사는 모델에 전달하지 않는다.
        prediction = transcribe(sample["path"], hint)
        elapsed = time.perf_counter() - start
        if not isinstance(prediction, str):
            raise ValueError(f'{name} {sample["id"]}: 전사 응답에 텍스트가 없습니다.')
        reference = normalize(sample["reference"])
        actual = normalize(prediction)
        errors = edit_distance(reference, actual)
        results.append(
            dict(
                id=sample["id"],
                prediction=prediction,
                reference=sample["reference"],
                region=sample.get("region", ""),
                sex=sample.get("sex", ""),
                speaker=sample["speaker"],
                audio_s=sample["audio_s"],
                elapsed_s=round(elapsed, 6),
                errors=errors,
                ref_chars=len(reference),
                cer_pct=round(100 * errors / len(reference), 2),
            )
        )
        if use_region:
            results[-1]["applied_prompt"] = hint
        write_csv(path, results)
        if len(results) % 10 == 0 or len(results) == len(samples):
            print(f"{name} | {len(results)}/{len(samples)}", flush=True)
    return results


def normalized_words(text):
    # 원래 띄어쓰기를 유지하고, 문장부호만 남은 어절은 제외한다.
    words = (normalize(token) for token in text.split())
    return [word for word in words if word]


def text_scores(reference, prediction):
    ref_words = normalized_words(reference)
    hyp_words = normalized_words(prediction)
    ref_chars = normalize(reference)
    hyp_chars = normalize(prediction)
    ref_jamo = unicodedata.normalize("NFD", ref_chars)
    hyp_jamo = unicodedata.normalize("NFD", hyp_chars)
    return {
        "errors": edit_distance(ref_chars, hyp_chars),
        "ref_chars": len(ref_chars),
        "word_errors": edit_distance(ref_words, hyp_words),
        "ref_words": len(ref_words),
        "jamo_errors": edit_distance(ref_jamo, hyp_jamo),
        "ref_jamo": len(ref_jamo),
        "exact": ref_chars == hyp_chars,
    }


def metrics(rows):
    errors = sum(int(row["errors"]) for row in rows)
    chars = sum(int(row["ref_chars"]) for row in rows)
    seconds = sorted(float(row["elapsed_s"]) for row in rows)
    duration = sum(float(row["audio_s"]) for row in rows)
    words = sum(row["ref_words"] for row in rows)
    word_errors = sum(row["word_errors"] for row in rows)
    jamo = sum(row["ref_jamo"] for row in rows)
    jamo_errors = sum(row["jamo_errors"] for row in rows)
    exact = sum(row["exact"] for row in rows)
    return dict(
        clips=len(rows),
        errors=errors,
        ref_chars=chars,
        cer_pct=round(100 * errors / chars, 2),
        empty=sum(not normalize(row["prediction"]) for row in rows),
        audio_s=round(duration, 3),
        p50_s=round(statistics.median(seconds), 3),
        p95_s=round(seconds[math.ceil(0.95 * len(rows)) - 1], 3),
        rtf=round(sum(seconds) / duration, 4),
        word_errors=word_errors,
        ref_words=words,
        wer_pct=round(100 * word_errors / words, 2),
        jamo_errors=jamo_errors,
        ref_jamo=jamo,
        jamo_error_pct=round(100 * jamo_errors / jamo, 2),
        exact_clips=exact,
        exact_match_pct=round(100 * exact / len(rows), 2),
    )


def report(name, rows, run_dir):
    overall = {"model": name, **metrics(rows)}
    grouped = []
    for column in ("region", "sex", "speaker"):
        groups = defaultdict(list)
        for row in rows:
            if row[column]:
                groups[row[column]].append(row)
        for label, items in sorted(groups.items()):
            grouped.append({"group": column, "label": label, **metrics(items)})
    if grouped:
        write_csv(run_dir / name / "groups.csv", grouped)
    write_csv(run_dir / name / "overall.csv", [overall])
    print(
        f'{name} | CER {overall["cer_pct"]:.2f}% | 어절 WER {overall["wer_pct"]:.2f}% | '
        f'자모 오류율 {overall["jamo_error_pct"]:.2f}% | 완전일치 {overall["exact_match_pct"]:.2f}% | '
        f'중앙 처리 시간 {overall["p50_s"]:.3f}초',
        flush=True,
    )
    return overall


def report_completed(samples, run_dir):
    samples_by_id = {row["id"]: row for row in samples}
    summary = []
    for path in sorted(run_dir.glob("*/predictions.csv")):
        with path.open(encoding="utf-8-sig", newline="") as source:
            rows = list(csv.DictReader(source))
        ids = {row["id"] for row in rows}
        if len(ids) != len(rows) or ids - samples_by_id.keys():
            raise ValueError(f"{path}: 중복되거나 평가 목록에 없는 ID가 있습니다.")
        if len(ids) < len(samples_by_id):
            print(
                f"{path.parent.name} | {len(ids)}/{len(samples_by_id)}개 전사 완료, 비교에서 제외"
            )
            continue
        for row in rows:
            sample = samples_by_id[row["id"]]
            reference = sample["reference"]
            if row["reference"] != reference or row["prediction"] is None:
                raise ValueError(f"{path}: {row['id']}의 기준 전사 또는 예측 열을 확인하세요.")
            for column in ("region", "sex", "speaker"):
                row[column] = sample.get(column, "")
            row.update(text_scores(reference, row["prediction"]))
        summary.append(report(path.parent.name, rows, run_dir))
    if not summary:
        raise ValueError(f"{run_dir}: 전체 목록을 전사한 모델이 없습니다.")
    write_csv(run_dir / "summary.csv", summary)
