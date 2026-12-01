"""Codex 로그인으로만 STT 전사를 정제한다. 오디오와 기준 전사는 보내지 않는다."""

import hashlib
import json
import math
import os
import subprocess
import tempfile
from collections import defaultdict
from pathlib import Path

from config import REFINEMENT_PROMPT as PROMPT

MODEL = "gpt-6-luna"
SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["items"],
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["id", "corrected"],
                "properties": {"id": {"type": "integer"}, "corrected": {"type": "string"}},
            },
        }
    },
}


def chatgpt_env():
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith("OPENAI_") and k not in {"CODEX_API_KEY", "CODEX_THREAD_ID"}
    }
    status = subprocess.run(["codex", "login", "status"], env=env, capture_output=True, text=True)
    if status.returncode or "Logged in using ChatGPT" not in status.stdout + status.stderr:
        raise RuntimeError("Codex가 ChatGPT 계정으로 로그인되어 있어야 합니다.")
    return env


def make_batches(sources, size=48):
    # 같은 녹음의 다른 모델 전사가 한 세션에서 서로 단서가 되는 것을 방지한다.
    origins = defaultdict(set)
    for rows in sources.values():
        for row in rows:
            if row["prediction"].strip():
                origins[row["prediction"]].add(row["id"])
    count = math.ceil(len(origins) / size)
    batches = [[] for _ in range(count)]
    used = [set() for _ in range(count)]
    for text in sorted(origins, key=lambda t: hashlib.sha256(t.encode()).digest()):
        eligible = [
            i
            for i in range(len(batches))
            if len(batches[i]) < size and used[i].isdisjoint(origins[text])
        ]
        if eligible:
            idx = min(eligible, key=lambda i: len(batches[i]))
        else:
            idx = len(batches)
            batches.append([])
            used.append(set())
        batches[idx].append(text)
        used[idx].update(origins[text])
    return batches


def decode(items, texts):
    if len(items) != len(texts):
        raise ValueError("Luna 응답 개수가 입력과 다릅니다.")
    outputs = {}
    for item in items:
        idx = item["id"]
        if type(idx) is not int or idx in outputs or not 1 <= idx <= len(texts):
            raise ValueError("Luna 응답 ID 오류")
        if not isinstance(item["corrected"], str):
            raise ValueError("Luna 정제 결과의 자료형 오류")
        outputs[idx] = item["corrected"].strip()
    return {text: outputs[i] for i, text in enumerate(texts, 1)}


def refine_batch(texts, cache_dir, env):
    payload = json.dumps([{"id": i, "text": s} for i, s in enumerate(texts, 1)], ensure_ascii=False)
    instruction = PROMPT + "\n\n" + payload
    key = hashlib.sha256((MODEL + "\n" + instruction).encode()).hexdigest()
    cache = cache_dir / f"{key}.json"
    if cache.is_file():
        saved = json.loads(cache.read_text(encoding="utf-8"))
        return decode(saved["items"], texts), saved["session_id"]
    if env is None:
        raise FileNotFoundError(f"SCORE_ONLY 모드에 필요한 Codex 정제 결과가 없습니다: {key}")

    with tempfile.TemporaryDirectory(prefix="stt-codex-") as tmp:
        work = Path(tmp)
        schema = work / "schema.json"
        answer = work / "answer.json"
        schema.write_text(json.dumps(SCHEMA), encoding="utf-8")
        cmd = [
            "codex",
            "-a",
            "never",
            "exec",
            "--ignore-user-config",
            "--skip-git-repo-check",
            "-m",
            MODEL,
            "-s",
            "read-only",
            "-c",
            'forced_login_method="chatgpt"',
            "-c",
            'model_provider="openai"',
            "-c",
            'model_reasoning_effort="low"',
            "-c",
            'web_search="disabled"',
            "-c",
            "project_doc_max_bytes=0",
            "--disable",
            "memories",
            "--disable",
            "apps",
            "--disable",
            "plugins",
            "--disable",
            "multi_agent",
            "--disable",
            "shell_tool",
            "--disable",
            "unified_exec",
            "--json",
            "--output-schema",
            str(schema),
            "-o",
            str(answer),
            "-",
        ]
        proc = subprocess.run(
            cmd, cwd=work, env=env, input=instruction, capture_output=True, text=True
        )
        if proc.returncode or not answer.is_file():
            raise RuntimeError(
                f"Codex 세션 실패 ({proc.returncode}): {proc.stderr[-1800:]} {proc.stdout[-900:]}"
            )
        events = [json.loads(line) for line in proc.stdout.splitlines() if line.strip()]
        session = next(e["thread_id"] for e in events if e.get("type") == "thread.started")
        completed = next(e for e in events if e.get("type") == "turn.completed")
        for e in events:
            if e.get("type") == "item.completed" and e["item"]["type"] not in {
                "agent_message",
                "reasoning",
            }:
                raise ValueError(f"정제 세션에서 도구 사용이 감지됐습니다: {session}")
        items = json.loads(answer.read_text(encoding="utf-8"))["items"]
        corrections = decode(items, texts)

    saved = dict(model=MODEL, session_id=session, items=items, usage=completed.get("usage"))
    temporary = cache.with_suffix(".tmp")
    temporary.write_text(json.dumps(saved, ensure_ascii=False, indent=2), encoding="utf-8")
    temporary.replace(cache)
    return corrections, session
