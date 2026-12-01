# 말똑무 한국어 온디바이스 음성 인식·합성 조사

조사 기준일은 2026년 11월 25일이다. 휴대폰 실기는 아직 측정하지 않았으며, 파일 크기는 배포자가 공개한 파일 기준이다.

## 먼저 검토할 구성

음성 합성은 현재 `src/ConversationScreen.tsx`에서 사용 중인 `expo-speech`의 `ko-KR`을 유지하고, 음성 인식은 Whisper base 다국어 양자화 모델을 iPhone·Android 실기에서 검증하는 것을 추천한다. 앱 용량을 가장 줄이는 것이 우선이라면 별도 파일을 넣기 전에 운영체제의 한국어 음성 인식을 비교할 수 있다. 로컬 STT는 음성 원본을 휴대폰에서 처리한다. 서버에서 GPT-6 Luna를 호출하는 설계라면 인식한 텍스트는 서버로 전송되고, 대화 답변을 생성할 때 인터넷이 필요하다. [GPT-6 Luna 공식 모델 정보](https://developers.openai.com/api/docs/models/gpt-6-luna)

## STT

- **Whisper base 다국어 + `whisper.rn`**. OpenAI의 MIT 라이선스 모델을 `whisper.cpp` 기반 React Native 라이브러리로 iOS·Android에서 기기 안에서 실행하는 후보. 한국어 언어 코드는 `ko`이고 파일명에 `.en`이 붙은 영어 전용 모델은 제외한다. 대표 파일 `ggml-base-q5_1.bin`은 57 MiB(59.7 MB), 더 가벼운 `tiny-q5_1`은 32.2 MB이다. Expo는 네이티브 라이브러리가 포함된 개발 빌드로 확인해야 한다. [Whisper 및 라이선스](https://github.com/openai/whisper#license) · [언어 코드](https://github.com/openai/whisper/blob/main/whisper/tokenizer.py) · [파일 크기](https://huggingface.co/ggerganov/whisper.cpp) · [whisper.rn의 Expo 안내](https://github.com/mybigday/whisper.rn#expo) · [Expo 개발 빌드](https://docs.expo.dev/develop/development-builds/introduction/)
- **운영체제의 한국어 인식**. iOS의 `SFSpeechRecognizer`는 요청할 언어에서 `supportsOnDeviceRecognition`을 확인해야 한다. Android의 `createOnDeviceSpeechRecognizer`는 Android 12(API 31)부터 제공되며 서비스와 해당 기기의 한국어 모델 준비 여부를 확인해야 한다. `expo-speech-recognition`은 두 API를 연결할 수 있지만, 현재 iOS 구현은 해당 언어의 로컬 지원이 없을 때 오프라인 강제 옵션을 요청에 설정하지 않으므로, 그대로 사용해 음성이 기기 밖으로 나가지 않는다고 보장할 수 없다. [Apple Speech](https://developer.apple.com/documentation/speech/sfspeechrecognitionrequest/requiresondevicerecognition) · [Android SpeechRecognizer](https://developer.android.com/reference/android/speech/SpeechRecognizer#createOnDeviceSpeechRecognizer(android.content.Context)) · [Android 설치 언어 확인](https://developer.android.com/reference/android/speech/RecognitionSupport) · [Expo 연결 라이브러리 이슈 #169](https://github.com/jamsch/expo-speech-recognition/issues/169)
- **SenseVoiceSmall + sherpa-onnx**. 한국어를 포함한 다국어를 오프라인 인식한다. sherpa-onnx는 Android·iOS를 지원하고 해당 모델의 Android 데모를 공개한다. 2024-07-17판 ONNX 양자화 모델 한 파일이 239 MB이다. 런타임과 모델의 라이선스가 별도이므로 배포 전 모델 조건을 확인한다. [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) · [모델·Android 데모](https://k2-fsa.github.io/sherpa/onnx/sense-voice/pretrained.html) · [ONNX 파일 크기](https://huggingface.co/csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17/tree/main) · [SenseVoice 모델 카드](https://huggingface.co/FunAudioLLM/SenseVoiceSmall)

## TTS

- **휴대폰 기본 한국어 음성 + `expo-speech`**. 이미 앱에 연결되어 있고 기본 엔진의 설치된 음성을 사용하므로 별도 모델 파일을 앱에 넣을 필요가 없다. 사용 가능한 음성과 오프라인 동작은 기기에 따라 확인이 필요하다. Android 음성 엔진은 음성별로 네트워크 연결 필요 여부를 표시하며 Expo 문서는 실제 iPhone의 무음 모드에서 소리가 나지 않는다고 안내한다. 캐릭터마다 똑같은 목소리를 모든 기기에서 제공하기에는 기기별 음성 차이가 있다. [Expo SDK 58 Speech](https://docs.expo.dev/versions/v58.0.0/sdk/speech/) · [Android Voice](https://developer.android.com/reference/android/speech/tts/Voice#isNetworkConnectionRequired())
- **Supertonic 3**. Supertone의 `ko` 지원 오프라인 음성 합성 모델이다. 공식 ONNX 폴더는 약 398 MB이고, sherpa-onnx에서 더 작은 INT8 배포 및 한국어 예제를 제공한다. 원 개발자의 저장소는 2026년 9월 9일 아카이브되어 공식 업데이트와 지원이 종료됐다. iOS 예제가 있고 sherpa-onnx에서 Android 데모를 제공하지만, 말똑무에서 쓰려면 런타임을 포함한 개발용 앱을 만들어 두 운영체제에서 속도를 검증해야 한다. 예제 코드는 MIT, 모델 가중치는 OpenRAIL-M이다. [모델 카드·라이선스](https://huggingface.co/Supertone/supertonic-3) · [ONNX 파일 크기](https://huggingface.co/supertone-oss-archive/supertonic-3/tree/main/onnx) · [공식 예제](https://github.com/supertone-oss-archive/supertonic) · [sherpa 한국어·INT8 예제](https://k2-fsa.github.io/sherpa/onnx/tts/supertonic.html)

채택 전에는 두 운영체제에서 비행기 모드로 음성 인식과 합성을 각각 확인하고, 구형 또는 보급형 기기에서 사투리·작은 목소리·생활 소음이 섞인 짧은 발화의 인식 결과와 발화를 마친 뒤 텍스트가 뜨기까지 걸리는 시간을 비교한다. TTS는 실제 iPhone의 무음 모드와 Android에 설치된 한국어 음성에서도 확인한다.
