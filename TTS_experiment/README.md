# 말똑무 캐릭터 음성 비교

[듣기 페이지](output/index.html)를 브라우저로 열고 캐릭터를 고릅니다. 각 대사에 두 모델의 재생기가 있습니다. 폴더를 다른 컴퓨터로 옮겨 들을 때는 `output` 전체를 복사합니다. 음성 재생에는 인터넷 연결이 필요하지 않습니다.

## 새 노년 음성 비교

[복순·덕수 비교 듣기](output/candidates.html)에서 캐릭터와 대사별로 각 모델의 실제 출력을 비교할 수 있습니다. 산책 질문은 두 캐릭터가 똑같이 읽고, 각자 사투리 대사를 한 번 더 읽습니다. WAV는 로컬에서 재생할 수 있습니다.

- 타입캐스트 SSFM 3.1은 API의 노년 음색 숙희·덕춘을 사용합니다.
- Eleven v4 Turbo는 기본 제공 여성 중년 Bella와 남성 노년 Bill로 한국어를 읽습니다.
- Gemini 3.8 Flash와 Flash-Lite는 같은 한국어 음색 두 개를 사용합니다. 복순의 기본 음색은 서울 출신 60세 여성 이야기꾼, 덕수의 기본 음색은 부산 출신 51세 남성입니다. 지역과 연령을 명시한 말투 지시는 [설정](config.py)에서 확인할 수 있습니다.
- Qwen3-TTS VoiceDesign은 같은 말투 설명으로 Mac에서 합성한 이전 결과입니다.

[API별 음성·요청 시간](output/api_samples.json) · [로컬 Qwen 합성 결과](output/qwen_samples.json) · [API 음성의 로컬 Qwen3-ASR 받아쓰기](output/api_readback.json) · [로컬 Qwen 음성의 받아쓰기](output/qwen_readback.json)

API 요청 시간은 요청 전송부터 응답 전체를 수신할 때까지로, 파일 저장·변환 시간은 제외합니다. 받아쓰기는 각 결과를 16 kHz 모노로 변환한 후 Qwen3-ASR에 한국어만 지정해 얻었습니다. 사투리 발음·연령대의 자연스러움은 재생기로 직접 비교하세요.

### API 실험 다시 실행하기

Python 환경에 `httpx==0.28.1`을 설치하고 시스템에 `ffmpeg`가 있는지 확인합니다. 이 폴더의 Git 제외 파일 `.env`에 `TYPECAST_API_KEY`, `ELEVENLABS_API_KEY`, `GEMINI_API_KEY`를 설정한 뒤 `python cloud.py`를 실행합니다. 각 모델에 대사 4개씩 요청하며, 예전에 성공한 동일한 요청의 파일과 기록이 있으면 이를 재사용합니다. 인증·한도 오류가 발생하면 그 모델의 남은 호출을 중단합니다. 입력을 변경해 재실행할 때는 새로운 사용량이 발생할 수 있습니다.

### Gemini 첫 발화 시간 측정

[스트리밍 실측표](output/streaming/20261201T124029078111Z/results.md)에는 이전과 같은 대사와 음색으로 측정한 첫 PCM 수신, 첫 발화 출력, 전체 응답 시간이 있습니다. 장치 출력 시각은 Mac의 오디오 드라이버가 제공한 시각입니다. 재생 장치와 네트워크에 따라 달라집니다.

다시 측정하려면 `numpy`, `httpx`, `sounddevice==0.5.6`이 설치된 Python 환경과 연결된 재생 장치가 필요합니다. `python stream_latency.py`를 실행하면 Gemini에 최대 8개 요청을 보내고 새 측정 폴더에 결과와 WAV를 저장합니다. 실험 대사는 작게 재생됩니다.

### Apple Silicon Mac에서 Qwen 샘플 다시 만들기

기존 두 모델과 별도의 Python 3.12 환경을 사용합니다. 아래 명령은 `TTS_experiment`에서 실행합니다. 이 Mac에는 모델 파일이 이미 있습니다. 새 컴퓨터에서는 모델 다운로드 단계가 필요합니다.

```sh
uv venv --python 3.12 .venv/qwen
uv pip install --python .venv/qwen/bin/python mlx-audio==0.6.9 mlx-lm==0.32.2 soundfile==0.14.0
.venv/qwen/bin/hf download mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-4bit --revision 5c390979e4b93af5f2932f90742ca99c7dd04687 --local-dir models/qwen3-tts-voicedesign-4bit
HF_HUB_OFFLINE=1 .venv/qwen/bin/python qwen.py
```

## 이번 비교

앱의 [캐릭터 설정](../src/companionProfiles.ts)에서 다섯 캐릭터의 대사를 하나씩 골랐습니다. 산책을 묻는 말, 위로, 다음 약속 세 문장은 다섯 캐릭터 모두 같은 글과 문장부호로 읽습니다. 기본 속도 1배를 사용하고 합성한 모노 WAV의 음량과 음높이를 그대로 유지했습니다.

| 캐릭터 | Supertonic 3 | Kitten TTS 2 Mini |
|---|---|---|
| 호담이 | M2 | Minjun |
| 복실이 | F2 | Seoyeon |
| 도담이 | M1 | Jihoon |
| 복순 할머니 | F4 | Seoyeon |
| 덕수 할아버지 | M4 | Minjun |

음색은 이번 청취를 위한 임시 배정입니다. Kitten의 한국어 기본 음색은 3개입니다. 같은 음색이 같은 공통 대사를 읽을 때는 파일을 공유합니다. 5명 × 4개 대사 × 2개 모델의 재생 항목 40개가 고유 WAV 34개에 연결됩니다.

[샘플별 기록](output/samples.json)에 원문, 음색, 파일, 음성 길이와 생성 시간이 있습니다. 이 Mac의 CPU 4스레드에서 이번 문장 한 개를 합성하는 데 걸린 중앙값은 Supertonic 3(INT8, 8단계) 0.76초, Kitten Mini(INT4) 0.95초였습니다. 모델 생성자와 WAV 저장은 측정에서 제외했고, 첫 합성에서 모델이 준비에 쓴 시간은 포함했습니다. 휴대폰에서의 속도는 별도로 측정해야 합니다.

산책 질문은 로컬 Nemotron으로 다시 받아썼을 때 8개 음색 모두 원문과 단어가 일치했습니다. 호담이의 “어흥~” 뒤와 덕수의 “있습니꺼?”에서는 원문과 다른 전사가 나왔습니다. 음성 인식기도 사투리를 놓칠 수 있어 발음과 억양은 직접 들어보는 편이 좋습니다.

## 복순·덕수의 노년 음색

복순은 Kitten의 영어 할머니 음색 Edith를 한국어 발음 처리와 결합해 같은 네 대사를 합성했습니다. ‘할머니 원음색’은 Edith의 음색과 운율을 사용합니다. 혼합판은 음색 부분을 Edith와 한국어 화자 서연에서 절반씩 가져오고 운율은 서연에서 가져옵니다. 두 조건 모두 속도 1배입니다. 기존 비교에 WAV 8개를 추가했습니다. [Kitten 모델 카드](https://huggingface.co/KittenML/kitten-tts-2-mini) · [음색과 운율을 나누는 모델 구현](https://github.com/KittenML/KittenTTS/blob/5802f6b956844919ecf210f4e55f4750a6ad7c6f/kittenml/kittentts2_tiny/torch_model.py)

영어 음색 전체를 적용한 예시와 혼합판 모두 사투리나 시간 표현을 다시 받아쓸 때 단어 누락과 오류가 있었습니다. 혼합판의 위로 대사는 로컬 Nemotron이 단어를 모두 인식했습니다. 청감상 나이와 사투리의 자연스러움은 직접 들어보고 판단해야 합니다.

덕수에게 임시로 배정한 M4는 제작사가 젊은 인상의 남성 음색으로 소개합니다. 공개된 한국어 노년 캐릭터 Alphonse의 시연도 덕수의 페이지에서 들을 수 있습니다. 해당 시연은 제작사가 별도로 만든 목소리이고, 기본 프리셋에 Alphonse의 음색 파일은 들어 있지 않습니다. [Supertonic 음색 설명](https://github.com/supertone-oss-archive/supertonic-py/blob/main/docs/voices.md) · [제작사 음성 예시](https://huggingface.co/Supertone/supertonic-3#custom-voices-and-audio-samples)

## 다시 생성하기

`config.py`에서 대사, 음색과 속도를 바꿀 수 있습니다. 실험 폴더에서 Python 3.12 환경으로 아래 명령을 실행합니다. 설치한 모델 파일은 `models`에 있습니다.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m pip install --no-deps 'https://codeload.github.com/KittenML/KittenTTS/tar.gz/5802f6b956844919ecf210f4e55f4750a6ad7c6f'
python main.py
```

Kitten은 INT4를 지원하는 공식 소스 버전을 고정했고 한국어 ONNX 실행에 필요한 라이브러리만 설치합니다. Windows에서는 가상 환경을 `.venv\Scripts\activate`로 활성화합니다.

### 새 컴퓨터에서 모델 받기

`models`는 Git에서 제외됩니다. macOS/Linux에서는 처음 한 번 아래 명령으로 같은 가중치를 받을 수 있습니다. Windows에서도 아래 배포 주소의 Supertonic 압축 파일을 `models`에 풀고, 동일한 `hf download` 명령을 실행할 수 있습니다.

```sh
mkdir -p models
curl -fL -o models/supertonic.tar.bz2 https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2
tar -xf models/supertonic.tar.bz2 -C models
hf download KittenML/kitten-tts-2-mini config.json vocab.json voices_ko.npz voices_en.npz kitten_tts_2_mini_int4.onnx --revision 8e89ae2a718ee4bb893c67d67657e520e6112faf --local-dir models/kitten-tts-2-mini
```

[Supertonic 3 모델 카드](https://huggingface.co/Supertone/supertonic-3) · [sherpa-onnx 배포 예제](https://github.com/k2-fsa/sherpa-onnx/blob/master/python-api-examples/supertonic-tts.py) · [Kitten TTS 2 Mini 모델 카드](https://huggingface.co/KittenML/kitten-tts-2-mini)
