import { isFreeBeta } from '../../../serviceMode';
import { callbackPayment } from '../../../server/kakaoPay';
import { ApiError } from '../../../server/sheets';

function receipt(message: string, native: boolean, status = 200): Response {
  // 주문 키와 pg_token을 포함하는 주소는 다른 페이지로 보내거나 캐시하지 않는다.
  const href = native ? 'malddokmu://member' : '/member';
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>말똑무 결제</title><main><h1>말똑무 결제</h1><p>${message}</p><p><a href="${href}">말똑무로 돌아가기</a></p></main></html>`;
  return new Response(html, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  } });
}

export async function GET(request: Request): Promise<Response> {
  if (isFreeBeta()) return receipt('베타 기간에는 무료로 체험할 수 있어요.', false, 403);
  try {
    const { order, result } = await callbackPayment(new URL(request.url).searchParams);
    let message = '결제 상태를 확인 중이에요. 잠시 후 말똑무의 이용권 화면에서 다시 확인해 주세요.';
    if (order.state === 'paid') {
      if (order.refunded > 0) message = '결제 취소 금액을 이용 내역에 반영했어요.';
      else if (order.cid === 'TC0ONETIME') message = '테스트 결제가 완료됐어요. 실제 청구와 이용료 충전은 없어요.';
      else message = '2,900원 결제를 완료했어요. 대화 이용료 2,320원을 충전했어요.';
    } else if (result === 'cancel' || order.state === 'failed') message = '결제를 마치지 않았어요. 이용권 화면에서 다시 확인할 수 있어요.';
    else if (result === 'fail') message = '결제를 마치지 못했어요. 이용권 화면에서 결제 상태를 확인해 주세요.';
    return receipt(message, order.channel === 'sideload');
  } catch (error) {
    return receipt('결제 결과를 확인하지 못했어요. 잠시 후 이 페이지를 새로 고치거나 말똑무에서 결제 상태를 확인해 주세요.', false, error instanceof ApiError ? error.status : 502);
  }
}
