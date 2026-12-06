import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { KoreanText as Text } from './KoreanText';
import { Icon } from './Icons';
import { colors } from './styles';
import type { useVoiceSettings } from './useVoiceSettings';

export function SoundSettings({ voice }: { voice: ReturnType<typeof useVoiceSettings> }) {
  const percent = Math.round(voice.volume * 100);

  function volumeButton(increase: boolean) {
    const disabled = increase ? percent >= 100 : percent <= 0;
    return <Pressable accessibilityRole="button" accessibilityLabel={increase ? '음량 높이기' : '음량 줄이기'}
      accessibilityState={{ disabled }} disabled={disabled}
      onPress={() => voice.setVolume(Math.max(0, Math.min(100, percent + (increase ? 10 : -10))) / 100)}
      style={({ pressed }) => [styles.step, disabled && styles.disabled, pressed && styles.pressed]}>
      <Icon name={increase ? 'plus' : 'minus'} color={colors.green} />
    </Pressable>;
  }

  return <View style={styles.section}>
    <View style={styles.switchRow}>
      <Text style={styles.label}>답변 자동 읽기</Text>
      <Switch accessibilityLabel="답변 자동 읽기" value={voice.autoRead}
        onValueChange={voice.setAutoRead} trackColor={{ true: colors.green }} />
    </View>
    <View style={styles.volume}>
      <Text style={styles.label}>답변 음량</Text>
      <View style={styles.controls}>
        {volumeButton(false)}
        <Text accessibilityLiveRegion="polite" accessibilityLabel={`음량 ${percent}퍼센트`} style={styles.value}>{percent}%</Text>
        {volumeButton(true)}
      </View>
    </View>
    {!!voice.error && <Text accessibilityRole="alert" style={styles.error}>{voice.error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: 20, paddingTop: 8, paddingBottom: 22, marginBottom: 18, borderBottomWidth: 1, borderColor: colors.line },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 50 },
  label: { flexShrink: 1, fontSize: 21, fontWeight: '600', color: colors.ink },
  volume: { gap: 10 },
  controls: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 12 },
  value: { minWidth: 76, textAlign: 'center', fontSize: 22, fontWeight: '600', fontVariant: ['tabular-nums'], color: colors.ink },
  step: { width: 50, height: 50, borderRadius: 12, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.38 },
  pressed: { backgroundColor: '#e6ecd7' },
  error: { color: '#984037', fontSize: 18 },
});
