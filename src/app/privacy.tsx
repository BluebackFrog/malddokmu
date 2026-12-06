import { Link } from 'expo-router';
import type { GenerateMetadataFunction } from 'expo-router/server';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { KoreanText as Text } from '../KoreanText';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DataUseNotice } from '../DataUseNotice';
import { colors } from '../styles';

export const generateMetadata: GenerateMetadataFunction = () => ({ title: '개인정보 이용 안내 · 말똑무' });

export default function PrivacyScreen() {
  return <SafeAreaView style={styles.page}>
    <View style={styles.frame}>
      <Link href={Platform.OS === 'web' ? '/member' : '/'} dismissTo style={styles.back}>말똑무로 돌아가기</Link>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={styles.title}>개인정보 이용 안내</Text>
        <DataUseNotice />
      </ScrollView>
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  frame: { flex: 1, width: '100%', maxWidth: 680, alignSelf: 'center' },
  back: { alignSelf: 'flex-start', paddingHorizontal: 20, paddingVertical: 14, color: colors.green, fontSize: 17, fontWeight: '600' },
  content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32, gap: 24 },
  title: { color: colors.ink, fontSize: 27, fontWeight: '700' },
});
