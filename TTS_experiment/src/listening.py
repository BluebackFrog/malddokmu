import json
from html import escape
from string import Template

import config


def make_listening_page(samples):
    by_character = {}
    for sample in samples:
        for character in sample["characters"]:
            by_character.setdefault((character, sample["line_id"]), []).append(sample)

    sections = []
    options = []
    for character, (name, super_voice, kitten_voice, own_line) in config.CHARACTERS.items():
        selected = " selected" if character == "boksoon" else ""
        options.append(f'<option value="{escape(character)}"{selected}>{escape(name)}</option>')
        lines = {character: ("캐릭터 대사", own_line), **config.COMMON_LINES}
        cards = []
        for line_id, (label, text) in lines.items():
            players = []
            for sample in by_character[character, line_id]:
                caption = escape(f'{sample["model"]} · {sample["voice"]}')
                title = escape(f'{name} · {label} · {caption}')
                path = escape(sample["path"], quote=True)
                players.append(
                    f'<div><b>{caption}</b><audio controls preload="none" '
                    f'aria-label="{title}" src="{path}"></audio></div>'
                )
            cards.append(
                f'<article><small>{escape(label)}</small><h3>{escape(text)}</h3>'
                f'<div class="players">{"".join(players)}</div></article>'
            )
        reference = ""
        if character == "deoksu":
            reference = (
                '<p>Supertonic의 별도 제작 예시도 들어보세요. '
                '<a href="https://huggingface.co/Supertone/supertonic-3/resolve/main/audio_samples/alphonse_supertonic3.wav">'
                '한국어 노년 캐릭터 Alphonse</a> (인터넷 연결 필요)</p>'
            )
        sections.append(
            f'<section id="{escape(character)}"><h2>{escape(name)}</h2>'
            f'{reference}{"".join(cards)}</section>'
        )

    template = Template((config.ROOT / "src" / "listening.html").read_text(encoding="utf-8"))
    page = template.substitute(options="".join(options), sections="".join(sections))
    manifest = {
        "language": "ko", "device": "CPU", "threads": config.THREADS,
        "speed": config.SPEED, "supertonic_steps": config.SUPERTONIC_STEPS,
        "samples": samples,
    }
    (config.OUTPUT / "samples.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (config.OUTPUT / "index.html").write_text(page, encoding="utf-8")
