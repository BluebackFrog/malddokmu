import { Link, Slot, usePathname } from 'expo-router';
import { useEffect } from 'react';
import '../web/talk.css';

export default function WebLayout() {
  const guest = usePathname() === '/talk';
  useEffect(() => { document.documentElement.lang = 'ko'; }, []);
  return <div className="web-shell">
    <title>{guest ? '말똑무 · 손님 대화방' : '말똑무 · 회원 대화'}</title>
    <header className="web-bar">
      <a href="/intro/index.html" aria-label="말똑무 소개 페이지"><img src="/intro/assets/wordmark.webp" alt="말똑무" /></a>
      <nav aria-label="웹앱 메뉴"><a href="/intro/index.html">앱 소개</a>
        <Link href={guest ? '/' : '/talk'}>{guest ? '회원 대화' : '손님 대화'}</Link>
      </nav>
    </header>
    <div className="web-body"><Slot /></div>
  </div>;
}
