import { BlurMask, Canvas, FilterMode, Group, ImageShader, MipmapMode, Oval, Rect, Shader, useImage } from '@shopify/react-native-skia';
import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, PixelRatio, StyleSheet, View } from 'react-native';
import {
  useDerivedValue, useFrameCallback, useSharedValue, type FrameInfo,
} from 'react-native-reanimated';

import { artworkRow, crop, poseMotion, stages } from './characterMotion';
import { characterShader } from './characterShader';
import { friends, type FriendId, type Pose } from './conversation';

type SceneProps = { friend: FriendId; pose: Pose; attentive: boolean; paused: boolean };

function useMotionEnabled() {
  const [reduced, setReduced] = useState(true);
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    let readInitialSetting = true;
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      readInitialSetting = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (readInitialSetting) setReduced(value);
    });
    const state = AppState.addEventListener('change', value => setActive(value === 'active'));
    return () => {
      readInitialSetting = false;
      motion.remove();
      state.remove();
    };
  }, []);
  return active && !reduced;
}

type CharacterProps = Omit<SceneProps, 'paused'> & {
  moving: boolean; scale: number; left: number; top: number;
};

function Character({ friend, pose, attentive, moving, scale, left, top }: CharacterProps) {
  const image = useImage(friends[friend].poses);
  const stage = stages[friend];
  const row = artworkRow(pose, attentive);
  const elapsed = useSharedValue(0);
  const transition = useSharedValue({ from: row, to: row, start: 0 });
  const clock = useFrameCallback(useCallback(({ timeSincePreviousFrame }: FrameInfo) => {
    'worklet';
    if (timeSincePreviousFrame !== null) elapsed.set(elapsed.get() + timeSincePreviousFrame);
  }, [elapsed]), false);

  useEffect(() => {
    clock.setActive(moving);
    return () => clock.setActive(false);
  }, [clock, moving]);

  useEffect(() => {
    const last = transition.get();
    if (row !== last.to) transition.set({ from: last.to, to: row, start: elapsed.get() });
  }, [elapsed, row, transition]);

  const uniforms = useDerivedValue(() => {
    const ms = elapsed.get();
    const { from, to, start } = transition.get();
    const progress = !moving || from === to ? 1 : Math.min(1, (ms - start) / 180);
    const current = poseMotion(friend, to, ms / 1000);
    const previous = progress < 1 ? poseMotion(friend, from, ms / 1000) : current;
    return {
      tileSize: [crop.width, crop.height], chest: stage.chest, row: to, previousRow: from,
      blend: progress * progress * (3 - 2 * progress), ...current,
      previousJoint: previous.joint, previousMotion: previous.motion,
    };
  });

  // 원화 해상도로 그린 뒤 확대해 고밀도 화면에서도 매 프레임 같은 픽셀을 여러 번 계산하지 않는다.
  const magnification = Math.max(1, scale * PixelRatio.get());
  const drawingScale = scale / magnification;
  return (
    <Canvas colorSpace="srgb" style={{
      position: 'absolute', left, top, width: crop.width * drawingScale, height: crop.height * drawingScale,
      transformOrigin: 'top left', transform: [{ scale: magnification }],
    }}>
      {image && <Group transform={[{ scale: drawingScale }]}>
        <Oval x={stage.feet[0] - crop.x - stage.shadowWidth / 2} y={stage.feet[1] - crop.y - 5}
          width={stage.shadowWidth} height={11} color="rgba(64, 42, 26, 0.22)">
          <BlurMask blur={3} style="normal" />
        </Oval>
        <Rect x={0} y={0} width={crop.width} height={crop.height}>
          <Shader source={characterShader} uniforms={uniforms}>
            <ImageShader image={image} sampling={{ filter: FilterMode.Linear, mipmap: MipmapMode.None }} />
          </Shader>
        </Rect>
      </Group>}
    </Canvas>
  );
}

export function SceneArtwork({ friend, pose, attentive, paused }: SceneProps) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const motionEnabled = useMotionEnabled();
  const companion = friends[friend];
  const scale = Math.min(height / 768, width / crop.width);
  // 배경이 화면에 맞게 잘려도 발과 그림자는 원래 바닥 위치에 고정한다.
  const roomScale = Math.max(width / 512, height / 768);
  const [feetX, feetY] = stages[friend].feet;
  const groundX = width / 2 + (feetX - 256) * roomScale;
  const groundY = height / 2 + (feetY - 384) * roomScale;
  const left = groundX - (feetX - crop.x) * scale;
  const top = groundY - (feetY - crop.y) * scale;

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={companion.home + '의 ' + companion.name}
      pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}>
      <Image source={companion.room} contentFit="cover" style={StyleSheet.absoluteFill} />
      {scale > 0 && <Character key={friend} friend={friend} pose={pose} attentive={attentive}
        moving={motionEnabled && !paused} scale={scale} left={left} top={top} />}
    </View>
  );
}
