import { Slot, usePathname } from 'expo-router';
import '../web/talk.css';

export default function WebLayout() {
  const guest = usePathname() === '/guest';
  return <div className="app-window">
    <title>{guest ? '말똑무 · 손님 대화방' : '말똑무 · 회원 대화'}</title>
    <Slot />
  </div>;
}
