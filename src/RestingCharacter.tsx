import { Image, useImage, type ImageRef } from 'expo-image';
import { useCallback, useEffect, useId, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { ClipPath, Defs, Path } from 'react-native-svg';
import Animated, { useAnimatedProps, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, type FrameInfo, type SharedValue } from 'react-native-reanimated';

import { breathLift, idleAngle, mouthOpening, restingArt } from './characterMotion';
import { friends, type FriendId } from './conversation';
import { layers, type Tile } from './restingLayers';

type Role = 'fixed' | 'chest' | 'upper' | 'joint' | 'mouth';
type TileProps = {
  image: ImageRef; tile: Tile; role: Role; scale: number; width: number; height: number;
  rise: SharedValue<number>; angle: SharedValue<number>; opening: SharedValue<number>;
  children?: ReactNode; pivot?: readonly [number, number]; direction?: number; followsShoulder?: boolean;
};

function ArtTile({ image, tile, role, scale, width, height, rise, angle, opening,
  children, pivot, direction = 1, followsShoulder = false }: TileProps) {
  const [x, y, w, h, row] = tile;
  const move = useAnimatedStyle(() => {
    if (role === 'chest') return { transform: [{ scaleY: 1 + rise.get() / h }] };
    if (role === 'joint') return { transform: [
      { translateY: followsShoulder ? -rise.get() * scale : 0 }, { rotate: (angle.get() * direction) + 'deg' },
    ] };
    if (role === 'mouth') return { opacity: opening.get() };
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
    {children}
  </Animated.View>;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

// 입꼬리와 윗입술은 원화의 선을 따라가고, 아랫입술만 내려간다.
function SpeakingSmile({ friend, scale, opening }: {
  friend: 'dodam' | 'hodam'; scale: number; opening: SharedValue<number>;
}) {
  const toothClip = useId();
  const [x, y, width, tileHeight] = layers[friend].mouth;
  const height = tileHeight + 5;
  const shape = useAnimatedProps(() => {
    const gap = opening.get();
    if (friend === 'dodam') {
      const d = `M110.5 130 C113.2 131.7 115.8 132.6 119.4 132.9 C130 133.4 140.5 130.5 148.5 122.5
        C140.5 ${130.5 + 15 * gap} 130 ${133.4 + 17 * gap} 119.4 ${132.9 + 10.5 * gap}
        C115.8 ${132.6 + 8 * gap} 113.2 ${131.7 + 3.5 * gap} 110.5 130Z`;
      return { d };
    }
    const d = `M143 115.3 C150.5 117.4 156.8 116.5 162.5 113
      C168.5 116.2 176.5 117.8 183 115.1
      C176.5 ${117.8 + 5 * gap} 168.5 ${116.2 + 9 * gap} 162.5 ${113 + 13 * gap}
      C156.8 ${116.5 + 9 * gap} 150.5 ${117.4 + 5 * gap} 143 115.3Z`;
    return { d };
  }, [friend, opening]);
  return <Svg width={width * scale} height={height * scale} viewBox={`${x} ${y} ${width} ${height}`}
    style={{ position: 'absolute', left: x * scale, top: y * scale }} pointerEvents="none">
    {friend === 'dodam' && <Defs>
      {/* 원화 속 송곳니의 테두리만 비워, 이빨 뒤에서도 입이 이어지게 한다. */}
      <ClipPath id={toothClip}>
        <Path d="M104 111H115.4V132.5 C115.6 134.8 116.2 136.7 117.9 137
          C119.3 137 119.9 134.8 120 133V111H154V149H104Z" />
      </ClipPath>
    </Defs>}
    <AnimatedPath animatedProps={shape} fill={friend === 'dodam' ? '#854937' : '#754534'}
      clipPath={friend === 'dodam' ? `url(#${toothClip})` : undefined} />
  </Svg>;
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
    <ArtTile {...common} role="upper" tile={[0, 0, original.width, chest + 1, 0]}>
      {speaking && (friend === 'hodam' || friend === 'dodam'
        ? <SpeakingSmile friend={friend} scale={scale} opening={opening} />
        : <ArtTile {...common} role="mouth" tile={art.mouth} />)}
    </ArtTile>
    {joints(true)}
  </View>;
}

const styles = StyleSheet.create({ clip: { position: 'absolute', overflow: 'hidden' } });
