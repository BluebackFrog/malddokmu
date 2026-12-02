import type { ChatSource } from './chat';

const healthDomains = ['kdca.go.kr', 'mfds.go.kr', 'mohw.go.kr', 'nhis.or.kr', 'ncc.re.kr', 'nih.gov', 'nhs.uk', 'who.int'];

export const healthSearchTool = {
  type: 'web_search',
  filters: { allowed_domains: healthDomains },
  search_context_size: 'low',
};

export const healthCategories = ['direct', 'search', 'personal', 'emergency'] as const;
export type HealthCategory = typeof healthCategories[number];

export const healthRouteFormat = {
  type: 'json_schema', name: 'health_route', strict: true,
  schema: {
    type: 'object', additionalProperties: false, required: ['category', 'text'],
    properties: { category: { type: 'string', enum: healthCategories }, text: { type: 'string' } },
  },
};

type Annotation = { type: string; url?: string; title?: string };
type Part = { type: string; text?: string; refusal?: string; annotations?: Annotation[] };
export type ModelOutput = { type: string; status?: string; content?: Part[] };

export function messageParts(output: ModelOutput[]): Part[] {
  return output.filter(item => item.type === 'message').flatMap(item => item.content ?? []);
}

export function messageText(parts: Part[]): string {
  return parts.map(part => part.text ?? part.refusal ?? '').join('').trim();
}

function publicSource(annotation: Annotation): ChatSource | undefined {
  if (annotation.type !== 'url_citation' || !annotation.url || !URL.canParse(annotation.url)) return;
  const url = new URL(annotation.url);
  if (url.protocol !== 'https:' || url.username || url.password) return;
  if (!healthDomains.some(domain => url.hostname === domain || url.hostname.endsWith('.' + domain))) return;
  return { title: annotation.title?.trim() || url.hostname, url: url.href };
}

// 근거를 압축하는 과정에서 연구 인원·시간 등의 수치가 사라지거나 새로 생기는지 확인한다.
export function keepsReportedNumbers(original: string, shorter: string): boolean {
  function numbers(text: string): Set<string> {
    // 10명·15분을 15명·10분으로 바꾼 경우도 잡도록 흔한 단위를 수치와 함께 비교한다.
    const quantities = text.match(/[+−-]?\d+(?:[.,]\d+)*(?:\s*(?:mmHg|mmol|mL|mg|kg|g|L|%|명|분|초|시간|개월|주|일|년|세|회|배))?/g) ?? [];
    return new Set(quantities.map(quantity => quantity.replace(/\s+/g, '')));
  }
  const before = numbers(original);
  const after = numbers(shorter);
  return before.size === after.size && [...before].every(number => after.has(number));
}

export function healthAnswer(output: ModelOutput[]) {
  const unknown = { reply: '공식 자료에서 답을 확인하지 못했어요.', sources: [] };
  if (!output.some(item => item.type === 'web_search_call' && item.status === 'completed')) return unknown;
  const parts = messageParts(output);
  const sources = new Map<string, ChatSource>();
  for (const part of parts) {
    for (const annotation of part.annotations ?? []) {
      if (annotation.type !== 'url_citation') continue;
      const source = publicSource(annotation);
      if (!source) return unknown;
      sources.set(source.url, source);
    }
  }
  if (!sources.size) return unknown;
  // 인용은 말풍선 안의 링크로 따로 표시하고, 읽어주기와 대화 기록에는 본문만 보낸다.
  // 연결된 단어가 본문의 일부일 수 있어 기관명·인용 번호만 제거한다.
  let unverifiedLink = false;
  const reply = messageText(parts)
    .replace(/\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (_link, label: string, address: string) => {
      const cited = URL.canParse(address) && sources.get(new URL(address).href);
      if (!cited) {
        unverifiedLink = true;
        return '';
      }
      const name = label.trim();
      const hostname = new URL(cited.url).hostname;
      if (name === cited.title || name === hostname || hostname.endsWith('.' + name) || /^\d+$/.test(name)) return '';
      return name;
    })
    .replace(/cite[^]*|【\d+(?::\d+)?(?:†[^】]*)?】/gu, '')
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s+([.!?])/g, '$1').trim();
  if (unverifiedLink || !reply || reply === unknown.reply || /https?:\/\//i.test(reply)) return unknown;
  return { reply, sources: [...sources.values()] };
}
