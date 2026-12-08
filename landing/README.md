# 랜딩 페이지와 다운로드

랜딩의 원본은 `landing/public/intro/`입니다. 배포하면 사이트 루트에서 열리고, 웹앱은 `/talk`, 설치 안내는 `/download.html`로 연결됩니다. 공유, 의견 폼, 기말 실험 집계와 앱 소개 화면이 이 원본을 사용합니다.

## 개발과 배포

- `npm run preview:landing`으로 `http://127.0.0.1:5500`에서 확인합니다. ‘웹에서 사용하기’는 기본으로 공개 웹앱을 엽니다. 별도로 실행한 로컬 웹앱을 연결할 때는 `WEBAPP_PREVIEW_ORIGIN`을 그 주소로 설정합니다.
- `npm run web`으로 Expo를 실행하면 `/intro/index.html`에서 같은 랜딩을 볼 수 있습니다.
- `npm run build:site`로 만든 `dist/client`와 루트 `netlify.toml`의 함수 설정을 함께 사용합니다. GitHub 푸시 시 자동 배포를 건너뜁니다. Netlify의 Git 연결을 전환할 때는 저장소를 `BluebackFrog/malddokmu`, 브랜치를 `main`, 기준 폴더를 저장소 루트로 설정합니다.
- 서명한 Android 베타 설치 파일은 `landing/public/intro/downloads/malddokmu.apk`를 교체합니다. 공개 다운로드 주소는 `/downloads/malddokmu.apk`입니다.
- 페이지에서 사용하는 글꼴과 라이선스, 캐릭터별 미리보기, 설치 안내 영상은 `landing/public/intro/assets/`에 있습니다. 옛 시안과 수업 버전은 통합 전 [sw 커밋](https://github.com/BluebackFrog/sw/tree/91c4d8dfe3c509e4430347eba35fdfc940a8f2b2)에 보존되어 있습니다.

## 데이터 연결

방문자의 브라우저가 Google Apps Script 웹 앱으로 요청을 보내면, Apps Script가 스프레드시트에 행을 추가합니다.

- `visitors`: `id`, `landingUrl`, `ip`, `referer`, `time_stamp`, `utm`, `device`, `experiment_id`, `is_test`
- `tab_final`: `id`, `email`, `advice`, `experiment_id`, `time_stamp`, `utm`, `is_test`, `response_type`, `recommendation`

기말 실험의 방문과 행동은 앱 서버와 같은 `CHAT_SHEETS_URL`(Apps Script 웹 앱의 `/exec` 주소)과 서버 전용 `CHAT_SHEETS_KEY`를 사용해 `malddokmu_backend_db`의 `XyZ test` 탭에 저장합니다. `visitors`는 이전 소개 페이지 실험의 방문 표입니다. `tab_final`은 과거 이메일 신청과 설문 응답을 집계할 때 사용합니다.

하단 의견 폼은 이메일 없이 의견 본문만 받습니다. 배포 시 Netlify 프로젝트의 Forms에서 폼 감지를 활성화해야 합니다. 접수된 의견은 같은 메뉴의 `feedback`에서 확인합니다. 기본 로컬 미리보기는 정적 파일만 제공하므로 실제 접수는 Netlify 배포 주소에서 확인합니다.

`response_type=survey`인 행의 `recommendation`은 `yes`(소개하고 싶어요), `unsure`(잘 모르겠어요), `no`(아니요)입니다. 설문 행의 이메일과 의견은 빈칸입니다. 이메일 신청은 `response_type=email`, `recommendation`은 빈칸으로 저장합니다. 이전 설문 운영 기간에 같은 방문자가 두 가지를 제출한 경우 같은 `id`의 두 행을 각각 집계합니다. Apps Script 버전 4는 이전 페이지에서 보내는 이메일 요청에 새 열의 기본값을 채우므로 기존 요청도 유지됩니다.

### 기존 이메일 신청률 가설과 집계

가설: **실험 기간에 지정한 홍보 링크로 들어온 고유 방문자의 10% 이상은 말동무챗 출시 알림을 받기 위해 이메일 신청을 완료할 것이다.**

실험 시작·종료 시각과 사용할 `utm` 값을 지정합니다. 예를 들어 홍보 링크 끝에 `?utm=community1`을 붙입니다. 설문 도입 전 실험 구분은 `email-signup-v1`이며 기존 결과는 그대로 보존합니다. 집계 명령의 기본 실험도 이 이전 실험입니다.

- 분모 N: 해당 실험·기간에 지정한 `utm`으로 방문한 고유 ID 수.
- 분자 S: 그 방문자 중 같은 기간에 이메일 신청이 저장된 고유 ID 수. 방문 기록보다 앞선 신청은 제외합니다.
- 신청률: S / N. 새로고침·재방문·반복 제출 행은 같은 ID로 묶어 한 번만 셉니다.
- `is_test=true`와 이전 실험의 기록은 제외합니다. 최초 홍보 유입을 브라우저에 기억하므로 이후 직접 재방문한 신청도 연결됩니다.
- 쿠키 ID는 사람이 아니라 브라우저 단위의 근사치입니다. 기기 변경·쿠키와 저장소 삭제·저장 차단은 중복 또는 유입 연결 누락을 만들 수 있습니다.

아래 기간은 **실행 예시**입니다. 실제로 정한 시작·종료 시각과 홍보 유입으로 바꿔 실행합니다. 시작은 포함하고 종료는 제외합니다. 이메일과 IP 원문은 출력하지 않습니다.

```sh
node landing/tools/experiment-report.cjs --from "2026-11-01T00:00:00+09:00" --to "2026-11-08T00:00:00+09:00" --utm "community1,community2"
```

현재 Windows 환경의 Node.js 24에서 인증서 확인 오류가 나면 `node --use-system-ca landing/tools/experiment-report.cjs ...`처럼 운영체제의 신뢰 인증서를 사용합니다. 인증서 검증을 끄지 않습니다.

출력된 N과 S를 [수업의 비율 검정 코드](https://class.handsomeys.com/a_b_test_proportion.html)에 입력합니다. 관측 신청률과 통계적 검정 결과는 구분해 제출하며, 유의하지 않다는 이유만으로 ‘10% 이상임을 입증했다’고 해석하지 않습니다. 집계 로직 확인은 `node --test landing/tools/experiment-report.test.cjs`로 실행합니다.

공개 사이트의 화면·폼 확인은 `?test=1&utm=qa-check`를 붙여 접속합니다. 같은 탭에서는 테스트 구분이 유지되며 `?test=0`으로 해제할 수 있습니다. 테스트 신청은 새로고침 후 다시 시도할 수 있습니다. 로컬 접속은 항상 테스트입니다. 휴대폰에서 확인할 때도 이 테스트 링크를 사용합니다.

### 종료된 소개 의향 설문의 가설과 집계

2026-11-02 17:35(KST)에 공개 사이트에 적용했습니다. Netlify 배포 ID는 `6ae84b495c2cb72d83f6bc18`이며 Apps Script 버전 4와 연결됩니다. 세 가지 설문 응답과 이메일 별도 저장을 실제로 확인했고 이번 검증에서 생성한 테스트 행은 정리했습니다.

가설: **설문 도입 이후 실험 기간에 지정한 홍보 링크로 들어온 고유 방문자의 10% 이상이 부모님이나 할머니 할아버지께 말동무챗을 소개하고 싶다고 응답할 것이다.**

- 새 실험 ID는 `family-recommendation-v1`입니다. 새 페이지의 방문·설문·이메일 신청에 공통으로 기록합니다. 이전 이메일 실험의 방문을 새 설문의 분모에 섞지 않습니다.
- 분모 N은 해당 실험·기간·홍보 유입의 고유 방문자 전체이며 미응답자도 포함합니다.
- 분자 S는 해당 방문자 중 같은 기간에 `yes` 응답이 저장된 고유 ID 수입니다. 재전송 행이 있으면 방문 이후의 첫 유효 응답만 사용합니다.
- `unsure`, `no`, 미응답은 긍정 응답으로 세지 않습니다. 이메일 신청은 별도 보조 지표로 출력합니다.
- 이 가설은 소개 의향에 대한 응답을 측정합니다. 실제 사용·추천·결제 행동을 의미하지 않습니다.
- 기존 쿠키 ID를 사용하며 새 탭은 만들지 않습니다. 쿠키·저장소 삭제와 여러 기기의 동일인 구분은 제한됩니다.

아래 기간은 실행 예시이며 실제 종료 시각과 유입 값으로 바꿉니다. 새 실험 ID로 필터링하므로 도입 전 방문 기록은 제외됩니다.

```sh
node landing/tools/experiment-report.cjs --from "2026-11-02T00:00:00+09:00" --to "2026-11-09T00:00:00+09:00" --utm "everytime,indietalk,threads" --experiment family-recommendation-v1
```

수업의 비율 검정에는 출력된 **설문 고유 방문자 N과 긍정 응답자 S**를 사용합니다. 통계 검정의 종료 시각은 결과를 보며 반복해서 바꾸지 않고 정해 둡니다. 저장·재시도·중복 방지와 집계 테스트는 `node --test landing/tools/signup.test.cjs landing/tools/experiment-report.test.cjs`로 실행합니다.

### 기말 실험 전환율

소개 페이지의 방문, 웹앱에서 첫 답변이 표시된 시점, 안드로이드 APK 파일의 GET 요청을 같은 브라우저의 `user` ID로 연결합니다. 새 행과 실사용 전환율은 [말똑무 백엔드 DB의 XyZ test 탭](https://docs.google.com/spreadsheets/d/1qb4PkOyDjZdLXWAKxLp3xwylGQv5Koq0XnE28e41iPU/edit#gid=1467659199)에서 확인합니다. 맨 위는 고유 방문자 기준 집계이고, 5행부터는 실제·테스트를 구분한 행동 기록입니다. 웹앱 입장, 첫 인사, 전송 실패, 설치 안내 페이지 열기는 전환에 포함하지 않습니다. APK 요청은 다운로드 완료나 설치 여부를 나타내지 않습니다.

```sh
# Node.js 24에서는 앱 작업 폴더의 .env.local을 함께 사용합니다.
npm run report:final
npm run report:final -- --from 2026-12-07T00:00:00+09:00 --to 2026-12-14T00:00:00+09:00 --utm community1,community2
```

기본값은 실험 시작 이후의 전체 실사용 기록입니다. 기간을 지정하면 그 기간에 처음 방문한 브라우저를 분모로 삼고 종료 시각 전의 행동을 셉니다. 웹앱과 APK를 모두 이용해도 전환자는 한 명입니다. 시크릿 창, 다른 브라우저, 쿠키 및 사이트 데이터 삭제 후 방문은 별도 ID가 될 수 있습니다. 운영 점검은 별도 브라우저에서 `/?test=1&utm=qa`로 시작하고 `npm run report:final -- --test`로 확인합니다.

기말 실험에서는 수정할 수 없는 에브리타임 게시글에 태그 없는 링크를 공유했으므로, `--utm everytime`은 첫 실사용 방문의 UTM이 비어 있거나 `everytime`인 방문자를 함께 셉니다. 직접 방문과 태그 없는 재공유도 에브리타임 추정치에 포함될 수 있습니다. 디시 게시글은 `?utm=dc_갤러리명`처럼 태그를 붙이며, 기존 `community`는 별도 유입으로 유지합니다. 원본 로그에는 수신한 UTM을 그대로 보관합니다.
