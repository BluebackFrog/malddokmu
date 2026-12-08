/// <reference types="node" />
import { getStore } from '@netlify/blobs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ApiError } from './sheets';

export type CompletedTurn = {
  id: string; ledgerId: string; digest: string; at: number;
  reserved: boolean; recorded: boolean; voiced: boolean;
  recording?: { token: string; until: number };
};

export type TurnState = {
  preparation?: import('./preparedTurn').Preparation;
  checkedAt?: number;
  exhausted?: boolean;
  active?: { id: string; until: number };
  last?: CompletedTurn;
};

type Snapshot = { value: TurnState; version: string | null };
const onNetlify = () => Boolean(process.env.NETLIFY === 'true' || 'Netlify' in globalThis);
const remote = () => getStore({ name: 'conversation-checkpoints', consistency: 'strong' });
let database: DatabaseSync | undefined;

function localDatabase() {
  if (!database) {
    const dir = join(process.cwd(), '.expo');
    const testing = Boolean(process.env.NODE_TEST_CONTEXT);
    if (!testing) mkdirSync(dir, { recursive: true });
    database = new DatabaseSync(testing ? ':memory:' : join(dir, 'conversation-checkpoints.sqlite'));
    database.exec('PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS checkpoints (id TEXT PRIMARY KEY, version TEXT NOT NULL, value TEXT NOT NULL)');
  }
  return database;
}

export async function readState(key: string): Promise<Snapshot> {
  if (onNetlify()) {
    const row = await remote().getWithMetadata(key, { type: 'json', consistency: 'strong' });
    if (!row) return { value: {}, version: null };
    if (!row.etag) throw new Error('대화 상태의 버전을 확인하지 못했어요.');
    return { value: row.data, version: row.etag };
  }
  const row = localDatabase().prepare('SELECT version, value FROM checkpoints WHERE id=?').get(key);
  return row ? { value: JSON.parse(String(row.value)), version: String(row.version) } : { value: {}, version: null };
}

async function saveState(key: string, version: string | null, value: TurnState) {
  if (onNetlify()) {
    const condition = version === null ? { onlyIfNew: true } : { onlyIfMatch: version };
    return (await remote().setJSON(key, value, condition)).modified;
  }
  const db = localDatabase(), revision = crypto.randomUUID(), data = JSON.stringify(value);
  const result = version === null
    ? db.prepare('INSERT OR IGNORE INTO checkpoints VALUES (?, ?, ?)').run(key, revision, data)
    : db.prepare('UPDATE checkpoints SET version=?, value=? WHERE id=? AND version=?').run(revision, data, key, version);
  return Number(result.changes) === 1;
}

// 음성 시작과 시트 기록 완료가 겹쳐도 서로의 변경을 지우지 않는다.
export async function updateState(key: string, change: (state: TurnState) => TurnState | undefined, initial?: Snapshot) {
  for (let i = 0; i < 8; i++) {
    const { value, version } = i === 0 && initial ? initial : await readState(key);
    const next = change(value);
    if (!next) return value;
    if (await saveState(key, version, next)) return next;
  }
  throw new ApiError(409, '대화를 정리하고 있어요. 잠시 후 다시 시도해 주세요.');
}

export async function removeMemberState(memberKey: string) {
  if (onNetlify()) await remote().delete(memberKey);
  else localDatabase().prepare('DELETE FROM checkpoints WHERE id=?').run(memberKey);
}
