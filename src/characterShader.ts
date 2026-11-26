import { Skia } from '@shopify/react-native-skia';

// 각 자세의 세 칸에는 고정된 몸, 움직이는 손이나 꼬리, 감은 눈만 들어 있다.
const source = Skia.RuntimeEffect.Make(`
  uniform shader artwork;
  uniform float2 tileSize, chest;
  uniform float row, previousRow, blend;
  uniform float4 joint, motion, previousJoint, previousMotion;

  half4 layer(float column, float r, float2 p) {
    float2 uv = clamp(p, float2(0.5), tileSize - 0.5);
    return artwork.eval(float2(column, r) * tileSize + uv);
  }
  half4 over(half4 front, half4 back) {
    return front + (1.0 - front.a) * back;
  }
  float2 unrotate(float2 p, float2 center, float angle) {
    float c = cos(angle), s = sin(angle);
    float2 d = p - center;
    return center + float2(c*d.x + s*d.y, c*d.y - s*d.x);
  }
  half4 drawPose(float2 local, float r, float4 pivots, float4 movement) {
    float2 body = local;
    float2 distance = (local - chest) / float2(39.0, 34.0);
    body.y += movement.z * (1.0 - smoothstep(0.0, 1.0, dot(distance, distance)));
    half4 ink = layer(0.0, r, body);
    if (movement.w > 0.0) ink = over(layer(2.0, r, local) * movement.w, ink);

    float2 elbow = pivots.xy, wrist = pivots.zw;
    float2 axis = wrist - elbow;
    float span = length(axis);
    // 소매와 꼬리 밑동에서 회전을 0으로 줄여 고정된 그림과의 이음새를 붙여 둔다.
    float reach = dot(local - elbow, axis / span);
    float2 arm = unrotate(local, elbow, movement.x * smoothstep(0.0, span * 0.72, reach));
    float reachFromWrist = dot(arm - wrist, axis / span);
    float2 hand = unrotate(arm, wrist, movement.y * smoothstep(-3.0, 9.0, reachFromWrist));
    return over(layer(1.0, r, hand), ink);
  }
  half4 main(float2 local) {
    half4 current = drawPose(local, row, joint, motion);
    if (blend >= 1.0) return current;
    half4 previous = drawPose(local, previousRow, previousJoint, previousMotion);
    return mix(previous, current, blend);
  }
`);
if (!source) throw new Error('캐릭터 움직임을 표시할 수 없습니다.');
export const characterShader = source;
