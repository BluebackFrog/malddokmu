import { isFreeBeta, trialEndedMessage } from './serviceMode';
import { Image } from 'expo-image';
import { Link, router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Alert, AppState, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, type TextInput, useWindowDimensions, View,
} from 'react-native';
import { KoreanText as Text } from './KoreanText';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { chatTextLength, maxInputLength, warmConversation } from './chat';
import { canRequestHint, friends, wordChainStartPhrase, type FriendId, type Topic } from './conversation';
import { webGuestId, type ConversationArchive } from './conversationStorage';
import { restingArt } from './characterMotion';
import { useIdleHistorySync } from './history/useHistorySync';
import { ConversationHistory, SourceLinks } from './ConversationHistory';
import { canDownloadKoreanDictationPack, DictationError, dictateKorean, downloadKoreanDictationPack, openAndroidDictationSettings } from './dictation';
import { Icon } from './Icons';
import { MessageComposer } from './MessageComposer';
import { SceneArtwork } from './SceneArtwork';
import { SoundSettings } from './SoundSettings';
import { ReplyPending } from './ReplyPending';
import { useVoiceSettings } from './useVoiceSettings';
import { colors, styles } from './styles';
import { PaymentPanel } from './billing/PaymentPanel';
import { AccountPanel } from './auth/AccountPanel';
import type { Member } from './auth/types';
import { useBubbleSpeech } from './useBubbleSpeech';
import { useConversation, type SendFailure, type SendOptions } from './useConversation';

function displayName(friend: FriendId) {
  return friends[friend].name.replace(/ (할머니|할아버지)$/, '');
}

function FriendPortrait({ friend, size }: { friend: FriendId; size: number }) {
  const frame = { width: size, height: size };
  if (friend !== 'boksoon') {
    return <Image source={friends[friend].portrait} accessible={false} style={frame} contentFit="contain" />;
  }

  // 대화방 원화에서 머리와 옷깃이 들어오는 정사각형만 보여 준다.
  const scale = size / 210;
  return <View style={[styles.portraitFrame, frame]}>
    <Image source={friends.boksoon.resting} accessible={false} contentFit="fill" style={{
      position: 'absolute', left: -43 * scale, top: -9 * scale,
      width: restingArt.boksoon.width * scale, height: restingArt.boksoon.height * scale,
    }} />
  </View>;
}

function TopicButton({ topic, selected, wide, onSelect }: { topic: Topic; selected: boolean; wide: boolean; onSelect: (topic: Topic) => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onSelect(topic)}
      style={({ pressed }) => [styles.topic, wide && styles.wideTopic, selected && styles.selectedTopic, pressed && styles.pressed]}>
      <Text style={[styles.topicLabel, selected && styles.selectedLabel]}>{topic}</Text>
    </Pressable>
  );
}

type Panel = 'friends' | 'keyboard' | 'history' | 'settings' | 'sources' | 'payment' | null;
const panelTitles = { friends: '말동무 선택', keyboard: '글자로 쓰기', history: '이전 대화', settings: '설정', sources: '답변 출처', payment: '대화 이용권' };
type ScreenProps = { initialArchive: ConversationArchive; readFailed: boolean; user?: Member };
type RecognitionRequest = { controller: AbortController; stop?: () => void };
type DictationRecovery = { canDownload: boolean; busy?: boolean; notice?: string };
const micLabels = { idle: '받아쓰기', preparing: '준비 중', listening: '듣는 중', finishing: '마치는 중' } as const;
const friendIds = Object.keys(friends) as FriendId[];

export function ConversationScreen({ initialArchive, readFailed, user }: ScreenProps) {
  const archiveId = user?.id ?? webGuestId;
  const memberId = user?.id;
  useEffect(() => {
    const controller = new AbortController();
    void warmConversation(!memberId, controller.signal).catch(() => {});
    return () => controller.abort();
  }, [memberId]);

  const conversation = useConversation(initialArchive, readFailed, archiveId, !user);
  const { friend, turn, archive, pending, notice, gate } = conversation;
  const beta = isFreeBeta();
  const trialEnded = gate === 'trial_ended' || (beta && gate === 'payment_required');
  const [panel, setPanel] = useState<Panel>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [dictationNotice, setDictationNotice] = useState('');
  const [failedSends, setFailedSends] = useState<Record<string, (SendFailure & { message: string; voice: boolean }) | undefined>>({});
  const recognition = useRef<RecognitionRequest | null>(null);
  const [dictationState, setDictationState] = useState<keyof typeof micLabels>('idle');
  const [recovery, setRecovery] = useState<DictationRecovery | null>(null);
  const recoveryRequest = useRef<DictationRecovery | null>(null);
  const focusOnShow = useRef(false);
  const openingSpeechSettings = useRef(false);
  const composerInput = useRef<ComponentRef<typeof TextInput>>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [actorSpace, setActorSpace] = useState({ y: 0, height: 0 });
  const { top, bottom } = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const wideControls = width / fontScale < 315;
  const compactHeader = width / fontScale < 340;
  const compactScene = height < 650 || height / fontScale < 430;
  const companion = friends[friend];
  const voice = useVoiceSettings(archiveId, initialArchive, readFailed);
  const { speechStatus, stopReading, speechError, readOnDevice, deviceSpeechFailed } = useBubbleSpeech(
    conversation.spokenReply, voice, panel === null && dictationState === 'idle',
  );
  useIdleHistorySync(conversation.flushHistory, !!pending || dictationState !== 'idle' || speechStatus !== 'idle', conversation.spokenReply?.id);
  const key = friend + '/' + turn.topic;
  const draft = drafts[key] ?? '';
  const failed = failedSends[key];
  const canRetry = !!failed && !failed.voice && draft.trim() === failed.message.trim();
  const bubbleNotice = failed?.error || notice;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      // iOS 권한 안내 중에는 inactive가 된다. 앱이나 브라우저 탭을 실제로 벗어나면 취소한다.
      if (state === 'background') recognition.current?.controller.abort();
    });
    return () => {
      subscription.remove();
      recoveryRequest.current = null;
      const request = recognition.current;
      recognition.current = null;
      request?.controller.abort();
    };
  }, []);

  async function openSpeechSettings() {
    if (openingSpeechSettings.current) return;
    openingSpeechSettings.current = true;
    try {
      const { startActivityAsync, ActivityAction } = await import('expo-intent-launcher');
      await startActivityAsync(ActivityAction.TTS_SETTINGS);
    } catch {
      Alert.alert('기기 음성 설정', '휴대폰 설정에서 ‘텍스트 음성 변환’을 검색해 한국어 음성을 확인해 주세요.');
    } finally {
      openingSpeechSettings.current = false;
    }
  }

  function clearSendError() {
    setFailedSends(current => current[key] ? { ...current, [key]: undefined } : current);
  }

  function changeDraft(value: string) {
    setDrafts(current => ({ ...current, [key]: value }));
    clearSendError();
  }

  function cancelDictation() {
    const request = recognition.current;
    recognition.current = null;
    request?.controller.abort();
    setDictationState('idle');
    setDictationNotice('');
    recoveryRequest.current = null;
    setRecovery(null);
  }

  function closePanel() {
    focusOnShow.current = false;
    cancelDictation();
    setPanel(null);
  }

  function focusComposer() {
    const input = composerInput.current;
    // 재전송 화면은 먼저 안내와 작성한 글을 읽고, 수정할 때 입력칸을 누른다.
    if (!focusOnShow.current || !input || failed || recognition.current) return;
    // Android는 대화창이 보인 직후에도 키보드 연결을 이전 창에서 넘겨받는 중일 수 있다.
    if (Platform.OS === 'android') {
      setTimeout(() => { if (focusOnShow.current && composerInput.current === input && !recognition.current) input.focus(); }, 180);
    } else input.focus();
  }

  function openPanel(next: Exclude<Panel, null>) {
    cancelDictation();
    focusOnShow.current = next === 'keyboard';
    stopReading();
    setPanel(next);
  }

  function openTypedInput() {
    if (!canRetry) changeDraft('');
    openPanel('keyboard');
  }

  function changeFriend(id: FriendId) {
    closePanel();
    if (friend === id) return;
    stopReading();
    conversation.selectFriend(id);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function selectTopic(topic: Topic) {
    if (turn.topic === topic) return;
    closePanel();
    stopReading();
    conversation.selectTopic(topic);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  async function send(message: string, options: SendOptions = {}) {
    if (gate || pending || !message.trim()) return;
    closePanel();
    stopReading();
    clearSendError();
    scroll.current?.scrollTo({ y: 0, animated: false });
    const result = await conversation.send(message, options);
    if (!result) return;
    const fromVoice = options.inputMethod === 'voice';
    if (result.ok) {
      if (fromVoice) return;
      // 답변이 도착하기 전에 말동무를 바꾸거나 취소하면 작성하던 문장을 남긴다.
      setDrafts(current => current[key] === message ? { ...current, [key]: '' } : current);
      return;
    }
    if (result.code === 'member_session') {
      router.replace('/member');
      return;
    }
    if (result.code === 'login_required' || result.code === 'payment_required' || result.code === 'trial_ended') return;
    setFailedSends(current => ({ ...current, [key]: { ...result, message, voice: fromVoice } }));
    if (fromVoice) return;
    setDrafts(current => current[key]?.trim() ? current : { ...current, [key]: message });
    // 사용자가 이미 기록이나 친구 목록을 보고 있으면 그 창에서 계속 읽도록 둔다.
    setPanel(current => current ?? 'keyboard');
  }

  function cancelReply() {
    const fromVoice = conversation.pendingExchange?.inputMethod === 'voice';
    conversation.cancel();
    if (fromVoice) return;
    if (!draft) changeDraft(pending);
    openPanel('keyboard');
  }

  async function startDictation() {
    if (gate || recognition.current || pending) return;
    const request: RecognitionRequest = { controller: new AbortController() };
    recognition.current = request;
    focusOnShow.current = false;
    recoveryRequest.current = null;
    setRecovery(null);
    stopReading();
    setDictationNotice('');
    setDictationState('preparing');
    try {
      const words = await dictateKorean({
        signal: request.controller.signal,
        onSwitchToDevice() {
          if (recognition.current !== request) return;
          request.stop = undefined;
          setDictationState('preparing');
        },
        onListening(stop) {
          if (recognition.current !== request) return;
          request.stop = stop;
          setDictationState('listening');
        },
      });
      if (recognition.current !== request || request.controller.signal.aborted || !words) return;
      if (chatTextLength(words) > maxInputLength) {
        setDictationNotice(`한 번에 ${maxInputLength}자까지 보낼 수 있어요. 나눠서 말씀해 주세요.`);
        return;
      }
      void send(words, { inputMethod: 'voice' });
    } catch (error) {
      if (recognition.current !== request) return;
      if (error instanceof DictationError && error.code === 'android-service') {
        setRecovery({ canDownload: canDownloadKoreanDictationPack() });
      }
      setDictationNotice(error instanceof Error ? error.message : '음성 입력을 사용할 수 없어요. 글자로 써 주세요.');
    } finally {
      if (recognition.current === request) {
        recognition.current = null;
        setDictationState('idle');
      }
    }
  }

  async function recoverDictation(action: 'download' | 'settings') {
    if (!recovery || recoveryRequest.current) return;
    const active = { ...recovery, busy: true, notice: action === 'download' ? '한국어 음성 팩을 요청하고 있어요.' : '음성 입력 설정을 여는 중이에요.' };
    recoveryRequest.current = active;
    setRecovery(active);
    let message: string;
    try {
      if (action === 'download') message = await downloadKoreanDictationPack();
      else {
        await openAndroidDictationSettings();
        message = '음성 서비스를 선택했다면 다시 받아써 주세요.';
      }
    } catch {
      message = action === 'download' ? '한국어 음성 팩을 설치하지 못했어요. 음성 입력 설정에서 한국어 서비스를 확인해 주세요.'
        : '설정을 열지 못했어요. 휴대폰 설정에서 ‘음성 입력’을 찾아 한국어 서비스를 선택해 주세요.';
    }
    if (recoveryRequest.current === active) {
      recoveryRequest.current = null;
      setRecovery({ canDownload: recovery.canDownload, notice: message });
    }
  }

  function topicButton(topic: Topic) {
    return <TopicButton topic={topic} selected={turn.topic === topic} wide={wideControls} onSelect={selectTopic} />;
  }

  const listening = dictationState === 'listening';
  const micBusy = !!pending || dictationState === 'finishing';
  function pressMic() {
    const request = recognition.current;
    if (!request) {
      void startDictation();
    } else if (request.stop) {
      const stop = request.stop;
      request.stop = undefined;
      setDictationState('finishing');
      stop();
    } else if (dictationState === 'preparing') {
      cancelDictation();
    }
  }

  const voiceButton = (
    <Pressable accessibilityRole="button" accessibilityLabel={listening ? '듣는 중, 받아쓰기 마치기' : micLabels[dictationState]}
      accessibilityHint={listening ? '다시 누르면 지금까지 한 말을 보냅니다.' : undefined}
      disabled={micBusy} accessibilityState={{ disabled: micBusy, busy: dictationState === 'preparing' || micBusy }} onPress={pressMic}
      style={({ pressed }) => [styles.mic, dictationState !== 'idle' && styles.activeMic, wideControls && styles.wideMic, pressed && styles.pressed]}>
      <Icon name={listening ? 'stop' : 'mic'} color="#fff" size={31} />
      <Text accessibilityLiveRegion="polite" style={styles.micLabel}>{micLabels[dictationState]}</Text>
    </Pressable>
  );

  return (
    <>
      <SafeAreaView style={styles.page} aria-hidden={!!panel} accessibilityElementsHidden={!!panel}
        importantForAccessibility={panel ? "no-hide-descendants" : "auto"} edges={['top', 'left', 'right']}>
        <View style={[styles.header, compactHeader && styles.compactHeader]}>
          <View style={styles.brand}>
            {!compactHeader && <Image
              source={require('../assets/brand-grandparents.webp')}
              style={styles.brandMark}
              contentFit="cover"
              accessible={false}
            />}
            <Text maxFontSizeMultiplier={1.35} accessibilityRole="header" accessibilityLabel="말똑무" style={styles.logo}>
              말<Text style={styles.logoAccent}>똑</Text>무
            </Text>
          </View>
          <View style={styles.headerActions}>
            {!user && <Link href="/member" asChild>
              <Pressable accessibilityRole="link" style={styles.headerLogin}>
                <View style={styles.headerLoginBadge}><Text style={styles.headerLoginLabel}>로그인</Text></View>
              </Pressable>
            </Link>}
            <Pressable accessibilityRole="button" accessibilityLabel="설정" onPress={() => openPanel('settings')}
              style={({ pressed }) => [styles.settingsButton, pressed && styles.pressed]}>
              <Icon name="settings" size={26} color={colors.green} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={displayName(friend) + ', 말동무 선택'} onPress={() => openPanel('friends')}
              style={({ pressed }) => [styles.friendPicker, pressed && styles.pressed]}>
              {!compactHeader && <FriendPortrait friend={friend} size={30} />}
              <Text style={styles.pickerLabel}>{displayName(friend)}</Text>
              <Icon name="down" size={16} color={colors.green} />
            </Pressable>
          </View>
        </View>
        <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={styles.scrollContent} bounces={false}>
          <View style={[styles.scene, { minHeight: 490 + bottom }]}>
            <SceneArtwork friend={friend} listening={listening || !!pending}
              speaking={speechStatus === 'speaking'} paused={panel !== null} actorSpace={actorSpace} />
            <View style={styles.bubbleArea}>
              <View style={styles.bubbleTail} />
              <View style={styles.bubble}>
                <View style={styles.bubbleCopy} accessibilityLiveRegion="polite">
                  {pending ? <ReplyPending name={displayName(friend)} /> : <Text style={styles.quote}>{turn.text}</Text>}
                  {speechStatus === 'preparing' && <Text style={styles.caption}>음성을 준비하고 있어요.</Text>}
                  {!gate && !pending && canRequestHint(turn) && <Pressable accessibilityRole="button"
                    onPress={() => void send('힌트 주세요.')} style={({ pressed }) => [styles.sentToggle, pressed && styles.pressed]}>
                    <Text style={styles.keyboardLabel}>힌트 보기</Text>
                  </Pressable>}
                  {!pending && !!(turn.sources?.length || turn.healthSource) && <Pressable accessibilityRole="button"
                    onPress={() => openPanel('sources')} style={({ pressed }) => [styles.sentToggle, pressed && styles.pressed]}>
                    <Text style={styles.keyboardLabel}>출처 보기</Text>
                  </Pressable>}
                  {!!speechError && <Text accessibilityRole="alert" style={styles.notice}>{speechError}</Text>}
                  {deviceSpeechFailed && Platform.OS === 'android' && <Pressable accessibilityRole="button" onPress={openSpeechSettings}
                    style={({ pressed }) => [styles.sentToggle, pressed && styles.pressed]}>
                    <Text style={styles.keyboardLabel}>기기 음성 설정 열기</Text>
                  </Pressable>}
                  {readOnDevice && <Pressable accessibilityRole="button" onPress={readOnDevice}
                    style={({ pressed }) => [styles.sentToggle, pressed && styles.pressed]}>
                    <Text style={styles.keyboardLabel}>{deviceSpeechFailed ? '기기 음성 다시 듣기' : '기기 음성으로 듣기'}</Text>
                  </Pressable>}
                  {!gate && failed?.voice && <Pressable accessibilityRole="button"
                    onPress={() => void send(failed.message, { inputMethod: 'voice', deviceOnly: failed.code === 'daily_limit', retryEntryId: failed.entryId })}
                    style={({ pressed }) => [styles.sentToggle, pressed && styles.pressed]}>
                    <Text style={styles.keyboardLabel}>{failed.code === 'daily_limit' ? '기기 답변 듣기' : '다시 보내기'}</Text>
                  </Pressable>}
                  {bubbleNotice && <Text accessibilityRole="alert" style={styles.notice}>{bubbleNotice}</Text>}
                </View>
                <Pressable accessibilityRole="switch" accessibilityLabel="답변 자동 읽기" aria-checked={voice.autoRead}
                  accessibilityHint={voice.autoRead ? '음소거하고 재생 중인 답변을 멈춥니다.' : '다음 답변부터 음성을 켭니다.'}
                  onPress={() => voice.setAutoRead(!voice.autoRead)}
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
                  <Icon name={voice.autoRead ? 'speaker' : 'muted'} color={colors.green} />
                </Pressable>
              </View>
            </View>
            <View style={{ flex: 1, minHeight: compactScene ? 128 : 240, alignSelf: 'stretch' }} pointerEvents="none"
              onLayout={({ nativeEvent: { layout } }) => setActorSpace({ y: layout.y, height: layout.height })} />
            <View style={[styles.dock, { marginBottom: Math.max(14, bottom + 4) }]}>
              {trialEnded && <Text accessibilityLiveRegion="polite" style={styles.caption}>{trialEndedMessage}</Text>}
              {!!gate && !trialEnded && <>
                <Text accessibilityLiveRegion="polite" style={styles.caption}>{gate === 'login_required'
                  ? '손님 체험을 마쳤어요. 로그인하면 무료로 더 이야기할 수 있어요.'
                  : user?.canRequestSeniorConsent ? '무료 혜택을 확인하거나 대화 이용료를 충전해 주세요.' : '계속 이야기하려면 대화 이용료를 충전해 주세요.'}</Text>
                {gate === 'payment_required' && user?.canRequestSeniorConsent && (
                  <Pressable accessibilityRole="button" onPress={() => openPanel('settings')} style={styles.topic}>
                    <Text style={styles.topicLabel}>만 60세 이상 무료 혜택 확인</Text>
                  </Pressable>
                )}
                <Pressable accessibilityRole="button"
                  onPress={() => gate === 'login_required' ? router.push('/member') : openPanel('payment')}
                  style={({ pressed }) => [styles.submit, pressed && styles.pressed]}>
                  <Text style={styles.submitLabel}>{gate === 'login_required' ? '로그인하기' : '대화 이용권 보기'}</Text>
                </Pressable>
              </>}
              {!gate && <View style={[styles.controls, wideControls && styles.stackedControls]}>
                {wideControls && voiceButton}
                <View style={[styles.column, wideControls && styles.topicRow]}>{topicButton('말동무')}{topicButton('끝말잇기')}</View>
                {!wideControls && voiceButton}
                <View style={[styles.column, wideControls && styles.topicRow]}>{topicButton('건강정보')}{topicButton('유머')}</View>
              </View>}
              {!!(recovery?.notice || dictationNotice) && <Text accessibilityRole="alert" style={styles.caption}>{recovery?.notice || dictationNotice}</Text>}
              {recovery && <View style={styles.dockActions}>
                {recovery.canDownload && <Pressable accessibilityRole="button" disabled={recovery.busy}
                  onPress={() => void recoverDictation('download')} style={styles.keyboardButton}>
                  <Text style={styles.keyboardLabel}>한국어 음성 팩 설치</Text>
                </Pressable>}
                <Pressable accessibilityRole="button" disabled={recovery.busy}
                  onPress={() => void recoverDictation('settings')} style={styles.keyboardButton}>
                  <Text style={styles.keyboardLabel}>음성 입력 설정 열기</Text>
                </Pressable>
              </View>}
              <View style={styles.dockActions}>
                {!gate && <Pressable accessibilityRole="button" onPress={pending ? cancelReply : openTypedInput}
                  style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                  <Icon name={pending ? 'stop' : 'keyboard'} size={19} color={colors.green} />
                  <Text style={styles.keyboardLabel}>{pending ? '답변 기다리기 취소' : canRetry ? '작성한 글 보기' : '글자로 쓰기'}</Text>
                </Pressable>}
                <Pressable accessibilityRole="button" onPress={() => openPanel('history')}
                  style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                  <Text style={styles.keyboardLabel}>이전 대화</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
      {panel !== null && <Modal transparent statusBarTranslucent navigationBarTranslucent onRequestClose={closePanel}
        onShow={focusComposer}>
        <KeyboardAvoidingView accessibilityViewIsModal onAccessibilityEscape={closePanel}
          style={[styles.overlay, { paddingTop: top }, panel === 'keyboard' && styles.composerOverlay]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable accessible={false} focusable={false} style={styles.backdrop} onPress={closePanel} />
          <View style={[styles.sheet, panel === 'keyboard' ? styles.composer : { paddingBottom: Math.max(bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              {panel === 'history' ? (
                <View accessible accessibilityRole="header" accessibilityLabel={turn.topic + ' · 이전 대화'} style={styles.historyHeading}>
                  <Text style={[styles.sheetTitle, wideControls && styles.compactSheetTitle]}>{turn.topic} ·</Text>
                  <Text style={[styles.sheetTitle, wideControls && styles.compactSheetTitle]}>이전 대화</Text>
                </View>
              ) : <Text accessibilityRole="header" style={[styles.sheetTitle, wideControls && styles.compactSheetTitle]}>{panelTitles[panel]}</Text>}
              <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={closePanel} style={styles.iconButton}>
                <Icon name="close" color={colors.ink} />
              </Pressable>
            </View>
            {panel === 'settings' && <ScrollView>
              <SoundSettings voice={voice} />
              <Text accessibilityRole="header" style={styles.sectionHeading}>계정</Text>
              {user ? <>
                <AccountPanel user={user} onSeniorEligible={() => { conversation.resumeMemberChat(); closePanel(); }} />
                {!beta && <Pressable accessibilityRole="button" onPress={() => openPanel('payment')}><Text style={styles.sourceLink}>대화 이용권과 잔액 보기</Text></Pressable>}
              </> : (
                <Text style={styles.caption}>손님 대화 기록은 이 기기에만 남아요. AI 답변을 만들거나 캐릭터 음성으로 읽을 때는 대화 처리를 위해 글을 전송해요.</Text>
              )}
              {Platform.OS === 'web' && <View style={{ gap: 12, marginTop: 12 }}>
                <a href="/">앱 소개로 돌아가기</a>
              </View>}
            </ScrollView>}
            {!beta && panel === 'payment' && user && <ScrollView>
              <PaymentPanel memberId={user.id} onContinue={() => { conversation.resumeMemberChat(); closePanel(); }} />
            </ScrollView>}
            {panel === 'sources' && <ScrollView><SourceLinks exchange={turn} /></ScrollView>}
            {panel === 'friends' && <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
              {friendIds.map(id => (
                <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: id === friend }}
                  onPress={() => changeFriend(id)} style={({ pressed }) => [styles.friendRow, pressed && styles.pressed]}>
                  <FriendPortrait friend={id} size={48} />
                  <View style={styles.friendText}><Text style={styles.friendName}>{displayName(id)}</Text>
                    <Text style={styles.friendDescription}>{friends[id].description}</Text></View>
                  {id === friend && <Icon name="check" color={colors.green} />}
                </Pressable>
              ))}
            </ScrollView>}
            {panel === 'history' && <ConversationHistory archive={archive} friend={friend} topic={turn.topic} pending={conversation.pendingExchange} />}
            {panel === 'keyboard' && (
              <MessageComposer guest={!user} inputRef={composerInput} draft={draft}
                onChange={changeDraft} onSend={() => void send(draft, { retryEntryId: canRetry ? failed.entryId : undefined })}
                onDeviceReply={canRetry ? () => void send(draft, { deviceOnly: true, retryEntryId: failed.entryId }) : undefined}
                preferDevice={failed?.code === 'daily_limit'} error={failed?.voice ? undefined : failed?.error}
                onNewRound={turn.topic === '끝말잇기' && (turn.usedWords?.length ?? 0) > 1 && !draft.trim() ? () => void send('새 판') : undefined}
                placeholder={turn.topic === '끝말잇기' ? wordChainStartPhrase(turn.word) + ' 시작하는 단어' : '하고 싶은 이야기를 써 주세요.'}
              />
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>}
    </>
  );
}
