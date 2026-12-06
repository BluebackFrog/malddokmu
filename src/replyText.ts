// 캐릭터 대사는 한 문단으로 전달하고 줄 배치는 각 기기의 말풍선에 맡긴다.
export function replyParagraph(text: string): string {
  return text.replace(/[\s\u0085]+/gu, ' ').trim();
}
