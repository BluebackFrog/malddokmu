import json
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import sherpa_onnx as sherpa
from kittenml import KittenTTS2Tiny

import config


class Supertonic:
    name = "Supertonic 3"
    key = "supertonic3"
    weights = "INT8"

    def __init__(self):
        folder = config.MODELS / "sherpa-onnx-supertonic-3-tts-int8-2026-05-11"
        network = sherpa.OfflineTtsSupertonicModelConfig(
            duration_predictor=str(folder / "duration_predictor.int8.onnx"),
            text_encoder=str(folder / "text_encoder.int8.onnx"),
            vector_estimator=str(folder / "vector_estimator.int8.onnx"),
            vocoder=str(folder / "vocoder.int8.onnx"),
            tts_json=str(folder / "tts.json"),
            unicode_indexer=str(folder / "unicode_indexer.bin"),
            voice_style=str(folder / "voice.bin"),
        )
        model = sherpa.OfflineTtsModelConfig(
            supertonic=network, num_threads=config.THREADS, provider="cpu"
        )
        tts_config = sherpa.OfflineTtsConfig(model=model)
        if not tts_config.validate():
            raise ValueError(f"Supertonic 모델 파일을 확인하세요: {folder}")
        self.tts = sherpa.OfflineTts(tts_config)

    def generate(self, text, voice):
        # 배포본은 F1…F5, M1…M5 파일 이름 순으로 음색을 저장합니다.
        voices = ("F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5")
        options = sherpa.GenerationConfig()
        options.sid = voices.index(voice)
        options.speed = config.SPEED
        options.num_steps = config.SUPERTONIC_STEPS
        options.extra = {"lang": "ko"}
        audio = self.tts.generate(text, options)
        return audio.samples, audio.sample_rate


class Kitten:
    name = "Kitten TTS 2 Mini"
    key = "kitten2mini"
    weights = "INT4"

    def __init__(self, folder=config.MODELS / "kitten-tts-2-mini"):
        self.tts = KittenTTS2Tiny(
            str(folder),
            backend="cpu", weights="int4", threads=config.THREADS,
        )

    def generate(self, text, voice):
        audio = self.tts.generate(text, voice=voice, language="ko", speed=config.SPEED)
        return audio, self.tts.sample_rate


@contextmanager
def kitten_with_edith(*, blend_with_seoyeon):
    # 다국어 공통 합성망에 영어 팩의 Edith 음색과 한국어 발음 처리를 조합합니다.
    folder = config.MODELS / "kitten-tts-2-mini"
    settings = json.loads((folder / "config.json").read_text(encoding="utf-8"))
    ko = settings["languages"]["ko"]
    en = settings["languages"]["en"]
    if ko["model_files"]["int4"] != en["model_files"]["int4"]:
        raise ValueError("Edith 실험에는 같은 한국어·영어 합성망이 필요합니다.")
    ko["model_files"]["int4"] = str(folder / ko["model_files"]["int4"])
    settings["voices"]["ko"] = [v for v in settings["voices"]["en"] if v["name"] == "Edith"]
    settings["vocab"] = str(folder / settings["vocab"])

    # 모델 원본 설정과 기존 한국어 화자 목록을 보존합니다.
    with TemporaryDirectory() as temp:
        if blend_with_seoyeon:
            # 공식 구조에서 앞 128차원은 음색, 뒤 128차원은 운율을 조건화합니다.
            with np.load(folder / en["voices"]) as en_pack, np.load(folder / ko["voices"]) as ko_pack:
                edith = en_pack["edith"]
                seoyeon = ko_pack["seoyeon"]
                if edith.shape != seoyeon.shape or edith.shape[1] != 256:
                    raise ValueError("Kitten 음색 벡터의 규격을 확인하세요.")
                timbre = (edith[:, :128] + seoyeon[:, :128]) / 2
                style = np.concatenate((timbre, seoyeon[:, 128:]), axis=1)
            np.savez(Path(temp) / "voices.npz", edith=style)
            ko["voices"] = "voices.npz"
            key, label = "kitten-edith-ko", "Kitten · Edith와 서연 혼합"
        else:
            ko["voices"] = str(folder / en["voices"])
            key, label = "kitten-edith-original", "Kitten · 할머니 원음색"

        (Path(temp) / "config.json").write_text(json.dumps(settings), encoding="utf-8")
        engine = Kitten(Path(temp))
        engine.key = key
        engine.name = label
        yield engine
