import { BlurMask, Canvas, Group, ImageShader, Oval, Rect, Shader, useImage } from '@shopify/react-native-skia';
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, PixelRatio, StyleSheet, View } from 'react-native';
import {
  cancelAnimation, ReduceMotion, useDerivedValue, useFrameCallback, useSharedValue, withTiming, type FrameInfo,
} from 'react-native-reanimated';

import { advancePose, characterUniforms, crop, poseFrames, rigs, type PoseChange } from './characterMotion';
import { characterShader } from './characterShader';
import { friends, type Exchange, type FriendId, type Pose } from './conversation';

// 배경과 캐릭터 관절을 맞춘 원화의 좌표계. 배경 WebP도 같은 비율이다.
const roomWidth = 512;
const roomHeight = 768;

type SceneProps = {
  friend: FriendId; pose: Pose; attentive: boolean; paused: boolean;
  reply?: Exchange;
  stage?: { y: number; height: number };
};

function useMotionSettings() {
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
  return { active, reduced };
}

type CharacterProps = Omit<SceneProps, 'paused' | 'stage'> & {
  moving: boolean; reduced: boolean; scale: number; left: number; top: number;
};

function Character({ friend, pose, reply, attentive, moving, reduced, scale, left, top }: CharacterProps) {
  const image = useImage(friends[friend].poses);
  const rig = rigs[friend];
  const tick = useSharedValue(0);
  const resumedAt = useSharedValue(0);
  const attention = useSharedValue(0);
  const wanted = useSharedValue(pose);
  const change = useSharedValue<PoseChange>({ from: pose, to: pose, start: 0 });
  const reactionTick = useSharedValue<number | null>(pose === 'wave' ? 0 : null);
  const lastCue = useRef({ pose, reply });
  // 창을 닫으면 멈춘 그림부터 이어서 초당 24장을 그린다.
  const clock = useFrameCallback(useCallback(({ timeSincePreviousFrame, timeSinceFirstFrame }: FrameInfo) => {
    'worklet';
    if (timeSincePreviousFrame === null) resumedAt.set(tick.get());
    const nextTick = resumedAt.get() + Math.floor(timeSinceFirstFrame * 24 / 1000);
    if (nextTick === tick.get()) return;
    const current = change.get();
    const next = advancePose(current, wanted.get(), nextTick, poseFrames(friend));
    if (next !== current) change.set(next);
    tick.set(nextTick);
  }, [change, friend, resumedAt, tick, wanted]), false);
  useEffect(() => {
    wanted.set(pose);
    if (reduced || (!moving && pose !== lastCue.current.pose)) {
      change.set({ from: pose, to: pose, start: 0 });
    }
    if (moving && (pose !== lastCue.current.pose || (reply && reply !== lastCue.current.reply))) {
      // A quick second tap should finish the nod already under way.
      const now = tick.get();
      const previous = reactionTick.get();
      if (previous === null || now - previous >= 24) reactionTick.set(now);
    }
    lastCue.current = { pose, reply };
  }, [change, moving, pose, reactionTick, reduced, reply, tick, wanted]);

  useEffect(() => {
    clock.setActive(moving);
  }, [clock, moving]);

  useEffect(() => {
    if (!moving) return;
    attention.value = withTiming(attentive ? 1 : 0, { duration: 320, reduceMotion: ReduceMotion.Never });
    return () => cancelAnimation(attention);
  }, [attention, attentive, moving]);

  const uniforms = useDerivedValue(() => reduced
    ? characterUniforms(friend, { from: pose, to: pose, start: 0 }, 0, 0, null)
    : characterUniforms(friend, change.get(), tick.get(), attention.value, reactionTick.get()));

  // 원화 해상도로 그린 뒤 확대해 고밀도 화면에서도 매 프레임 같은 픽셀을 여러 번 계산하지 않는다.
  const magnification = Math.max(1, scale * PixelRatio.get());
  const drawingScale = scale / magnification;
  return (
    <Canvas colorSpace="srgb" style={{
      position: 'absolute', left, top, width: crop.width * drawingScale, height: crop.height * drawingScale,
      transformOrigin: 'top left', transform: [{ scale: magnification }],
    }}>
      {image && <Group transform={[{ scale: drawingScale }]}>
        <Oval x={rig.feet[0] - crop.x - rig.shadowWidth / 2} y={rig.feet[1] - crop.y - 5}
          width={rig.shadowWidth} height={11} color="rgba(64, 42, 26, 0.22)">
          <BlurMask blur={3} style="normal" />
        </Oval>
        <Rect x={0} y={0} width={crop.width} height={crop.height}>
          <Shader source={characterShader} uniforms={uniforms}>
            <ImageShader image={image} />
          </Shader>
        </Rect>
      </Group>}
    </Canvas>
  );
}

export function SceneArtwork({ friend, pose, reply, attentive, paused, stage }: SceneProps) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const { active, reduced } = useMotionSettings();
  const companion = friends[friend];
  const stageTop = Math.max(0, stage?.y ?? 0);
  const stageBottom = stage ? Math.min(height, stage.y + stage.height) : height;
  const availableHeight = Math.max(0, stageBottom - stageTop);
  const scale = Math.min(height / roomHeight, width / crop.width, availableHeight / crop.height);
  // 원래 바닥에 발을 놓되, 말풍선이나 조작판에 가려질 때만 자리를 옮긴다.
  const centeredScale = Math.max(width / roomWidth, height / roomHeight);
  const [feetX, feetY] = rigs[friend].feet;
  const groundX = width / 2 + (feetX - roomWidth / 2) * centeredScale;
  const groundY = height / 2 + (feetY - roomHeight / 2) * centeredScale;
  const floorLeft = groundX - (feetX - crop.x) * scale;
  const floorTop = groundY - (feetY - crop.y) * scale;
  const left = stage ? Math.max(0, Math.min(floorLeft, width - crop.width * scale)) : floorLeft;
  const top = stage ? Math.max(stageTop, Math.min(floorTop, stageBottom - crop.height * scale)) : floorTop;

  const footX = left + (feetX - crop.x) * scale;
  const footY = top + (feetY - crop.y) * scale;
  // 발에서 화면 네 가장자리까지 배경이 닿는 가장 작은 배율을 고른다.
  const roomScale = Math.max(
    footX / feetX, (width - footX) / (roomWidth - feetX),
    footY / feetY, (height - footY) / (roomHeight - feetY),
  );

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={companion.home + '의 ' + companion.name}
      pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}>
      <Image source={companion.room} contentFit="cover" style={scale > 0 ? {
        position: 'absolute', left: footX - feetX * roomScale, top: footY - feetY * roomScale,
        width: roomWidth * roomScale, height: roomHeight * roomScale,
      } : StyleSheet.absoluteFill} />
      {scale > 0 && <Character key={friend} friend={friend} pose={pose} reply={reply} attentive={attentive}
        moving={active && !reduced && !paused} reduced={reduced} scale={scale} left={left} top={top} />}
    </View>
  );
}
