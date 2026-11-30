# 말똑무

말똑무는 어르신과 이야기를 나누는 Android·iOS 앱입니다. **글자로 쓰기**로 보낸 말동무·건강정보·유머 대화에 선택한 캐릭터가 한국어로 답합니다. 같은 대화의 최근 발화를 함께 보내며, 캐릭터나 주제를 다시 고르면 새 대화를 시작합니다. 끝말잇기와 마이크의 예시 연습은 기기에서 바로 동작합니다.

## AI 대화 시작하기

1. 앱 폴더에서 `npm ci`로 필요한 패키지를 설치합니다.
2. `.env.example`을 같은 폴더에 `.env.local`이라는 이름으로 복사합니다. 이미 있으면 그 파일을 엽니다.
3. `.env.local`의 `OPENAI_API_KEY=` 뒤에 본인의 OpenAI API 키를 입력하고 저장합니다. 이 파일은 Git에서 제외됩니다. [OpenAI API 키 관리](https://platform.openai.com/api-keys)
4. `npm start`로 실행합니다. 이미 실행 중이면 터미널에서 `Ctrl+C`로 종료한 뒤 다시 시작합니다. 앱에서 **말동무 → 글자로 쓰기 → 보내기**를 누릅니다.

개발 중에는 Expo가 앱과 대화 서버를 함께 실행합니다. 서버가 최근 대화와 캐릭터 말투를 OpenAI에 보내며, 모델은 `gpt-6-luna`입니다. 실제 답변은 입력한 키의 API 사용량으로 청구됩니다. 이 개발 서버는 신뢰하는 기기에서 사용하세요. 외부에 배포할 때는 서버에 사용자 인증과 사용 한도를 적용하고, 배포한 HTTPS 주소를 Expo Router의 `origin`에 설정해야 합니다. [Expo API 서버 배포 안내](https://docs.expo.dev/router/web/api-routes/#native-deployment)

화면과 버튼은 `src/ConversationScreen.tsx`, 캐릭터 말투는 `src/companionProfiles.ts`, 공통·주제별 대화 지침은 `src/chatPrompts.ts`, 검색 대상 기관은 `src/healthSearch.ts`, 모델 호출은 `src/app/api/chat+api.ts`에서 수정합니다.

AI 답변 본문은 공백과 문장부호를 포함해 최대 60자입니다. 본문이 길면 검색을 반복하지 않고 한 번 줄인 뒤 길이를 다시 확인합니다. 말동무와 유머는 검색 없이 답합니다. 건강정보는 질문을 먼저 분류하고 일반 건강 사실을 물을 때만 공식 기관 웹 검색을 요청합니다. 이 경우 모델 요청 두 번과 웹 검색 비용이 발생할 수 있습니다. 근거를 확인한 답변에는 누를 수 있는 출처가 표시되며 읽어주기는 본문만 읽습니다. 개인의 진단·복약 판단이나 응급 상황은 검색 없이 안내합니다. `node --test tests/chat.test.cjs`로 실제 API를 호출하지 않고 서버 분기와 응답 검증을 재현할 수 있습니다.

## 앱 실행하기

Mac에서 새 터미널을 열고 다음 명령을 실행합니다.

```sh
cd ~/workspace/malddokmu
npm start
```

- **아이폰 시뮬레이터** — 터미널에서 `i`를 누릅니다.
- **안드로이드 에뮬레이터** — 터미널에서 `a`를 누릅니다. 기기를 고르는 화면이 나오면 `Maldongmu_Pixel_8`을 선택합니다.
- **실제 안드로이드폰** — Mac과 휴대폰을 같은 Wi-Fi에 연결한 뒤 [SDK 58용 Expo Go](https://expo.dev/go)에서 QR 코드를 엽니다.
- **실제 아이폰** — 이 프로젝트는 Expo SDK 58을 사용합니다. 실제 아이폰에는 Xcode에서 Apple 계정으로 서명한 개발용 앱을 설치하는 방법이 있습니다. [실기기 개발 빌드 안내](https://docs.expo.dev/develop/development-builds/introduction/) · [Expo Go 버전 안내](https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/)
- **종료** — 터미널에서 `Ctrl+C`를 누릅니다. 다음에 이 Mac에서 다시 시작할 때도 위 두 줄을 사용합니다.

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
