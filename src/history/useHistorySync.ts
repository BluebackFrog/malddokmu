import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { hasUnwrittenHistory, saveHistory, syncHistory } from './device';
import { syncFirstWebReply } from '../../webapp/firstWebReply';
import type { ConversationRecord } from './types';

const retainedNotice = '보내지 못한 대화 기록은 이 기기에 따로 보관했어요.';
const pendingUpload = '대화 기록 전송을 확인하지 못했어요. 잠시 후 다시 시도할게요.';
const pendingDevice = '이 기기에 대화 기록을 저장하지 못했어요. 앱을 열어 두면 다시 시도해요.';

export function useHistorySync(memberId?: string) {
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);

  async function saveRecord(record: ConversationRecord): Promise<void> {
    if (!memberId) return;
    try { await saveHistory(record, memberId); }
    catch { setHistoryNotice(pendingDevice); }
  }

  const flush = useCallback(async (): Promise<boolean> => {
    if (!memberId) return false;
    try {
      const result = await syncHistory(memberId);
      setHistoryNotice(result.retained ? retainedNotice : null);
      return result.more;
    } catch (error) {
      setHistoryNotice(hasUnwrittenHistory(memberId) ? pendingDevice : pendingUpload);
      throw error;
    }
  }, [memberId]);
  return { historyNotice, saveRecord, flush };
}

export function useIdleHistorySync(flush: () => Promise<boolean>, busy: boolean, replyId?: string): void {
  useEffect(() => {
    const idleDelay = 10000;
    let retryDelay = idleDelay;
    let active = AppState.currentState !== 'background';
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    function schedule(delay: number) {
      clearTimeout(timer);
      if (!cancelled && active && !busy) timer = setTimeout(run, delay);
    }

    async function run() {
      // 한 묶음이 끝나면 다시 쉬는 시간을 둬서 다음 음성 대화에 전송을 끼워 넣지 않는다.
      const [history, metric] = await Promise.allSettled([flush(), syncFirstWebReply()]);
      if (history.status === 'rejected' || metric.status === 'rejected') {
        retryDelay = Math.min(retryDelay * 2, 60000);
        schedule(retryDelay);
      } else if (history.value) schedule(idleDelay);
    }

    const reconnect = () => schedule(idleDelay);
    const subscription = AppState.addEventListener('change', state => {
      active = state === 'active';
      clearTimeout(timer);
      if (active) schedule(idleDelay);
      else if (state === 'background') void run();
    });
    if (typeof window !== 'undefined') window.addEventListener?.('online', reconnect);
    schedule(idleDelay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      subscription.remove();
      if (typeof window !== 'undefined') window.removeEventListener?.('online', reconnect);
    };
  }, [flush, busy, replyId]);
}
