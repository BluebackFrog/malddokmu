# Android·iOS 앱

저장소 루트에서 Android는 `npm run android`, iOS는 `npm run ios`로 실행합니다.

- [손님 대화방 입장](GuestScreen.tsx)과 [기기에 손님 세션 저장](guestDevice.ts)
- [캐릭터 음성 재생](replyStream.ts)
- 웹앱과 함께 쓰는 [대화 화면](../src/ConversationScreen.tsx), [받아쓰기](../src/dictation.ts), [캐릭터 이미지](../assets/friends/)
- [앱 아이콘·시작 화면·권한 설정](../app.json)과 [배포 빌드 설정](../eas.json)

## 모바일 배포

현재 홈페이지에서는 **Android 베타 APK**를 배포합니다. iOS는 TestFlight를 거쳐 배포할 수 있습니다. Windows와 Mac 모두 아래 클라우드 빌드 명령을 사용할 수 있습니다. 먼저 [루트 README의 공통 준비](../README.md#다른-컴퓨터에서-배포하기)를 마치고 저장소 루트에서 진행합니다.

계정 연결 전에 두 플랫폼의 자바스크립트와 리소스를 묶어볼 수 있습니다. 아래 명령은 설치 파일을 서명하거나 업로드하지 않습니다.

```sh
npx expo export --platform android --output-dir .expo/check-android
npx expo export --platform ios --output-dir .expo/check-ios
```

### 1. Expo 프로젝트와 운영 서버 확인

```sh
npx --yes eas-cli@28.2.0 login
npx --yes eas-cli@28.2.0 whoami
```

말똑무를 소유하거나 빌드 권한이 있는 Expo 계정으로 로그인합니다. 최초 연결 시 Expo 대시보드의 소유 계정에서 `malddokmu` 프로젝트를 찾습니다. 아직 없다면 그 계정에서 한 번 생성합니다. 프로젝트 설정의 **Project ID**를 확인하고 아래 명령의 `PROJECT_UUID`를 실제 값으로 바꿉니다.

```sh
npx --yes eas-cli@28.2.0 init --id PROJECT_UUID
npx --yes eas-cli@28.2.0 project:info
```

동적 설정 때문에 자동 기록이 어렵다는 메시지가 뜨면 [app.json](../app.json)의 기존 `expo` 객체 안에 `"owner": "실제 Expo 계정 또는 조직명"`과 `"extra": { "eas": { "projectId": "실제 UUID" } }`를 추가하고 `project:info`를 다시 실행합니다. 다른 설정은 유지합니다. 소유자와 ID가 맞으면 이 공개 설정을 GitHub에 한 번 반영합니다. 이후 다른 컴퓨터에서는 로그인 후 `project:info`로 같은 프로젝트를 확인하면 됩니다.

[eas.json](../eas.json)의 `sideload`와 `production`은 `https://malddokmu.netlify.app`의 API, 베타 모드, Google 로그인 버튼을 사용합니다. 이 프로필은 OpenAI·타입캐스트·시트 비밀 키 없이 빌드됩니다. 대화를 테스트할 때는 운영 웹 API가 먼저 배포돼 있어야 합니다.

### 2. Android 베타 업데이트의 서명과 버전

기존 설치 위에 업데이트하려면 패키지명 `com.malddokmu.app`, 기존 베타 서명, 더 높은 `versionCode`를 사용합니다. 이 안내 작성 시 홈페이지 APK는 `versionCode 5`이며 서명 인증서의 SHA-256은 다음과 같습니다.

```text
9ced5195daab03c4d68844a49ac3225033533766c311b98b5ad7d13a1e3cacc6
```

- `npx --yes eas-cli@28.2.0 credentials -p android`에서 `sideload`를 선택하고 기존 Android 키스토어의 인증서 지문을 확인합니다. EAS에 서명이 없으면 소유자가 보관한 기존 베타 키스토어·별칭·암호를 사용해 등록합니다. 새 키로 서명하면 기존 베타 설치 위에 업데이트할 수 없습니다. 키스토어와 암호는 Git 외부에서 관리합니다. [기존 서명 자격 사용](https://docs.expo.dev/app-signing/existing-credentials/)
- 보관본이 PKCS12이고 업로드에 JKS 형식이 필요하면 저장소 **밖에서** `keytool -importkeystore -srckeystore release.p12 -srcstoretype PKCS12 -destkeystore malddokmu-beta.jks -deststoretype JKS`로 같은 키를 변환합니다. 암호는 프롬프트에서 입력합니다. 변환본의 별칭과 SHA-256은 `keytool -list -v -keystore malddokmu-beta.jks`로 볼 수 있습니다.
- `npx --yes eas-cli@28.2.0 build:version:get -p android -e sideload`로 원격 버전을 확인합니다. 최초 설정이거나 현재 배포 번호보다 낮다면 `npx --yes eas-cli@28.2.0 build:version:set -p android -e sideload`로 **가장 최근에 배포한 번호**를 입력합니다. 빌드할 때 EAS가 다음 번호로 올립니다. [버전 관리](https://docs.expo.dev/build-reference/app-versions/)

### 3. Android APK 빌드와 홈페이지 배포

1. `npx --yes eas-cli@28.2.0 build -p android --profile sideload`를 실행합니다. 이 단계에서 EAS 클라우드 빌드가 시작됩니다. 완료 링크에서 APK를 내려받습니다. [APK 빌드 안내](https://docs.expo.dev/build-reference/apk/)
2. Android SDK Build-Tools의 `apksigner verify --print-certs NEW.apk`와 `aapt dump badging NEW.apk`로 새 APK를 확인합니다. `NEW.apk`에는 내려받은 파일 경로를 넣습니다. 위 인증서·패키지명과 같고 버전은 기존 파일보다 커야 합니다. 명령을 찾지 못하면 Android Studio의 SDK Manager에서 **Android SDK Build-Tools**를 설치하고 SDK의 `build-tools/<버전>/` 안에서 실행합니다. 카카오 로그인에 쓰는 키 해시는 이 배포 서명에 해당하는 값으로 등록합니다.
3. 테스트용 Android에 이전 공개 APK를 설치한 상태로 `adb install -r NEW.apk`를 실행합니다. 업데이트 후 앱 열기, 기존 세션, 카카오·Google 로그인, 받아쓰기와 음성을 확인합니다.
4. 검증한 파일을 [landing/public/intro/downloads/malddokmu.apk](../landing/public/intro/downloads/malddokmu.apk)에 같은 이름으로 교체합니다. 새 APK를 GitHub에도 보관한 뒤 [웹 배포 절차](../webapp/README.md#웹-배포)로 사이트를 한 번 배포합니다.

```sh
git add landing/public/intro/downloads/malddokmu.apk
git commit -m "Update Android beta download"
git push origin main
```

공개 후 Android 브라우저에서 [설치 페이지](https://malddokmu.netlify.app/download.html)를 열고 다운로드와 기존 앱 업데이트를 확인합니다.

### 스토어용 빌드와 제출

| 대상 | 빌드 명령 | 빌드가 끝나면 |
| --- | --- | --- |
| iOS TestFlight · App Store | `npx --yes eas-cli@28.2.0 build -p ios --profile production` | `npx --yes eas-cli@28.2.0 submit -p ios --profile production --id BUILD_UUID` |
| Android Google Play | `npx --yes eas-cli@28.2.0 build -p android --profile production` | 첫 AAB는 Play Console의 내부 테스트 트랙에 직접 올립니다. 이후에는 서비스 계정 연결 후 `npx --yes eas-cli@28.2.0 submit -p android --profile production --id BUILD_UUID`를 사용할 수 있습니다. 저장소의 제출 설정은 내부 테스트 트랙입니다. |

`BUILD_UUID`는 방금 완료한 해당 플랫폼의 EAS 빌드 ID입니다. iOS는 유효한 Apple Developer 멤버십, App Store Connect 권한, `com.malddokmu.app` 앱 레코드와 배포 인증서·프로비저닝 프로파일이 필요합니다. EAS의 서명 안내를 따라 빌드한 뒤 App Store Connect의 **TestFlight**에서 처리된 빌드를 선택해 테스터를 초대합니다. 정식 출시 때는 앱 정보와 개인정보 항목을 작성하고 버전·빌드를 선택해 별도로 심사에 제출합니다. [iOS 제출 안내](https://docs.expo.dev/submit/ios/)

Google Play는 Play Console의 같은 패키지명, 업로드 키와 Play App Signing을 사용합니다. Play에서 배포한 앱의 카카오 로그인을 위해 **Play 앱 서명 인증서**의 카카오 키 해시도 등록합니다. Google Play 정식 출시는 테스트 트랙 검증 후 Play Console에서 진행합니다. [Android 제출 안내](https://docs.expo.dev/submit/android/) · [Android 앱 서명](https://developer.android.com/studio/publish/app-signing)
