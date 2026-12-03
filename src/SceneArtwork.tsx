import {
  Vertices,
  Canvas,
  FilterMode,
  Group,
  Image as RoomImage,
  ImageShader,
  MipmapMode,
  Rect,
  Shader,
  useImage,
  type SkImage,
} from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { greetingMesh, greetingSeconds } from './greetingMotion';
import { companionFrame, roomItems } from './companionRig';
import { eyelidShader, outlineShader, roomShader } from './characterShader';
import { eyeUniforms } from './profileArtwork';
import { paintRig } from './rigMesh';
import { friends, type FriendId, type Turn } from './conversation';
import {
  activityCue,
  destinationFloor,
  dialogueCel,
  floor,
  floorAt,
  floorPlans,
  routes,
  sampleRoute,
  stageHeight,
  stageWidth,
} from './idleActivities';

type SceneProps = {
  friend: FriendId;
  turn: Turn;
  listening: boolean;
  speaking: boolean;
  paused: boolean;
  actorSpace: { y: number; height: number };
};

function useMotionPreferences() {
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
  return { active, reduced };
}

const roomIds: Record<FriendId, number> = { boksoon: 1, deoksu: 2, boksil: 3, hodam: 4, dodam: 5 };
const sampling = { filter: FilterMode.Linear, mipmap: MipmapMode.None };
type MeshProps = { mesh: DerivedValue<ReturnType<typeof paintRig>>; image: SkImage | DerivedValue<SkImage | null> };

function RigDrawing({ mesh, image, eyes }: MeshProps & { eyes?: DerivedValue<ReturnType<typeof eyeUniforms> & { closed: number }> }) {
  const vertices = useDerivedValue(() => mesh.get().vertices);
  const textures = useDerivedValue(() => mesh.get().textures);
  const indices = useDerivedValue(() => mesh.get().indices);
  const texture = <ImageShader image={image} sampling={sampling} />;
  return (
    <>
      {eyes && (
        <Vertices mode="triangles" vertices={vertices} textures={textures} indices={indices}>
          <Shader source={outlineShader}>{texture}</Shader>
        </Vertices>
      )}
      <Vertices mode="triangles" vertices={vertices} textures={textures} indices={indices}>
        {eyes ? <Shader source={eyelidShader} uniforms={eyes}>{texture}</Shader> : texture}
      </Vertices>
    </>
  );
}

type CharacterProps = Omit<SceneProps, 'paused' | 'actorSpace'> & {
  moving: boolean;
  reduced: boolean;
  scale: number;
  width: number;
  height: number;
  groundY: number;
};

function Character({ friend, turn, listening, speaking, moving, reduced, scale, width, height, groundY }: CharacterProps) {
  const roomImage = useImage(friends[friend].room);
  const greetingImage = useImage(require('../assets/friends/greetings.webp'));
  const dailyImage = useImage(friends[friend].idle);
  const props = useImage(require('../assets/friends/room-props.webp'));
  const plan = floorPlans[friend];
  const track = routes[friend];
  const stage = stages[friend];
  const roomId = props ? roomIds[friend] : 0;
  const ready = !!roomImage && !!dailyImage && !!greetingImage && !!props;
  const canIdle = moving && ready && !listening && !speaking;
  const greetingTime = useSharedValue(0);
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
        if (greetingTime.get() < greetingSeconds) {
          greetingTime.set(Math.min(greetingSeconds, greetingTime.get() + dt / 1000));
        }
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
      [canIdle, elapsed, greetingTime, listening, speaking, plan.delay, quiet, routeTime, track],
    ),
    false,
  );

  useEffect(() => {
    quiet.set(0);
  }, [canIdle, quiet, turn]);
  useEffect(() => {
    if (turn.pose === 'greet') routeTime.set(0);
    if (turn.pose === 'greet' || turn.pose === 'wave') greetingTime.set(0);
  }, [turn, greetingTime, routeTime]);
  useEffect(() => {
    clock.setActive(moving && ready);
    return () => clock.setActive(false);
  }, [clock, moving, ready]);

  // 대화 버튼을 누르거나 산책을 시작해도 손이 한 프레임 만에 다른 자세로 넘어가지 않게 한다.
  const route = useDerivedValue(() => sampleRoute(track, routeTime.get()));
  const homePose = useDerivedValue(() => {
    const state = route.get();
    const atHome = state.progress === 0 && state.cel === dialogueCel;
    return atHome && quiet.get() < plan.delay && !listening ? turn.pose : 'listen';
  });
  const front = useDerivedValue(() => {
    const state = route.get();
    return state.cel === dialogueCel && state.progress === 0 && (turn.pose === 'greet' || turn.pose === 'wave');
  });
  const apple = useDerivedValue(() => withTiming(homePose.get() === 'apple' ? 1 : 0, { duration: 300 }));
  const relax = useDerivedValue(() => withTiming(homePose.get() === 'relax' ? 1 : 0, { duration: 300 }));
  const frame = useDerivedValue(() => {
    const state = route.get();
    const seconds = elapsed.get() / 1000;
    const rig = companionFrame(friend, state, seconds, {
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
  const actorMesh = useDerivedValue(() => {
    if (!front.get()) return paintRig(friend, frame.get().rig.pieces);
    const greeting = homePose.get() === 'greet' || homePose.get() === 'wave';
    // 동작 줄이기에서는 사람은 손바닥을 보이고, 동물은 발을 땅에 댄다.
    let t = greeting ? greetingTime.get() : greetingSeconds;
    if (greeting && reduced) t = friend === 'boksil' ? greetingSeconds : 0.8;
    return greetingMesh(friend, t);
  });
  const actorImage = useDerivedValue(() => front.get() ? greetingImage : dailyImage);
  const eyeShape = useMemo(() => eyeUniforms(friend), [friend]);
  const eyes = useDerivedValue(() => ({ ...eyeShape, closed: front.get() ? 0 : frame.get().rig.blink }));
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
      { scaleX: front.get() ? 1 : roomDirection * (rig.mirror ? -1 : 1) },
    ];
  });

  // 발과 가구를 같은 바닥 좌표에 두고 카메라만 따라가게 한다.
  const camera = useDerivedValue(() => {
    const x = frame.get().x;
    const actorX = plan.leftward ? stageWidth - x : x;
    return [{ translateX: width / 2 - actorX * scale }, { translateY: groundY - floor * scale }, { scale }];
  });
  const pathCenter = (plan.home + plan.stop) / 2;
  const roomCenter = plan.leftward ? stageWidth - pathCenter : pathCenter;
  const roomScale = Math.max(
    (width / scale + Math.abs(plan.stop - plan.home) + 4) / 512,
    groundY / (scale * stage.floorY),
    (height - groundY) / (scale * (768 - stage.floorY)),
  );
  const roomBounds = {
    x: roomCenter - 256 * roomScale, y: floor - stage.floorY * roomScale,
    width: 512 * roomScale, height: 768 * roomScale,
  };
  const magnification = Math.max(1, PixelRatio.get() / 1.7);
  return (
    <Canvas colorSpace="srgb" style={{
      position: 'absolute', left: 0, top: 0, width: width / magnification, height: height / magnification,
      transformOrigin: 'top left', transform: [{ scale: magnification }],
    }}>
      {ready && (
        <Group transform={[{ scale: 1 / magnification }]}>
          <Group transform={camera}>
            <RoomImage image={roomImage} {...roomBounds} fit="fill" />
            <Rect {...roomBounds} color="rgba(32, 41, 55, 0.075)" />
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
              <RigDrawing mesh={actorMesh} image={actorImage} eyes={eyes} />
            </Group>
            {(friend === 'hodam' || friend === 'deoksu') && (
              <Rect x={0} y={0} width={stageWidth} height={stageHeight}>
                <Shader source={roomShader} uniforms={foreground}>
                  <ImageShader image={props} sampling={sampling} />
                </Shader>
              </Rect>
            )}
          </Group>
        </Group>
      )}
    </Canvas>
  );
}

export function SceneArtwork({ friend, turn, listening, speaking, paused, actorSpace }: SceneProps) {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const { active, reduced } = useMotionPreferences();
  const companion = friends[friend];
  const { frontHeight } = stages[friend];
  const animal = friend === 'boksil' || friend === 'hodam';
  const scale = Math.min(
    1.5 * Math.min(height / 710, width / stageWidth) * (animal ? 1.12 : 1),
    Math.max(0, actorSpace.height - 12) / (frontHeight + (animal ? 52 : 8)),
  );
  const groundY = actorSpace.y + (actorSpace.height + frontHeight * scale) / 2;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={companion.home + '의 ' + companion.name}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
    >
      {scale > 0 && (
        <Character
          key={friend}
          friend={friend}
          turn={turn}
          listening={listening}
          speaking={speaking}
          moving={active && !reduced && !paused}
          reduced={reduced}
          scale={scale}
          width={width}
          height={height}
          groundY={groundY}
        />
      )}
    </View>
  );
}
