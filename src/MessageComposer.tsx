import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { styles } from './styles';

type Props = {
  draft: string;
  placeholder: string;
  notice?: string;
  onChange: (draft: string) => void;
  onSend: () => void;
  onNewRound?: () => void;
};

const limit = 160;

export function MessageComposer({ draft, placeholder, notice, onChange, onSend, onNewRound }: Props) {
  const length = Array.from(draft.trim().normalize('NFC')).length;
  const disabled = length === 0 || length > limit;
  return (
    <ScrollView keyboardShouldPersistTaps="handled" bounces={false} style={styles.composerBody}>
      {notice && <Text accessibilityLiveRegion="polite" style={styles.caption}>{notice}</Text>}
      <TextInput accessibilityLabel="보낼 이야기" autoFocus multiline value={draft} onChangeText={onChange}
        placeholder={placeholder} placeholderTextColor="#75796e" style={styles.input} />
      {length >= limit - 20 && <Text accessibilityLiveRegion="polite" style={styles.characterCount}>
        {length > limit ? '160자 안으로 줄여 주세요. ' : ''}{length} / {limit}자
      </Text>}
      <View style={styles.composeActions}>
        {onNewRound && <Pressable accessibilityRole="button" accessibilityLabel="끝말잇기 새 판 시작"
          onPress={onNewRound} style={({ pressed }) => [styles.keyboardButton, pressed && styles.pressed]}>
          <Text style={styles.keyboardLabel}>새 판</Text>
        </Pressable>}
        <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }}
          onPress={onSend} style={({ pressed }) => [styles.submit, disabled && styles.disabled, pressed && styles.pressed]}>
          <Text style={styles.submitLabel}>보내기</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
