import { Image, useImage } from 'expo-image';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';

import { fitRestingScene } from './characterMotion';
import { RestingCharacter } from './RestingCharacter';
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

function CompanionRoom({ friend, speaking, listening, moving, layout }: Pick<SceneProps, 'friend' | 'speaking' | 'listening'> & {
  moving: boolean; layout: ReturnType<typeof fitRestingScene>;
}) {
  const room = useImage(friends[friend].room);
  if (!room) return null;
  return <>
    <Image source={room} accessible={false} contentFit="fill" style={[styles.placed, layout.room]} />
    <View style={[StyleSheet.absoluteFill, styles.tint]} />
    {layout.actor.height > 0 && <View style={[styles.placed, layout.actor]}>
      <RestingCharacter friend={friend} width={layout.actor.width} moving={moving} speaking={speaking} listening={listening} />
    </View>}
  </>;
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
      <CompanionRoom key={friend} friend={friend} speaking={speaking && !paused} listening={listening}
        moving={motion && !paused} layout={layout} />
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { overflow: 'hidden', backgroundColor: '#efe7d5' },
  placed: { position: 'absolute' },
  tint: { backgroundColor: 'rgba(32, 41, 55, 0.075)' },
});
