import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { colors } from './styles';

// 네이티브 시작 화면과 로고 크기·위치를 맞춰 첫 화면 전환을 자연스럽게 한다.
const logoSize = Platform.OS === 'android' ? 184 : 216;

export function StartupScreen() {
  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <View style={styles.logoArea}>
        <Image
          source={require('../assets/brand-launch.png')}
          style={StyleSheet.absoluteFill}
          contentFit="contain"
          accessible
          accessibilityLabel="말똑무"
        />
        <ActivityIndicator
          style={styles.spinner}
          color={colors.accent}
          accessibilityLabel="불러오는 중"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper },
  logoArea: { width: logoSize, height: logoSize, alignItems: 'center' },
  spinner: { position: 'absolute', top: '64%' },
});
