# 웹앱

저장소 루트에서 `npm run web`으로 실행하고 터미널에 표시된 주소의 `/talk`를 엽니다. `npm run build:site`는 랜딩페이지·웹앱·API를 함께 빌드합니다.

- [웹 레이아웃](RootLayout.tsx)과 [스타일](talk.css)
- [손님 대화방 입장](GuestScreen.tsx), [브라우저 손님 세션](guestDevice.ts), [첫 답변 집계](firstWebReply.ts)
- [브라우저 음성 재생](replyStream.ts)
- 모바일 앱과 함께 쓰는 [대화 화면](../src/ConversationScreen.tsx), [받아쓰기](../src/dictation.ts), [대화·음성 API](../src/app/api/)

## 웹 배포

말똑무는 한 Netlify 사이트에 랜딩(`/`), 웹앱(`/talk`), 설치 페이지(`/download.html`), 서버(`/api/*`)를 함께 올립니다. Windows·macOS 모두 [루트 README의 공통 준비](../README.md#다른-컴퓨터에서-배포하기)부터 진행합니다. 아래 명령은 저장소 루트에서 실행합니다.

### 1. 계정 없이 빌드 확인

```sh
npx --yes netlify-cli@27.23.1 build --offline --context production
```

이 명령은 업로드 없이 [netlify.toml](../netlify.toml)의 환경 설정과 빌드 명령을 적용합니다. 첫 실행에는 CLI와 빌드 도구를 내려받을 인터넷 연결이 필요합니다. 로그에서 `api` 함수, `final-usage` Edge Function과 `Netlify Build Complete`를 확인합니다. 다음 명령은 정적 페이지·설치 파일·서버 라우트가 모두 생겼는지 확인합니다.

```sh
node -e "const fs=require('node:fs'); for(const f of ['dist/client/index.html','dist/client/talk.html','dist/client/guest.html','dist/client/download.html','dist/client/downloads/malddokmu.apk','dist/server/_expo/routes.json']) fs.accessSync(f); console.log('웹 배포 파일 확인 완료')"
```

### 2. 이 컴퓨터를 기존 운영 사이트에 연결

```sh
npx --yes netlify-cli@27.23.1 login
npx --yes netlify-cli@27.23.1 link --name malddokmu
npx --yes netlify-cli@27.23.1 status
```

브라우저에서 말똑무 사이트에 배포 권한이 있는 계정으로 로그인합니다. 표시된 사이트 주소가 `https://malddokmu.netlify.app`인지 확인합니다. 연결 정보는 이 컴퓨터의 `.netlify/`에 저장됩니다. 같은 폴더에서 다음 버전을 올릴 때는 이 연결을 재사용합니다. [Netlify CLI 연결 안내](https://docs.netlify.com/api-and-cli-guides/cli-guides/get-started-with-cli/)

공개 빌드에서는 `EXPO_PUBLIC_CHAT_MODE`를 비워 서버 대화를 사용합니다. 기존 사이트와 Apps Script를 계속 쓰면 서버 키와 시트 설정도 재사용합니다. Netlify의 **Project configuration → Environment variables**에서 Production 컨텍스트의 다음 항목을 확인할 수 있습니다.

| 기능 | 기존 운영 설정 |
| --- | --- |
| AI 답변·캐릭터 음성 | `OPENAI_API_KEY`, `TYPECAST_API_KEY` |
| 세션·대화 기록·이용량 | `AUTH_SECRET`, `CHAT_SHEETS_URL`, `CHAT_SHEETS_KEY`, `AUTH_PUBLIC_URL=https://malddokmu.netlify.app` |
| 카카오·Google 로그인 | `KAKAO_APP_ID`, `KAKAO_ADMIN_KEY`, `KAKAO_REST_API_KEY`, 카카오에서 활성화한 경우 `KAKAO_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |

런타임 키는 Functions에서 읽을 수 있어야 합니다. Edge Function도 시트 주소와 쓰기 키를 읽습니다. `EXPO_PUBLIC_` 값은 클라이언트에 포함되므로 서버 키는 Netlify에만 보관합니다. Google·카카오 웹 로그인 콜백은 각각 `https://malddokmu.netlify.app/api/auth/google-callback`, `https://malddokmu.netlify.app/api/auth/kakao-callback`입니다. 랜딩 의견을 받을 때는 같은 사이트의 Forms에서 폼 감지를 켭니다. [환경 변수 예시](../.env.example) · [Netlify 환경 변수](https://docs.netlify.com/build/environment-variables/overview/)

### 3. 실제 공개와 확인

공개할 버전이 준비됐을 때 아래 명령을 **한 번** 실행합니다. CLI가 운영 설정으로 다시 빌드하고 정적 파일, Functions, Edge Functions를 함께 업로드합니다. 배포 크레딧이 사용됩니다.

```sh
npx --yes netlify-cli@27.23.1 deploy --prod --context production
```

배포 로그에 나온 운영 주소에서 [랜딩](https://malddokmu.netlify.app/), [웹앱](https://malddokmu.netlify.app/talk), [설치 페이지](https://malddokmu.netlify.app/download.html)를 엽니다. 아래 검사는 로그인·유료 AI 호출 없이 세션 API와 APK 응답을 확인합니다. 예상 값은 각각 `204`, `200`입니다.

```sh
node -e "fetch('https://malddokmu.netlify.app/api/auth/session',{headers:{'X-Malddokmu-Browser':'1'}}).then(r=>{console.log(r.status); if(r.status!==204) process.exitCode=1})"
node -e "fetch('https://malddokmu.netlify.app/downloads/malddokmu.apk',{method:'HEAD'}).then(r=>{console.log(r.status,r.headers.get('content-type')); if(r.status!==200 || !r.headers.get('content-type')?.includes('application/vnd.android.package-archive')) process.exitCode=1})"
```

마지막으로 손님 입장, 로그인 후 복귀, 대화 전송, 이전 대화, 음소거를 확인합니다. 실제 AI·캐릭터 음성 요청에는 운영 계정 사용량이 집계됩니다. [Netlify 수동 배포 명령](https://cli.netlify.com/commands/deploy/)
