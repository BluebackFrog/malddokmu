import { Skia } from '@shopify/react-native-skia';

// 각 행은 한 자세다. 열은 그리는 순서대로 꼬리, 몸, 얼굴·머리카락, 받친 손, 움직이는 팔·소품이다.
const source = Skia.RuntimeEffect.Make(`
  uniform shader parts;
  uniform float2 tileSize, foot, face, oldFace, faceSize, tailRoot;
  uniform float2 atlasShift, oldAtlasShift;
  // Per pose: atlas row, support-hand flag, elbow rotation, reach.
  uniform float4 partsNow, partsBefore, joints, oldJoints;
  uniform float blend, lean, rise, tilt, nod, yaw, earAngle, hasTail, tailAngle, tipAngle;
  uniform float dog;
  uniform float2 pawWeights, pawAt;

  half4 part(float column, float row, float2 p) {
    float2 uv = clamp(p, float2(0.5), tileSize - 0.5);
    return parts.eval(float2(column, row) * tileSize + uv);
  }
  half4 over(half4 front, half4 back) {
    return front + (1.0 - front.a) * back;
  }
  float2 unrotate(float2 p, float2 pivot, float angle) {
    float2 d = p - pivot;
    float c = cos(angle), s = sin(angle);
    return pivot + float2(c * d.x + s * d.y, c * d.y - s * d.x);
  }

  // Reproject each painted foreleg onto one shoulder and wrist. Keep the last
  // 18 pixels at their native scale so the toes keep their shape as the elbow bends.
  half4 foreleg(float2 body, float row, float2 paintedPaw) {
    bool down = row == 0.0 || row == 3.0;
    float2 shoulder = float2(254.0, 245.0);
    float2 paintedShoulder = down ? shoulder :
      (row == 1.0 ? float2(269.0, 238.0) : float2(274.0, 231.0));
    float2 axis = pawAt - shoulder, paintedAxis = paintedPaw - paintedShoulder;
    float len = length(axis), paintedLen = length(paintedAxis);
    axis /= len;
    paintedAxis /= paintedLen;
    float along = dot(body - shoulder, axis);
    float across = dot(body - shoulder, float2(-axis.y, axis.x));
    float mapped = along < len - 18.0 ? along * (paintedLen - 18.0) / (len - 18.0) : along - len + paintedLen;
    float2 p = paintedShoulder + mapped * paintedAxis + across * float2(-paintedAxis.y, paintedAxis.x);
    if (!down) {
      // The raised hand tiles also contain a sliver of the scarf and a stray torso outline.
      float hand = smoothstep(248.0, 256.0, p.x) * (1.0 - smoothstep(251.0, 261.0, p.y));
      return part(4.0, row, p) * hand;
    }
    // The relaxed row contains the complete grounded far paw. Isolate it from
    // the near foreleg and hind toes which are already painted on the fixed body.
    float left = 250.0 - 35.0 * smoothstep(244.0, 316.0, p.y) + 14.0 * smoothstep(320.0, 369.0, p.y);
    float right = 282.5 - 25.5 * smoothstep(275.0, 349.0, p.y) + 12.0 * smoothstep(352.0, 365.0, p.y);
    float edge = smoothstep(left - 1.0, left + 1.0, p.x) * (1.0 - smoothstep(right - 1.0, right + 1.0, p.x));
    return part(1.0, 3.0, p) * edge * smoothstep(237.0, 248.0, p.y) * (1.0 - smoothstep(377.0, 380.0, p.y));
  }

  half4 movingPaw(float2 body) {
    if (pawWeights.x >= 1.0) return foreleg(body, 3.0, float2(246.0, 367.0));
    if (pawWeights.y >= 1.0) return foreleg(body, 2.0, float2(297.0, 198.0));
    half4 pad = foreleg(body, 1.0, float2(289.0, 179.0));
    if (pawWeights.x > 0.0) return mix(pad, foreleg(body, 3.0, float2(246.0, 367.0)), pawWeights.x);
    if (pawWeights.y > 0.0) {
      // Reveal the fruit from the palm upward, keeping the paw itself solid.
      float edge = mix(38.0, -80.0, pawWeights.y);
      float reveal = smoothstep(edge - 2.0, edge + 2.0, body.y - pawAt.y);
      return mix(pad, foreleg(body, 2.0, float2(297.0, 198.0)), reveal);
    }
    return pad;
  }

  half4 facePart(float row, float2 p) {
    if (dog < 0.5) return part(2.0, row, p);
    // The apple face has a cutout for the supporting paw. Both of these faces are complete.
    float mouth = mix(step(2.0, partsBefore.x), step(2.0, partsNow.x), blend);
    half4 openMouth = part(2.0, 0.0, p);
    if (mouth <= 0.0) return openMouth;
    // Register the two snouts at the nose and change only the mouth. The long paw
    // movement must not dissolve the eyes, ears or head silhouette.
    float muzzle = 1.0 - smoothstep(0.8, 1.0, length((p - float2(194.0, 166.0)) / float2(53.0, 33.0)));
    if (muzzle <= 0.0) return openMouth;
    half4 closed = part(2.0, 3.0, p + float2(7.0, 3.0));
    float edge = mix(202.0, 130.0, mouth);
    return mix(openMouth, closed, muzzle * closed.a * smoothstep(edge - 2.0, edge + 2.0, p.y));
  }

  half4 drawPose(float2 local, float2 center, float2 faceOffset, float2 shift, float4 pose, float4 armJoints, float presence) {
    float row = dog > 0.5 ? 0.0 : pose.x;
    float2 neck = center + float2(0.0, faceSize.y * 0.79);
    float upper = smoothstep(0.0, foot.y - neck.y - faceOffset.y, foot.y - local.y);
    float2 body = local - upper * (float2(lean, -rise) + faceOffset);
    float2 chestCenter = mix(neck, foot, 0.42);
    float2 chestUv = (body - chestCenter) / float2(faceSize.x, 0.52 * (foot.y - neck.y));
    float chestDepth = smoothstep(0.0, 1.0, 1.0 - dot(chestUv, chestUv));
    body.x -= 0.18 * yaw * faceSize.x * chestDepth * upper;
    half4 back = half4(0);
    if (hasTail > 0.5) {
      float along = distance(body, tailRoot);
      float bend = smoothstep(4.0, 45.0, along);
      float angle = mix(tailAngle, tipAngle, smoothstep(38.0, 95.0, along));
      back = part(0.0, row, unrotate(body, tailRoot, angle * bend) + shift);
    }

    float2 head = unrotate(body - float2(0.0, nod), neck, tilt);
    float2 uv = (head - center) / faceSize;
    // 뺨과 코는 둥근 면의 앞쪽에 있다고 보고, 고개가 돌아갈 때 윤곽보다 조금 더 옮긴다.
    float relief = smoothstep(0.0, 1.0, 1.0 - dot(uv, uv));
    head.x = center.x + (head.x - center.x) / cos(yaw) - yaw * faceSize.x * 0.57 * relief;
    head.y -= 0.17 * nod * relief;
    if (earAngle != 0.0) {
      float2 root = center + float2(-63.0, -27.0);
      float2 downEar = head - root;
      // Only the tip of Boksil's floppy ear follows the nod. The cheek and ear root stay joined.
      float along = dot(downEar, float2(-0.77, 0.64));
      float across = abs(dot(downEar, float2(0.64, 0.77)));
      float weight = smoothstep(4.0, 46.0, along) * (1.0 - smoothstep(17.0, 39.0, across));
      head = unrotate(head, root, earAngle * weight);
    }
    half4 faceInk = facePart(row, head + shift);
    float light = 1.0 + 0.025 * relief - 0.022 * clamp(uv.x + 0.6 * uv.y - yaw * 2.0, -1.0, 1.0);
    faceInk.rgb = min(faceInk.aaa, faceInk.rgb * light);

    half4 torso = part(1.0, row, body + shift);
    // 턱 그림자는 옷에만 얹는다. 손짓이 얼굴의 색이나 좌표를 바꾸지 않는다.
    float chinShadow = facePart(row, head + shift - float2(1.0, 3.2)).a;
    torso.rgb = min(torso.aaa, torso.rgb * (1.0 + 0.016 * chestDepth - 0.095 * chinShadow));
    if (dog > 0.5) {
      half4 paw = movingPaw(body);
      half4 seated = mix(over(torso, paw), over(paw, torso), smoothstep(252.0, 280.0, body.y));
      return over(faceInk, over(seated, back));
    }
    half4 result = over(faceInk, over(torso, back));
    if (pose.y > 0.5) {
      result = over(part(3.0, row, body + shift), result);
    }
    if (row == 1.0 || row == 2.0) {
      float jointWeight = smoothstep(3.0, 40.0, distance(body, armJoints.xy));
      float2 arm = unrotate(body, armJoints.zw, pose.z * jointWeight);
      if (presence < 1.0) {
        // Fold the wrist toward the shoulder as the paw lowers. The prop follows its hand.
        float tuck = (1.0 - presence) * smoothstep(9.0, 60.0, distance(arm, armJoints.xy));
        float side = sign(armJoints.z - center.x);
        arm = unrotate(arm, armJoints.xy, -side * 0.24 * tuck);
        arm.y = armJoints.y + (arm.y - armJoints.y) / (1.0 - 0.25 * tuck);
      }
      arm = armJoints.xy + (arm - armJoints.xy) / (1.0 + pose.w * jointWeight);
      result = over(part(4.0, row, arm + shift), result);
    }
    return result;
  }

  half4 main(float2 local) {
    if (dog > 0.5) {
      // Three paws stay planted on this one body. Only the far foreleg travels.
      return drawPose(local, float2(191.0, 140.0), float2(0.0), float2(0.0), partsNow, joints, 1.0);
    }
    if (blend >= 1.0) return drawPose(local, face, float2(0.0), atlasShift, partsNow, joints, 1.0);
    float2 center = mix(oldFace, face, blend);
    half4 before = drawPose(local, oldFace, center - oldFace, oldAtlasShift, partsBefore, oldJoints, 1.0 - blend);
    if (blend <= 0.0) return before;
    half4 after = drawPose(local, face, center - face, atlasShift, partsNow, joints, blend);
    return mix(before, after, blend);
  }
`);
if (!source) throw new Error('캐릭터 움직임을 준비할 수 없습니다.');
export const characterShader = source;
