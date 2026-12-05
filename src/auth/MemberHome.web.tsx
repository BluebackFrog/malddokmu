import { WebTalk } from '../web/WebTalk';
import type { Member } from './types';

export function MemberHome({ user }: { user: Member }) {
  return <WebTalk key={user.id} user={user} />;
}
