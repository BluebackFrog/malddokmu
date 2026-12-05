import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { hasUnwrittenHistory, saveHistory, syncHistory } from './device';
import type { ConversationRecord } from './types';

const retainedNotice = '보내지 못한 대화 기록은 이 기기에 따로 보관했어요.';
const pendingUpload = '대화 기록 전송을 확인하지 못했어요. 잠시 후 다시 시도할게요.';
const pendingDevice = '이 기기에 대화 기록을 저장하지 못했어요. 앱을 열어 두면 다시 시도해요.';

export function useHistorySync(userId?: string, enabled = true) {
  const [historyNotice, setHistoryNotice] = useState<string | null>(null);
  const [active, setActive] = useState(AppState.currentState !== 'background');

  const report = useCallback((operation: ReturnType<typeof syncHistory>): Promise<void> => {
    return operation.then(
      result => {
        if (hasUnwrittenHistory(userId)) setHistoryNotice(pendingDevice);
        else setHistoryNotice(result === 'retained' ? retainedNotice : null);
      },
      () => setHistoryNotice(hasUnwrittenHistory(userId) ? pendingDevice : pendingUpload),
    );
  }, [userId]);

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => listener.remove();
  }, [userId]);

  useEffect(() => {
    if (enabled && active) void report(syncHistory(userId));
  }, [active, enabled, report, userId]);

  useEffect(() => {
    if (!enabled || !active || !historyNotice || historyNotice === retainedNotice) return;
    // 연결이 돌아와도 화면을 다시 열 필요가 없다. 긴 장애에서는 전송 간격을 늘린다.
    let delay = 5000;
    let cancelled = false;
    let timer = setTimeout(retry, delay);

    async function retry() {
      await report(syncHistory(userId));
      if (cancelled) return;
      delay = Math.min(delay * 2, 60000);
      timer = setTimeout(retry, delay);
    }
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, enabled, historyNotice, report, userId]);

  function saveRecord(record: ConversationRecord): Promise<void> {
    if (!enabled) return Promise.resolve();
    return report(saveHistory(record, userId));
  }

  return { historyNotice, saveRecord };
}
