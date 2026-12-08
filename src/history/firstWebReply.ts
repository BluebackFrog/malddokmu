// 첫 답변 집계에는 실험 쿠키의 방문자와 시각만 사용한다.
function currentVisitor(): string | undefined {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return;
  const cookies = document.cookie.split(/;\s*/);
  const mode = cookies.find(item => /^final_app_v1=(test|live)$/.test(item))?.split('=')[1];
  const visitor = cookies.find(item => /^user=[a-zA-Z0-9_-]{1,100}$/.test(item))?.slice(5);
  if (mode && visitor) return `${mode}.${visitor}`;
}

const prefix = 'malddokmu.firstReply.v1.';
const inFlight = new Map<string, Promise<void>>();

export function queueFirstWebReply(): void {
  const visitor = currentVisitor();
  if (!visitor || document.cookie.split(/;\s*/).includes(`final_reply_v1=${visitor}`)) return;
  try {
    if (!localStorage.getItem(prefix + visitor)) localStorage.setItem(prefix + visitor, new Date().toISOString());
  } catch { console.warn('기말 실험 첫 답변 시각을 이 기기에 보관하지 못했어요.'); }
}

export async function syncFirstWebReply(): Promise<void> {
  const visitor = currentVisitor();
  if (!visitor) return;
  const key = prefix + visitor;
  const at = localStorage.getItem(key);
  if (!at || at === 'saved') return;
  const pending = inFlight.get(visitor);
  if (pending) return pending;

  const send = async (): Promise<void> => {
    const response = await fetch('/measure/final/reply', {
      method: 'POST', keepalive: true, signal: AbortSignal.timeout(20000),
      headers: { 'X-Final-Visitor': visitor, 'X-Final-Reply-At': at },
    });
    if (response.status !== 204) throw new Error('기말 실험 첫 답변 저장 대기 중');
    localStorage.setItem(key, 'saved');
    if (currentVisitor() === visitor) {
      document.cookie = `final_reply_v1=${visitor}; Path=/; SameSite=Lax; Max-Age=15552000; Secure`;
    }
  };
  const sending = send().finally(() => { inFlight.delete(visitor); });
  inFlight.set(visitor, sending);
  return sending;
}
