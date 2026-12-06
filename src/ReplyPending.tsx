import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { KoreanText as Text } from './KoreanText';
import { colors } from './styles';

export function ReplyPending({ name }: { name: string }) {
  const label = name + '의 답변을 기다리고 있어요';
  return <View accessible accessibilityLabel={label} accessibilityLiveRegion="polite" accessibilityState={{ busy: true }}
    style={styles.row}>
    <ActivityIndicator accessible={false} color={colors.green} size="small" />
    <Text style={styles.label}>{label}</Text>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  label: { flexShrink: 1, fontSize: 20, lineHeight: 29, color: '#586754' },
});
