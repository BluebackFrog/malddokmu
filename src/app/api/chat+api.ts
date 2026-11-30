import { maxChatMessages, maxHistoryReplyLength, maxInputLength, replyCharacterLimit, type ChatAnswer, type ChatRequest } from '../../chat';
import { conversationInstructions, healthRoutingInstructions, sourcedHealthInstructions } from '../../chatPrompts';
import { companionProfiles } from '../../companionProfiles';
import { healthAnswer, healthCategories, healthRouteFormat, healthSearchTool, messageParts, messageText, type ModelOutput } from '../../healthSearch';

function isChatRequest(value: unknown): value is ChatRequest {
  if (!value || typeof value !== 'object') return false;
  const { friend, topic, messages } = value as Partial<ChatRequest>;
  if (typeof friend !== 'string' || !Object.hasOwn(companionProfiles, friend)) return false;
  if (typeof topic !== 'string' || !['말동무', '유머', '건강정보'].includes(topic)) return false;
  if (!Array.isArray(messages) || !messages.length || messages.length > maxChatMessages) return false;

  return messages.every((message, index) => {
    // 마지막 발화는 사용자이며, 거기서부터 거꾸로 말동무와 사용자가 번갈아 등장한다.
    const role = (messages.length - 1 - index) % 2 === 0 ? 'user' : 'assistant';
    const limit = role === 'user' ? maxInputLength : maxHistoryReplyLength;
    return message?.role === role && typeof message.content === 'string'
      && message.content.trim().length > 0 && message.content.length <= limit;
  });
}

function errorResponse(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

class ServiceError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

type ModelRequest = {
  instructions: string;
  input: ChatRequest['messages'] | string;
  text?: { format: typeof healthRouteFormat };
  tools?: (typeof healthSearchTool)[];
  tool_choice?: 'required';
  max_tool_calls?: number;
};

async function generate(options: ModelRequest, apiKey: string, signal: AbortSignal): Promise<ModelOutput[]> {
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({
      model: 'gpt-6-luna', reasoning: { effort: 'none' }, max_output_tokens: options.tools ? 1024 : 256,
      store: false, ...options,
    }),
  });
  if (response.status === 401 || response.status === 403) throw new ServiceError(502, 'OpenAI API 키와 모델 사용 권한을 확인해 주세요.');
  if (response.status === 429) throw new ServiceError(429, 'OpenAI 사용 한도에 도달했어요. 잠시 후 다시 시도해 주세요.');
  if (!response.ok) throw new ServiceError(502, 'AI 서비스에서 답변을 받지 못했어요. 잠시 후 다시 보내 주세요.');
  const result = await response.json();
  if (result.status !== 'completed' || !Array.isArray(result.output)) {
    throw new ServiceError(502, '답변을 완성하지 못했어요. 다시 보내 주세요.');
  }
  return result.output;
}

async function respond(chat: ChatRequest, apiKey: string, signal: AbortSignal): Promise<ChatAnswer> {
  const instructions = conversationInstructions(chat);
  const input = chat.messages.map(({ role, content }) => ({ role, content }));
  if (chat.topic !== '건강정보') {
    const output = await generate({ instructions, input }, apiKey, signal);
    return { reply: messageText(messageParts(output)) };
  }

  // 사실 확인이 필요한 질문만 검색한다. 감사와 응급 안내는 검색을 기다리지 않는다.
  const decision = await generate({
    instructions: instructions + '\n' + healthRoutingInstructions, input, text: { format: healthRouteFormat },
  }, apiKey, signal);
  const route = JSON.parse(messageText(messageParts(decision)));
  if (!route || !healthCategories.includes(route.category) || typeof route.text !== 'string') {
    throw new ServiceError(502, '건강 질문을 확인하지 못했어요. 다시 말씀해 주세요.');
  }
  if (route.category === 'emergency') return { reply: '지금 현지 응급번호로 전화하세요. 한국에서는 119예요.' };
  if (route.category === 'personal') return { reply: '개인 진단이나 복용량은 여기서 정하기 어려워요. 담당 의사나 약사에게 확인해 주세요.' };
  if (route.category === 'direct') return { reply: route.text.trim() };
  if (!route.text.trim()) throw new ServiceError(502, '검색할 질문을 확인하지 못했어요.');
  const evidence = await generate({
    instructions: instructions + '\n' + sourcedHealthInstructions, input: route.text,
    tools: [healthSearchTool], tool_choice: 'required', max_tool_calls: 1,
  }, apiKey, signal);
  return healthAnswer(evidence);
}

export async function POST(request: Request): Promise<Response> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return errorResponse(415, 'JSON 형식의 대화가 필요해요.');
  }
  const chat: unknown = await request.json().catch(() => null);
  if (!isChatRequest(chat)) return errorResponse(400, '보낼 이야기와 말동무를 확인해 주세요.');
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) return errorResponse(503, '앱 폴더의 .env.local에 OpenAI API 키를 입력하고 개발 서버를 다시 시작해 주세요.');
  const timeout = AbortSignal.timeout(chat.topic === '건강정보' ? 60000 : 25000);
  try {
    const signal = AbortSignal.any([request.signal, timeout]);
    const answer = await respond(chat, apiKey, signal);
    if (Array.from(answer.reply).length > replyCharacterLimit) {
      // 문장을 중간에서 자르면 부정·조건이 사라질 수 있어 기존 답변만 한 번 압축한다.
      const shorter = await generate({
        instructions: '다음은 이미 작성한 한국어 답변입니다. 기존 말투로 핵심만 35자 안팎 한 문장에 담으세요. 부정·조건·안전 안내를 보존하고, 새로운 사실이나 권고를 추가하지 마세요. 본문만 출력하세요.',
        input: answer.reply,
      }, apiKey, signal);
      answer.reply = messageText(messageParts(shorter));
    }
    if (!answer.reply || Array.from(answer.reply).length > replyCharacterLimit) {
      return errorResponse(502, '짧은 답변을 완성하지 못했어요. 다시 보내 주세요.');
    }
    return Response.json(answer);
  } catch (error) {
    if (error instanceof ServiceError) return errorResponse(error.status, error.message);
    if (timeout.aborted) return errorResponse(504, '답변이 늦어지고 있어요. 다시 보내 주세요.');
    return errorResponse(502, 'AI 서비스에 연결하지 못했어요. 다시 보내 주세요.');
  }
}
