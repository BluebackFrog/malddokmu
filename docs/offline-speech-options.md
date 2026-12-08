# 말똑무 한국어 온디바이스 음성 합성 조사

조사 기준일은 2026년 11월 25일이다. 휴대폰 실기는 아직 측정하지 않았으며, 파일 크기는 배포자가 공개한 파일 기준이다.

- **휴대폰 기본 한국어 음성 + `expo-speech`**. 이미 앱에 연결되어 있고 기본 엔진의 설치된 음성을 사용하므로 별도 모델 파일을 앱에 넣을 필요가 없다. 사용 가능한 음성과 오프라인 동작은 기기에 따라 확인이 필요하다. Android 음성 엔진은 음성별로 네트워크 연결 필요 여부를 표시하며 Expo 문서는 실제 iPhone의 무음 모드에서 소리가 나지 않는다고 안내한다. 캐릭터마다 똑같은 목소리를 모든 기기에서 제공하기에는 기기별 음성 차이가 있다. [Expo SDK 58 Speech](https://docs.expo.dev/versions/v58.0.0/sdk/speech/) · [Android Voice](https://developer.android.com/reference/android/speech/tts/Voice#isNetworkConnectionRequired())
- **Supertonic 3**. Supertone의 `ko` 지원 오프라인 음성 합성 모델이다. 공식 ONNX 폴더는 약 398 MB이고, sherpa-onnx에서 더 작은 INT8 배포 및 한국어 예제를 제공한다. 원 개발자의 저장소는 2026년 9월 9일 아카이브되어 공식 업데이트와 지원이 종료됐다. iOS 예제가 있고 sherpa-onnx에서 Android 데모를 제공하지만, 말똑무에서 쓰려면 런타임을 포함한 개발용 앱을 만들어 두 운영체제에서 속도를 검증해야 한다. 예제 코드는 MIT, 모델 가중치는 OpenRAIL-M이다. [모델 카드·라이선스](https://huggingface.co/Supertone/supertonic-3) · [ONNX 파일 크기](https://huggingface.co/supertone-oss-archive/supertonic-3/tree/main/onnx) · [공식 예제](https://github.com/supertone-oss-archive/supertonic) · [sherpa 한국어·INT8 예제](https://k2-fsa.github.io/sherpa/onnx/tts/supertonic.html)

채택 전에는 두 운영체제에서 비행기 모드로 합성을 확인한다. 실제 iPhone의 무음 모드와 Android에 설치된 한국어 음성에서도 확인한다.
