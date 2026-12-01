"""동일한 정답과 정규화 규칙으로 STT 전후 점수를 계산한다."""

import csv
import json

import config
from .benchmark import metrics, text_scores, write_csv


def read_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def read_experiments(dataset, samples):
    refs = {s["id"]: s["reference"] for s in samples}
    sources = {}
    for run in sorted(config.OUTPUT_DIR.glob(dataset + "*")):
        if run.name != dataset and not run.name.startswith(dataset + "-prompt-"):
            continue
        for marker in sorted(run.glob("*/overall.csv")):
            folder = marker.parent
            rows = read_rows(folder / "predictions.csv")
            transcripts = {r["id"]: r["reference"] for r in rows}
            if len(rows) != len(samples) or transcripts != refs:
                raise ValueError(f"{folder}: 샘플 ID 또는 기준 전사가 평가 세트와 다릅니다.")
            if any(r["prediction"] is None for r in rows):
                raise ValueError(f"{folder}: prediction 열을 확인하세요.")
            settings = json.loads((folder / "settings.json").read_text(encoding="utf-8"))
            if settings.get("prompt_template"):
                condition = "지역 힌트"
            elif settings.get("role_prompt"):
                condition = "역할 문구"
            else:
                condition = "한국어만"
            sources[(run.name, folder.name, condition)] = rows
    if not sources:
        raise ValueError(f"{dataset}: 완료된 STT 실험이 없습니다.")
    return sources


def compare(sources, corrections, output):
    details = []
    summaries = []
    for (run, model, condition), rows in sources.items():
        raw_scores = []
        refined_scores = []
        improved = worse = 0
        for row in rows:
            raw = row["prediction"]
            # 빈 입력은 새 발화를 생성할 근거가 없어 그대로 빈 전사로 채점한다.
            refined = corrections[raw] if raw.strip() else ""
            raw_score = text_scores(row["reference"], raw)
            new_score = text_scores(row["reference"], refined)
            raw_scores.append({**row, **raw_score})
            refined_scores.append({**row, **new_score, "prediction": refined})
            delta = new_score["errors"] - raw_score["errors"]
            improved += int(delta < 0)
            worse += int(delta > 0)
            details.append(
                dict(
                    experiment=run,
                    condition=condition,
                    model=model,
                    id=row["id"],
                    region=row["region"],
                    reference=row["reference"],
                    raw=raw,
                    refined=refined,
                    raw_char_errors=raw_score["errors"],
                    refined_char_errors=new_score["errors"],
                )
            )

        before = metrics(raw_scores)
        after = metrics(refined_scores)
        summary = dict(
            experiment=run,
            condition=condition,
            model=model,
            clips=len(rows),
            improved=improved,
            tied=len(rows) - improved - worse,
            worse=worse,
        )
        # 배치 정제 실험이므로 원래 STT 지연을 후처리 지연으로 표시하지 않는다.
        for field in (
            "errors",
            "ref_chars",
            "cer_pct",
            "wer_pct",
            "jamo_error_pct",
            "exact_clips",
            "exact_match_pct",
            "empty",
        ):
            summary["raw_" + field] = before[field]
            summary["refined_" + field] = after[field]
        summaries.append(summary)
    write_csv(output / "predictions.csv", details)
    write_csv(output / "summary.csv", summaries)
