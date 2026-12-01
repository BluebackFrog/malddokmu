"""사용법: python3 score.py predictions.csv"""
import argparse
import csv
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path


def read_texts(path, column):
    texts = {}
    with path.open(encoding="utf-8-sig", newline="") as source:
        rows = csv.DictReader(source)
        if not {"id", column}.issubset(rows.fieldnames or []):
            raise ValueError(f"{path.name}에 id, {column} 열이 필요합니다.")
        for row in rows:
            sample_id = (row["id"] or "").strip()
            if not sample_id or sample_id in texts or row[column] is None:
                raise ValueError(f"{path.name}의 {rows.line_num}행을 확인하세요. ID 또는 텍스트 열 오류입니다.")
            texts[sample_id] = row[column]
    return texts


def normalize(text):
    # 한글은 완성형으로 통일하고 공백과 문장부호를 제외한다. 숫자 표기는 유지한다.
    text = unicodedata.normalize("NFC", text).lower()
    return "".join(c for c in text if not c.isspace() and not unicodedata.category(c).startswith("P"))


def edit_distance(reference, prediction):
    previous = list(range(len(prediction) + 1))
    for i, expected in enumerate(reference, start=1):
        current = [i]
        for j, actual in enumerate(prediction, start=1):
            current.append(min(previous[j] + 1, current[-1] + 1, previous[j - 1] + (expected != actual)))
        previous = current
    return previous[-1]


def print_score(rows):
    count = len(rows)
    errors = sum(row[0] for row in rows)
    total = sum(row[1] for row in rows)
    empty = sum(row[2] for row in rows)
    print(f"{count}개 음성 | 빈 응답 {empty}개 | 글자 오류율(CER) {errors / total:.2%} ({errors}/{total})")


def main():
    parser = argparse.ArgumentParser(description="음성 인식 결과를 정답 전사와 비교합니다.")
    parser.add_argument("predictions", type=Path, help="id,prediction 열이 있는 UTF-8 CSV 파일")
    parser.add_argument("--manifest", type=Path, default=Path(__file__).with_name("manifest.csv"),
                        help="채점할 벤치마크의 manifest.csv")
    parser.add_argument("--group-by", choices=["sex", "region", "speaker"],
                        help="전체 결과와 함께 해당 열의 그룹별 CER을 표시합니다.")
    args = parser.parse_args()
    refs = read_texts(args.manifest, "reference")
    predictions = read_texts(args.predictions, "prediction")
    if refs.keys() != predictions.keys():
        missing = sorted(refs.keys() - predictions.keys())
        extra = sorted(predictions.keys() - refs.keys())
        raise ValueError(f"예측 ID 불일치. 누락 {len(missing)}개 {missing[:3]}, 추가 {len(extra)}개 {extra[:3]}")
    scores = {}
    for sample_id, text in refs.items():
        reference = normalize(text)
        prediction = normalize(predictions[sample_id])
        if not reference:
            raise ValueError(f"{sample_id}에 채점할 정답 글자가 없습니다.")
        scores[sample_id] = (edit_distance(reference, prediction), len(reference), not prediction)
    if not scores:
        raise ValueError("채점할 음성이 없습니다.")
    groups = defaultdict(list)
    if args.group_by:
        labels = read_texts(args.manifest, args.group_by)
        for sample_id, label in labels.items():
            groups[label].append(scores[sample_id])
    print_score(scores.values())
    for label, rows in sorted(groups.items()):
        print(label, end=" | ")
        print_score(rows)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as exc:
        sys.exit(str(exc))
