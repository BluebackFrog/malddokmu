import { Image, useImage } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useFrameCallback, useSharedValue, type FrameInfo } from 'react-native-reanimated';

import { breathingScale, fitRestingScene } from './characterMotion';
import { friends, type FriendId } from './conversation';

type SceneProps = {
  friend: FriendId; listening: boolean; speaking: boolean; paused: boolean;
  actorSpace: { y: number; height: number };
};

function useMotionEnabled() {
  const [reduced, setReduced] = useState(true);
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    let initial = true;
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      initial = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (initial) setReduced(value); });
    const state = AppState.addEventListener('change', value => setActive(value === 'active'));
    return () => { initial = false; motion.remove(); state.remove(); };
  }, []);
  return active && !reduced;
}

function RestingCompanion({ friend, layout, moving, engaged }: {
  friend: FriendId; layout: ReturnType<typeof fitRestingScene>; moving: boolean; engaged: boolean;
}) {
  const room = useImage(friends[friend].room);
  const character = useImage(friends[friend].resting);
  const phase = useSharedValue(0);
  const duration = engaged ? 4400 : 5400;
  const clock = useFrameCallback(useCallback(({ timeSincePreviousFrame }: FrameInfo) => {
    'worklet';
    if (timeSincePreviousFrame !== null) {
      phase.set((phase.get() + Math.min(timeSincePreviousFrame, 64) / duration) % 1);
    }
  }, [duration, phase]), false);
  const ready = !!room && !!character && layout.actor.height > 0;
  useEffect(() => {
    clock.setActive(moving && ready);
    return () => clock.setActive(false);
  }, [clock, moving, ready]);
  const height = layout.actor.height;
  const breath = useAnimatedStyle(() => ({ transform: [{ scaleY: breathingScale(phase.get(), height) }] }));

  if (!room || !character) return null;
  return (
    <>
      <Image source={room} accessible={false} contentFit="fill" style={[styles.placed, layout.room]} />
      <View style={[StyleSheet.absoluteFill, styles.tint]} />
      {ready && <Animated.View style={[styles.placed, layout.actor, { transformOrigin: ['50%', layout.foot, 0] }, breath]}>
        <Image source={character} accessible={false} contentFit="contain" style={StyleSheet.absoluteFill} />
      </Animated.View>}
    </>
  );
}

export function SceneArtwork({ friend, listening, speaking, paused, actorSpace }: SceneProps) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const motion = useMotionEnabled();
  const companion = friends[friend];
  const layout = fitRestingScene(friend, size.width, size.height, actorSpace);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={companion.home + '의 ' + companion.name}
      pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scene]}
      onLayout={({ nativeEvent: { layout: { width, height } } }) => setSize({ width, height })}>
      <RestingCompanion key={friend} friend={friend} layout={layout} moving={motion && !paused} engaged={speaking || listening} />
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { overflow: 'hidden', backgroundColor: '#efe7d5' },
  placed: { position: 'absolute' },
  tint: { backgroundColor: 'rgba(32, 41, 55, 0.075)' },
});
