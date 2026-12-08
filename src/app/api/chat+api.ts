import type { PaidTurn } from '../../server/paidUsage';
import { completeTurn } from '../../server/trial';
import { ApiError, apiError, readJson } from '../../server/sheets';
import { chatTextLength, maxChatMessages, maxHistoryReplyLength, maxInputLength, replyCharacterLimit, type ChatAnswer, type ChatRequest } from '../../chat';
import { conversationInstructions, healthRoutingInstructions, sourcedHealthInstructions } from '../../chatPrompts';
import { companionProfiles } from '../../companionProfiles';
import { replyParagraph } from '../../replyText';
import { healthAnswer, healthCategories, healthRouteFormat, healthSearchTool, keepsReportedNumbers, messageParts, messageText, type ModelOutput } from '../../healthSearch';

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
      && message.content.trim().length > 0 && (role === 'user' ? chatTextLength(message.content) : message.content.length) <= limit;
  });
}

const chatUnavailable = '지금은 AI 대화를 이용할 수 없어요. 끝말잇기는 바로 할 수 있어요.';

type ModelRequest = {
  instructions: string;
  input: ChatRequest['messages'] | string;
  text?: { format: typeof healthRouteFormat };
  tools?: (typeof healthSearchTool)[];
  tool_choice?: 'required';
  max_tool_calls?: number;
};

async function generate(options: ModelRequest, apiKey: string, signal: AbortSignal, meter?: PaidTurn): Promise<ModelOutput[]> {
  const maxOutput = options.tools ? 1024 : 256;
  const body = JSON.stringify({
    model: 'gpt-6-luna', reasoning: { effort: 'none' }, max_output_tokens: maxOutput, store: false, ...options,
  });
  const hold = await meter?.reserveModel(body, maxOutput, Boolean(options.tools));
  const send = () => fetch('https://api.openai.com/v1/responses', {
    method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json',
      ...(hold && { 'X-Client-Request-Id': hold.operationId }) }, signal, body,
  });
  const response = hold ? await hold.fetch(signal, send) : await send();
  if (response.status === 401 || response.status === 403) throw new ApiError(502, chatUnavailable);
  if (response.status === 429) throw new ApiError(429, '지금은 대화 요청을 더 받을 수 없어요. 잠시 후 다시 보내 주세요.');
  if (!response.ok) throw new ApiError(502, 'AI 서비스에서 답변을 받지 못했어요. 잠시 후 다시 보내 주세요.');
  const result = await response.json();
  await hold?.record(result);
  if (result.status !== 'completed' || !Array.isArray(result.output)) {
    throw new ApiError(502, '답변을 완성하지 못했어요. 다시 보내 주세요.');
  }
  return result.output;
}

function clarifyIllnessExperience(messages: ChatRequest['messages']): string | undefined {
  const last = messages[messages.length - 1].content.trim().normalize('NFC');
  // 물음·다른 절·현재 증상이 섞인 말은 원래 대화 경로에서 전체를 해석한다.
  const statement = last.replace(/[.!~…]+$/u, '').trim();
  if (/[.!?？;:“”"\n]/u.test(statement) || /(?:나요|니|냐|까|가요|는가|나|습니까)[요유]?$/u.test(statement)) return;
  const experience = /(?:아는|안|알은)\s*적(?:이|은|도)?\s*(?:있|없)[가-힣]{0,5}$/u.exec(statement);
  if (!experience) return;
  const beforeExperience = statement.slice(0, experience.index);
  const illness = /(?:큰\s*)?(?:당뇨병|질병|지병|중병|병|질환|감기|독감|폐렴|천식|당뇨|고혈압|암)(?:을|를|은|는|도)?\s*(?:(?:뭐|그렇게|별로|잘|제대로|한\s*번도)\s*){0,3}$/u.exec(beforeExperience);
  if (!illness) return;

  // 개인의 회고와 짧은 시간 표현만 앞에 올 수 있다. ‘물병’, 인용문, 타인의 병력은 건드리지 않는다.
  const lead = statement.slice(0, illness.index).replace(/[\s,]/gu, '');
  if (!/^(?:큰병|나는|내가|제가|저는|저도|나도|난|전|평생|예전에|살면서|[가-힣]{1,4}껏|지금까지|한번도|이런|그런|그|이)*$/u.test(lead)) return;

  const previousUser = messages[messages.length - 3]?.content ?? '';
  const explained = /(?:앓|겪|걸렸|지식|병에\s*대해|병명|알고\s*있)[^.!?？]*?(?:뜻|의미|말한|말이에|말이야|얘기한)/u;
  if (explained.test(previousUser) && !/[?？]\s*$/u.test(previousUser)) return;

  const quote = statement.slice(illness.index).replace(/\s+/gu, ' ');
  return `“${quote}”라고 하셨는데, 어떤 뜻인지 들려주시겠어요?`;
}

async function respond(chat: ChatRequest, apiKey: string, signal: AbortSignal, meter?: PaidTurn): Promise<ChatAnswer> {
  const instructions = conversationInstructions(chat);
  const input = chat.messages.map(({ role, content }) => ({ role, content }));
  if (chat.topic !== '건강정보') {
    const output = await generate({ instructions, input }, apiKey, signal, meter);
    return { reply: messageText(messageParts(output)) };
  }

  // 사실 확인이 필요한 질문만 검색한다. 감사와 응급 안내는 검색을 기다리지 않는다.
  const decision = await generate({
    instructions: instructions + '\n' + healthRoutingInstructions, input, text: { format: healthRouteFormat },
  }, apiKey, signal, meter);
  const classificationError = '건강 질문을 확인하지 못했어요. 다시 말씀해 주세요.';
  let route;
  try {
    route = JSON.parse(messageText(messageParts(decision)));
  } catch {
    throw new ApiError(502, classificationError);
  }
  if (!route || !healthCategories.includes(route.category) || typeof route.text !== 'string') {
    throw new ApiError(502, classificationError);
  }
  if (route.category === 'emergency') return { reply: '지금 현지 응급번호로 전화하세요. 한국에서는 119예요.' };
  if (route.category === 'personal') return { reply: '개인 진단이나 복용량은 여기서 정하기 어려워요. ' + companionProfiles[chat.friend].consult };
  if (route.category === 'direct') return { reply: route.text.trim() };
  if (!route.text.trim()) throw new ApiError(502, '검색할 질문을 확인하지 못했어요.');
  const evidence = await generate({
    instructions: instructions + '\n' + sourcedHealthInstructions, input: route.text,
    tools: [healthSearchTool], tool_choice: 'required', max_tool_calls: 1,
  }, apiKey, signal, meter);
  return healthAnswer(evidence);
}

// 말풍선과 읽어주기는 평문을 사용한다. 강조 표시 기호는 길이 계산 전에 뺀다.
function spokenReply(text: string): string {
  return replyParagraph(text.replace(/(\*\*|__)([\s\S]+?)\1/g, '$2'));
}

async function generateAnswer(chat: ChatRequest, apiKey: string, clarification: string | undefined, requestSignal: AbortSignal, meter?: PaidTurn) {
  const timeout = AbortSignal.timeout(chat.topic === '건강정보' ? 60000 : 25000);
  try {
    const signal = AbortSignal.any([requestSignal, timeout]);
    const answer: ChatAnswer = clarification ? { reply: clarification } : await respond(chat, apiKey, signal, meter);
    answer.reply = spokenReply(answer.reply);
    if (chatTextLength(answer.reply) > replyCharacterLimit) {
      // 문장을 중간에서 자르면 부정·조건이 사라질 수 있어 기존 답변만 한 번 압축한다.
      const original = answer.reply;
      const hasSources = Boolean(answer.sources?.length);
      let shorteningInstructions = '다음은 이미 작성한 한국어 답변입니다. 기존 말투로 핵심만 35자 안팎 한 문장에 담으세요. 부정·조건·안전 안내를 보존하고, 새로운 사실이나 권고를 추가하지 마세요. 줄바꿈 없이 본문만 출력하세요.';
      shorteningInstructions += ' ' + companionProfiles[chat.friend].voice;
      if (hasSources) {
        shorteningInstructions += ' 원래 답변의 연구 대상·인원·강도·기간과 수치를 보존하세요. 조건이 다른 사람에게 일반화하지 마세요.';
      }
      const shorter = await generate({ instructions: shorteningInstructions, input: original }, apiKey, signal, meter);
      answer.reply = spokenReply(messageText(messageParts(shorter)));
      if (hasSources && !keepsReportedNumbers(original, answer.reply)) {
        answer.reply = '수치를 정확히 전하려면 설명이 더 필요해요. 아래 출처를 확인해 주세요.';
      }
    }
    if (!answer.reply || chatTextLength(answer.reply) > replyCharacterLimit) {
      throw new ApiError(502, '짧은 답변을 완성하지 못했어요. 다시 보내 주세요.');
    }
    return answer;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (timeout.aborted) throw new ApiError(504, '답변이 늦어지고 있어요. 다시 보내 주세요.');
    throw new ApiError(502, 'AI 서비스에 연결하지 못했어요. 다시 보내 주세요.');
  }
}

export async function POST(request: Request) {
  try {
    const result = await completeTurn(request, async () => {
      const chat: unknown = await readJson(request);
      if (!isChatRequest(chat)) throw new ApiError(400, '보낼 이야기와 말동무를 확인해 주세요.');
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) throw new ApiError(503, chatUnavailable);
      const clarification = chat.topic === '말동무' ? clarifyIllnessExperience(chat.messages) : undefined;
      return {
        friend: chat.friend, usesModel: !clarification || chatTextLength(clarification) > replyCharacterLimit,
        answer: meter => generateAnswer(chat, apiKey, clarification, request.signal, meter),
      };
    });
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return apiError(error); }
}
