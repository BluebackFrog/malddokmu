import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, type TextInput, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { canRequestHint, friends, wordChainStartPhrase, type FriendId, type Topic } from './conversation';
import type { ConversationArchive } from './conversationStorage';
import { ConversationHistory, SourceLinks } from './ConversationHistory';
import { dictateKorean } from './dictation';
import { Icon } from './Icons';
import { MessageComposer } from './MessageComposer';
import { SceneArtwork } from './SceneArtwork';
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

type Panel = 'friends' | 'keyboard' | 'history' | 'account' | 'sources' | null;
const panelTitles = { friends: '말동무 선택', keyboard: '글자로 쓰기', history: '이전 대화', account: '내 계정', sources: '답변 출처' };
type ScreenProps = { initialArchive: ConversationArchive; readFailed: boolean; user: Member };
const friendIds = Object.keys(friends) as FriendId[];

export function ConversationScreen({ initialArchive, readFailed, user }: ScreenProps) {
  const conversation = useConversation(initialArchive, readFailed, user.id);
  const { friend, turn, archive, pending, notice } = conversation;
  const [panel, setPanel] = useState<Panel>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [inputNotice, setInputNotice] = useState('');
  const [failedSends, setFailedSends] = useState<Record<string, (SendFailure & { message: string }) | undefined>>({});
  const recognition = useRef<object | null>(null);
  const openingSpeechSettings = useRef(false);
  const composerInput = useRef<ComponentRef<typeof TextInput>>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [actorSpace, setActorSpace] = useState({ y: 0, height: 0 });
  const { top, bottom } = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const wideControls = width / fontScale < 290;
  const compactHeader = width / fontScale < 245;
  const companion = friends[friend];
  const text = pending ? companion.name + '의 답변을 기다리고 있어요…' : turn.text;
  const { speechStatus, muted, toggleMute, stopReading, speechError, readOnDevice, deviceSpeechFailed } = useBubbleSpeech(
    conversation.spokenReply, initialArchive.speechMuted === true, panel === null,
  );
  const key = friend + '/' + turn.topic;
  const draft = drafts[key] ?? '';
  const failed = failedSends[key];
  const canRetry = !!failed && draft.trim() === failed.message.trim();
  const bubbleNotice = failed?.error || notice;

  useEffect(() => () => { recognition.current = null; }, []);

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

  function closePanel() {
    recognition.current = null;
    setPanel(null);
  }

  function focusComposer() {
    const input = composerInput.current;
    // 재전송 화면은 먼저 안내와 작성한 글을 읽고, 수정할 때 입력칸을 누른다.
    if (!input || failed) return;
    // Android는 대화창이 보인 직후에도 키보드 연결을 이전 창에서 넘겨받는 중일 수 있다.
    if (Platform.OS === 'android') {
      setTimeout(() => { if (composerInput.current === input) input.focus(); }, 180);
    } else input.focus();
  }

  function openPanel(next: Exclude<Panel, null>, instruction = '') {
    recognition.current = null;
    stopReading();
    setInputNotice(instruction);
    if (next === 'account') conversation.cancel();
    setPanel(next);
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

  async function startDictation() {
    if (recognition.current || pending) return;
    const request = {};
    recognition.current = request;
    stopReading();
    try {
      const words = await dictateKorean();
      if (recognition.current !== request || words === null) return;
      clearSendError();
      setDrafts(current => {
        const original = current[key]?.trimEnd();
        return { ...current, [key]: original ? original + ' ' + words : words };
      });
      setInputNotice('들린 내용을 확인하고 보내 주세요.');
    } catch (error) {
      if (recognition.current !== request) return;
      setInputNotice(error instanceof Error ? error.message : '음성 입력을 사용할 수 없어요. 글자로 써 주세요.');
    } finally {
      if (recognition.current === request) recognition.current = null;
    }
    setPanel('keyboard');
  }

  function topicButton(topic: Topic) {
    return <TopicButton topic={topic} selected={turn.topic === topic} wide={wideControls} onSelect={selectTopic} />;
  }

  const voiceLabel = Platform.select({ android: '말로 입력', ios: '받아쓰기', default: '글로 대화' });
  function startInput() {
    if (Platform.OS === 'android') return void startDictation();
    const instruction = Platform.OS === 'ios' ? '키보드의 마이크를 눌러 말씀해 주세요. 글자로 써서 보내셔도 돼요.' : '';
    openPanel('keyboard', instruction);
  }

  const voiceButton = (
    <Pressable accessibilityRole="button" accessibilityLabel={voiceLabel} disabled={!!pending} onPress={startInput}
      style={({ pressed }) => [styles.mic, wideControls && styles.wideMic, pressed && styles.pressed]}>
      <Icon name={Platform.OS === 'web' ? 'keyboard' : 'mic'} color="#fff" size={31} />
      <Text style={styles.micLabel}>{voiceLabel}</Text>
    </Pressable>
  );

  return (
    <>
      <SafeAreaView style={styles.page} accessibilityElementsHidden={!!panel}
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
          <Pressable accessibilityRole="button" accessibilityLabel={companion.name + ', 말동무 선택'} onPress={() => openPanel('friends')}
            style={({ pressed }) => [styles.friendPicker, pressed && styles.pressed]}>
            {!compactHeader && <Image source={companion.portrait} style={styles.smallPortrait} contentFit="contain" />}
            <View style={styles.pickerName}>
              {companion.name.split(' ').map(word => <Text key={word} style={styles.pickerLabel}>{word}</Text>)}
            </View>
            <Icon name="down" size={16} color={colors.green} />
          </Pressable>
        </View>
        <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={styles.scrollContent} bounces={false}>
          <View style={[styles.scene, { minHeight: 490 + bottom }]}>
            <SceneArtwork friend={friend} turn={turn} listening={!!pending}
              speaking={speechStatus === 'speaking'} paused={panel !== null} actorSpace={actorSpace} />
            <View style={styles.bubbleArea}>
              <View style={styles.bubbleTail} />
              <View style={styles.bubble}>
                <View style={styles.bubbleCopy} accessibilityLiveRegion="polite">
                  <Text style={styles.quote}>{text}</Text>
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
                <Pressable accessibilityRole="switch" accessibilityLabel="답변 음성" aria-checked={!muted}
                  accessibilityHint={muted ? '다음 답변부터 음성을 켭니다.' : '음소거하고 재생 중인 답변을 멈춥니다.'}
                  onPress={() => conversation.rememberMute(toggleMute())}
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
                  <Icon name={muted ? 'muted' : 'speaker'} color={colors.green} />
                </Pressable>
              </View>
            </View>
            <View style={{ flex: 1, minHeight: 240, alignSelf: 'stretch' }} pointerEvents="none"
              onLayout={({ nativeEvent: { layout } }) => setActorSpace({ y: layout.y, height: layout.height })} />
            <View style={[styles.dock, { marginBottom: Math.max(14, bottom + 4) }]}>
              <View style={[styles.controls, wideControls && styles.stackedControls]}>
                {wideControls && voiceButton}
                <View style={[styles.column, wideControls && styles.topicRow]}>{topicButton('말동무')}{topicButton('끝말잇기')}</View>
                {!wideControls && voiceButton}
                <View style={[styles.column, wideControls && styles.topicRow]}>{topicButton('건강정보')}{topicButton('유머')}</View>
              </View>
              <View style={styles.dockActions}>
                <Pressable accessibilityRole="button" onPress={pending ? cancelReply : () => openPanel('keyboard')}
                style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                <Icon name={pending ? 'stop' : 'keyboard'} size={19} color={colors.green} />
                  <Text style={styles.keyboardLabel}>{pending ? '답변 기다리기 취소' : canRetry ? '작성한 글 보기' : '글자로 쓰기'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => openPanel('history')}
                  style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                  <Text style={styles.keyboardLabel}>이전 대화</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => openPanel('account')} style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                  <Text style={styles.keyboardLabel}>내 계정</Text>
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
            {panel === 'account' && <ScrollView><AccountPanel user={user} /></ScrollView>}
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
              <MessageComposer inputRef={composerInput} draft={draft} onChange={changeDraft} onSend={() => void send(draft)}
                error={failed?.error} notice={inputNotice}
                onDeviceReply={canRetry ? () => void send(draft, true) : undefined}
                preferDevice={failed?.preferDevice}
                onDictate={Platform.OS === 'android' ? startDictation : undefined}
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
