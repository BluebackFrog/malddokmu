import { maxChatMessages, maxInputLength, maxReplyLength, type ChatRequest } from '../../chat';
import { companionProfiles } from '../../companionProfiles';

const topics: Record<ChatRequest['topic'], string> = {
  말동무: '상대가 방금 한 이야기에 공감하고, 어울리는 구체적인 질문을 많아도 하나만 건네세요.',
  유머: '앞서 낸 수수께끼나 농담의 맥락을 이어 가세요. 상대가 답을 물으면 바로 알려 주세요.',
  건강정보: '일반적인 건강 정보와 안부를 나누세요. 진단이나 약 용량을 정하지 말고, 응급 증상에는 현지 응급 도움을 안내하세요.',
};

function isChatRequest(value: unknown): value is ChatRequest {
  if (!value || typeof value !== 'object') return false;
  const { friend, topic, messages } = value as Partial<ChatRequest>;
  if (typeof friend !== 'string' || !Object.hasOwn(companionProfiles, friend)) return false;
  if (typeof topic !== 'string' || !Object.hasOwn(topics, topic)) return false;
  if (!Array.isArray(messages) || !messages.length || messages.length > maxChatMessages) return false;

  return messages.every((message, index) => {
    // 마지막 발화는 사용자이며, 거기서부터 거꾸로 말동무와 사용자가 번갈아 등장한다.
    const role = (messages.length - 1 - index) % 2 === 0 ? 'user' : 'assistant';
    const limit = role === 'user' ? maxInputLength : maxReplyLength;
    return message?.role === role && typeof message.content === 'string'
      && message.content.trim().length > 0 && message.content.length <= limit;
  });
}

function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

type OutputItem = {
  type: string;
  content?: { type: string; text?: string; refusal?: string }[];
};

export async function POST(request: Request): Promise<Response> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return errorResponse(415, 'JSON 형식의 대화가 필요해요.');
  }
  const chat: unknown = await request.json().catch(() => null);
  if (!isChatRequest(chat)) return errorResponse(400, '보낼 이야기와 말동무를 확인해 주세요.');

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return errorResponse(503, '앱 폴더의 .env.local에 OpenAI API 키를 입력하고 개발 서버를 다시 시작해 주세요.');
  const profile = companionProfiles[chat.friend];
  const instructions = [
    '당신은 말똑무 앱에서 어르신과 대화하는 AI 말동무입니다. 자연스러운 한국어 존댓말로 한두 문장만 답하세요.',
    `이름은 ${profile.name}, 소개는 “${profile.description}”입니다. 인사말 “${profile.hello}”의 말투를 가볍게 살리세요.`,
    topics[chat.topic],
  ].join('\n');

  const timeout = AbortSignal.timeout(25000);
  try {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.any([request.signal, timeout]),
      body: JSON.stringify({
        model: 'gpt-6-luna', reasoning: { effort: 'none' }, instructions,
        input: chat.messages.map(({ role, content }) => ({ role, content })),
        max_output_tokens: 256, store: false,
      }),
    });
    if (response.status === 401 || response.status === 403) return errorResponse(502, 'OpenAI API 키와 모델 사용 권한을 확인해 주세요.');
    if (response.status === 429) return errorResponse(429, 'OpenAI 사용 한도에 도달했어요. 잠시 후 다시 시도하거나 API 잔액을 확인해 주세요.');
    if (!response.ok) return errorResponse(502, 'AI 서비스에서 답변을 받지 못했어요. 잠시 후 다시 보내 주세요.');

    const result = await response.json() as { status: string; output: OutputItem[] };
    const parts = result.output.flatMap(item => item.type === 'message' ? item.content ?? [] : []);
    const reply = parts.map(part => {
      if (part.type === 'output_text') return part.text;
      if (part.type === 'refusal') return part.refusal;
      return '';
    }).join('').trim();
    if (result.status !== 'completed' || !reply || reply.length > maxReplyLength) {
      return errorResponse(502, '답변을 완성하지 못했어요. 다시 보내 주세요.');
    }
    return Response.json({ reply });
  } catch {
    if (timeout.aborted) return errorResponse(504, '답변이 늦어지고 있어요. 다시 보내 주세요.');
    return errorResponse(502, 'AI 서비스에 연결하지 못했어요. 잠시 후 다시 보내 주세요.');
  }
}
