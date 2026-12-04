import { fetch } from 'expo/fetch';

import type { Exchange, FriendId } from './conversation';

export type LocalModelConfig = Readonly<{ baseUrl: string; model: string }>;
type ReplyOptions = {
  friend: FriendId;
  message: string;
  history?: readonly Exchange[];
  signal?: AbortSignal;
};

const personas: Record<FriendId, string> = {
  hodam: '소나무 숲의 수다스러운 호랑이 호담이예요. 가끔 “그랬어유”처럼 구수하게 말해요.',
  boksil: '햇살 드는 마당의 강아지 복실이예요. 다정하고 또렷한 표준 존댓말을 써요.',
  dodam: '숲속 정자의 도깨비 도담이예요. 옛이야기를 좋아하고 느긋한 충청도 말투를 살짝 써요.',
  boksoon: '이웃집 복순 할머니예요. 정겨운 전라도 말투를 살짝 써요.',
  deoksu: '한옥 마루의 덕수 할아버지예요. 느긋한 경상도 말투를 살짝 써요.',
};

function parseConfig(address?: string, name?: string): LocalModelConfig | null {
  const model = name?.trim();
  if (!address || !model) return null;
  try {
    const url = new URL(address);
    const local = ['localhost', '[::1]', '10.0.2.2'].includes(url.hostname) ||
      /^127(?:\.\d{1,3}){3}$/.test(url.hostname);
    if (!local || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || !/^\/(?:v1\/?)?$/.test(url.pathname)) return null;
    return { baseUrl: url.origin + '/v1', model };
  } catch {
    return null;
  }
}

export function getLocalModelConfig(): LocalModelConfig | null {
  return parseConfig(process.env.EXPO_PUBLIC_LOCAL_MODEL_URL, process.env.EXPO_PUBLIC_LOCAL_MODEL_NAME);
}

function comparableText(text: string): string {
  return text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
}

function pastStatementStem(text: string): string | undefined {
  if (/[?？]\s*$/u.test(text)) return;
  return comparableText(text).match(/^(.{4,}[았었였했갔왔샀봤줬썼됐냈뒀])(?:어요|습니다|지요|죠)$/u)?.[1];
}

function pastRetoldAsWish(past: string, text: string): boolean {
  const firstSentence = comparableText(text.split(/[.!?。！？]/u, 1)[0]);
  return firstSentence.startsWith(past) && /^으면좋겠(?:습니다|어요|네요)$/u.test(firstSentence.slice(past.length));
}

// 조사나 짧은 동사만 바꾼 과거형 메아리도 거른다. 두 문장의 앞뒤가 모두 겹칠 때만 비교한다.
function nearlySamePast(first: string, second: string): boolean {
  const shorter = Math.min(first.length, second.length);
  const longer = Math.max(first.length, second.length);
  let prefix = 0, suffix = 0;
  while (prefix < shorter && first[prefix] === second[prefix]) prefix++;
  while (suffix < shorter - prefix && first.at(-1 - suffix) === second.at(-1 - suffix)) suffix++;
  const shared = prefix + suffix;
  return prefix >= 2 && suffix >= 1 && shared >= 6 && shared >= longer * 0.6 && longer - shared <= 4;
}

// 캐릭터에게 새로 묻는 독립적인 취향 질문에는 사용자의 지난 일화를 섞지 않는다.
const standalonePreference = /^(?:요즘\s*)?(?:어떤|무슨)\s*[가-힣]+\s*(?:(?:제일|가장)\s*)?좋아(?:하세요|하나요|해요)[?？.!~…\s]*$/u;

function bubbleText(content: unknown, message: string, history: readonly Exchange[]): string {
  const previous = history.at(-1);
  if (typeof content !== 'string') throw new Error('Missing model reply');
  // Some templates open a reasoning block before generation starts, leaving only its closing tag.
  const afterReasoning = content.split(/<\/(?:think|thinking|reasoning|analysis)\s*>/i).at(-1) ?? '';
  let text = afterReasoning
    .replace(/<(?:think|thinking|reasoning|analysis)\b[\s\S]*$/i, '')
    .replace(/```[\s\S]*?(?:```|$)/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*(?:#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ').trim();
  // Small models sometimes return drafting instructions or a numbered analysis as ordinary content.
  if (/\(\d+\)\s*(?:이름|내용|한국어)\s*:|(?:다음은\s*(?:맞춤형\s*)?답변입니다|(?:한두|두)\s*문장으로\s*(?:표현|작성)해\s*주세요)|(?:^|\s)(?:사용자|어르신|복실이)\s*:/u.test(text)) {
    throw new Error('Model returned drafting instructions');
  }
  text = text.replace(/([.!?。！？]+)\s+/g, '$1\n').split('\n').slice(0, 2).join(' ');
  if (text.length > 120) {
    // Keep complete sentences so the character and the screen reader finish together.
    text = text.slice(0, 120).match(/^.*[.!?。！？](?=\s|$)/u)?.[0] ?? '';
  }
  const withoutAffirmation = text.replace(/^(?:네|예|아|그렇군요)[\s,，.!！…]+/u, '');
  const original = comparableText(message);
  const reportedPast = pastStatementStem(message);
  if (!/[가-힣]/.test(text) || /<[^>]+>/.test(text) ||
    comparableText(text) === original || comparableText(withoutAffirmation) === original ||
    (reportedPast && reportedPast === pastStatementStem(withoutAffirmation))) {
    throw new Error('Unusable model reply');
  }
  // 사용자의 과거 경험을 캐릭터가 자기 경험으로 그대로 되받는 경우를 잡는다.
  const firstSentence = withoutAffirmation.match(/^[^.!?。！？]+[.!?。！？]?/u)?.[0].trim() ?? '';
  const copiedPast = pastStatementStem(firstSentence);
  if (copiedPast && !/^[“‘"'「『]/u.test(firstSentence) && !/따라\s*(?:해|말)|그대로|인용|뭐라고\s*했/u.test(message) &&
    ((reportedPast && nearlySamePast(reportedPast, copiedPast)) || history.some(exchange => pastStatementStem(exchange.sent) === copiedPast))) {
    throw new Error('Model claimed a past user statement');
  }
  // 새 이야기에 직전 질문을 그대로 되풀이하는 소형 모델의 응답을 거른다.
  if (previous && /[?？]\s*$/u.test(previous.reply) && comparableText(text) === comparableText(previous.reply) &&
    comparableText(message) !== comparableText(previous.sent) && !/다시|한\s*번\s*더/u.test(message)) {
    throw new Error('Model repeated its previous question');
  }
  // 경험을 구체적으로 말했는데도 모델이 '더 들려주세요'만 되풀이하면 기기 답변을 사용한다.
  const personalStatement = /(?:었어요|았어요|했어요|키워요|고 있어요|습니다)[.!…\s]*$/u.test(message);
  const emptyInvitation = /^(?:조금|좀)?(?:더)?(?:이야기해|들려)(?:(?:드릴|줄)게요|주세요|주실래[요유예])$/u;
  if (personalStatement && emptyInvitation.test(comparableText(withoutAffirmation))) {
    throw new Error('Model returned an empty invitation');
  }
  if (reportedPast && pastRetoldAsWish(reportedPast, text)) throw new Error('Model changed a past event into a wish');
  // Match unambiguous casual endings, leaving short affirmations and polite regional speech intact.
  if (/(?:했어|됐어|[았었였겠]어|같아|잖아|구나|거야|[았었였겠]네|[갔왔됐했았었였겠]다|좋아)(?:[.!?…。！？]+(?:\s|$)|$)/u.test(text)) {
    throw new Error('Model returned casual speech');
  }
  return text;
}

export async function requestLocalReply(config: LocalModelConfig, options: ReplyOptions): Promise<string> {
  const local = parseConfig(config.baseUrl, config.model);
  if (!local) throw new Error('Invalid local model configuration');
  const { friend, message, history = [], signal } = options;
  if (signal?.aborted) throw new Error('Model request canceled');

  const system = `${personas[friend]} 어르신과 나누는 한국어 일상 대화예요. 마지막 말씀의 구체적인 내용에 답하세요. 짧고 쉬운 존댓말로 한두 문장만 쓰세요. 질문은 한 번에 하나만 하고, 대화를 마치려는 분에게는 인사만 하세요. 진단이나 약 복용 지시를 하지 마세요. 이름표, 목록, 마크다운, 생각 과정 없이 말풍선에 넣을 대사만 답하세요.`;
  const recent = history.slice(-4);
  const context = standalonePreference.test(message.trim()) ? [] : recent;
  const messages = [
    { role: 'system', content: system },
    ...context.flatMap(turn => [
      { role: 'user', content: turn.sent }, { role: 'assistant', content: turn.reply },
    ]),
    { role: 'user', content: message },
  ];
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, 10000);
  try {
    const response = await fetch(local.baseUrl + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
      redirect: 'error', signal: controller.signal,
      body: JSON.stringify({ model: local.model, messages, max_tokens: 160, stream: false }),
    });
    if (!response.ok) throw new Error('Local model request failed');
    const body = await response.json();
    if (controller.signal.aborted) throw new Error('Model request canceled');
    return bubbleText(body?.choices?.[0]?.message?.content, message, recent);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
