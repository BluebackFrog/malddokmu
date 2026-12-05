# 말똑무

## 브라우저에서 말똑무 이용하기

Node.js 24에서 `npm ci` 후 `npm run web`을 실행합니다. 터미널에 표시된 웹 주소에 `/intro/index.html`을 붙이면 소개 페이지가 열립니다. **웹에서 대화 시작**을 누르거나 같은 주소의 `/talk`로 이동하면 설치나 로그인 없이 손님 대화방을 사용할 수 있습니다.

친구와 주제를 선택하고 글이나 받아쓰기로 말을 건네세요. 끝말잇기·힌트·새 판, 유머, 출처가 있는 생활 건강 답변, 이전 대화, 한국어 답변 읽기를 이용할 수 있습니다. 손님 모드는 앱의 기기 답변을 사용하며 친구별·주제별 최근 30개 문답을 브라우저에 보관합니다. 받아쓰기는 브라우저의 한국어 음성 인식 및 마이크 권한이 필요합니다.

**회원 대화**는 기본 경로 `/`에서 기존 카카오·Apple 로그인을 사용합니다. 인증 및 서버 환경을 설정한 회원은 웹에서도 앱과 같은 대화 API와 기록 동기화를 사용합니다. 배포 빌드는 `npx expo export --platform web`, 빌드 확인은 `npx expo serve`로 실행합니다. 소개 페이지와 대화방은 같은 서버에서 제공합니다.

말똑무는 어르신과 이야기를 나누는 Android·iOS 앱입니다. 앱을 새로 열면 마지막으로 선택한 친구가 인사합니다. 새 답변은 자동으로 읽어 줍니다. 말풍선의 스피커를 누르면 음성 준비와 재생을 중단하고 다음 답변부터 합성을 건너뜁니다. 다시 누르면 다음 답변부터 읽어 줍니다. 음소거 설정은 기기에 회원별로 저장합니다.

- **받아쓰기**를 누르면 iPhone 키보드로 입력할 수 있습니다. 키보드에 마이크가 보이면 눌러 말하세요. Android의 **말로 입력**은 한국어 음성 인식 창을 엽니다. 인식한 문장을 고치거나 말을 덧붙인 뒤 보낼 수 있습니다.
- **글자로 쓰기**로 주제별 초안을 작성할 수 있습니다. 답변을 기다리는 동안 요청을 취소하면 보낸 문장을 다시 편집할 수 있습니다.
- **이전 대화**를 누르면 현재 친구와 선택한 기능에서 나눈 최근 30개 문답이 바로 열립니다. 내가 보낸 질문과 건강정보의 원문 출처도 여기에 표시됩니다. 앱을 닫아도 기록은 이 기기에 남습니다.
- **끝말잇기**는 기기에서 바로 진행합니다. **힌트 보기**로 도움을 받거나 입력창의 **새 판**으로 다시 시작할 수 있습니다.

## 캐릭터 목소리

말똑무의 한국어 TTS는 타입캐스트 **SSFM 3.1**(`ssfm-v31`)로 확정했습니다. 아래 다섯 목소리로 무료 API에서 캐릭터별 인사 대사를 합성해 확인했습니다. 서버의 `.env.local`에 `TYPECAST_API_KEY`를 설정하면 새 답변의 텍스트를 타입캐스트로 보내 읽습니다. 기기 답변 모드와 로컬 모델 모드에서는 기기의 한국어 음성을 사용합니다.

| 캐릭터 | 타입캐스트 목소리 | API 음성 ID |
|---|---|---|
| 복실이 | 준우 | `tc_6a98d65b0402016f616a7ac3` |
| 호담이 | 세헌 | `tc_68662745779b66ba84fc4d84` |
| 도담이 | 다빈 | `tc_67ad583c7848a19031f798f7` |
| 복순 할머니 | 경애 | `tc_6a867e7a0e6ddfd2f2dd17b6` |
| 덕수 할아버지 | 권일 | `tc_675a73eb789ff3ea6cc80235` |

## 로그인 연결

카카오톡 로그인을 기본으로, Apple 로그인을 함께 지원합니다. **내 계정**에서 로그아웃·탈퇴할 수 있습니다. 개발자 앱을 아직 등록하지 않았다면 [로그인 설정 안내](docs/AUTH.md)를 먼저 따라 주세요. 등록·키 입력·Apps Script 새 버전 배포 후 실제 인증을 확인해야 합니다.

## AI 대화 시작하기

1. 앱 폴더에서 `npm ci`로 필요한 패키지를 설치합니다.
2. `.env.example`을 같은 폴더에 `.env.local`이라는 이름으로 복사합니다. 이미 있으면 그 파일을 엽니다.
3. `.env.local`의 `OPENAI_API_KEY=` 뒤에 본인의 OpenAI API 키를 입력하고 저장합니다. 이 파일은 Git에서 제외됩니다. [OpenAI API 키 관리](https://platform.openai.com/api-keys)
4. 로그인을 연결한 뒤 Mac의 iPhone 시뮬레이터는 `npm run ios`, Android는 `npx expo run:android`로 앱을 빌드해 실행합니다. 이미 실행 중이면 터미널에서 `Ctrl+C`로 종료한 뒤 다시 시작합니다. 앱에서 **말동무 → 글자로 쓰기 → 보내기**를 누릅니다.

개발 중에는 Expo가 앱과 대화 서버를 함께 실행합니다. 서버가 최근 대화와 캐릭터 말투를 OpenAI에 보내며, 모델은 `gpt-6-luna`입니다. 실제 답변은 입력한 키의 API 사용량으로 청구됩니다. 이 개발 서버는 신뢰하는 기기에서 사용하세요. 대화·기록 API는 로그인 세션을 확인합니다. 외부에 배포할 때는 회원별 사용 한도를 추가하고, 배포한 HTTPS 주소를 `AUTH_PUBLIC_URL`에 설정해야 합니다. [Expo API 서버 배포 안내](https://docs.expo.dev/router/web/api-routes/#native-deployment)

화면과 버튼은 `src/ConversationScreen.tsx`, 캐릭터 말투는 `src/companionProfiles.ts`, 공통·주제별 대화 지침은 `src/chatPrompts.ts`, 검색 대상 기관은 `src/healthSearch.ts`, 모델 호출은 `src/app/api/chat+api.ts`에서 수정합니다.

AI 답변 본문은 공백과 문장부호를 포함해 최대 60자입니다. 본문이 길면 검색을 반복하지 않고 한 번 줄인 뒤 길이를 다시 확인합니다. 말동무와 유머는 검색 없이 답합니다. 건강정보는 질문을 먼저 분류하고 일반 건강 사실을 물을 때만 공식 기관 웹 검색을 요청합니다. 이 경우 모델 요청 두 번과 웹 검색 비용이 발생할 수 있습니다. 건강 답변의 출처는 **이전 대화**에서 열 수 있습니다. 개인의 진단·복약 판단이나 응급 상황은 검색 없이 안내합니다. `node --test tests/chat.test.cjs`로 실제 API를 호출하지 않고 서버 분기와 응답 검증을 재현할 수 있습니다.

## 앱 실행하기

네이티브 앱을 한 번 빌드한 후에는 프로젝트 폴더에서 개발 서버를 실행합니다. 카카오 로그인은 Expo Go에서 지원하지 않습니다.

```sh
cd ~/workspace/malddokmu
npm start
```

- **아이폰 시뮬레이터** — 앱 폴더에서 `npm run ios`로 말똑무 자체 앱을 빌드하고 엽니다. 첫 빌드에는 Xcode와 CocoaPods가 필요합니다. 이후에는 설치된 말똑무 아이콘으로 열 수 있고, 개발 중에는 앱의 서버(8091번 포트)를 켜 둡니다.
- **시작 화면 확인용 아이폰 앱** — 개발 상태 표시까지 숨긴 앱을 보려면 터미널 하나에서 `npm start -- --localhost --port 8091`로 대화 서버를 켜고, 다른 터미널에서 `npm run ios:loading`을 실행합니다. 이 모드는 할머니·할아버지 로고를 보여 준 뒤 로그인 상태를 확인합니다. 처음에는 로그인 화면을 표시합니다.
- **안드로이드 에뮬레이터** — Android Studio에서 `Maldongmu_Pixel_8`을 켠 뒤 앱 폴더에서 `npx expo run:android`로 빌드합니다.
- **실제 안드로이드폰** — 개발자 옵션·USB 디버깅을 켠 기기를 연결하고 `npx expo run:android --device`로 개발 앱을 설치합니다.
- **실제 아이폰** — 이 프로젝트는 Expo SDK 58을 사용합니다. 실제 아이폰에는 Xcode에서 Apple 계정으로 서명한 개발용 앱을 설치하는 방법이 있습니다. [실기기 개발 빌드 안내](https://docs.expo.dev/develop/development-builds/introduction/) · [Expo Go 버전 안내](https://docs.expo.dev/troubleshooting/expo-go-version-mismatch/)
- **종료** — 터미널에서 `Ctrl+C`를 누릅니다. 다음에 이 Mac에서 다시 시작할 때도 위 두 줄을 사용합니다.

## 기기 답변과 로컬 모델

기기 답변만 사용하려면 `.env.local`에 `EXPO_PUBLIC_CHAT_MODE=device`를 설정하고 개발 서버를 다시 시작합니다. 기기의 대화 규칙으로 말동무·생활 건강·수수께끼·끝말잇기를 이용할 수 있습니다. 클라우드 요청이 실패하면 입력창의 **기기 답변 보기**를 선택할 수도 있습니다.

컴퓨터의 한국어 모델을 사용하려면 `EXPO_PUBLIC_CHAT_MODE=device` 설정을 지우고 `npm run model:setup`을 한 번 실행하세요. 약 630 MB의 Qwen 모델을 내려받습니다. `npm run model:start`를 켜 둔 뒤 별도 터미널에서 Android는 `npm run android:model`, iPhone 시뮬레이터는 `npm run ios:model`을 실행하세요. 실행 모드를 바꿀 때는 기존 개발 서버를 먼저 종료하세요. 로컬 모델은 말동무의 일상 대화에 사용하며 건강 안내와 게임은 기기에서 처리합니다. 작은 모델이라 한국어 표현이 어색할 수 있습니다. 시간 제한이나 응답 검사로 답변을 쓸 수 없으면 화면에 이유를 표시하고 기기 답변을 보여 줍니다.

끝말잇기의 기본 명사 목록은 국립국어연구원(현 국립국어원)의 2003년 자료에서 두 글자 이상 명사를 골라 중복을 제거하고 생활 단어를 보탰습니다. [한국어 학습용 어휘 목록](https://www.korean.go.kr/front/etcData/etcDataView.do?etc_seq=70) · [공공누리 제1유형](https://www.kogl.or.kr/info/licenseType1.do)

기기에서 제공하는 생활 건강 설명은 미국 질병통제예방센터(CDC)의 공개 자료를 참고했습니다. [손 씻기](https://www.cdc.gov/clean-hands/about/index.html) · [비누와 손 위생](https://www.cdc.gov/clean-hands/faq/index.html) · [수면](https://www.cdc.gov/sleep/about/index.html) · [신체활동](https://www.cdc.gov/physical-activity-basics/benefits/index.html) · [수분 섭취](https://www.cdc.gov/healthy-weight-growth/water-healthy-drinks/index.html)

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

## 대화 기록 DB

앱은 보낸 말과 화면에 나온 마지막 답변을 한 줄로 묶어 Expo의 `POST /api/history`로 보냅니다. 서버가 검증한 뒤 Google Apps Script를 통해 비공개 스프레드시트의 **대화 기록** 탭에 저장합니다. 끝말잇기 문답도 기록하며 오류·취소 시에는 답변 칸이 비어 있습니다. 대화 ID는 앱을 실행한 세션 안에서 친구와 주제별로 구분합니다. 사용자 ID는 서버가 확인한 회원 ID입니다. 같은 소셜 계정으로 로그인하면 기기를 바꿔도 같은 회원으로 저장합니다.

기기에는 아직 저장을 확인하지 못한 행을 보관하고 앱이 열려 있는 동안 간격을 늘려 재전송하고, 다시 열거나 다음 메시지를 보낼 때도 재시도합니다. 서버는 같은 기록 ID를 한 번만 추가합니다. 녹음은 저장하지 않습니다. 소셜 회원번호·표시 이름·세션은 별도의 회원 관리 탭에 저장합니다. 기기의 **이전 대화**는 회원별로 분리한 이 기기의 기록입니다. 운영자용 기록표에서 사용자 기기로 과거 대화를 내려받지는 않습니다.

[Apps Script 코드](backend/apps-script/Code.gs)를 대상 스프레드시트에 연결한 프로젝트에 넣고 편집기에서 `setupDatabase`를 실행합니다. **가상 대화 예시** 탭에는 가상 사용자 3명의 예시 6건이 채워집니다. 이 함수는 다시 실행해도 기존 기록을 보존합니다.

웹 앱은 소유자 권한으로 실행하고 서버의 POST를 받을 수 있도록 배포합니다. 시트 자체는 비공개로 유지합니다. Expo 서버 환경에 웹 앱 주소 `CHAT_SHEETS_URL`과 임의의 긴 키 `CHAT_SHEETS_KEY`를 등록하고 Apps Script 프로젝트의 스크립트 속성 `WRITER_SHA256`에는 같은 키의 SHA-256 소문자 16진수 값을 넣습니다. 로컬에서는 `.env.local`, 운영에서는 서버 환경 변수를 사용합니다. 쓰기 주소에서 대화 원문을 조회하는 기능은 없습니다.
