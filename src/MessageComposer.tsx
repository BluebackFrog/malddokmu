import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { KoreanText as Text } from './KoreanText';
import { chatTextLength, maxInputLength as limit } from './chat';

import { Icon } from './Icons';
import { colors, styles } from './styles';

type Props = {
  guest: boolean;
  inputRef: RefObject<ComponentRef<typeof TextInput> | null>;
  draft: string;
  placeholder: string;
  notice?: string;
  error?: string;
  onChange: (draft: string) => void;
  onSend: () => void;
  onDeviceReply?: () => void;
  preferDevice?: boolean;
  onNewRound?: () => void;
  onDictate: () => void;
  onDownloadSpeechPack?: () => void;
  onOpenVoiceSettings?: () => void;
  recoveryBusy?: boolean;
  dictationState: 'idle' | 'preparing' | 'listening' | 'finishing';
};

const inputHeight = 88;

export function MessageComposer({ guest, inputRef, draft, placeholder, notice, error, onChange, onSend, onNewRound, onDictate, dictationState, onDeviceReply, preferDevice, onDownloadSpeechPack, onOpenVoiceSettings, recoveryBusy }: Props) {
  const [visibleHeight, setVisibleHeight] = useState(0);
  const [bodyHeight, setBodyHeight] = useState(0);
  const [actionHeight, setActionHeight] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  // 키보드 위에 입력할 자리까지 남는 경우에만 하단 버튼을 고정한다.
  const scrollActions = bodyHeight > 0 && bodyHeight - actionHeight - styles.composeActions.marginTop < inputHeight;
  useEffect(() => {
    if (!scrollActions || !keyboardOpen) return;
    // 오류 아래의 입력칸을 눌렀다면 키보드가 열린 뒤 새 위치의 입력칸을 보여 준다.
    const frame = requestAnimationFrame(() => scroll.current?.scrollTo({ y: 0, animated: false }));
    return () => cancelAnimationFrame(frame);
  }, [keyboardOpen, scrollActions]);
  const length = chatTextLength(draft.trim());
  const excess = Math.max(0, length - limit);
  const dictating = dictationState !== 'idle';
  const dictationBusy = dictationState === 'preparing' || dictationState === 'finishing';
  const dictationLabel = dictating ? '받아쓰기 마치기' : onOpenVoiceSettings ? '다시 받아쓰기' : length ? '이어서 말하기' : '받아쓰기';
  const disabled = dictating || length === 0 || excess > 0;
  const deviceFirst = !!onDeviceReply && preferDevice;
  const actionLabel = deviceFirst ? '기기 답변 보기' : onDeviceReply ? '다시 보내기' : '보내기';
  function hideKeyboard() {
    const input = inputRef.current;
    if (!input || input.isFocused()) {
      Keyboard.dismiss();
      return;
    }
    // Android에서는 입력창을 재배치한 직후에 키보드만 열린 채 포커스가 풀리기도 한다.
    input.focus();
    requestAnimationFrame(() => { if (inputRef.current === input) input.blur(); });
  }
  const errorMessage = !!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.inputError}>{error}</Text>;
  const actions = (
    <View style={styles.composeActions} onLayout={({ nativeEvent }) => setActionHeight(nativeEvent.layout.height)}>
      {onDeviceReply && !dictating && <Pressable accessibilityRole="button" onPress={deviceFirst ? onSend : onDeviceReply}
        style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
        <Text style={styles.keyboardLabel}>{deviceFirst ? '다시 보내기' : '기기 답변 보기'}</Text>
      </Pressable>}
      {onNewRound && !dictating && <Pressable accessibilityRole="button" accessibilityLabel="끝말잇기 새 판 시작"
        onPress={onNewRound} style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
        <Text style={styles.keyboardLabel}>새 판</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
        accessibilityLabel={excess ? `${actionLabel}, ${excess}자 줄여 주세요` : actionLabel}
        onPress={deviceFirst ? onDeviceReply : onSend} style={({ pressed }) => [styles.submit, disabled && styles.disabled, pressed && styles.pressed]}>
        <Text style={styles.submitLabel}>{excess ? `${excess}자 줄여 주세요` : actionLabel}</Text>
      </Pressable>
    </View>
  );
  return (
    <View style={styles.composerScroll} onLayout={({ nativeEvent }) => setBodyHeight(nativeEvent.layout.height)}>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" bounces={false} style={styles.composerScroll}
        onLayout={({ nativeEvent }) => setVisibleHeight(nativeEvent.layout.height)}>
        {!scrollActions && errorMessage}
        <View style={styles.composerInputRow}>
          <TextInput ref={inputRef} accessibilityLabel="보낼 이야기" multiline lineBreakStrategyIOS="hangul-word" textBreakStrategy="balanced"
            editable={!dictating} value={draft} onChangeText={onChange}
            placeholder={placeholder} placeholderTextColor="#75796e" style={[styles.input, scrollActions && styles.shortInput, {
              minHeight: Math.min(inputHeight, visibleHeight || inputHeight), maxHeight: Math.min(148, visibleHeight || 148),
            }]} />
          {scrollActions && keyboardOpen && Platform.OS !== 'web' && <Pressable accessibilityRole="button" accessibilityLabel="키보드 내리기"
            onPress={hideKeyboard} style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
            <Icon name="hideKeyboard" color={colors.green} />
          </Pressable>}
        </View>
        {length >= limit - 20 && <Text accessibilityLiveRegion="polite" style={styles.characterCount}>
          {length} / {limit}자
        </Text>}
        {scrollActions && errorMessage}
        {notice && <Text accessibilityLiveRegion="polite" style={styles.caption}>{notice}</Text>}
        {onDownloadSpeechPack && <Pressable accessibilityRole="button" disabled={recoveryBusy} onPress={onDownloadSpeechPack}
          style={({ pressed }) => [styles.keyboardButton, recoveryBusy && styles.disabled, pressed && styles.pressed]}>
          <Text style={styles.keyboardLabel}>한국어 음성 팩 설치</Text>
        </Pressable>}
        {onOpenVoiceSettings && <Pressable accessibilityRole="button" disabled={recoveryBusy} onPress={onOpenVoiceSettings}
          style={({ pressed }) => [styles.keyboardButton, recoveryBusy && styles.disabled, pressed && styles.pressed]}>
          <Text style={styles.keyboardLabel}>음성 입력 설정 열기</Text>
        </Pressable>}
        <Text style={styles.inputNotice}>{guest ? '손님 대화는 이 브라우저에 저장돼요.' : '보낸 말과 답변은 운영자의 비공개 기록표에 저장돼요.'}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={dictationLabel} disabled={dictationBusy}
          accessibilityState={{ disabled: dictationBusy }} onPress={onDictate}
          style={({ pressed }) => [styles.sentToggle, dictationBusy && styles.disabled, pressed && styles.pressed]}>
          <Icon name={dictating ? 'stop' : 'mic'} color={colors.green} size={18} />
          <Text style={styles.keyboardLabel}>{dictationLabel}</Text>
        </Pressable>
        {scrollActions && actions}
      </ScrollView>
      {!scrollActions && actions}
    </View>
  );
}
