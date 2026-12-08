# 카카오페이 대화 이용권

정식 서비스용 설정이다. 기본 무료 베타에서는 결제와 유료 잔액 차감을 중단한다.

회원이 한 번에 2,900원을 결제하면 대화 이용료 2,320원을 충전한다. 회원의 모든 기기에서 같은 서버 잔액을 사용한다. 웹은 카카오페이 결제창을 열고, 직접 배포한 Android APK는 명시적으로 활성화한 빌드에서 시스템 브라우저의 모바일 결제창을 연다.

## 가맹점 설정

1. 카카오페이 개발자센터에서 애플리케이션을 등록하고 온라인 결제를 설정한다. 운영 결제에는 가맹점 제휴, 단건 결제용 CID, 운영 Secret key가 필요하다. 웹 플랫폼의 도메인에 말똑무의 실제 HTTPS 도메인을 등록한다. [온라인 결제 가이드](https://developers.kakaopay.com/docs/payment/online/common)
2. 앱 API 서버에 아래 환경 변수를 설정한다. 카카오 로그인 키와 카카오페이 키는 각 서비스에서 따로 발급한다.
3. 배포할 때는 같은 버전의 `backend/apps-script/Code.gs`와 Expo API를 함께 반영한다. `카카오페이 주문` 시트는 첫 요청에서 생성된다. 테스트와 운영은 별도의 서버·시트를 사용한다. 운영 환경에서 테스트 키로 실제 대화 잔액을 늘릴 수 없다.
4. 별도 직접 배포 Android 빌드만 `EXPO_PUBLIC_ANDROID_DISTRIBUTION=sideload`로 빌드하고 서버에 `KAKAOPAY_ANDROID_SIDELOAD_ENABLED=true`를 설정한다. 앱 스토어용 빌드에서는 이 설정을 사용하지 않는다.

| 서버 변수 | 값 |
| --- | --- |
| `AUTH_PUBLIC_URL` | 결제 도메인에 등록한 HTTPS 공개 주소. 로그인과 같은 도메인을 사용한다. |
| `CHAT_SHEETS_URL`, `CHAT_SHEETS_KEY` | 기존 회원 시트용 Apps Script 배포 주소와 서버 쓰기 키 |
| `OPENAI_API_KEY`, `TYPECAST_API_KEY` | 운영에서 제공하는 대화·음성 API 키 |
| `BILLING_KRW_PER_USD`, `BILLING_TYPECAST_USD_PER_1K_CHARS` | 정산 환율과 계약상 음성 1,000자당 달러 단가. 운영 결제 전에 검증한다. |
| `KAKAOPAY_MODE` | 목업은 `test`, 운영은 `live` |
| `KAKAOPAY_CID` | 목업은 `TC0ONETIME`, 운영은 제휴 시 발급된 단건 결제 CID |
| `KAKAOPAY_SECRET_KEY` | 해당 CID 환경에 맞는 Secret key. 서버에만 저장한다. |
| `KAKAOPAY_RECONCILE_KEY` | 운영자가 과거 주문을 대사할 때 쓰는 별도 비밀값. 32자 이상 난수 |
| `KAKAOPAY_ANDROID_SIDELOAD_ENABLED` | 서버가 직접 배포 Android 앱의 회원 세션으로 카카오페이 주문을 받을 때 `true` |

## 승인·조회·재시도

- `POST /api/billing/ready`는 회원 세션과 주문 UUID를 받아 서버에서 금액과 상품을 정한다. TID와 결제창 주소를 저장한 뒤 브라우저를 연다. 같은 주문의 준비 요청은 저장된 결제창을 돌려준다. 준비 도중 연결이 끊겨 TID 저장을 확인하지 못한 경우 1분 뒤 다시 준비할 수 있다. [단건 결제](https://developers.kakaopay.com/docs/payment/online/single-payment)
- 등록 도메인의 `GET /api/billing/callback`에서 승인·취소·실패 복귀를 받는다. 주문에 묶인 일회 승인용 비밀값의 해시를 대조하고, 승인 복귀에만 서버가 저장한 TID로 승인을 요청한다. 회원 세션은 카카오페이 URL에 넣지 않는다. 복귀 URL에는 보안 값이 있어 서버 접근 로그·분석 도구에서 쿼리 문자열을 제외해야 한다.
- 승인 응답을 잃어도 주문 조회 API의 CID·TID·회원·주문·금액이 일치하면 원래 주문에 반영한다. 회원이 이용권 화면을 열거나 `결제 상태 다시 확인`을 누르면 `POST /api/billing/status`가 최근 거래를 다시 조회한다. 특정 주문은 JSON의 `orderId`로 조회할 수 있다. [주문 조회](https://developers.kakaopay.com/docs/payment/online/payment-detail)
- 카카오페이에서 환불을 처리한 뒤 운영 서버의 `POST /api/billing/reconcile`에 `Authorization: Bearer <KAKAOPAY_RECONCILE_KEY>`와 JSON `{"orderId":"<주문 UUID>"}`를 보내 해당 주문을 대사한다. 이 호출은 거래를 조회하며 결제를 청구하거나 취소하지 않는다. 부분·전체 취소 모두 확인된 취소 원금의 80%를 충전 누계에서 차감한다. 과거 주문의 자동 일괄 대사는 별도로 구성해야 한다. [취소 응답과 누계](https://developers.kakaopay.com/docs/payment/online/cancellation)
- 주문 행은 결제 및 취소 대사를 위해 남긴다. 주문에 내부 회원 UUID를 저장하고 소셜 계정 번호나 카드번호는 저장하지 않는다. 운영 전 결제기록 보유 기간과 정리 절차를 설정한다.

## 로컬 검증

프로젝트 루트에서 `node --test tests/kakao-pay.test.cjs`를 실행한다. 실제 Apps Script 원본에 메모리 시트를 연결하고 카카오페이 HTTP 응답을 대체한다. 중복 승인, 취소·실패, 통신 유실, 잘못된 주문·금액·회원, 운영 키 미설정, 부분·전체 환불, 테스트 CID 격리를 확인한다. 외부 결제창 표시와 가맹점 설정은 운영 전 등록된 도메인에서 테스트 CID로 별도 확인한다.
