import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AccountPanel } from '../auth/AccountPanel';
import type { Member } from '../auth/types';
import { chatTextLength, maxInputLength } from '../chat';
import { canRequestHint, friends, type FriendId } from '../conversation';
import {
  historyTopics, loadConversation, saveSpeechMuted, type ConversationArchive,
} from '../conversationStorage';
import { healthSources } from '../healthEducation';
import { useConversation } from '../useConversation';
import { useWebVoice } from './useWebVoice';

const guestId = 'web-guest';
const friendIds = Object.keys(friends) as FriendId[];
type Panel = '친구 선택' | '이전 대화' | '소리 설정' | null;

function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  return <dialog className="talk-sheet" ref={dialog} aria-labelledby="sheet-title"
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id="sheet-title">{title}</h2><button onClick={close} autoFocus>닫기</button></header>
    {children}
  </dialog>;
}

export function WebTalk({ user }: { user?: Member }) {
  const id = user?.id ?? guestId;
  const [loaded, setLoaded] = useState<{ id: string; archive: ConversationArchive; failed: boolean }>();
  useEffect(() => {
    let active = true;
    void loadConversation(id).then(
      archive => { if (active) setLoaded({ id, archive, failed: false }); },
      () => { if (active) setLoaded({ id, archive: { friend: 'boksil', chats: {} }, failed: true }); },
    );
    return () => { active = false; };
  }, [id]);
  if (loaded?.id !== id) return <main className="talk-loading" role="status">대화방을 여는 중이에요…</main>;
  return <Room key={id} initial={loaded.archive} readFailed={loaded.failed} user={user} />;
}

function Room({ initial, readFailed, user }: { initial: ConversationArchive; readFailed: boolean; user?: Member }) {
  const id = user?.id ?? guestId;
  const chat = useConversation(initial, readFailed, id, !user);
  const { friend, turn } = chat;
  const companion = friends[friend];
  const key = friend + '/' + turn.topic;
  const history = chat.archive.chats[key] ?? [];
  const [panel, setPanel] = useState<Panel>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[key] ?? '';
  const [sendError, setSendError] = useState('');
  const [autoRead, setAutoRead] = useState(!initial.speechMuted);
  const [volume, setVolume] = useState(() => {
    try {
      const stored = window.localStorage.getItem('malddokmu.web.volume.' + id);
      const value = stored === null ? 1 : Number(stored);
      return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
    } catch { return 1; }
  });
  const voice = useWebVoice();
  const { read, readReply } = voice;
  const lastSpoken = useRef('');
  const sending = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const length = chatTextLength(draft.trim());
  useEffect(() => {
    const reply = chat.spokenReply;
    if (!reply || lastSpoken.current === reply.id) return;
    lastSpoken.current = reply.id;
    if (autoRead && !panel) void readReply(reply, volume);
  }, [chat.spokenReply, autoRead, panel, readReply, volume]);

  function changeContext() {
    sending.current++;
    voice.cancel();
    voice.setVoiceNotice('');
    setSendError('');
  }
  function setDraft(text: string) {
    setDrafts(previous => ({ ...previous, [key]: text }));
    setSendError('');
  }
  async function send(text: string, deviceOnly = false) {
    if (!text.trim() || chatTextLength(text.trim()) > maxInputLength || chat.pending || voice.listening) return;
    voice.cancel();
    voice.setVoiceNotice('');
    setSendError('');
    const attempt = ++sending.current;
    const outcome: unknown = await chat.send(text, deviceOnly);
    if (attempt !== sending.current) return;
    if (typeof outcome === 'string') { setSendError(outcome); return; }
    if (outcome && typeof outcome === 'object' && 'error' in outcome) { setSendError(String(outcome.error)); return; }
    setDrafts(previous => previous[key]?.trim() === text.trim() ? { ...previous, [key]: '' } : previous);
  }
  function submit(event: FormEvent) { event.preventDefault(); void send(draft); }
  function openPanel(next: Panel) { voice.cancel(); voice.setVoiceNotice(''); setPanel(next); }
  const sources = turn.sources ?? (turn.healthSource ? [healthSources[turn.healthSource]] : []);

  return <main className="talk-room">
    <div className="talk-heading"><div><p>{user ? user.name + '님의 대화방' : '손님 대화방'}</p><h1>{companion.name}와 함께</h1></div>
      <div className="talk-actions"><button onClick={() => openPanel('소리 설정')}>설정</button>
        <button onClick={() => openPanel('친구 선택')}>친구 바꾸기</button></div></div>
    <section className="talk-scene" aria-label={companion.home}>
      <img className="talk-bg" src={'/intro/assets/' + friend + '-room.webp'} alt="" />
      <img className="talk-friend" src={'/intro/assets/' + friend + '.webp'} alt={companion.name} />
      <div className="talk-bubble" role="status"><b>{companion.name}</b><p>{chat.pending ? '답변을 기다리고 있어요…' : turn.text}</p></div>
    </section>
    {sources.map(source => <a className="talk-source" key={source.url} href={source.url} target="_blank" rel="noreferrer">출처 보기 · {source.title}</a>)}
    <nav className="talk-topics" aria-label="대화 주제">{historyTopics.map(topic =>
      <button key={topic} aria-pressed={turn.topic === topic} onClick={() => {
        if (turn.topic !== topic) { changeContext(); chat.selectTopic(topic); }
      }}>{topic}</button>)}</nav>
    <form className="talk-form" onSubmit={submit}>
      <div className="talk-label"><label htmlFor="talk-input">하고 싶은 이야기</label>
        <button type="button" className="talk-text-button" disabled={!!chat.pending} onClick={() => {
          voice.dictate(words => { setDrafts(previous => ({ ...previous, [key]: [previous[key]?.trim(), words].filter(Boolean).join(' ') })); input.current?.focus(); });
        }}>{voice.listening ? '받아쓰기 마치기' : '받아쓰기'}</button></div>
      <textarea id="talk-input" ref={input} rows={2} value={draft} onChange={event => setDraft(event.target.value)}
        placeholder={turn.topic === '끝말잇기' ? '이어갈 단어를 써 주세요.' : '말씀하거나 글을 써 주세요.'} />
      <div className="talk-send-row"><span className={length > maxInputLength ? 'too-long' : ''}>{length} / {maxInputLength}자</span>
        {chat.pending ? <button type="button" onClick={() => { changeContext(); chat.cancel(); }}>답변 기다리기 취소</button>
          : <button className="talk-primary" type="submit" disabled={!length || length > maxInputLength || voice.listening}>보내기</button>}</div>
      {length > maxInputLength && <p role="alert">{maxInputLength}자 이내로 줄여 주세요.</p>}
    </form>
    <div className="talk-tools">
      {canRequestHint(turn) && <button disabled={!!chat.pending || voice.listening} onClick={() => void send('힌트')}>힌트 보기</button>}
      {turn.topic === '끝말잇기' && <button disabled={!!chat.pending || voice.listening} onClick={() => void send('새 판')}>새 판</button>}
      <button onClick={() => {
        voice.cancel();
        if (chat.spokenReply?.text === turn.text) void readReply(chat.spokenReply, volume);
        else read(turn.text, volume);
      }}>답변 듣기</button>
      <button onClick={() => openPanel('이전 대화')}>이전 대화</button>
    </div>
    {(sendError || voice.voiceNotice || chat.notice) && <p className="talk-notice" role="status">{sendError || voice.voiceNotice || chat.notice}</p>}
    {user && sendError && !!draft.trim() && <button onClick={() => void send(draft, true)}>기기 답변 보기</button>}
    <p className="talk-storage">{user ? '보낸 말과 답변은 회원 대화 기록에 저장돼요.' : '손님 대화는 기기에서 답하고, 기록은 이 브라우저에 저장해요.'}</p>
    {panel && <Sheet title={panel} close={() => setPanel(null)}>
      {panel === '친구 선택' && <div className="talk-choices">{friendIds.map(fid => <button key={fid} aria-pressed={fid === friend}
        onClick={() => { changeContext(); chat.selectFriend(fid); setPanel(null); }}>
        <img src={'/intro/assets/' + fid + '-portrait.webp'} alt="" /><span><strong>{friends[fid].name}</strong><small>{friends[fid].description}</small></span></button>)}</div>}
      {panel === '이전 대화' && <><p className="talk-context">{companion.name} · {turn.topic}</p>
        {history.length ? <ol className="talk-history">{history.map(exchange => <li key={exchange.id}>
          <b>나</b><p>{exchange.sent}</p><b>{companion.name}</b><p>{exchange.reply}</p>
          {(exchange.sources ?? (exchange.healthSource ? [healthSources[exchange.healthSource]] : [])).map(source =>
            <a className="talk-source" key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.title}</a>)}
        </li>)}</ol> : <p>이 주제로 나눈 대화가 아직 없어요.</p>}</>}
      {panel === '소리 설정' && <div className="talk-settings">
        <label><input type="checkbox" checked={autoRead} onChange={event => {
          const enabled = event.target.checked;
          setAutoRead(enabled); if (!enabled) voice.cancel();
          if (!readFailed) void saveSpeechMuted(!enabled, id).catch(() => voice.setVoiceNotice('자동 읽기 설정을 저장하지 못했어요.'));
        }} /> 답변 자동 읽기</label>
        <label htmlFor="talk-volume">기기 음성 음량 · {Math.round(volume * 100)}%</label>
        <input type="range" id="talk-volume" min="0" max="1" step=".1" value={volume} onChange={event => {
          const value = Number(event.target.value); setVolume(value);
          try { window.localStorage.setItem('malddokmu.web.volume.' + id, String(value)); } catch { voice.setVoiceNotice('음량 설정을 저장하지 못했어요.'); }
        }} />
        <button onClick={() => read(turn.text, volume)}>현재 음량으로 들어보기</button>
        {user && <AccountPanel user={user} />}
      </div>}
    </Sheet>}
  </main>;
}
