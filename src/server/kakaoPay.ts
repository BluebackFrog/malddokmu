import { isFreeBeta } from '../serviceMode';
import { assertBrowserOrigin, hash, publicOrigin, randomToken, sessionHash } from './auth';
import { assertPaidServiceConfigured } from './paidUsage';
import { ApiError, readJson, sheets } from './sheets';

const price = 2900;
const testCid = 'TC0ONETIME';
const providerUrl = 'https://open-api.kakaopay.com/online/v1/payment/';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
type Order = {
  id: string; memberId: string; cid: string; createdAt: number; tid: string; pc: string; mobile: string;
  state: 'pending' | 'paid' | 'failed'; refunded: number; channel: 'web' | 'sideload';
};
type OwnerStatus = { order: Order | null; availableBudgetMilliKrw: number };
type Lookup = { operator: true } | { callbackHash: string };
type ProviderPayment = {
  tid?: string; cid?: string; partner_order_id?: string; partner_user_id?: string;
  status?: string; amount?: { total?: number }; canceled_amount?: { total?: number };
};

function requireCheckoutAvailable() {
  if (isFreeBeta()) throw new ApiError(403, '베타 기간에는 결제를 제공하지 않아요.');
}

function config() {
  const cid = process.env.KAKAOPAY_CID?.trim();
  const secret = process.env.KAKAOPAY_SECRET_KEY?.trim();
  const mode = process.env.KAKAOPAY_MODE;
  const validMode = mode === 'test' ? cid === testCid : mode === 'live' && cid !== testCid;
  if (!validMode || !cid || !/^[A-Za-z0-9]{10}$/.test(cid) || !secret) {
    throw new ApiError(503, '카카오페이 연결을 준비하고 있어요.');
  }
  return { cid, secret };
}

function orderId(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value)) throw new ApiError(400, '주문 번호를 확인해 주세요.');
  return value;
}

async function provider<T>(action: 'ready' | 'approve' | 'order', cid: string, data: Record<string, unknown>): Promise<T> {
  const settings = config();
  if (cid !== settings.cid) throw new ApiError(409, '주문의 가맹점 설정을 확인해 주세요.');
  const response = await fetch(providerUrl + action, {
    method: 'POST', headers: { Authorization: 'SECRET_KEY ' + settings.secret, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...data, cid }), redirect: 'error', signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new ApiError(502, '카카오페이 거래를 확인하지 못했어요. 잠시 후 결제 상태를 확인해 주세요.');
  return await response.json() as T;
}

function checkoutUrl(value: unknown): string {
  if (typeof value === 'string' && value.length <= 2048) {
    const url = new URL(value);
    const validHost = /(^|\.)(kakaopay\.com|kakao\.com)$/.test(url.hostname);
    if (validHost && url.protocol === 'https:' && !url.username && !url.password && !url.port) return url.href;
  }
  throw new ApiError(502, '카카오페이 결제창 주소를 확인하지 못했어요.');
}

export async function readyPayment(request: Request) {
  requireCheckoutAvailable();
  const settings = config();
  assertBrowserOrigin(request);
  const session = await sessionHash(request);
  const body = await readJson(request);
  const id = orderId(body.orderId);
  if (settings.cid !== testCid) assertPaidServiceConfigured();
  const web = request.headers.get('authorization')?.startsWith('Bearer web-');
  if (!web && process.env.KAKAOPAY_ANDROID_SIDELOAD_ENABLED !== 'true') throw new ApiError(403, '이 앱에서는 카카오페이를 이용할 수 없어요.');
  const callback = new URL('/api/billing/callback', publicOrigin());
  const token = randomToken();
  const callbackHash = await hash(token);
  const { order, prepare } = await sheets<{ order: Order; prepare: boolean }>('billing.begin', {
    sessionHash: session, orderId: id, cid: settings.cid, channel: web ? 'web' : 'sideload', callbackHash,
  });
  if (order.state !== 'pending') throw new ApiError(409, '이미 처리한 주문이에요. 결제 상태를 확인해 주세요.');
  if (!prepare) return { pc: checkoutUrl(order.pc), mobile: checkoutUrl(order.mobile) };
  callback.searchParams.set('id', id);
  callback.searchParams.set('key', token);
  function returnUrl(result: string) {
    callback.searchParams.set('result', result);
    if (callback.href.length > 255) throw new ApiError(503, '결제 복귀 주소 설정을 확인해 주세요.');
    return callback.href;
  }
  const ready = await provider<{ tid: string; next_redirect_pc_url: string; next_redirect_mobile_url: string }>('ready', order.cid, {
    partner_order_id: id, partner_user_id: order.memberId, item_name: '말똑무 대화 이용권', quantity: 1,
    total_amount: price, tax_free_amount: 0, approval_url: returnUrl('approve'), cancel_url: returnUrl('cancel'), fail_url: returnUrl('fail'),
  });
  const pc = checkoutUrl(ready.next_redirect_pc_url);
  const mobile = checkoutUrl(ready.next_redirect_mobile_url);
  if (typeof ready.tid !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(ready.tid)) throw new ApiError(502, '거래 번호를 확인하지 못했어요.');
  await sheets('billing.bind', { sessionHash: session, orderId: id, callbackHash, tid: ready.tid, pc, mobile });
  return { pc, mobile };
}

// 승인 응답 유실·중복 복귀 시에도 카카오페이 주문 조회가 확인한 금액만 한 주문에 반영한다.
async function reconcile(order: Order, access: Lookup): Promise<Order> {
  if (!order.tid) return order;
  const details = await provider<ProviderPayment>('order', order.cid, { tid: order.tid });
  if (details.tid !== order.tid || details.cid !== order.cid || details.partner_order_id !== order.id || details.partner_user_id !== order.memberId) {
    throw new ApiError(502, '카카오페이 주문 정보가 일치하지 않아요.');
  }
  let state: 'paid' | 'failed';
  let refunded = 0;
  switch (details.status) {
    case 'SUCCESS_PAYMENT':
    case 'PART_CANCEL_PAYMENT':
    case 'CANCEL_PAYMENT': {
      // 정상 승인 상태에는 취소 내역 자체가 없을 수 있다. 부분/전체 취소에는 누계가 필요하다.
      const canceled = details.canceled_amount?.total ?? (details.status === 'SUCCESS_PAYMENT' ? 0 : undefined);
      if (details.amount?.total !== price || typeof canceled !== 'number' || !Number.isInteger(canceled) || canceled < 0 || canceled > price
          || (details.status === 'SUCCESS_PAYMENT' && canceled !== 0)
          || (details.status === 'PART_CANCEL_PAYMENT' && (canceled === 0 || canceled === price))
          || (details.status === 'CANCEL_PAYMENT' && canceled !== price)) throw new ApiError(502, '카카오페이 결제 금액을 확인하지 못했어요.');
      state = 'paid'; refunded = canceled;
      break;
    }
    case 'QUIT_PAYMENT':
    case 'FAIL_PAYMENT':
    case 'FAIL_AUTH_PASSWORD':
      state = 'failed';
      break;
    default:
      return order;
  }
  const result = await sheets<{ order: Order }>('billing.record', { ...access, orderId: order.id, tid: order.tid, state, refunded });
  return result.order;
}

export async function callbackPayment(params: URLSearchParams) {
  requireCheckoutAvailable();
  const id = orderId(params.get('id'));
  const key = params.get('key');
  const result = params.get('result');
  if (!key || !/^[0-9a-f]{64}$/.test(key) || !['approve', 'cancel', 'fail'].includes(result ?? '')) throw new ApiError(400, '결제 복귀 정보를 확인해 주세요.');
  const access = { callbackHash: await hash(key) };
  const { order } = await sheets<{ order: Order }>('billing.inspect', { orderId: id, ...access });
  const pgToken = params.get('pg_token');
  if (result === 'approve' && order.state === 'pending') {
    if (!pgToken || pgToken.length > 256) throw new ApiError(400, '결제 승인 정보를 확인하지 못했어요.');
    const claim = await sheets<{ approve: boolean }>('billing.claimApproval', { orderId: id, ...access });
    if (claim.approve) {
      try {
        await provider('approve', order.cid, { tid: order.tid, partner_order_id: id, partner_user_id: order.memberId, pg_token: pgToken });
      } catch (error) {
        const checked = await reconcile(order, access);
        if (checked.state === 'pending') throw error;
        return { order: checked, result };
      }
    }
  }
  let checked = await reconcile(order, access);
  if (checked.state === 'pending' && result !== 'approve') {
    checked = (await sheets<{ order: Order }>('billing.abandon', { orderId: id, ...access })).order;
  }
  return { order: checked, result };
}

export async function memberPaymentStatus(request: Request) {
  requireCheckoutAvailable();
  assertBrowserOrigin(request);
  const session = await sessionHash(request);
  const body = await readJson(request);
  const args = { sessionHash: session, orderId: body.orderId == null ? undefined : orderId(body.orderId) };
  let status = await sheets<OwnerStatus>('billing.status', args);
  if (status.order?.tid && status.order.cid === process.env.KAKAOPAY_CID?.trim()) {
    const checked = await reconcile(status.order, { operator: true });
    if (checked.state !== status.order.state || checked.refunded !== status.order.refunded) status = await sheets<OwnerStatus>('billing.status', args);
  }
  const order = status.order;
  return { orderId: order?.id ?? null, state: order?.state ?? null, channel: order?.channel ?? null, createdAt: order?.createdAt ?? null,
    refunded: order?.refunded ?? 0, testPayment: order?.cid === testCid, availableBudgetMilliKrw: status.availableBudgetMilliKrw };
}

export async function reconcileMerchantOrder(request: Request) {
  requireCheckoutAvailable();
  const key = process.env.KAKAOPAY_RECONCILE_KEY?.trim();
  if (!key || key.length < 32 || request.headers.get('authorization') !== 'Bearer ' + key) throw new ApiError(403, '운영자 인증이 필요해요.');
  const id = orderId((await readJson(request)).orderId);
  const access = { operator: true } as const;
  const { order } = await sheets<{ order: Order }>('billing.inspect', { orderId: id, ...access });
  const checked = await reconcile(order, access);
  return { orderId: id, state: checked.state, refunded: checked.refunded };
}
