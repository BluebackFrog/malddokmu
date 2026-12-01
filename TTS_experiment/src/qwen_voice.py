import mlx.core as mx
import numpy as np
from mlx_audio.tts.utils import load

import config


class QwenVoiceDesign:
    name = "Qwen3-TTS VoiceDesign"
    key = "qwen3-voicedesign"
    weights = "MLX 4bit"
    seed = 42
    model_revision = "5c390979e4b93af5f2932f90742ca99c7dd04687"

    def __init__(self):
        self.model = load(config.MODELS / "qwen3-tts-voicedesign-4bit", strict=True)

    def generate(self, text, voice):
        mx.random.seed(self.seed)
        result, = self.model.generate_voice_design(
            text=text,
            instruct=config.QWEN_VOICE_PROMPTS[voice],
            language="korean",
            max_tokens=240,
        )
        if result.token_count >= 240:
            raise ValueError(f"{voice}: 생성 한도까지 도달해 문장 끝을 확인해야 합니다.")
        return np.asarray(result.audio, dtype=np.float32), result.sample_rate
