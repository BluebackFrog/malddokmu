# 카카오·Apple 로그인 연결

첫 화면에서는 **카카오톡으로 로그인**할 수 있다. 웹·Android·iOS 모두 **Apple 로그인 준비 중**을 표시한다. Apple 인증을 열 때는 아래 개발자 설정을 마친 뒤 앱과 웹 배포 환경에 `EXPO_PUBLIC_APPLE_LOGIN_ENABLED=true`를 설정하고 다시 빌드한다. 처음 인증하면 회원을 만들고 다음부터는 같은 회원으로 연결한다.

카카오 네이티브 앱 키는 저장소의 `app.json`에 포함되어 있다. 실제 계정 인증에는 아래의 개발자 콘솔·서버 설정과 Apps Script 배포도 필요하다. 테스트의 소셜 응답은 가상 데이터이며 실제 인증 성공을 대신하지 않는다.

## 1. 공통 서버와 DB

1. 기존 `.env.local`은 보존하고 `.env.example`의 로그인 항목을 추가한다. 운영에서는 같은 항목을 **Expo API 서버의 환경 변수**에 등록한다.
2. `AUTH_SECRET`에는 다음 명령으로 생성한 난수를 넣는다. 앱에 넣거나 GitHub에 올리지 않는다.

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   이 값은 로그인 요청 서명과 Apple 연결 해제 정보 암호화에 사용한다. 운영 중 임의로 교체하면 기존 Apple 회원의 연결 해제 정보를 읽을 수 없으므로 안전하게 백업한다.
3. [Apps Script 코드](../backend/apps-script/Code.gs)를 기존 시트에 연결된 편집기에 반영하고 `setupDatabase`를 실행한다. 기존 대화 행은 유지되며 **회원**, **로그인 세션**, **사용한 로그인 요청** 탭이 추가된다.
4. Apps Script의 **배포 관리 → 수정 → 새 버전**으로 웹 앱을 갱신한다. 기존 `CHAT_SHEETS_URL`, `CHAT_SHEETS_KEY`, 스크립트 속성 `WRITER_SHA256` 설정은 유지한다. 시트는 비공개로 둔다.
5. Expo API 서버를 HTTPS로 배포하고 그 주소를 `AUTH_PUBLIC_URL`에 넣는다. 예: `https://api.example.com`. 네이티브 빌드가 이 주소로 대화·회원 API를 요청하므로, **서버를 먼저 배포하고 그 주소로 앱을 빌드**한다. Netlify Drop의 정적 파일 업로드만으로는 이 API 서버가 실행되지 않는다. [Expo API 배포](https://docs.expo.dev/router/web/api-routes/#native-deployment)

로컬 iOS 개발 서버에서는 카카오와 Apple 네이티브 인증을 테스트할 수 있다. Android의 Apple 인증은 브라우저 콜백을 받기 때문에 공개 HTTPS 서버가 먼저 필요하다.

내부 기기 점검과 스토어 빌드는 각각 `eas.json`의 `preview`, `production` 프로필을 사용한다. EAS 프로젝트를 연결한 뒤 각 환경에 해당 서버의 `AUTH_PUBLIC_URL`을 등록한다. 카카오 네이티브 앱 키는 두 빌드 모두 `app.json`에서 읽는다. Apple 비밀 키, 카카오 Admin 키, 시트 쓰기 키는 API 서버에 등록한다. 운영 빌드는 HTTPS API 주소가 있어야 진행된다. Android 스토어용 AAB와 iOS 빌드는 `npx eas-cli@latest build --profile production --platform android`, `npx eas-cli@latest build --profile production --platform ios`로 각각 만든다. 스토어 제출 전 내부 빌드로 실제 계정 로그인과 로그아웃을 확인한다.

## 2. 카카오 개발자 앱

1. [Kakao Developers](https://developers.kakao.com/)에서 말똑무 앱을 만든다.
2. iOS Bundle ID와 Android 패키지명을 각각 `com.malddokmu.app`으로 등록한다. Android는 사용하는 개발·배포 서명 인증서의 **키 해시**도 등록한다. 빌드마다 서명키가 달라지면 해당 해시를 추가한다.
3. 카카오 로그인을 활성화한다. 닉네임 동의 항목을 설정할 수 있지만, 닉네임을 받지 못해도 로그인은 가능하다. 나이·이메일은 이번 구현에서 요청하지 않는다.
4. 네이티브 앱 키는 저장소에서 공유한다. 서버에는 앱 ID와 Admin 키를 설정한다.

   | 설정 | 값 | 위치 |
   | --- | --- | --- |
   | `kakaoAppKey` | Native 앱 키 | `app.json`의 `@react-native-seoul/kakao-login` 플러그인 |
   | `KAKAO_APP_ID` | 개발자 앱의 숫자 ID | 서버 전용 |
   | `KAKAO_ADMIN_KEY` | Admin 키 | 서버 전용, 탈퇴 시 연결 해제 |
   | `KAKAO_REST_API_KEY` | 같은 앱의 REST API 키 | 서버의 웹 로그인 |
   | `KAKAO_CLIENT_SECRET` | REST API 키의 카카오 로그인 Client secret | 활성화된 경우 서버에 설정 |

   REST API 키의 카카오 로그인 Redirect URI에는 운영 `AUTH_PUBLIC_URL`에 `/api/auth/kakao-callback`을 붙인 전체 주소를 등록한다. 웹 브라우저에서 받은 인가 코드는 서버에서 교환하며, 앱에서도 같은 카카오 회원번호로 기존 회원을 찾는다.

5. 새 기기에서는 저장소를 받은 뒤 iOS·Android 앱을 빌드하면 플러그인이 네이티브 앱 키와 로그인 복귀용 URL 스킴을 설정한다. 네이티브 앱 키를 교체할 때는 `app.json`을 수정하고 다시 빌드한다.

[카카오 설정 안내](https://developers.kakao.com/docs/ko/kakaologin/prerequisite) · [사용 중인 React Native 라이브러리](https://github.com/crossplatformkorea/react-native-kakao-login)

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

- 회원 ID는 서버가 확인한 **로그인 제공자 + 제공자 회원번호**로 결정한다. 클라이언트가 보낸 사용자 ID·이메일로 계정을 연결하지 않는다. 카카오와 Apple은 별도 계정이며 자동 병합 기능은 없다.
- 로그인은 최대 30일 동안 유지한다. iOS·Android는 SecureStore를 사용한다. 웹은 HTTPS에서 HttpOnly 쿠키로 세션을 복원한다. 탭에는 현재 계정을 구분하는 식별자와 로그인 진행 중인 검증값을 보관한다. 서버의 회원 DB에는 토큰의 SHA-256 해시를 저장한다.
- **내 계정**에서 로그아웃하거나 회원 탈퇴를 진행한다. 탈퇴는 제공자 연결 해제, 서버의 해당 회원·대화·세션 삭제, 현재 기기의 해당 회원 기록 삭제를 수행한다. 삭제 요청을 다시 확인하기 위한 익명 토큰 해시 영수증은 최대 하루 뒤 새 로그인 시 정리된다.
- 다른 기기의 로컬 기록을 원격으로 지우는 기능은 없다. 서버 세션이 차단되면 해당 기기에서 재로그인이 필요하며, 이전 회원 기록은 다른 계정에 표시되지 않는다.
- **이전 대화**는 현재 기기의 회원별 최근 기록이다. 서버의 다른 기기 기록을 내려받는 기능은 아직 없다. 로그인 도입 전의 설치별 기록은 보존하되 새 회원에게 임의로 귀속하거나 업로드하지 않는다.
- 회원별 하루 AI 대화·캐릭터 음성 한도를 쓰려면 최신 Apps Script를 먼저 배포하고 서버에서 `CHAT_DAILY_LIMIT`·`TTS_DAILY_LIMIT`를 설정한다. 첫 예약 시 **회원별 이용 횟수** 탭을 만든다. 회원별로 마지막 이용 날짜와 두 요청 횟수만 저장하고, 탈퇴할 때 해당 행도 삭제한다.
- 로그인 화면과 **내 계정 → 개인정보 이용 안내**에서 계정·대화·음성의 처리 방식과 탈퇴 경로를 읽을 수 있다. 웹의 `/privacy`도 로그인 없이 열린다. 제공자 측 연결 해제 웹훅은 별도 출시 준비 항목이다.

## 스토어에 등록할 개인정보처리방침

운영자는 운영 주체, 문의처, 보관·삭제 기준과 외부 서비스 이용 내용을 확인해 개인정보처리방침을 게시한다. 공개 HTTPS 주소를 앱 빌드 환경과 웹 서버 실행 환경의 `EXPO_PUBLIC_PRIVACY_POLICY_URL`에 같은 값으로 설정하고 스토어 등록 정보에도 입력한다. 새 빌드의 이용 안내 맨 아래와 웹의 `/privacy`에서 전문을 열 수 있다. Google Play는 운영 주체·문의처·보관 및 삭제 기준을 포함한 공개 정책을 요구한다. Apple도 앱 안과 App Store Connect 양쪽에서 접근할 수 있는 정책을 요구한다. [Google Play 사용자 데이터](https://support.google.com/googleplay/android-developer/answer/10144311) · [Apple 심사 지침 5.1](https://developer.apple.com/app-store/review/guidelines/#privacy)

## 나이 정보

카카오는 승인받은 동의 항목과 사용자의 동의·정보 보유 여부에 따라 `age_range`(연령대), `birthyear`(출생연도), `birthday`(생일)를 제공할 수 있다. 일반 로그인만 붙이면 모두에게 자동으로 제공되는 값은 아니며, 별도의 본인확인으로 검증한 생년월일과 동일하다고 취급하지 않는다. 특히 `age_range`는 문서상 한국식 나이 기준이어서 만 나이와 혼동하지 않는다. [카카오 제공 정보](https://developers.kakao.com/docs/ko/kakaologin/utilize)

Sign in with Apple의 로그인 정보에는 나이·생년월일이 없다. 이번 코드는 양쪽 모두 나이를 필수 입력으로 요구하거나 저장하지 않는다. [Apple 인증 응답](https://developer.apple.com/documentation/authenticationservices/asauthorizationappleidcredential)

버튼의 카카오 심볼과 Apple 웹 이미지는 각 제공자의 공식 리소스를 사용했다. [카카오 리소스](https://developers.kakao.com/tool/resource/login) · [Apple 버튼](https://appleid.cdn-apple.com/appleid/button?width=250&height=44&type=sign-in&color=white&border=false&border_radius=0&locale=ko_KR&scale=2)
