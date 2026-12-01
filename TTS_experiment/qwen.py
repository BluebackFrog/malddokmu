import json

from config import COMMON_LINES, OUTPUT, QWEN_VOICE_PROMPTS
from src.candidates import make_candidate_page
from src.qwen_voice import QwenVoiceDesign
from src.recordings import record


def main():
    engine = QwenVoiceDesign()
    samples = record(
        engine, {character: character for character in QWEN_VOICE_PROMPTS},
        common_lines={"walk": COMMON_LINES["walk"]},
    )
    report = {
        "model": "mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-4bit",
        "revision": engine.model_revision, "seed": engine.seed, "device": "Apple GPU",
        "voice_prompts": QWEN_VOICE_PROMPTS, "samples": samples,
    }
    path = OUTPUT / "qwen_samples.json"
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    make_candidate_page(samples)
    print(path)


if __name__ == "__main__":
    main()
