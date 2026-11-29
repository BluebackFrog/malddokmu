import {
  Vertices,
  Canvas,
  FilterMode,
  Group,
  ImageShader,
  MipmapMode,
  Rect,
  Shader,
  useImage,
  type SkImage,
} from '@shopify/react-native-skia';
import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, PixelRatio, StyleSheet, View } from 'react-native';
import {
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type DerivedValue,
  type FrameInfo,
} from 'react-native-reanimated';

import { stages } from './characterMotion';
import { companionFrame, roomItems } from './companionRig';
import { roomShader } from './characterShader';
import { paintRig } from './rigMesh';
import { friends, type FriendId, type Turn } from './conversation';
import {
  activityCue,
  destinationFloor,
  floor,
  floorAt,
  floorPlans,
  routes,
  sampleRoute,
  stageHeight,
  stageWidth,
} from './idleActivities';

type SceneProps = { friend: FriendId; turn: Turn; listening: boolean; speaking: boolean; paused: boolean };

function useMotionEnabled() {
  const [reduced, setReduced] = useState(true);
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    let readInitialSetting = true;
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      readInitialSetting = false;
      setReduced(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (readInitialSetting) setReduced(value);
    });
    const state = AppState.addEventListener('change', (value) => setActive(value === 'active'));
    return () => {
      readInitialSetting = false;
      motion.remove();
      state.remove();
    };
  }, []);
  return active && !reduced;
}

const roomIds: Record<FriendId, number> = { boksoon: 1, deoksu: 2, boksil: 3, hodam: 4, dodam: 5 };
const sampling = { filter: FilterMode.Linear, mipmap: MipmapMode.None };
type MeshProps = { mesh: DerivedValue<ReturnType<typeof paintRig>>; image: SkImage };

function RigDrawing({ mesh, image }: MeshProps) {
  const vertices = useDerivedValue(() => mesh.get().vertices);
  const textures = useDerivedValue(() => mesh.get().textures);
  const indices = useDerivedValue(() => mesh.get().indices);
  return (
    <Vertices mode="triangles" vertices={vertices} textures={textures} indices={indices}>
      <ImageShader image={image} sampling={sampling} />
    </Vertices>
  );
}

type CharacterProps = Omit<SceneProps, 'paused'> & {
  moving: boolean;
  scale: number;
  left: number;
  top: number;
};

function Character({ friend, turn, listening, speaking, moving, scale, left, top }: CharacterProps) {
  const dailyImage = useImage(friends[friend].idle);
  const props = useImage(require('../assets/friends/room-props.webp'));
  const plan = floorPlans[friend];
  const track = routes[friend];
  const stage = stages[friend];
  const roomId = props ? roomIds[friend] : 0;
  const canIdle = moving && !listening && !speaking && !!dailyImage && !!props;
  const quiet = useSharedValue(0);
  const routeTime = useSharedValue(0);
  const elapsed = useSharedValue(0);

  const clock = useFrameCallback(
    useCallback(
      ({ timeSincePreviousFrame }: FrameInfo) => {
        'worklet';
        if (timeSincePreviousFrame === null) return;
        const dt = Math.min(timeSincePreviousFrame, 64);
        elapsed.set(elapsed.get() + dt);
        const at = routeTime.get();
        if (!canIdle || quiet.get() < plan.delay) {
          if (canIdle) quiet.set(quiet.get() + dt);
          const state = sampleRoute(track, at);
          // 대화를 시작하면 디디던 발을 놓고, 치던 손장단은 한 박자만 마무리한다.
          const finishPat = state.cue === activityCue.kneePat;
          if (!finishPat && !((listening || speaking) && state.settling)) return;
        }
        routeTime.set((at + dt) % track[track.length - 1].until);
      },
      [canIdle, elapsed, listening, speaking, plan.delay, quiet, routeTime, track],
    ),
    false,
  );

  useEffect(() => {
    quiet.set(0);
  }, [canIdle, quiet, turn]);
  useEffect(() => {
    clock.setActive(moving);
    return () => clock.setActive(false);
  }, [clock, moving]);

  // 대화 버튼을 누르거나 산책을 시작해도 손이 한 프레임 만에 다른 자세로 넘어가지 않게 한다.
  const route = useDerivedValue(() => sampleRoute(track, routeTime.get()));
  const homePose = useDerivedValue(() => {
    const state = route.get();
    const atHome = state.progress === 0 && state.cel === -1;
    return atHome && quiet.get() < plan.delay && !listening ? turn.pose : 'listen';
  });
  const wave = useDerivedValue(() => withTiming(homePose.get() === 'wave' ? 1 : 0, { duration: 300 }));
  const apple = useDerivedValue(() => withTiming(homePose.get() === 'apple' ? 1 : 0, { duration: 300 }));
  const relax = useDerivedValue(() => withTiming(homePose.get() === 'relax' ? 1 : 0, { duration: 300 }));
  const frame = useDerivedValue(() => {
    const state = route.get();
    const seconds = elapsed.get() / 1000;
    const rig = companionFrame(friend, state, seconds, {
      wave: wave.get(),
      apple: apple.get(),
      relax: relax.get(),
    });
    const x = plan.home + (plan.stop - plan.home) * state.progress;
    const y = floorAt(state.progress, friend);
    return { state, rig, x, y };
  });
  const roomUniforms = useDerivedValue(() => {
    const { state, rig, x, y } = frame.get();
    return {
      room: [roomId, plan.stop, plan.leftward ? -1 : 1, stage.shadowWidth * plan.dialogueScale * 0.46],
      actor: [x, y],
      hand: rig.hand,
      watering: [rig.held === 10 && friend === 'deoksu' ? rig.objectAngle : 0, 0],
      action: [state.cue, state.value],
      destinationFloor,
      foreground: 0,
    };
  });
  const foreground = useDerivedValue(() => ({ ...roomUniforms.get(), foreground: 1 }));
  const actorMesh = useDerivedValue(() => paintRig(friend, frame.get().rig.pieces));
  const hasItems = friend === 'deoksu' || friend === 'dodam';
  const objects = useDerivedValue(() => {
    const { rig } = frame.get();
    return paintRig(friend, roomItems(friend, rig.held));
  });
  const itemPlacement = [
    { translateX: plan.leftward ? stageWidth - plan.stop : plan.stop },
    { translateY: destinationFloor },
    { scaleX: plan.leftward ? -1 : 1 },
  ];
  const actorPlacement = useDerivedValue(() => {
    const { x, y, rig } = frame.get();
    const roomDirection = plan.leftward ? -1 : 1;
    return [
      { translateX: plan.leftward ? stageWidth - x : x },
      { translateY: y },
      { scaleX: roomDirection * (rig.mirror ? -1 : 1) },
    ];
  });

  // 배경과 같은 바닥 좌표계를 사용하고, 가구가 들어 있는 무대 전체를 한 번만 그린다.
  const magnification = Math.max(1, scale * PixelRatio.get());
  const drawingScale = scale / magnification;
  return (
    <Canvas
      colorSpace="srgb"
      style={{
        position: 'absolute',
        left,
        top,
        width: stageWidth * drawingScale,
        height: stageHeight * drawingScale,
        transformOrigin: 'top left',
        transform: [{ scale: magnification }],
      }}
    >
      {dailyImage && props && (
        <Group transform={[{ scale: drawingScale }]}>
          <Rect x={0} y={0} width={stageWidth} height={stageHeight}>
            <Shader source={roomShader} uniforms={roomUniforms}>
              <ImageShader image={props} sampling={sampling} />
            </Shader>
          </Rect>
          {hasItems && (
            <Group transform={itemPlacement}>
              <RigDrawing mesh={objects} image={dailyImage} />
            </Group>
          )}
          <Group transform={actorPlacement}>
            <RigDrawing mesh={actorMesh} image={dailyImage} />
          </Group>
          {(friend === 'hodam' || friend === 'deoksu') && (
            <Rect x={0} y={0} width={stageWidth} height={stageHeight}>
              <Shader source={roomShader} uniforms={foreground}>
                <ImageShader image={props} sampling={sampling} />
              </Shader>
            </Rect>
          )}
        </Group>
      )}
    </Canvas>
  );
}

export function SceneArtwork({ friend, turn, listening, speaking, paused }: SceneProps) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const motionEnabled = useMotionEnabled();
  const companion = friends[friend];
  const scale = Math.min(height / 710, width / stageWidth);
  const roomScale = Math.max(width / 512, height / 768);
  const groundY = height / 2 + (stages[friend].floorY - 384) * roomScale;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={companion.home + '의 ' + companion.name}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
    >
      <Image source={companion.room} contentFit="cover" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(32, 41, 55, 0.075)' }]} />
      {scale > 0 && (
        <Character
          key={friend}
          friend={friend}
          turn={turn}
          listening={listening}
          speaking={speaking}
          moving={motionEnabled && !paused}
          scale={scale}
          left={(width - stageWidth * scale) / 2}
          top={groundY - floor * scale}
        />
      )}
    </View>
  );
}
