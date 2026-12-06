import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Alert, AppState, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, type TextInput, useWindowDimensions, View,
} from 'react-native';
import { KoreanText as Text } from './KoreanText';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { canRequestHint, friends, wordChainStartPhrase, type FriendId, type Topic } from './conversation';
import { webGuestId, type ConversationArchive } from './conversationStorage';
import { ConversationHistory, SourceLinks } from './ConversationHistory';
import { canDownloadKoreanDictationPack, DictationError, dictateKorean, downloadKoreanDictationPack, openAndroidDictationSettings } from './dictation';
import { Icon } from './Icons';
import { MessageComposer } from './MessageComposer';
import { SceneArtwork } from './SceneArtwork';
import { SoundSettings } from './SoundSettings';
import { ReplyPending } from './ReplyPending';
import { useVoiceSettings } from './useVoiceSettings';
import { colors, styles } from './styles';
import { AccountPanel } from './auth/AccountPanel';
import type { Member } from './auth/types';
import { useBubbleSpeech } from './useBubbleSpeech';
import { useConversation, type SendFailure } from './useConversation';

function TopicButton({ topic, selected, wide, onSelect }: { topic: Topic; selected: boolean; wide: boolean; onSelect: (topic: Topic) => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onSelect(topic)}
      style={({ pressed }) => [styles.topic, wide && styles.wideTopic, selected && styles.selectedTopic, pressed && styles.pressed]}>
      <Text style={[styles.topicLabel, selected && styles.selectedLabel]}>{topic}</Text>
    </Pressable>
  );
}

type Panel = 'friends' | 'keyboard' | 'history' | 'settings' | 'sources' | null;
const panelTitles = { friends: '말동무 선택', keyboard: '글자로 쓰기', history: '이전 대화', settings: '설정', sources: '답변 출처' };
type ScreenProps = { initialArchive: ConversationArchive; readFailed: boolean; user?: Member };
type RecognitionRequest = { controller: AbortController; stop?: () => void };
type DictationRecovery = { canDownload: boolean; busy?: boolean; notice?: string };
const friendIds = Object.keys(friends) as FriendId[];

export function ConversationScreen({ initialArchive, readFailed, user }: ScreenProps) {
  const archiveId = user?.id ?? webGuestId;
  const conversation = useConversation(initialArchive, readFailed, archiveId, !user);
  const { friend, turn, archive, pending, notice } = conversation;
  const [panel, setPanel] = useState<Panel>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [inputNotice, setInputNotice] = useState('');
  const [failedSends, setFailedSends] = useState<Record<string, (SendFailure & { message: string }) | undefined>>({});
  const recognition = useRef<RecognitionRequest | null>(null);
  const [dictationState, setDictationState] = useState<'idle' | 'preparing' | 'listening' | 'finishing'>('idle');
  const [spokenDraft, setSpokenDraft] = useState('');
  const [voiceInput, setVoiceInput] = useState(false);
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
    conversation.spokenReply, voice, panel === null,
  );
  const key = friend + '/' + turn.topic;
  const draft = drafts[key] ?? '';
  const failed = failedSends[key];
  const canRetry = !!failed && draft.trim() === failed.message.trim();
  const bubbleNotice = failed?.error || notice;

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      // System permission sheets and the Android recognizer dialog can temporarily cover the app.
      if (state === 'background' && recognition.current?.stop) recognition.current.controller.abort();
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
    setSpokenDraft('');
    recoveryRequest.current = null;
    setRecovery(null);
  }

  function closePanel() {
    focusOnShow.current = false;
    setVoiceInput(false);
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

  function openPanel(next: Exclude<Panel, null>, instruction = '') {
    cancelDictation();
    focusOnShow.current = next === 'keyboard';
    setVoiceInput(false);
    stopReading();
    setInputNotice(instruction);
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

  async function send(message: string, deviceOnly = false) {
    if (pending || !message.trim()) return;
    closePanel();
    stopReading();
    clearSendError();
    setInputNotice('');
    scroll.current?.scrollTo({ y: 0, animated: false });
    const result = await conversation.send(message, deviceOnly);
    if (!result) return;
    if (result.ok) {
      // 답변이 도착하기 전에 말동무를 바꾸거나 취소하면 작성하던 문장을 남긴다.
      setDrafts(current => current[key] === message ? { ...current, [key]: '' } : current);
      return;
    }
    setDrafts(current => current[key]?.trim() ? current : { ...current, [key]: message });
    setFailedSends(current => ({ ...current, [key]: { message, error: result.error, preferDevice: result.preferDevice } }));
    // 사용자가 이미 기록이나 친구 목록을 보고 있으면 그 창에서 계속 읽도록 둔다.
    setPanel(current => current ?? 'keyboard');
  }

  function cancelReply() {
    if (!draft) changeDraft(pending);
    conversation.cancel();
    openPanel('keyboard');
  }

  async function startDictation(append: boolean) {
    if (recognition.current || pending) return;
    const request: RecognitionRequest = { controller: new AbortController() };
    recognition.current = request;
    focusOnShow.current = false;
    recoveryRequest.current = null;
    setRecovery(null);
    setVoiceInput(true);
    if (!append) changeDraft('');
    stopReading();
    Keyboard.dismiss();
    setPanel('keyboard');
    setSpokenDraft('');
    setDictationState('preparing');
    setInputNotice('마이크를 준비하고 있어요.');
    try {
      const words = await dictateKorean({
        signal: request.controller.signal,
        onSwitchToDevice() {
          if (recognition.current !== request) return;
          request.stop = undefined;
          setDictationState('preparing');
          setInputNotice('설치된 한국어 음성 팩으로 받아쓰기를 시작해요.');
        },
        onListening(stop) {
          if (recognition.current !== request) return;
          request.stop = stop;
          setDictationState('listening');
          setInputNotice('듣고 있어요. 편하게 말씀해 주세요.');
        },
        onPartial(words) {
          if (recognition.current === request) setSpokenDraft(words);
        },
      });
      if (recognition.current !== request) return;
      if (!words) {
        setInputNotice('받아쓰기를 취소했어요.');
        return;
      }
      clearSendError();
      setDrafts(current => {
        const original = append ? current[key]?.trimEnd() : '';
        return { ...current, [key]: original ? original + ' ' + words : words };
      });
      setInputNotice('들린 내용을 확인하고 보내 주세요.');
    } catch (error) {
      if (recognition.current !== request) return;
      if (error instanceof DictationError && error.code === 'android-service') {
        setRecovery({ canDownload: canDownloadKoreanDictationPack() });
      }
      setInputNotice(error instanceof Error ? error.message : '음성 입력을 사용할 수 없어요. 글자로 써 주세요.');
    } finally {
      if (recognition.current === request) {
        recognition.current = null;
        setDictationState('idle');
        setSpokenDraft('');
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

  const voiceButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="받아쓰기" disabled={!!pending} onPress={() => void startDictation(false)}
      style={({ pressed }) => [styles.mic, wideControls && styles.wideMic, pressed && styles.pressed]}>
      <Icon name="mic" color="#fff" size={31} />
      <Text style={styles.micLabel}>받아쓰기</Text>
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
            <Pressable accessibilityRole="button" accessibilityLabel="설정" onPress={() => openPanel('settings')}
              style={({ pressed }) => [styles.settingsButton, pressed && styles.pressed]}>
              <Icon name="settings" size={26} color={colors.green} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={companion.name + ', 말동무 선택'} onPress={() => openPanel('friends')}
              style={({ pressed }) => [styles.friendPicker, pressed && styles.pressed]}>
              {!compactHeader && <Image source={companion.portrait} style={styles.smallPortrait} contentFit="contain" />}
              <View style={styles.pickerName}>
                {companion.name.split(' ').map(word => <Text key={word} style={styles.pickerLabel}>{word}</Text>)}
              </View>
              <Icon name="down" size={16} color={colors.green} />
            </Pressable>
          </View>
        </View>
        <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={styles.scrollContent} bounces={false}>
          <View style={[styles.scene, { minHeight: 490 + bottom }]}>
            <SceneArtwork friend={friend} listening={!!pending}
              speaking={speechStatus === 'speaking'} paused={panel !== null} actorSpace={actorSpace} />
            <View style={styles.bubbleArea}>
              <View style={styles.bubbleTail} />
              <View style={styles.bubble}>
                <View style={styles.bubbleCopy} accessibilityLiveRegion="polite">
                  {pending ? <ReplyPending name={companion.name} /> : <Text style={styles.quote}>{turn.text}</Text>}
                  {speechStatus === 'preparing' && <Text style={styles.caption}>음성을 준비하고 있어요.</Text>}
                  {!pending && canRequestHint(turn) && <Pressable accessibilityRole="button"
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
              <View style={[styles.controls, wideControls && styles.stackedControls]}>
                {wideControls && voiceButton}
                <View style={[styles.column, wideControls && styles.topicRow]}>{topicButton('말동무')}{topicButton('끝말잇기')}</View>
                {!wideControls && voiceButton}
                <View style={[styles.column, wideControls && styles.topicRow]}>{topicButton('건강정보')}{topicButton('유머')}</View>
              </View>
              <View style={styles.dockActions}>
                <Pressable accessibilityRole="button" onPress={pending ? cancelReply : openTypedInput}
                style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                <Icon name={pending ? 'stop' : 'keyboard'} size={19} color={colors.green} />
                  <Text style={styles.keyboardLabel}>{pending ? '답변 기다리기 취소' : canRetry ? '작성한 글 보기' : '글자로 쓰기'}</Text>
                </Pressable>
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
              ) : <Text accessibilityRole="header" style={[styles.sheetTitle, wideControls && styles.compactSheetTitle]}>{panel === 'keyboard' && voiceInput ? '받아쓰기' : panelTitles[panel]}</Text>}
              <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={closePanel} style={styles.iconButton}>
                <Icon name="close" color={colors.ink} />
              </Pressable>
            </View>
            {panel === 'settings' && <ScrollView>
              <SoundSettings voice={voice} />
              <Text accessibilityRole="header" style={styles.sectionHeading}>계정</Text>
              {user ? <AccountPanel user={user} /> : <Text style={styles.caption}>손님 대화는 이 브라우저에 저장돼요.</Text>}
              {Platform.OS === 'web' && <View style={{ gap: 12, marginTop: 12 }}>
                {!user && <a href="/member">회원 로그인</a>}
                <a href="/">앱 소개로 돌아가기</a>
              </View>}
            </ScrollView>}
            {panel === 'sources' && <ScrollView><SourceLinks exchange={turn} /></ScrollView>}
            {panel === 'friends' && <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
              {friendIds.map(id => (
                <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: id === friend }}
                  onPress={() => changeFriend(id)} style={({ pressed }) => [styles.friendRow, pressed && styles.pressed]}>
                  <Image source={friends[id].portrait} style={styles.portrait} contentFit="contain" />
                  <View style={styles.friendText}><Text style={styles.friendName}>{friends[id].name}</Text>
                    <Text style={styles.friendDescription}>{friends[id].description}</Text></View>
                  {id === friend && <Icon name="check" color={colors.green} />}
                </Pressable>
              ))}
            </ScrollView>}
            {panel === 'history' && <ConversationHistory archive={archive} friend={friend} topic={turn.topic} pending={conversation.pendingExchange} />}
            {panel === 'keyboard' && (
              <MessageComposer guest={!user} inputRef={composerInput} draft={spokenDraft ? [draft.trimEnd(), spokenDraft].filter(Boolean).join(' ') : draft}
                onChange={changeDraft} onSend={() => void send(draft)}
                error={failed?.error} notice={recovery?.notice ?? inputNotice}
                onDownloadSpeechPack={recovery?.canDownload ? () => void recoverDictation('download') : undefined}
                onOpenVoiceSettings={recovery ? () => void recoverDictation('settings') : undefined}
                recoveryBusy={recovery?.busy}
                onDeviceReply={canRetry ? () => void send(draft, true) : undefined}
                preferDevice={failed?.preferDevice}
                dictationState={dictationState}
                onDictate={() => {
                  if (!recognition.current) void startDictation(true);
                  else if (recognition.current.stop) {
                    setDictationState('finishing');
                    setInputNotice('들린 내용을 정리하고 있어요.');
                    recognition.current.stop();
                  }
                }}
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
