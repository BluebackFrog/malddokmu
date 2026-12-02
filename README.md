# 말똑무

말똑무는 어르신과 이야기를 나누는 Android·iOS 말동무 앱입니다. 기본 모드에서는 인터넷 없이 기기에 담긴 대화 규칙으로 답합니다. Android 에뮬레이터에서는 내 컴퓨터에서 실행하는 한국어 대화 모델도 선택할 수 있습니다. 말풍선의 스피커를 누르면 기기의 한국어 음성으로 읽어 줍니다.

- **말로 입력**은 Android의 한국어 받아쓰기 창을 엽니다. 인식된 문장은 입력창에서 고친 뒤 **보내기**를 눌러 전송합니다. 음성 인식과 읽어주기는 기기의 음성 서비스와 설치된 언어 데이터에 따라 동작합니다.
- **글자로 쓰기**를 누르면 직접 입력할 수 있습니다. **대화 연습**에서는 현재 주제에 맞는 예시를 확인하고 **예시 답변**으로 대화를 이어갑니다.
- **이전 대화**를 누르면 지금 고른 말동무와 주제에서 나눈 최근 30번의 문답을 다시 볼 수 있습니다. “내가 처음에 뭐라고 했지?”처럼 물으면 남아 있는 기록에서 내 말을 찾아줍니다.
- 위쪽에서 고른 말동무는 앱을 다시 열어도 기억합니다. 입력 중인 글과 대화 내용은 이번 실행 동안만 유지합니다.

화면과 버튼은 `src/ConversationScreen.tsx`, 색상과 배치는 `src/styles.ts`, 말동무별 대사와 끝말잇기 단어는 `src/conversation.ts`에서 수정합니다.

프로젝트 폴더에서 터미널을 열고 실행합니다.

```sh
npm start
```

- **아이폰 시뮬레이터** — 터미널에서 `i`를 누릅니다.
- **안드로이드 에뮬레이터** — 터미널에서 `a`를 누릅니다. 기기를 고르는 화면이 나오면 `Maldongmu_Pixel_8`을 선택합니다.
- **실제 안드로이드폰** — 컴퓨터와 휴대폰을 같은 Wi-Fi에 연결한 뒤 [SDK 58용 Expo Go](https://expo.dev/go)에서 QR 코드를 엽니다.
- **실제 아이폰** — 이 프로젝트는 Expo SDK 58을 사용합니다. 실제 아이폰에는 Xcode에서 Apple 계정으로 서명한 개발용 앱을 설치하는 방법이 있습니다. [실기기 개발 빌드 안내](https://docs.expo.dev/develop/development-builds/introduction/) · [Expo Go 버전 안내](https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/)
- **종료** — 터미널에서 `Ctrl+C`를 누릅니다.

## Android 에뮬레이터에서 로컬 AI와 대화하기

Node.js 24, npm, curl이 있는 컴퓨터에서 Android Studio의 가상 기기를 시작하고 프로젝트 폴더에서 아래 명령을 실행합니다. Windows x64 기준으로 첫 다운로드는 모델 약 627 MB와 런타임 약 122 MB입니다. 설치 파일은 이 컴퓨터의 `.expo/local-model`에 보관하며 앱 번들에는 포함하지 않습니다.

```sh
npm run model:setup
npm run model:start
```

서버가 준비되면 같은 프로젝트 폴더에서 두 번째 터미널을 열고 실행합니다.

```sh
npm run android:model
```

**글자로 쓰기**에서 일상 이야기를 보내면 같은 말동무·주제에서 나눈 직전 문답을 최대 네 쌍까지 참고합니다. 생성된 답에는 **로컬 AI 답변**이 표시됩니다. 기다리는 동안 **기본 답변 보기**를 누를 수 있고, 서버가 응답하지 못하거나 답을 표시하기 어려울 때도 기기의 기본 답변으로 대화를 이어갑니다. 건강 안내, 끝말잇기, 회상 질문, 예시 연습은 기기에서 처리합니다.

서버는 PC의 `127.0.0.1:8085`에서 실행되고 Android 에뮬레이터는 `10.0.2.2`를 통해 연결합니다. 입력한 대화문의 모델 추론은 이 컴퓨터에서 처리하며 API 키가 필요하지 않습니다. 작은 실험용 모델이라 한국어 표현이 어색하거나 이야기 속 인물을 혼동할 수 있습니다. 두 터미널에서 각각 `Ctrl+C`를 눌러 종료하고, 다음에 기본 모드로 열 때는 `npm run android`를 사용합니다. [모델 설명](https://huggingface.co/Qwen/Qwen3-0.6B) · [ONNX 모델 파일](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX)

## 다른 컴퓨터에서 이어서 작업하기

Git과 Node.js 24를 설치한 뒤, 프로젝트를 둘 폴더에서 다음 명령을 실행합니다.

```sh
git clone https://github.com/BluebackFrog/malddokmu.git
cd malddokmu
npm ci
npm start
```

Windows에서는 Android Studio로 안드로이드 에뮬레이터를 만들거나 실제 안드로이드폰을 사용합니다. 아이폰 시뮬레이터는 Mac에서 실행합니다.

각 컴퓨터에서 처음 커밋하기 전에 `git config user.name`과 `git config user.email`을 확인합니다. GitHub 계정에 커밋이 연결되려면 해당 계정의 **Settings → Emails**에 표시된 인증 이메일이나 GitHub 제공 비공개 이메일을 사용하세요. 이 저장소의 설정만 바꾸려면 `git config --local user.email "해당 이메일"`을 실행합니다.

작업을 시작할 때는 저장소 폴더에서 `git pull --ff-only`로 최신 변경을 받습니다. 한 가지 변경을 완성하고 확인하면 `git status`와 `git diff`로 내용을 살펴보고, 수정한 파일을 골라 커밋한 뒤 푸시합니다. 아래는 첫 화면 문구를 실제로 수정했을 때의 예시입니다.

```sh
git add src/conversation.ts
git commit -m "Update the opening greeting for Hodam"
git push
```
