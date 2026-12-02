import * as Linking from 'expo-linking';
import { Image } from 'expo-image';
import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';
import {
  Alert, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput,
  useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatServiceError, chatTextLength, maxChatMessages, maxInputLength, requestReply, type ChatMessage } from './chat';
import { answer, exampleInput, friends, greetingTurn, startTopic, type FriendId, type Topic, type Turn } from './conversation';
import { newHistoryId } from './history/device';
import { useHistorySync } from './history/useHistorySync';
import type { ConversationRecord } from './history/types';
import { colors, styles } from './styles';
import { Icon } from './Icons';
import { SceneArtwork } from './SceneArtwork';

function TopicButton({ topic, selected, wide, onSelect }: { topic: Topic; selected: boolean; wide: boolean; onSelect: (topic: Topic) => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={() => onSelect(topic)}
      style={({ pressed }) => [styles.topic, wide && styles.wideTopic, selected && styles.selectedTopic, pressed && styles.pressed]}>
      <Text style={[styles.topicLabel, selected && styles.selectedLabel]}>{topic}</Text>
    </Pressable>
  );
}

type Panel = 'friends' | 'keyboard' | null;
type Practice = { stage: 'prompt' | 'reply'; turn: Turn; example: string };
const friendIds = Object.keys(friends) as FriendId[];

export function ConversationScreen() {
  const [friend, setFriend] = useState<FriendId>('hodam');
  const [turn, setTurn] = useState(() => greetingTurn('hodam'));
  const [panel, setPanel] = useState<Panel>(null);
  const [draft, setDraft] = useState('');
  const [practice, setPractice] = useState<Practice | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [pending, setPending] = useState('');
  const [sendError, setSendError] = useState('');
  const { historyNotice, saveRecord } = useHistorySync();
  const conversationId = useRef<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const history = useRef<ChatMessage[]>([]);
  const speechId = useRef(0);
  const { width, fontScale } = useWindowDimensions();
  // 큰 글씨에서는 원형 버튼 양옆에 단어가 한 글자씩 줄바꿈된다. 두 열로 배치한다.
  const wideControls = width / fontScale < 290;
  const { top, bottom } = useSafeAreaInsets();
  const [actorSpace, setActorSpace] = useState({ y: 0, height: 0 });
  const draftLength = chatTextLength(draft.trim());
  const tooLong = draftLength > maxInputLength;
  const canSend = draftLength > 0 && !tooLong;
  const companion = friends[friend];
  const visibleTurn = practice?.turn ?? turn;
  let text = visibleTurn.text;
  if (practice?.stage === 'prompt') text = '“' + practice.example + '”';
  if (pending) text = companion.name + '의 답변을 기다리고 있어요…';

  useEffect(() => {
    return () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
      speechId.current++;
      void Speech.stop();
    };
  }, []);

  useEffect(() => {
    if (!panel || Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setPanel(null);
      return true;
    });
    return () => back.remove();
  }, [panel]);

  function stopReading() {
    speechId.current++;
    setSpeaking(false);
    void Speech.stop();
  }

  function readBubble() {
    if (speaking) {
      stopReading();
      return;
    }
    const id = speechId.current + 1;
    speechId.current = id;
    function finished() {
      if (speechId.current === id) setSpeaking(false);
    }
    setSpeaking(true);
    Speech.speak(text, {
      language: 'ko-KR', onDone: finished, onStopped: finished,
      onError: () => {
        if (speechId.current !== id) return;
        setSpeaking(false);
        Alert.alert('읽어주기를 실행할 수 없어요', '기기의 한국어 음성 설정을 확인해 주세요.');
      },
    });
  }

  function resetConversation() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    history.current = [];
    conversationId.current = null;
    setPending('');
    setSendError('');
    setDraft('');
    stopReading();
    setPractice(null);
  }

  function selectTopic(topic: Topic) {
    if (turn.topic === topic) return;
    resetConversation();
    setTurn(startTopic(friend, topic));
  }

  function selectFriend(id: FriendId) {
    setPanel(null);
    if (friend === id) return;
    resetConversation();
    setFriend(id);
    setTurn(greetingTurn(id));
  }

  function beginRecord(prompt: string, mode: ConversationRecord['mode']) {
    // 연습에서 보여준 말은 실제 사용자의 대화 기록과 구분한다.
    let id = conversationId.current;
    if (!id || mode === '연습') id = newHistoryId();
    if (mode === '일반') conversationId.current = id;
    return {
      id: newHistoryId(), conversationId: id,
      sentAt: new Date().toISOString(), topic: turn.topic, friend, mode, prompt,
    };
  }

  async function send(message: string) {
    const clean = message.trim();
    if (!clean || chatTextLength(clean) > maxInputLength || activeRequest.current) return;
    stopReading();
    setPractice(null);
    setPanel(null);
    setSendError('');
    const messages = history.current.concat(
      { role: 'assistant', content: turn.text },
      { role: 'user', content: clean },
    ).slice(-maxChatMessages);

    const base = beginRecord(clean, '일반');
    function record(status: ConversationRecord['status'], reply = '') {
      void saveRecord({ ...base, status, reply });
    }
    if (turn.topic === '끝말잇기') {
      const next = answer(friend, turn, clean);
      record('완료', next.text);
      setTurn(next);
      history.current = messages;
      setDraft('');
      return;
    }

    const controller = new AbortController();
    activeRequest.current = controller;
    setPending(clean);
    const timeout = setTimeout(() => controller.abort(), 65000);
    try {
      const { reply, sources } = await requestReply({ friend, topic: turn.topic, messages }, controller.signal);
      // 말동무나 주제가 바뀌었다면 이전 대화의 응답을 버린다.
      if (activeRequest.current !== controller) { record('취소'); return; }
      record('완료', reply);
      history.current = messages;
      setTurn({ ...turn, text: reply, sources, sent: clean, pose: turn.topic === '유머' ? 'wave' : 'relax' });
      setDraft('');
    } catch (error) {
      if (activeRequest.current !== controller) { record('취소'); return; }
      record('오류');
      let message = '대화 서버에 연결하지 못했어요. 연결을 확인하고 다시 보내 주세요.';
      if (controller.signal.aborted) message = '답변이 늦어지고 있어요. 다시 보내 주세요.';
      else if (error instanceof ChatServiceError) message = error.message;
      setSendError(message);
      setDraft(clean);
      setPanel('keyboard');
    } finally {
      clearTimeout(timeout);
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setPending('');
      }
    }
  }

  function openPanel(which: Exclude<Panel, null>) {
    stopReading();
    setPractice(null);
    setSendError('');
    setPanel(which);
  }

  function pressMic() {
    stopReading();
    if (practice?.stage === 'reply') {
      setPractice(null);
      return;
    }
    if (practice) {
      const next = answer(friend, practice.turn, practice.example);
      void saveRecord({ ...beginRecord(practice.example, '연습'), status: '완료', reply: next.text });
      setPractice({ ...practice, stage: 'reply', turn: next });
      return;
    }
    const example = exampleInput(turn);
    if (example) setPractice({ stage: 'prompt', turn, example });
    else openPanel('keyboard');
  }

  function cancelReply() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setDraft(pending);
    setPending('');
    openPanel('keyboard');
  }

  function topicButton(topic: Topic) {
    return <TopicButton topic={topic} selected={turn.topic === topic} wide={wideControls} onSelect={selectTopic} />;
  }

  let practiceLabel = '말하기 연습';
  if (practice?.stage === 'prompt') practiceLabel = '예시 답변 보기';
  if (practice?.stage === 'reply') practiceLabel = '연습 마치기';
  const practiceButton = (
    <Pressable accessibilityRole="button" accessibilityLabel={practiceLabel} disabled={!!pending} onPress={pressMic}
      style={({ pressed }) => [styles.mic, wideControls && styles.wideMic, !!practice && styles.micActive, pressed && styles.pressed]}>
      <Icon name={practice ? 'check' : 'mic'} color="#fff" size={31} />
      <Text style={styles.micLabel}>{practiceLabel}</Text>
    </Pressable>
  );

  return (
    <>
      <SafeAreaView style={styles.page} accessibilityElementsHidden={!!panel}
        importantForAccessibility={panel ? "no-hide-descendants" : "auto"} edges={['top', 'left', 'right']}>
        <View style={styles.header}>
          <View style={styles.brand}>
            <Image
              source={require('../assets/brand-grandparents.webp')}
              style={styles.brandMark}
              contentFit="cover"
              accessible={false}
            />
            <Text maxFontSizeMultiplier={1.35} accessibilityRole="header" accessibilityLabel="말똑무" style={styles.logo}>
              말<Text style={styles.logoAccent}>똑</Text>무
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={companion.name + ', 말동무 선택'} onPress={() => openPanel('friends')}
            style={({ pressed }) => [styles.friendPicker, pressed && styles.pressed]}>
            <Image source={companion.portrait} style={styles.smallPortrait} contentFit="contain" />
            <Text style={styles.pickerLabel}>{companion.name}</Text>
            <Icon name="down" size={16} color={colors.green} />
          </Pressable>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} bounces={false}>
          <View style={[styles.scene, { minHeight: 490 + bottom }]}>
            <SceneArtwork friend={friend} turn={visibleTurn} listening={practice?.stage === 'prompt' || !!pending}
              speaking={speaking} paused={panel !== null} actorSpace={actorSpace} />
            <View style={styles.bubbleArea}>
              <View style={styles.bubbleTail} />
              <View style={styles.bubble}>
                <View style={styles.bubbleCopy} accessibilityLiveRegion="polite">
                  {practice && <Text style={styles.caption}>{practice.stage === 'prompt' ? '말하기 연습 · 예시' : '연습 예시 · ' + practice.example}</Text>}
                  {!practice && (pending || turn.sent) && <Text style={styles.caption}>나 · {pending || turn.sent}</Text>}
                  <Text style={styles.quote}>{text}</Text>
                  {!pending && !practice && turn.sources?.map((source, index) => (
                    <Pressable key={source.url} accessibilityRole="link" accessibilityLabel={`출처 ${index + 1}, ${source.title}`}
                      onPress={() => {
                        Linking.openURL(source.url).catch(() => Alert.alert('출처를 열 수 없어요', '인터넷 연결을 확인해 주세요.'));
                      }} style={({ pressed }) => [styles.sourceButton, pressed && styles.pressed]}>
                      <Text numberOfLines={2} style={styles.sourceLink}>출처 {index + 1} · {source.title}</Text>
                    </Pressable>
                  ))}
                  {historyNotice && <Text accessibilityRole="alert" style={styles.notice}>{historyNotice}</Text>}
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={speaking ? '읽기 중지' : '말풍선 읽어주기'} disabled={!!pending} onPress={readBubble}
                  style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
                  <Icon name={speaking ? 'stop' : 'speaker'} color={colors.green} />
                </Pressable>
              </View>
            </View>
            <View style={{ flex: 1, minHeight: 240, alignSelf: 'stretch' }} pointerEvents="none"
              onLayout={({ nativeEvent: { layout } }) => setActorSpace({ y: layout.y, height: layout.height })} />
            <View style={[styles.dock, { marginBottom: Math.max(14, bottom + 4) }]}>
              <View style={[styles.controls, wideControls && styles.stackedControls]}>
                {wideControls && practiceButton}
                <View style={[styles.column, wideControls && styles.topicRow]}>{topicButton('말동무')}{topicButton('끝말잇기')}</View>
                {!wideControls && practiceButton}
                <View style={[styles.column, wideControls && styles.topicRow]}>{topicButton('건강정보')}{topicButton('유머')}</View>
              </View>
              <Pressable accessibilityRole="button" onPress={pending ? cancelReply : () => openPanel('keyboard')}
                style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
                <Icon name={pending ? 'stop' : 'keyboard'} size={19} color={colors.green} />
                <Text style={styles.keyboardLabel}>{pending ? '답변 기다리기 취소' : '글자로 쓰기'}</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
      {panel !== null &&
        <KeyboardAvoidingView accessibilityViewIsModal onAccessibilityEscape={() => setPanel(null)}
          style={[StyleSheet.absoluteFill, styles.overlay, panel === 'keyboard' && [styles.composerOverlay, { paddingTop: top }]]} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <Pressable accessible={false} style={styles.backdrop} onPress={() => setPanel(null)} />
          <View style={[styles.sheet, panel === 'keyboard' ? styles.composer : { paddingBottom: Math.max(bottom, 16) }]}>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={[styles.sheetTitle, wideControls && styles.compactSheetTitle]}>{panel === 'friends' ? '말동무 선택' : '글자로 쓰기'}</Text>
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
            </ScrollView> : panel === 'keyboard' && <>
              <ScrollView style={styles.composerScroll} keyboardShouldPersistTaps="handled" bounces={false}>
                <TextInput accessibilityLabel="보낼 이야기" autoFocus multiline value={draft}
                  onChangeText={value => {
                    setDraft(value);
                    if (sendError) setSendError('');
                  }}
                  placeholder={turn.topic === '끝말잇기' ? '‘' + turn.word.slice(-1) + '’로 시작하는 단어' : '이야기를 입력하세요'}
                  placeholderTextColor="#75796e" style={styles.input} />
                {tooLong && <Text accessibilityRole="alert" style={styles.inputNotice}>한 번에 {maxInputLength}자까지 보낼 수 있어요. {draftLength - maxInputLength}자 줄여 주세요.</Text>}
                {!!sendError && !tooLong && <Text accessibilityRole="alert" style={styles.inputNotice}>{sendError}</Text>}
                <Text style={styles.inputNotice}>보낸 말과 답변은 운영자의 비공개 기록표에 저장돼요.</Text>
              </ScrollView>
              <Pressable accessibilityRole="button" disabled={!canSend} accessibilityState={{ disabled: !canSend }}
                onPress={() => void send(draft)} style={({ pressed }) => [styles.submit, !canSend && styles.disabled, pressed && styles.pressed]}>
                <Text style={styles.submitLabel}>{sendError ? '다시 보내기' : '보내기'}</Text>
              </Pressable>
            </>}
          </View>
        </KeyboardAvoidingView>}
    </>
  );
}
