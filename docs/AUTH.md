# 카카오·Google·Apple 로그인 연결

iOS·Android·웹의 첫 화면에서 **로그인 없이 무료로 대화하기** 또는 **카카오톡으로 로그인**을 선택한다. 웹·Android·iOS 모두 **Apple 로그인 준비 중**을 표시한다. Apple 인증을 열 때는 아래 개발자 설정을 마친 뒤 앱과 웹 배포 환경에 `EXPO_PUBLIC_APPLE_LOGIN_ENABLED=true`를 설정하고 다시 빌드한다. 처음 인증하면 회원을 만들고 다음부터는 같은 회원으로 연결한다.

카카오 네이티브 앱 키는 저장소의 `app.json`에 포함되어 있다. 실제 계정 인증에는 아래의 개발자 콘솔·서버 설정과 Apps Script 배포도 필요하다. 테스트의 소셜 응답은 가상 데이터이며 실제 인증 성공을 대신하지 않는다.

## 1. 공통 서버와 DB

1. 기존 `.env.local`은 보존하고 `.env.example`의 로그인 항목을 추가한다. 운영에서는 같은 항목을 **Expo API 서버의 환경 변수**에 등록한다.
2. `AUTH_SECRET`에는 다음 명령으로 생성한 난수를 넣는다. 앱에 넣거나 GitHub에 올리지 않는다.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   이 값은 로그인 요청 서명과 Google·Apple 연결 해제 정보 암호화에 사용한다. 운영 중 임의로 교체하면 기존 Google·Apple 회원의 연결 해제 정보를 읽을 수 없으므로 안전하게 백업한다.
3. [Apps Script 코드](../backend/apps-script/Code.gs)를 기존 시트에 연결된 편집기에 반영하고 `setupDatabase`를 실행한다. 기존 대화 행은 유지되며 **회원**, **로그인 세션**, **사용한 로그인 요청** 탭이 추가된다.
4. Apps Script에서 **배포 → 배포 관리 → 기존 웹 앱 → 수정(연필) → 버전 → 새 버전 → 배포**를 선택한다. 같은 배포를 수정하면 서버가 쓰는 `/exec` 주소(`CHAT_SHEETS_URL`)가 유지된다. 웹 앱은 소유자 권한으로 실행하고, 서버의 `CHAT_SHEETS_KEY`와 스크립트 속성 `WRITER_SHA256`으로 요청을 검증한다. 시트는 비공개로 둔다. [Google 배포 안내](https://developers.google.com/apps-script/guides/versions)
5. 운영 웹과 `/api/*`를 같은 HTTPS 주소에서 제공하고 `AUTH_PUBLIC_URL`을 그 주소로 설정한다. 말똑무의 운영 주소는 `https://malddokmu.netlify.app`이며 `/api/*`는 Netlify Functions가 처리한다. 네이티브 빌드도 이 서버에 요청하므로 서버 주소를 설정한 뒤 앱을 빌드한다. [Expo API 배포](https://docs.expo.dev/router/web/api-routes/#native-deployment)

로컬 iOS 개발 서버에서는 카카오와 Apple 네이티브 인증을 테스트할 수 있다. Android의 Apple 인증은 브라우저 콜백을 받기 때문에 공개 HTTPS 서버가 먼저 필요하다.

내부 기기 점검과 스토어 빌드는 각각 `eas.json`의 `preview`, `production` 프로필을 사용한다. EAS 프로젝트를 연결한 뒤 각 환경에 해당 서버의 `AUTH_PUBLIC_URL`을 등록한다. 카카오 네이티브 앱 키는 두 빌드 모두 `app.json`에서 읽는다. Apple 비밀 키, 카카오 Admin 키, 시트 쓰기 키는 API 서버에 등록한다. 운영 빌드는 HTTPS API 주소가 있어야 진행된다. Android 스토어용 AAB와 iOS 빌드는 `npx eas-cli@latest build --profile production --platform android`, `npx eas-cli@latest build --profile production --platform ios`로 각각 만든다. 스토어 제출 전 내부 빌드로 실제 계정 로그인과 로그아웃을 확인한다.

## 2. 카카오 개발자 앱

### 웹 로그인 연결

1. [카카오 앱 관리](https://developers.kakao.com/console/app)에서 Android 패키지와 키 해시를 등록한 **기존 말똑무 앱**을 연다. **카카오 로그인 → 일반 → 사용 설정**에서 상태가 **ON**인지 확인한다.
2. **앱 → 플랫폼 키 → REST API 키**에서 서버가 사용하는 키를 선택한다. **리다이렉트 URI → 카카오 로그인 리다이렉트 URI**에 아래 주소가 있는지 확인하고, 없으면 추가해 저장한다.

   ```text
   https://malddokmu.netlify.app/api/auth/kakao-callback
   ```

3. 같은 키의 값을 서버 환경 변수 `KAKAO_REST_API_KEY`에 설정한다. 해당 키의 **클라이언트 시크릿 → 카카오 로그인**이 켜져 있으면 코드를 `KAKAO_CLIENT_SECRET`에 설정한다. 새 REST API 키는 기본으로 켜져 있다. 운영 값은 Netlify의 **Project configuration → Environment variables**에서 확인하고, 변경할 때는 **Production** 환경의 **Functions**에서 읽을 수 있게 저장한다. 값 변경은 다음 배포에 반영된다. 로컬에서 쓸 값은 `.env.local`에 보관한다. [카카오 플랫폼 키](https://developers.kakao.com/docs/ko/app-setting/app) · [Netlify 함수 환경 변수](https://docs.netlify.com/build/functions/environment-variables/)
4. 같은 브라우저 탭에서 **카카오톡으로 로그인**을 눌러 동의한 뒤, 말똑무의 설정에 계정이 표시되는지 확인한다. 새로고침해서 로그인이 유지되는지 확인하고 로그아웃한다. [운영 웹 로그인](https://malddokmu.netlify.app/talk)

서버가 카카오 REST API로 인가 코드를 교환한다. 이 흐름에는 JavaScript SDK 도메인 등록이 필요 없다. `KOE006`이 표시되면 서버가 사용하는 REST API 키에 등록한 주소의 도메인과 경로가 위 주소와 정확히 일치하는지 확인한다. [카카오 로그인 설정](https://developers.kakao.com/docs/ko/kakaologin/prerequisite) · [카카오 오류 코드](https://developers.kakao.com/docs/ko/kakaologin/trouble-shooting)

### 로컬 웹에서 확인할 수 있는 범위

`npm run web`으로 여는 기본 HTTP 주소에서는 로그인 화면과 손님 화면을 확인할 수 있다. 실제 웹 로그인을 개발 서버에서 끝까지 확인하려면 웹과 `/api/*`를 **같은 HTTPS 개발 주소**에서 열고 `AUTH_PUBLIC_URL`을 그 주소로 지정한다. 카카오에는 그 주소에 `/api/auth/kakao-callback`을 붙여 추가 등록하고, 같은 탭에서 로그인을 시작한다. 로그인 요청을 확인하는 값은 시작한 탭과 주소에 보관되고 서버는 같은 주소에 보안 쿠키를 발급하므로, `http://localhost`에서 시작해 운영 주소로 돌아오면 로그인을 마칠 수 없다.

### 네이티브 앱과 공용 서버 설정

| 설정 | 용도 |
| --- | --- |
| `kakaoAppKey` | `app.json`의 카카오 네이티브 플러그인에 설정된 Native 앱 키 |
| `KAKAO_APP_ID` | 서버가 로그인 결과를 확인할 때 쓰는 같은 카카오 앱의 숫자 ID |
| `KAKAO_ADMIN_KEY` | 탈퇴할 때 카카오 연결을 해제하는 서버 전용 Admin 키 |

네이티브 앱의 iOS Bundle ID와 Android 패키지명은 `com.malddokmu.app`이다. Android 서명 인증서가 바뀌면 **앱 → 플랫폼 키 → 네이티브 앱 키**에 새 키 해시를 추가한다. 네이티브 키를 교체하면 `app.json`을 수정하고 앱을 다시 빌드한다. 닉네임은 선택 사항이다. 만 60세 무료 체험을 제공하려면 아래 나이 정보 설정도 확인한다. [카카오 플랫폼 키](https://developers.kakao.com/docs/ko/app-setting/app) · [React Native 카카오 로그인](https://github.com/crossplatformkorea/react-native-kakao-login)

## Google 로그인 설정 (웹·Android·iOS 공통)

말똑무 앱은 휴대폰의 시스템 브라우저에서 Google 계정을 선택하고 앱으로 돌아온다. 웹도 같은 서버에서 인증 코드를 교환한다. 세 플랫폼 모두 **웹 애플리케이션 클라이언트 1개**를 사용한다.

1. [Google Cloud 콘솔](https://console.cloud.google.com/auth/overview)에서 말똑무에 쓸 프로젝트를 선택하거나 만든다. **Google 인증 플랫폼(Google Auth Platform) → 시작하기**에서 앱 이름을 `말똑무`로 입력하고 지원 이메일과 개발자 연락 이메일을 지정한다. 일반 Google 계정을 허용하려면 **대상(Audience) → 외부(External)**를 선택한다. 테스트 단계에서는 **테스트 사용자**에 확인할 Google 계정을 추가할 수 있다.
2. **데이터 액세스(Data Access)**에서 이 앱이 요청하는 범위는 `openid`와 기본 프로필(`.../auth/userinfo.profile`)이다. 이메일, 생일, Gmail, Drive 권한은 요청하지 않는다. Google 동의 화면에 운영용 홈페이지 또는 개인정보처리방침을 입력하라고 하면 사용자가 접속할 수 있는 실제 주소를 사용한다.
3. **클라이언트(Clients) → 클라이언트 만들기(Create client) → 웹 애플리케이션**을 선택한다. 이름은 구분하기 쉽게 `말똑무 로그인`으로 하고 **승인된 리디렉션 URI**에 다음 값을 정확히 추가한다. 이 서버 리디렉션 방식에는 승인된 JavaScript 원본이나 Android 키 해시, iOS 클라이언트가 필요하지 않다.

   ```text
   https://malddokmu.netlify.app/api/auth/google-callback
   ```

4. 생성 화면의 **클라이언트 ID**와 **클라이언트 보안 비밀번호(Client secret)**를 보관한다. Netlify의 말똑무 프로젝트 **Project configuration → Environment variables**에 아래 값을 등록한다. 기존 `AUTH_SECRET`과 시트 설정은 그대로 사용한다. 다른 HTTPS 주소에서 시험할 때는 해당 서버의 `AUTH_PUBLIC_URL`과 위 리디렉션 URI의 도메인을 맞추고 Google에도 그 테스트 URI를 등록한다. 웹 테스트는 인증을 시작한 주소와 복귀할 주소가 같아야 한다.

   | 이름 | 값 | 적용 위치 |
   | --- | --- | --- |
   | `GOOGLE_CLIENT_ID` | 발급받은 웹 클라이언트 ID | Netlify Functions |
   | `GOOGLE_CLIENT_SECRET` | 발급받은 보안 비밀번호 | Netlify Functions의 비밀값 |
   | `AUTH_PUBLIC_URL` | `https://malddokmu.netlify.app` | Netlify Functions 및 앱 빌드 |
   | `EXPO_PUBLIC_GOOGLE_LOGIN_ENABLED` | `true` | 웹 빌드 및 Android·iOS 앱 빌드 |

   이 Mac에서 웹을 **로컬 빌드한 뒤 업로드**한다면 빌드를 실행하는 로컬 환경에도 버튼 표시값을 준다. EAS의 `sideload`와 `production`은 EAS **production** 환경, `preview`는 **preview** 환경의 공개 설정을 읽는다. 앱 빌드에는 서버 비밀번호가 필요 없다. 로컬에서 인증 서버도 실행하는 경우에만 Git에서 제외된 `.env.local`에 서버 값을 넣는다.
5. [Code.gs](../backend/apps-script/Code.gs)를 기존 Apps Script **웹 앱 배포의 새 버전**으로 반영한다. 회원 시트에 Google 제공자를 허용하는 변경이다. 이어서 웹과 API를 함께 배포하고, Android APK와 iOS 빌드를 갱신한다. Android 설치 안내 페이지가 제공하는 APK도 교체한다. 통합 사이트를 `sw`에서 빌드하는 경우 `webapp` 하위 저장소가 Google 로그인 변경이 포함된 말똑무 커밋을 가리키는지 먼저 확인한다. 빌드할 때 공개 표시값이 켜져야 로그인 화면에 **Google로 로그인**이 나타난다.
6. 웹 `/talk`에서 로그인한 뒤 **설정 → 계정**에서 Google 계정 표시를 확인한다. 같은 Google 계정으로 Android·iOS에서도 로그인한다. 회원 시트에는 세 번 모두 같은 회원 ID 한 행이 있어야 한다. 손님 체험은 해당 회원 이용분에 이어지며, 대화 내역은 기기별로 보관한다. 누구나 쓰도록 열 때는 **대상 → 앱 게시(Publish app)**와 Google 콘솔에 표시되는 브랜드 확인 요건을 점검한다.

서버는 Google의 서명, 발급자, 클라이언트 ID, 만료와 로그인 요청의 nonce를 확인한 후 제공자 고유 번호(`sub`)로 회원을 찾는다. 이름이 같아도 카카오·Apple 계정과 자동 병합하지 않는다. 탈퇴할 때 Google 연결을 철회하기 위해 갱신 토큰을 암호화해 저장한다. Google 로그인 중 이에 대한 동의 화면이 다시 나타날 수 있다.

[Google 웹 서버 인증](https://developers.google.com/identity/protocols/oauth2/web-server) · [Google 계정 확인](https://developers.google.com/identity/openid-connect/openid-connect) · [Expo 시스템 브라우저](https://docs.expo.dev/versions/v58.0.0/sdk/webbrowser/)

## 3. Apple Developer

1. Apple Developer에서 `com.malddokmu.app` App ID에 **Sign in with Apple**을 활성화한다. 실제 배포에는 적절한 Apple Developer 등록과 서명이 필요하다.
2. 해당 App ID에 연결한 Sign in with Apple 키를 생성하고 `.p8` 파일을 안전하게 보관한다.
3. `APPLE_BUNDLE_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`를 서버에 설정한다. `.p8` 내용은 줄바꿈을 `\n`으로 바꾼 한 줄 문자열로 넣을 수 있다. `.p8` 파일 자체와 비밀키는 앱 번들·GitHub에 넣지 않는다.
4. Android·웹 인증용 **Services ID**를 만들고 같은 기본 App ID에 연결한다. 해당 값을 `APPLE_SERVICE_ID`에 넣는다. 서로 연결해야 Apple이 iOS·Android 회원을 같은 사용자로 식별할 수 있다.
5. Services ID의 웹 설정에 `AUTH_PUBLIC_URL`의 도메인과 다음 Return URL을 정확히 등록한다.

   ```text
   ${AUTH_PUBLIC_URL}/api/auth/apple-callback
   ```

iPhone에서는 Apple의 네이티브 로그인 창을 사용한다. Android에서는 시스템 브라우저 인증 후 `malddokmu://auth`로 돌아온다. 웹 콜백에는 짧게 유효한 암호화 티켓만 전달하고, 인증을 시작한 앱의 검증값이 있어야 로그인 세션으로 교환한다.

[Apple 인증 구현](https://developer.apple.com/documentation/authenticationservices/implementing-user-authentication-with-sign-in-with-apple) · [연결 해제 및 삭제](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)

## 실행과 확인

```sh
npm ci
npm run ios
# 또는 Android Studio의 에뮬레이터를 켠 뒤
npx expo run:android
```

카카오 네이티브 SDK는 개발용 앱 빌드가 필요하다. 웹에서는 카카오·Apple의 인증 화면에서 말똑무로 돌아오며, 최초 인증과 재로그인 모두 기존 회원 API를 사용한다.

등록 후 실제 기기에서는 카카오톡 설치/미설치 로그인, Apple 첫 가입/재로그인/취소, 재실행 후 로그인 유지, 로그아웃 후 다른 계정, 탈퇴 후 모든 기기의 접근 차단을 확인한다. `.p8`·Admin 키·로그인 토큰을 대화나 오류 로그에 붙여넣지 않는다.

비용 없이 실행하는 검사는 `npm test`, `npm run lint`, `npx tsc --noEmit`이다. 소셜 응답은 가상으로 제공하며 실제 Apps Script의 회원·세션 처리 함수를 메모리 시트에서 실행한다. Android 브라우저 복귀와 탈퇴 중 연결 끊김은 앱 재시작을 포함해 검사한다. 운영 로그인을 확인할 때는 위의 실제 계정 절차를 따른다.

2026년 12월 4일 SDK 58 호환 업데이트 후 `npm audit`에서 Expo 빌드 도구가 사용하는 `minimatch` 10.2.6 관련 보통 경고 3건이 남았다. 높음·치명적 경고는 0건이었다. 출시 시점에는 `npm audit`과 `npx expo-doctor`로 다시 확인한다.

## 현재 회원 관리 범위

- 회원 ID는 서버가 확인한 **로그인 제공자 + 제공자 회원번호**로 결정한다. 클라이언트가 보낸 사용자 ID·이메일로 계정을 연결하지 않는다. 카카오·Google·Apple은 각각 별도 계정이며 자동 병합 기능은 없다.
- 로그인은 최대 30일 동안 유지한다. iOS·Android는 SecureStore를 사용한다. 웹은 HTTPS에서 HttpOnly 쿠키로 세션을 복원한다. 탭에는 현재 계정을 구분하는 식별자와 로그인 진행 중인 검증값을 보관한다. 서버의 회원 DB에는 토큰의 SHA-256 해시를 저장한다.
- **내 계정**에서 로그아웃하거나 회원 탈퇴를 진행한다. 탈퇴는 제공자 연결 해제, 서버의 해당 회원·대화·세션 삭제, 현재 기기의 해당 회원 기록 삭제를 수행한다. 삭제 요청을 다시 확인하기 위한 익명 토큰 해시 영수증은 최대 하루 뒤 새 로그인 시 정리된다.
- 다른 기기의 로컬 기록을 원격으로 지우는 기능은 없다. 서버 세션이 차단되면 해당 기기에서 재로그인이 필요하며, 이전 회원 기록은 다른 계정에 표시되지 않는다.
- **이전 대화**는 현재 기기의 회원별 최근 기록이다. 서버의 다른 기기 기록을 내려받는 기능은 아직 없다. 로그인 도입 전의 설치별 기록은 보존하되 새 회원에게 임의로 귀속하거나 업로드하지 않는다.
- 서버에서 손님 체험과 회원 이용량을 확인하려면 위의 절차로 최신 Apps Script를 기존 웹 앱에 배포한다. 손님 체험을 식별하는 정보는 iOS·Android 앱의 기기 보안 저장소 또는 웹 브라우저의 쿠키에 보관한다. 손님 대화 원문은 사용한 기기의 앱 또는 브라우저에 남고, 시트에는 이용량 확인을 위한 요청 ID·처리 상태·시각과 답변을 확인하는 해시를 저장한다. 같은 앱이나 브라우저에서 처음 회원으로 로그인하면 그 손님의 누적 이용량이 해당 회원에게 합산된다. 손님 대화 원문은 회원 기록표에 복사하지 않는다. 회원 대화 기록은 비공개 시트에 저장하며, 같은 계정으로 로그인한 기기는 이용량을 공유한다.
- 로그인 화면과 **내 계정 → 개인정보 이용 안내**에서 계정·대화·음성의 처리 방식과 탈퇴 경로를 읽을 수 있다. 웹의 `/privacy`도 로그인 없이 열린다. 제공자 측 연결 해제 웹훅은 별도 출시 준비 항목이다.

## 스토어에 등록할 개인정보처리방침

운영자는 운영 주체, 문의처, 보관·삭제 기준과 외부 서비스 이용 내용을 확인해 개인정보처리방침을 게시한다. 공개 HTTPS 주소를 앱 빌드 환경과 웹 서버 실행 환경의 `EXPO_PUBLIC_PRIVACY_POLICY_URL`에 같은 값으로 설정하고 스토어 등록 정보에도 입력한다. 새 빌드의 이용 안내 맨 아래와 웹의 `/privacy`에서 전문을 열 수 있다. Google Play는 운영 주체·문의처·보관 및 삭제 기준을 포함한 공개 정책을 요구한다. Apple도 앱 안과 App Store Connect 양쪽에서 접근할 수 있는 정책을 요구한다. [Google Play 사용자 데이터](https://support.google.com/googleplay/android-developer/answer/10144311) · [Apple 심사 지침 5.1](https://developer.apple.com/app-store/review/guidelines/#privacy)

## 만 60세 혜택과 카카오 동의

아래 절차는 정식 서비스용이다. 기본 무료 베타는 손님 20회, 카카오·Google 등 로그인 회원 누적 50회다. 손님으로 20회를 쓰고 처음 로그인하면 30회가 남는다. 출생 연도·생일은 요청하지 않는다.

운영자가 검증한 테스트 설치 하나는 Apps Script 속성 `BETA_TEST_INSTALL_HASH`에 해당 설치 해시를 등록하면 베타 대화 횟수를 제한하지 않는다. 서버가 확인한 기기 식별 정보와 로그인 세션을 사용하며, 테스트 대화는 같은 계정의 다른 기기 무료 이용분에서 제외한다. 속성을 지우면 다음 한도 확인부터 일반 기준을 적용한다. 기기의 앱 데이터를 삭제하거나 재설치해 설치 식별 정보가 바뀌면 새로 등록한다.

- **카카오 로그인 → 동의항목**에서 **출생 연도**(`birthyear`)와 **생일**(`birthday`)을 선택 동의로 설정한다. 권한이 없으면 카카오디벨로퍼스의 추가 기능 신청과 심사가 필요하다. 승인 전이나 미동의 상태에서도 일반 로그인과 누적 20회 체험은 가능하다. [동의항목 설정](https://developers.kakao.com/docs/ko/kakaologin/prerequisite) · [카카오 제공 정보](https://developers.kakao.com/docs/ko/kakaologin/utilize)
- 신규 회원은 일반 카카오 로그인에서 선택 동의할 수 있다. 기존 회원이나 이전에 거절한 회원은 **설정 → 계정 → 카카오로 만 60세 혜택 확인**을 누르면 된다. 추가 동의는 웹·앱 모두 같은 서버 REST API 키와 리다이렉트 URI를 이용한다. 모바일은 시스템 브라우저에서 동의를 마치고 앱으로 돌아온다. 현재 로그인한 회원과 확인한 카카오 계정이 일치할 때만 반영한다. [카카오 추가 동의 요청](https://developers.kakao.com/docs/ko/kakaologin/rest-api#request-code-additional-consent)
- 서버는 앱 ID와 사용자 ID가 일치하는 카카오 사용자 정보에서 출생 연도·생일·양력/음력 및 윤달 여부를 읽는다. 음력은 한국 음력표로 태어난 날의 양력 날짜로 변환한다. 이후 한국 시각 기준 만 60번째 생일부터 누적 30회를 적용한다. 카카오의 `age_range`는 한국식 나이 기준이다. 계정에 등록된 생일로 판단하며 법정 본인확인 절차와는 다르다. 정보가 불완전한 계정과 Apple 회원은 누적 20회를 이용한다. [카카오 사용자 정보 조회](https://developers.kakao.com/docs/ko/kakaologin/rest-api#req-user-info) · [한국 음력 변환표](https://github.com/usingsky/korean_lunar_calendar_js) · [Apple 인증 응답](https://developer.apple.com/documentation/authenticationservices/asauthorizationappleidcredential)
- 회원 시트는 기존 8개 열과 데이터를 보존하고 **시니어 체험 자격** 열을 추가한다. 생년월일 원문은 저장하지 않는다. 이미 만 60세면 자격 여부만, 로그인 유효기간 안에 생일이 다가오는 회원은 혜택 적용일을 저장한다. 적용일에는 재로그인 없이 한도가 올라간다. 회원 탈퇴 시 자격 정보도 삭제한다.
- 손님은 누적 10회를 이용한다. 손님으로 쓴 10회를 포함하면 로그인 후 일반 회원은 10회, 만 60세 이상으로 확인된 회원은 20회가 더 남는다. 기존 회원이 이미 새 한도만큼 사용했다면 다음 대화부터 유료 이용을 안내한다. 재로그인이나 기기 변경으로 이용량이 초기화되지 않는다.
