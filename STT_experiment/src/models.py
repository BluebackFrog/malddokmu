import os
import wave
from pathlib import Path

import numpy as np

# 두 휴대폰용 INT8 배포본의 고정 리비전. 같은 가중치로 재실험할 수 있다.
LOCAL_MODELS = {
    "nemotron": (
        "csukuangfj2/sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11",
        "ab43d895f5985b1bbab8b6eac8607fcdc05343f3",
        ("encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt"),
    ),
    "qwen3": (
        "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
        "68818b2313fe77bd06f6a7c5068ff3ef59d02b8a",
        (
            "conv_frontend.onnx",
            "encoder.int8.onnx",
            "decoder.int8.onnx",
            "tokenizer/merges.txt",
            "tokenizer/tokenizer_config.json",
            "tokenizer/vocab.json",
        ),
    ),
}
API_MODEL = "gpt-transcribe"


def model_files(name, cache):
    from huggingface_hub import snapshot_download
    from huggingface_hub.errors import LocalEntryNotFoundError

    repo, revision, files = LOCAL_MODELS[name]
    options = dict(repo_id=repo, revision=revision, allow_patterns=list(files), cache_dir=cache)
    try:
        folder = Path(snapshot_download(**options, local_files_only=True))
        if all((folder / filename).is_file() for filename in files):
            return folder
    except LocalEntryNotFoundError:
        pass
    return Path(snapshot_download(**options))


def samples_from_wav(path):
    # 포맷과 해시는 실험을 시작할 때 전체 입력에 대해 검사한다.
    with wave.open(str(path), "rb") as wav:
        pcm = wav.readframes(wav.getnframes())
    return np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0


def load_transcriber(name, cache, threads, prompt=""):
    if name == API_MODEL:
        from openai import OpenAI

        if not os.environ.get("OPENAI_API_KEY"):
            raise ValueError("gpt-transcribe를 실행하려면 OPENAI_API_KEY를 설정하세요.")
        client = OpenAI(base_url="https://api.openai.com/v1", max_retries=0, timeout=60)

        def transcribe_api(path, hint=prompt):
            context = {"prompt": hint} if hint else {}
            with path.open("rb") as audio:
                result = client.audio.transcriptions.create(
                    model=API_MODEL, file=audio, languages=["ko"], **context
                )
            return result.text

        return transcribe_api

    import sherpa_onnx

    if name not in LOCAL_MODELS:
        raise ValueError(f"지원하지 않는 모델: {name}")
    folder = model_files(name, cache)
    common = dict(
        encoder=str(folder / "encoder.int8.onnx"),
        decoder=str(folder / "decoder.int8.onnx"),
        num_threads=threads,
        provider="cpu",
    )
    if name == "qwen3":
        recognizer = sherpa_onnx.OfflineRecognizer.from_qwen3_asr(
            **common,
            conv_frontend=str(folder / "conv_frontend.onnx"),
            tokenizer=str(folder / "tokenizer"),
        )

        def transcribe_qwen(path, hint=prompt):
            stream = recognizer.create_stream()
            stream.set_option("language", "Korean")
            if hint:
                # 새 음성 스트림마다 해당 샘플의 문구를 시스템 메시지에 넣는다.
                stream.set_option("hotwords", hint)
            stream.accept_waveform(16000, samples_from_wav(path))
            recognizer.decode_stream(stream)
            return stream.result.text

        return transcribe_qwen

    recognizer = sherpa_onnx.OnlineRecognizer.from_transducer(
        **common,
        joiner=str(folder / "joiner.int8.onnx"),
        tokens=str(folder / "tokens.txt"),
    )

    def transcribe_nemotron(path, hint=prompt):
        if hint:
            raise ValueError("Nemotron은 텍스트 힌트를 지원하지 않습니다.")
        stream = recognizer.create_stream()
        stream.set_option("language", "ko-KR")
        # sherpa-onnx 파일 디코더 기본값처럼 시작에 0.5초, 끝에 0.8초 무음을 붙인다.
        stream.accept_waveform(16000, np.zeros(8000, dtype=np.float32))
        stream.accept_waveform(16000, samples_from_wav(path))
        stream.accept_waveform(16000, np.zeros(12800, dtype=np.float32))
        stream.input_finished()
        while recognizer.is_ready(stream):
            recognizer.decode_stream(stream)
        return recognizer.get_result(stream)

    return transcribe_nemotron
