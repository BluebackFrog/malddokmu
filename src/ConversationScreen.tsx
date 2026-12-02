import { Image } from 'expo-image';
import { useEffect, useReducer, useRef, useState, type ComponentRef } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { exampleInput, friends, type FriendId, type Topic } from './conversation';
import { activeChat, createSession, updateSession } from './conversationSession';
import { ConversationHistory } from './ConversationHistory';
import { getLocalModelConfig, requestLocalReply } from './localModel';
import { colors, styles } from './styles';
import { Icon } from './Icons';
import { SceneArtwork } from './SceneArtwork';
import { useBubbleSpeech } from './useBubbleSpeech';
import { dictateKorean } from './dictation';
import { MessageComposer } from './MessageComposer';
import { savePreferredFriend } from './preferredFriend';

function TopicButton({ topic, selected, onSelect }: { topic: Topic; selected: boolean; onSelect: (topic: Topic) => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onSelect(topic)}
      style={({ pressed }) => [styles.topic, selected && styles.selectedTopic, pressed && styles.pressed]}>
      <Text style={[styles.topicLabel, selected && styles.selectedLabel]}>{topic}</Text>
    </Pressable>
  );
}

type Panel = 'friends' | 'keyboard' | 'history' | null;
const friendIds = Object.keys(friends) as FriendId[];

export function ConversationScreen({ initialFriend }: { initialFriend: FriendId }) {
  const [session, dispatch] = useReducer(updateSession, initialFriend, createSession);
  const [model] = useState(getLocalModelConfig);
  const { friend, pending } = session;
  const { turn, exchanges, source } = activeChat(session);
  const [panel, setPanel] = useState<Panel>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [practice, setPractice] = useState(false);
  const [showSent, setShowSent] = useState(false);
  const [notice, setNotice] = useState<string>();
  const recognition = useRef<object | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [stage, setStage] = useState<{ y: number; height: number }>();
  const { bottom } = useSafeAreaInsets();
  const { fontScale, width } = useWindowDimensions();
  const compactHeader = width / fontScale < 240;
  const narrowControls = width / fontScale < 185;
  const companion = friends[friend];
  const text = practice ? '“' + exampleInput(turn) + '”' : pending ? '답변을 생각하고 있어요…' : turn.text;
  const { speaking, readBubble, stopReading } = useBubbleSpeech(text);
  const conversationKey = friend + '/' + turn.topic;
  const draft = drafts[conversationKey] ?? '';
  const longSent = !!turn.sent && (turn.sent.length > 40 || turn.sent.includes('\n'));
  const voiceInput = Platform.OS === 'android' && !practice;
  const micLabel = practice ? '예시 답변' : voiceInput ? '말로 입력' : '대화 연습';

  useEffect(() => () => { recognition.current = null; }, []);

  useEffect(() => {
    if (!pending || !model) return;
    const controller = new AbortController();
    void requestLocalReply(model, { ...pending, signal: controller.signal }).then(
      text => { if (!controller.signal.aborted) dispatch({ type: 'finish', request: pending, text }); },
      () => { if (!controller.signal.aborted) dispatch({ type: 'finish', request: pending }); },
    );
    return () => controller.abort();
  }, [model, pending]);

  function setDraft(value: string) {
    setDrafts(current => ({ ...current, [conversationKey]: value }));
  }

  function showReply() {
    setShowSent(false);
    scroll.current?.scrollTo({ y: 0, animated: false });
  }

  function selectTopic(topic: Topic) {
    recognition.current = null;
    stopReading();
    setPractice(false);
    dispatch({ type: 'topic', topic });
    showReply();
  }

  function selectFriend(id: FriendId) {
    recognition.current = null;
    setPanel(null);
    if (id === friend) return;
    stopReading();
    dispatch({ type: 'friend', friend: id });
    savePreferredFriend(id);
    setPractice(false);
    showReply();
  }

  function send(message: string, fromPractice = false) {
    const clean = message.trim();
    if (!clean) return;
    stopReading();
    dispatch({ type: 'send', message: clean, modelEnabled: !!model, practice: fromPractice });
    setPractice(false);
    setPanel(null);
    showReply();
  }

  function submitDraft() {
    send(draft);
    setDraft('');
  }

  function openPanel(which: Exclude<Panel, null>) {
    recognition.current = null;
    setNotice(undefined);
    stopReading();
    setPractice(false);
    setPanel(which);
  }

  function togglePractice() {
    recognition.current = null;
    stopReading();
    dispatch({ type: 'useDeviceReply' });
    setPractice(value => !value);
    showReply();
  }

  async function startDictation() {
    if (recognition.current) return;
    const request = {};
    recognition.current = request;
    stopReading();
    try {
      const words = await dictateKorean();
      if (recognition.current !== request) return;
      if (words) {
        setDrafts(current => {
          const previous = current[conversationKey]?.trimEnd();
          return { ...current, [conversationKey]: previous ? previous + ' ' + words : words };
        });
        setNotice('들린 내용을 확인하고 보내 주세요.');
      } else {
        setNotice('받아쓴 내용이 없어요. 글자로 써도 좋아요.');
      }
    } catch (error) {
      if (recognition.current !== request) return;
      setNotice(error instanceof Error ? error.message : '음성 입력을 사용할 수 없어요. 글자로 써 주세요.');
    } finally {
      if (recognition.current === request) recognition.current = null;
    }
    setPanel('keyboard');
  }

  function topicButton(topic: Topic) {
    return <TopicButton topic={topic} selected={turn.topic === topic} onSelect={selectTopic} />;
  }

  const mainAction = (
    <Pressable accessibilityRole="button" accessibilityLabel={practice ? '예시 답변 보기' : voiceInput ? '말로 입력' : '예시로 대화 연습'}
      onPress={practice ? () => send(exampleInput(turn), true) : voiceInput ? startDictation : togglePractice}
      style={({ pressed }) => [styles.mic, narrowControls && styles.wideMic, practice && styles.micActive, pressed && styles.pressed]}>
      <Icon name={practice ? 'check' : voiceInput ? 'mic' : 'chat'} color="#fff" size={31} />
      <Text style={styles.micLabel}>{!narrowControls && fontScale > 1.3 ? micLabel.replace(' ', '\n') : micLabel}</Text>
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.page} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <View style={styles.brand}>
          {!compactHeader && <Image
            source={require('../assets/brand-grandparents.webp')}
            style={styles.brandMark}
            contentFit="cover"
            accessible={false}
          />}
          <Text accessibilityRole="header" accessibilityLabel="말똑무" style={styles.logo}>
            말<Text style={styles.logoAccent}>똑</Text>무
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={companion.name + ', 말동무 선택'} onPress={() => openPanel('friends')}
          style={({ pressed }) => [styles.friendPicker, pressed && styles.pressed]}>
          <Image source={companion.portrait} style={styles.smallPortrait} contentFit="contain" />
          <Text style={styles.pickerLabel}>{narrowControls ? companion.name.replace(' ', '\n') : companion.name}</Text>
          <Icon name="down" size={16} color={colors.green} />
        </Pressable>
      </View>
      <ScrollView ref={scroll} style={styles.scroll} contentContainerStyle={styles.scrollContent} bounces={false}>
        <View style={styles.scene}>
          <SceneArtwork friend={friend} pose={practice || pending ? 'listen' : turn.pose}
            reply={pending ? undefined : exchanges.at(-1)} attentive={practice || !!pending || speaking}
            paused={panel !== null} stage={stage} />
          <View style={styles.bubbleArea}>
            <View style={styles.bubbleTail} />
            <View style={styles.bubble}>
              <View style={styles.bubbleCopy} accessibilityLiveRegion="polite">
                {practice ? <Text style={styles.caption}>대화 연습 · 예시</Text>
                  : turn.sent && !longSent && <Text style={styles.caption}>나 · {turn.sent}</Text>}
                <Text style={styles.quote}>{text}</Text>
                {!practice && (pending
                  ? <Pressable accessibilityRole="button" onPress={() => dispatch({ type: 'useDeviceReply' })}
                      style={({ pressed }) => [styles.sentToggle, pressed && styles.pressed]}>
                      <Text style={styles.keyboardLabel}>기본 답변 보기</Text>
                    </Pressable>
                  : source === 'unavailable' ? <Text style={styles.caption}>기본 답변</Text>
                  : source === 'model' && <Text style={styles.caption}>로컬 AI 답변</Text>)}
                {!practice && longSent && <>
                  <Pressable accessibilityRole="button" accessibilityState={{ expanded: showSent }}
                    onPress={() => setShowSent(value => !value)} style={({ pressed }) => [styles.sentToggle, pressed && styles.pressed]}>
                    <Text style={styles.keyboardLabel}>{showSent ? '내가 보낸 글 접기' : '내가 보낸 글 보기'}</Text>
                    <Icon name={showSent ? 'up' : 'down'} size={16} color={colors.green} />
                  </Pressable>
                  {showSent && <Text style={styles.caption}>{turn.sent}</Text>}
                </>}
              </View>
              <Pressable accessibilityRole="button" disabled={!!pending} accessibilityState={{ disabled: !!pending }}
                accessibilityLabel={speaking ? '읽기 중지' : '말풍선 읽어주기'} onPress={readBubble}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
                <Icon name={speaking ? 'stop' : 'speaker'} color={colors.green} />
              </Pressable>
            </View>
          </View>
          <View style={[styles.stage, narrowControls && styles.compactStage]} onLayout={({ nativeEvent: { layout: { y, height } } }) => {
            setStage(previous => previous?.y === y && previous.height === height ? previous : { y, height });
          }} />
          <View style={[styles.dock, { marginBottom: Math.max(14, bottom + 4) }]}>
            <View style={styles.controls}>
              <View style={styles.column}>{topicButton('말동무')}{topicButton('끝말잇기')}</View>
              {!narrowControls && mainAction}
              <View style={styles.column}>{topicButton('건강정보')}{topicButton('유머')}</View>
            </View>
            {narrowControls && mainAction}
            <View style={styles.dockActions}>
              <Pressable accessibilityRole="button" onPress={() => openPanel('keyboard')}
                style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                {!narrowControls && <Icon name="keyboard" size={19} color={colors.green} />}
                <Text style={styles.keyboardLabel}>글자로 쓰기</Text>
              </Pressable>
              {Platform.OS === 'android' && <Pressable accessibilityRole="button"
                accessibilityLabel={practice ? '연습 취소' : '예시로 대화 연습'} onPress={togglePractice}
                style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                <Text style={styles.keyboardLabel}>{practice ? '연습 취소' : '대화 연습'}</Text>
              </Pressable>}
              {exchanges.length > 0 && !pending && <Pressable accessibilityRole="button" onPress={() => openPanel('history')}
                style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                <Text style={styles.keyboardLabel}>이전 대화</Text>
              </Pressable>}
            </View>
          </View>
        </View>
      </ScrollView>
      <Modal visible={panel !== null} transparent animationType="fade" onRequestClose={() => setPanel(null)}>
        <KeyboardAvoidingView style={[styles.overlay, panel === 'keyboard' && styles.composerOverlay]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
            style={styles.backdrop} onStartShouldSetResponder={() => true} onResponderRelease={() => setPanel(null)} />
          <View style={[styles.sheet, panel === 'keyboard' ? styles.composer : { paddingBottom: Math.max(bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={styles.sheetTitle}>{panel === 'friends' ? '말동무 선택' :
                panel === 'history' ? '이전 대화' : notice ? '보낼 이야기' : '글자로 쓰기'}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="닫기" onPress={() => setPanel(null)} style={styles.iconButton}>
                <Icon name="close" color={colors.ink} />
              </Pressable>
            </View>
            {panel === 'friends' ? <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
              {friendIds.map(id => (
                <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: id === friend }}
                  onPress={() => selectFriend(id)} style={({ pressed }) => [styles.friendRow, pressed && styles.pressed]}>
                  <Image source={friends[id].portrait} style={styles.portrait} contentFit="contain" />
                  <View style={styles.friendText}><Text style={styles.friendName}>{friends[id].name}</Text>
                    <Text style={styles.friendDescription}>{friends[id].description}</Text></View>
                  {id === friend && <Icon name="check" color={colors.green} />}
                </Pressable>
              ))}
            </ScrollView> : panel === 'history' ? <ConversationHistory exchanges={exchanges} friendName={companion.name} /> : panel === 'keyboard' && <MessageComposer
              draft={draft} onChange={setDraft} onSend={submitDraft} notice={notice}
              onNewRound={turn.topic === '끝말잇기' && (turn.usedWords?.length ?? 0) > 1 && !draft.trim() ? () => send('새 판') : undefined}
              placeholder={turn.topic === '끝말잇기' ? '‘' + turn.word.slice(-1) + '’로 시작하는 단어' : '하고 싶은 이야기를 써 주세요.'}
            />}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
