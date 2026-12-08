# 웹앱

저장소 루트에서 `npm run web`으로 실행하고 터미널에 표시된 주소의 `/talk`를 엽니다. `npm run build:site`는 랜딩페이지·웹앱·API를 함께 빌드합니다.

- [웹 레이아웃](RootLayout.tsx)과 [스타일](talk.css)
- [손님 대화방 입장](GuestScreen.tsx), [브라우저 손님 세션](guestDevice.ts), [첫 답변 집계](firstWebReply.ts)
- [브라우저 음성 재생](replyStream.ts)
- 모바일 앱과 함께 쓰는 [대화 화면](../src/ConversationScreen.tsx), [받아쓰기](../src/dictation.ts), [대화·음성 API](../src/app/api/)
