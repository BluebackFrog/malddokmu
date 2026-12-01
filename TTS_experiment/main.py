from config import CHARACTERS, OUTPUT
from src.listening import make_listening_page
from src.recordings import record
from src.synthesis import Kitten, Supertonic, kitten_with_edith


def main():
    OUTPUT.mkdir(exist_ok=True)
    super_voices = {key: profile[1] for key, profile in CHARACTERS.items()}
    kitten_voices = {key: profile[2] for key, profile in CHARACTERS.items()}
    all_samples = record(Supertonic(), super_voices)
    all_samples.extend(record(Kitten(), kitten_voices))
    for blend in (False, True):
        with kitten_with_edith(blend_with_seoyeon=blend) as edith:
            all_samples.extend(record(edith, {"boksoon": "Edith"}))
    make_listening_page(all_samples)
    print(f"{len(all_samples)}개 음성 생성 완료 · {OUTPUT / 'index.html'}")


if __name__ == "__main__":
    main()
