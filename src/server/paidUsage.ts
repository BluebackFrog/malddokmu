import { ApiError, sheets } from './sheets';

type Member = { sessionHash: string };
type ModelUsage = {
  input_tokens?: number;
  input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  output_tokens?: number;
};
type ModelReport = { usage?: ModelUsage; output?: { type: string }[]; id?: string };

function rate(name: string, defaultValue?: number): number {
  const setting = process.env[name]?.trim();
  const value = setting ? Number(setting) : defaultValue;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0
      || !Number.isSafeInteger(Math.trunc(value)) || Number(value.toFixed(9)) !== value) {
    throw new ApiError(503, '유료 이용 단가를 확인하고 있어요. 잠시 후 다시 이용해 주세요.');
  }
  return value;
}

function modelPrices(search: boolean) {
  return {
    fx: rate('BILLING_KRW_PER_USD'),
    input: rate('BILLING_LUNA_INPUT_USD_PER_M', 0.1),
    cached: rate('BILLING_LUNA_CACHED_USD_PER_M', 0.01),
    written: rate('BILLING_LUNA_WRITE_USD_PER_M', 0.125),
    output: rate('BILLING_LUNA_OUTPUT_USD_PER_M', 0.5),
    search: search ? rate('BILLING_SEARCH_USD_PER_CALL', 0.01) : 0,
  };
}

export function assertPaidServiceConfigured(): void {
  if (!process.env.OPENAI_API_KEY?.trim() || !process.env.TYPECAST_API_KEY?.trim()) {
    throw new ApiError(503, '유료 대화와 음성 연결을 준비하고 있어요.');
  }
  modelPrices(true);
  rate('BILLING_TYPECAST_USD_PER_1K_CHARS');
}

type Charge = [quantity: number, usdRate: number, per: 1 | 1000 | 1_000_000];

function milliKrw(fx: number, charges: Charge[]): number {
  // 십진 단가와 환율을 10억분의 1 단위 정수로 계산해 0.6000000000000001원 같은 올림 오류를 막는다.
  const scale = 1_000_000_000n;
  const scaled = (rate: number) => BigInt(rate.toFixed(9).replace('.', ''));
  let subtotal = 0n;
  for (const [quantity, usdRate, per] of charges) {
    subtotal += BigInt(quantity) * scaled(usdRate) * BigInt(1_000_000 / per);
  }
  const numerator = subtotal * scaled(fx);
  const denominator = 1000n * scale * scale;
  const amount = Number((numerator + denominator - 1n) / denominator);
  if (!Number.isSafeInteger(amount) || amount < 0) throw new ApiError(503, '유료 이용 단가를 확인하고 있어요.');
  return amount;
}

function units(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new ApiError(502, 'API 사용량을 확인하고 있어요.');
  }
  return value;
}

// 통신 장애 때만 같은 식별자로 한 번 재전송한다. 잔액 부족·중복 요청은 즉시 전달한다.
export async function walletWrite(action: string, receipt: Record<string, unknown>): Promise<void> {
  try {
    await sheets(action, receipt);
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) throw error;
    await sheets(action, receipt);
  }
}

async function reserve(member: Member, turnId: string, stage: string, amount: number, rates: object, quota?: object) {
  const operationId = crypto.randomUUID();
  await walletWrite('wallet.reserve', { ...member, turnId, stage, operationId, amount, rates, ...quota });
  async function settle(actual: number, details: object) {
    const receipt = { operationId, actual, details };
    try {
      await walletWrite('wallet.settle', receipt);
    } catch (error) {
      // 운영 대조에 필요한 것은 호출 ID·실측량뿐이다. 세션·대화 원문은 기록하지 않는다.
      console.error('유료 API 정산 재확인', JSON.stringify(receipt));
      throw error;
    }
  }
  return {
    operationId, settle,
    async fetch(signal: AbortSignal, send: () => Promise<Response>) {
      if (signal.aborted) {
        await settle(0, { outcome: 'before_dispatch' });
        signal.throwIfAborted();
      }
      // 전송 후 연결이 끊기면 청구 여부가 불명확하다. 확인될 때까지 예약액을 유지한다.
      const response = await send();
      if ([400, 401, 403, 404, 422, 429].includes(response.status)) {
        await settle(0, { rejected: response.status });
      }
      return response;
    },
  };
}

export class PaidTurn {
  private nextCall = 1;
  constructor(private member: Member, private turnId: string, private dailyLimit?: number) {}

  async reserveModel(body: string, maxOutputTokens: number, search: boolean) {
    const prices = modelPrices(search);
    function cost(input: number, cached: number, written: number, output: number, searches: number) {
      return milliKrw(prices.fx, [
        [input, prices.input, 1_000_000], [cached, prices.cached, 1_000_000], [written, prices.written, 1_000_000],
        [output, prices.output, 1_000_000], [searches, prices.search, 1],
      ]);
    }
    // 텍스트 전용 요청의 UTF-8 바이트·메시지 서식 여유분과 지정된 최대 출력을 확보한다.
    // 검색은 도구 전후 두 번의 모델 입력과 검색 컨텍스트 상한(128k)을 포함한다.
    const promptBound = new TextEncoder().encode(body).length + 1024;
    const inputBound = search ? 2 * promptBound + 128 * 1024 : promptBound;
    const inputRate = Math.max(prices.input, prices.cached, prices.written);
    const estimate = milliKrw(prices.fx, [
      [inputBound, inputRate, 1_000_000], [maxOutputTokens, prices.output, 1_000_000], [search ? 1 : 0, prices.search, 1],
    ]);
    const stage = this.nextCall++;
    const quota = stage === 1 ? { dailyLimit: this.dailyLimit } : undefined;
    const hold = await reserve(this.member, this.turnId, 'model-' + stage, estimate, prices, quota);
    return {
      ...hold,
      async record(result: ModelReport) {
        const input = units(result.usage?.input_tokens);
        const cache = result.usage?.input_tokens_details;
        if (!cache || !Array.isArray(result.output)) throw new ApiError(502, 'API 사용량을 확인하고 있어요.');
        const cached = units(cache.cached_tokens);
        const written = units(cache.cache_write_tokens ?? 0);
        const ordinary = input - cached - written;
        units(ordinary);
        const output = units(result.usage?.output_tokens);
        const searches = result.output.filter(item => item.type === 'web_search_call').length;
        await hold.settle(cost(ordinary, cached, written, output, searches), {
          input, cached, written, output, searches, responseId: result.id,
        });
      },
    };
  }
}

export async function paidVoice(member: Member, turnId: string, replyHash: string, text: string, dailyLimit?: number) {
  const fx = rate('BILLING_KRW_PER_USD');
  const perThousand = rate('BILLING_TYPECAST_USD_PER_1K_CHARS');
  const characters = Array.from(text).length;
  const amount = milliKrw(fx, [[characters, perThousand, 1000]]);
  const hold = await reserve(member, turnId, 'voice', amount, { fx, perThousand }, { replyHash, dailyLimit });
  return { ...hold, record: () => hold.settle(amount, { characters }) };
}
