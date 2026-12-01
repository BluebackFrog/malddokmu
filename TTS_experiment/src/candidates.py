import json
from html import escape
from pathlib import Path
from statistics import median
from string import Template

from config import CHARACTERS, OUTPUT


MODEL_NAMES = {
    "ssfm-v31": "타입캐스트 SSFM 3.1",
    "eleven_v4_turbo": "Eleven v4 Turbo",
    "gemini-3.8-flash-tts": "Gemini 3.8 Flash",
    "gemini-3.8-flash-lite-tts": "Gemini 3.8 Flash-Lite",
}


def listening_card(sample, title, transcript):
    path = escape(sample["path"], quote=True)
    time = sample.get("api_seconds")
    seconds = f' · API 응답 {time:.2f}초' if time is not None else ""
    label = escape(title)
    return (
        f'<div class="card"><strong>{label}</strong>'
        f'<audio controls preload="metadata" data-local aria-label="{label}" src="{path}"></audio>'
        f'<small>음성 {sample["duration_s"]:.2f}초{seconds} · <a href="{path}" download>WAV 저장</a></small>'
        + (f'<details><summary>자동 받아쓰기</summary><p>{escape(transcript)}</p></details>' if transcript else "")
        + '</div>'
    )


def run_summary(runs, transcriptions):
    rows = []
    for run in runs:
        samples = run["samples"]
        if not samples:
            continue
        timings = [sample["api_seconds"] for sample in samples]
        checked = [s for s in samples if s["path"] in transcriptions]
        matches = 0
        for sample in checked:
            original = "".join(c for c in sample["text"] if c.isalnum())
            actual = "".join(c for c in transcriptions[sample["path"]] if c.isalnum())
            matches += original == actual
        score = f"{matches}/{len(checked)}" if checked else "대기"
        rows.append(f'<tr><th scope="row">{escape(MODEL_NAMES[run["model"]])}</th>'
                    f'<td>{len(samples)}개</td><td>{median(timings):.2f}초</td><td>{score}</td></tr>')
    if not rows:
        return ""
    return ('<h2>API 실험 결과</h2><table><thead><tr><th>모델</th><th>파일</th>'
            '<th>응답 시간 중앙값</th><th>받아쓰기 일치</th></tr></thead><tbody>'
            + "".join(rows) + '</tbody></table><p><small>응답 시간은 전체 음성을 받을 때까지 '
            '측정했습니다. 일치 수는 로컬 Qwen3-ASR 받아쓰기에서 띄어쓰기와 문장부호를 제외하고 '
            '원문 전체가 같은 문장의 수입니다.</small></p>')


def make_candidate_page(samples):
    api_path = OUTPUT / "api_samples.json"
    api_runs = json.loads(api_path.read_text()) if api_path.exists() else []
    asr_path = OUTPUT / "api_readback.json"
    transcriptions = json.loads(asr_path.read_text()) if asr_path.exists() else {}
    grouped = {}
    notes = []
    for run in api_runs:
        title = MODEL_NAMES[run["model"]]
        for sample in run["samples"]:
            key = (sample["character"], sample["line_id"])
            grouped.setdefault(key, []).append((sample, f'{title} · {sample["voice"]}'))
        if run["error"]:
            notes.append(f'<p>{escape(title)} 중단 · {escape(run["error"]["reason"])}</p>')
    for sample in samples:
        key = (sample["voice"], sample["line_id"])
        grouped.setdefault(key, []).append((sample, "Qwen3-TTS VoiceDesign · 로컬"))

    sections = []
    for character in ("boksoon", "deoksu"):
        name = escape(CHARACTERS[character][0])
        sections.append(f'<section><h2>{name}</h2>')
        for line_id in ("walk", character):
            rows = grouped[(character, line_id)]
            text = escape(rows[0][0]["text"])
            sections.append(f'<h3>{text}</h3><div class="grid">')
            for sample, title in rows:
                sections.append(listening_card(sample, title, transcriptions.get(sample["path"], "")))
            sections.append('</div>')
        sections.append('</section>')

    records = ['<a href="qwen_samples.json">로컬 합성 설정</a>',
               '<a href="qwen_readback.json">로컬 합성 받아쓰기</a>']
    if api_runs:
        records.append('<a href="api_samples.json">API 합성 설정과 시간</a>')
    if asr_path.exists():
        records.append('<a href="api_readback.json">API 음성 자동 받아쓰기</a>')
    template = Template(Path(__file__).with_suffix(".html").read_text(encoding="utf-8"))
    page = template.substitute(comparison="\n".join(sections),
                               records=run_summary(api_runs, transcriptions) + "<p>" + " · ".join(records) + "</p>" + "".join(notes))
    (OUTPUT / "candidates.html").write_text(page, encoding="utf-8")
