import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { chatTextLength, maxInputLength as limit } from './chat';

import { Icon } from './Icons';
import { colors, styles } from './styles';

type Props = {
  draft: string;
  placeholder: string;
  notice?: string;
  onChange: (draft: string) => void;
  onSend: () => void;
  onDeviceReply?: () => void;
  onNewRound?: () => void;
  onDictate?: () => void;
};

export function MessageComposer({ draft, placeholder, notice, onChange, onSend, onNewRound, onDictate, onDeviceReply }: Props) {
  const length = chatTextLength(draft.trim());
  const disabled = length === 0 || length > limit;
  return (
    <>
      <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={styles.composerScroll}>
        <TextInput accessibilityLabel="보낼 이야기" autoFocus multiline value={draft} onChangeText={onChange}
          placeholder={placeholder} placeholderTextColor="#75796e" style={styles.input} />
        {length >= limit - 20 && <Text accessibilityLiveRegion="polite" style={styles.characterCount}>
          {length} / {limit}자{length > limit && ` · ${length - limit}자 줄여 주세요.`}
        </Text>}
        <Text style={styles.inputNotice}>보낸 말과 답변은 운영자의 비공개 기록표에 저장돼요.</Text>
        {notice && <Text accessibilityLiveRegion="polite" style={styles.caption}>{notice}</Text>}
        {onDictate && <Pressable accessibilityRole="button" accessibilityLabel="입력창에서 말로 입력"
          onPress={onDictate} style={({ pressed }) => [styles.sentToggle, pressed && styles.pressed]}>
          <Icon name="mic" color={colors.green} size={18} />
          <Text style={styles.keyboardLabel}>{length ? '이어서 말하기' : '말로 입력'}</Text>
        </Pressable>}
      </ScrollView>
      <View style={styles.composeActions}>
        {onDeviceReply && <Pressable accessibilityRole="button" onPress={onDeviceReply}
          style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
          <Text style={styles.keyboardLabel}>기기 답변 보기</Text>
        </Pressable>}
        {onNewRound && <Pressable accessibilityRole="button" accessibilityLabel="끝말잇기 새 판 시작"
          onPress={onNewRound} style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
          <Text style={styles.keyboardLabel}>새 판</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
          onPress={onSend} style={({ pressed }) => [styles.submit, disabled && styles.disabled, pressed && styles.pressed]}>
          <Text style={styles.submitLabel}>{onDeviceReply ? '다시 보내기' : '보내기'}</Text>
        </Pressable>
      </View>
    </>
  );
}
