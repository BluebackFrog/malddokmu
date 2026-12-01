from pathlib import Path

ROOT = Path(__file__).resolve().parent
MODELS = ROOT / "models"
OUTPUT = ROOT / "output"

# 두 모델 모두 기본 속도 1배, 한국어, CPU로 합성합니다.
SPEED = 1.0
THREADS = 4
SUPERTONIC_STEPS = 8

# 모든 캐릭터가 똑같이 읽는 대사입니다. 물음, 위로, 시간 표현을 비교합니다.
COMMON_LINES = {
    "walk": ("산책 이야기", "산책 다녀오셨어요? 오늘은 어디까지 걸으셨어요?"),
    "comfort": ("말벗의 위로", "그런 날도 있지요. 천천히 말씀하세요. 제가 듣고 있어요."),
    "time": ("다음 약속", "그럼 내일 오후 두 시에 또 이야기해요."),
}

# 이름, Supertonic 음색, Kitten 한국어 음색, 앱에 있는 대사 순서입니다.
# 고유 대사는 src/companionProfiles.ts에서 가져왔고, 화면 줄바꿈만 공백으로 옮겼습니다.
CHARACTERS = {
    "hodam": ("호담이", "M2", "Minjun", "어흥~ 놀라셨슈? 저 수다 떨러 왔어유."),
    "boksil": ("복실이", "F2", "Seoyeon", "오셨어요? 오늘 이야기가 궁금해요!"),
    "dodam": ("도담이", "M1", "Jihoon", "천천히 말씀하셔유. 이야기는 서두를 것 없지유."),
    "boksoon": ("복순 할머니", "F4", "Seoyeon", "이야기 나누면 더 재밌지라. 우리 하나씩 꺼내볼까요?"),
    "deoksu": ("덕수 할아버지", "M4", "Minjun", "급할 거 있습니꺼. 천천히 말씀해 주이소."),
}

# 나이·지역·말하는 태도를 지정해 동일한 설정으로 공통 대사와 고유 대사를 읽습니다.
QWEN_VOICE_PROMPTS = {
    "boksoon": (
        "A Korean woman in her mid-seventies from Jeolla, speaking to a familiar neighbor. "
        "A mature, gently weathered, warm voice, clear syllables, relaxed conversational pace. "
        "Subtle Jeolla inflection. Keep the written Korean words exactly."
    ),
    "deoksu": (
        "A Korean man in his late seventies from Gyeongsang, speaking to a familiar neighbor. "
        "A mature, low and slightly textured voice, calm and unhurried with clear articulation. "
        "Subtle Gyeongsang inflection. Keep the written Korean words exactly."
    ),
}

# 무료 계정에서도 조회된 기본 음색입니다. Gemini 두 모델은 같은 목소리로 비교합니다.
CLOUD_VOICES = {
    "ssfm-v31": {
        "boksoon": ("숙희", "tc_61c2f70c343884babeed840b"),
        "deoksu": ("덕춘", "tc_5c3c52c95827e00008dd7f34"),
    },
    "eleven_v4_turbo": {
        "boksoon": ("Bella", "hpp4J3VqNfWAUOO0d1Us"),
        "deoksu": ("Bill", "pqHfZKP75CvOlQylNhV4"),
    },
}
GEMINI_VOICES = {
    "boksoon": ("한국어 이야기꾼 2", "ko-kr-storyteller-2"),
    "deoksu": ("부산 한국어 말벗 4", "ko-kr-assistant-4"),
}
CLOUD_VOICES["gemini-3.8-flash-tts"] = GEMINI_VOICES
CLOUD_VOICES["gemini-3.8-flash-lite-tts"] = GEMINI_VOICES
