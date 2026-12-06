import { companionProfiles } from '../../../companionProfiles';
import type { FriendId } from '../../../conversation';
import { ApiError, apiError, readJson } from '../../../server/sheets';
import { completeTurn } from '../../../server/trial';

// 끝말잇기의 규칙은 기기에서 실행한다. 음소거 상태여도 답변 하나는 같은 대화 한 번으로 처리한다.
export async function POST(request: Request) {
  try {
    const result = await completeTurn(request, async () => {
      const { friend, text } = await readJson(request);
      if (typeof friend !== 'string' || !Object.hasOwn(companionProfiles, friend) ||
          typeof text !== 'string' || !text.trim() || text.length > 240) {
        throw new ApiError(400, '말동무와 답변을 확인해 주세요.');
      }
      return { friend: friend as FriendId, usesModel: false, answer: async () => ({ reply: text }) };
    });
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return apiError(error); }
}
