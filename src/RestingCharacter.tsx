import { Image, useImage, type ImageRef } from 'expo-image';
import { useCallback, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, type FrameInfo, type SharedValue } from 'react-native-reanimated';

import { breathLift, idleAngle, mouthOpening, restingArt } from './characterMotion';
import { friends, type FriendId } from './conversation';
import { layers, type Tile } from './restingLayers';

type Role = 'fixed' | 'chest' | 'upper' | 'joint' | 'mouth';
type TileProps = {
  image: ImageRef; tile: Tile; role: Role; scale: number; width: number; height: number;
  rise: SharedValue<number>; angle: SharedValue<number>; opening: SharedValue<number>;
  pivot?: readonly [number, number]; direction?: number; followsShoulder?: boolean;
};

function ArtTile({ image, tile, role, scale, width, height, rise, angle, opening,
  pivot, direction = 1, followsShoulder = false }: TileProps) {
  const [x, y, w, h, row] = tile;
  const move = useAnimatedStyle(() => {
    if (role === 'chest') return { transform: [{ scaleY: 1 + rise.get() / h }] };
    if (role === 'joint') return { transform: [
      { translateY: followsShoulder ? -rise.get() * scale : 0 }, { rotate: (angle.get() * direction) + 'deg' },
    ] };
    if (role === 'mouth') return { opacity: opening.get(), transform: [{ translateY: -rise.get() * scale }] };
    if (role === 'upper') return { transform: [{ translateY: -rise.get() * scale }] };
    return {};
  });
  const origin = pivot ? [(pivot[0] - x) * scale, (pivot[1] - y) * scale, 0] : [0, h * scale, 0];
  // 몸통은 그림판의 원래 x에, 따로 그린 관절과 입은 각 행의 첫 칸에 있다.
  const sourceX = role === 'joint' || role === 'mouth' ? 0 : x;
  return <Animated.View style={[styles.clip, {
    left: x * scale, top: y * scale, width: w * scale, height: h * scale, transformOrigin: origin,
  }, move]}>
    <Image source={image} accessible={false} contentFit="fill" style={{
      position: 'absolute', left: -sourceX * scale, top: -row * scale, width: width * scale, height: height * scale,
    }} />
  </Animated.View>;
}

type Props = { friend: FriendId; width: number; moving: boolean; speaking: boolean; listening: boolean };

export function RestingCharacter({ friend, width, moving, speaking, listening }: Props) {
  const art = layers[friend];
  const original = restingArt[friend];
  const image = useImage(art.source);
  const elapsed = useSharedValue(0);
  const spoken = useSharedValue(0);
  const breathTime = useSharedValue(0);
  const engaged = speaking || listening;
  const running = moving && image !== null && width > 0;
  const clock = useFrameCallback(useCallback(({ timeSincePreviousFrame }: FrameInfo) => {
    'worklet';
    if (timeSincePreviousFrame === null) return;
    const dt = Math.min(64, timeSincePreviousFrame) / 1000;
    elapsed.set(elapsed.get() + dt);
    breathTime.set(breathTime.get() + dt * (engaged ? 1.12 : 1));
    spoken.set(speaking ? spoken.get() + dt : 0);
  }, [breathTime, elapsed, engaged, speaking, spoken]), false);
  useEffect(() => {
    clock.setActive(running);
    return () => clock.setActive(false);
  }, [clock, running]);
  useEffect(() => {
    if (!speaking || !running) spoken.set(0);
  }, [speaking, running, spoken]);

  const { lift, breathPeriod } = art;
  const scale = width / original.width;
  const rise = useDerivedValue(() => moving ? breathLift(breathTime.get(), breathPeriod, lift, scale) : 0);
  const angle = useDerivedValue(() => moving ? idleAngle(friend, elapsed.get()) : 0);
  const opening = useDerivedValue(() => {
    if (!speaking) return 0;
    return moving ? mouthOpening(spoken.get()) : 1;
  });
  if (!image || (!moving && !speaking)) {
    return <Image source={friends[friend].resting} accessible={false} contentFit="fill" style={StyleSheet.absoluteFill} />;
  }

  const [chest, waist] = art.chest;
  const common = { image, scale, width: original.width, height: art.height, rise, angle, opening };
  function joints(front: boolean) {
    return art.joints.filter(joint => joint.front === front).map(joint => (
      <ArtTile key={joint.tile[4]} {...common} {...joint} role="joint" followsShoulder={friend === 'deoksu'} />
    ));
  }
  return <View style={StyleSheet.absoluteFill}>
    {joints(false)}
    <ArtTile {...common} role="fixed" tile={[0, waist, original.width, original.height - waist, waist]} />
    <ArtTile {...common} role="chest" tile={[0, chest, original.width, waist - chest + 1, chest]} />
    <ArtTile {...common} role="upper" tile={[0, 0, original.width, chest + 1, 0]} />
    {joints(true)}
    {speaking && <ArtTile {...common} role="mouth" tile={art.mouth} />}
  </View>;
}

const styles = StyleSheet.create({ clip: { position: 'absolute', overflow: 'hidden' } });
