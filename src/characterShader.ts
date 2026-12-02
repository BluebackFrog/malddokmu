import { Skia } from '@shopify/react-native-skia';
import { boksoonStoolHeight } from './idleActivities';

const source = Skia.RuntimeEffect.Make(`
  uniform shader furnishings;
  uniform float4 room;
  uniform float2 actor, hand, action;
  uniform float destinationFloor, foreground;
  uniform float2 watering;
  half4 over(half4 front, half4 back) {
    return front + (1.0 - front.a) * back;
  }
  float2 unrotate(float2 p, float2 center, float angle) {
    float c = cos(angle), s = sin(angle);
    float2 d = p - center;
    return center + float2(c*d.x + s*d.y, c*d.y - s*d.x);
  }
  half4 prop(float index, float2 point, float2 corner, float2 size) {
    float2 uv = (point - corner) / size;
    if (min(uv.x, uv.y) < 0.0 || max(uv.x, uv.y) > 1.0) return half4(0);
    float2 tile = float2(mod(index, 4.0), floor(index / 4.0));
    return furnishings.eval(tile * 160.0 + 2.5 + uv * 155.0);
  }
  half4 shadow(float2 p, float width) {
    float2 d = p / float2(width, 5.0);
    float alpha = 0.21 * exp(-2.0 * dot(d,d));
    return half4(0.21, 0.15, 0.11, 1.0) * alpha;
  }
  half4 furniture(float2 p) {
    if (room.x == 1.0) {
      float2 size = float2(1.15, 1.0) * ${boksoonStoolHeight.toFixed(1)};
      return prop(0.0, p, float2(-3.0 - size.x, -size.y), size);
    }
    if (room.x == 2.0) {
      half4 stand = prop(0.0,p,float2(-45,-92),float2(132,92));
      return over(prop(5.0,p,float2(66,-66),float2(45,66)), stand);
    }
    if (room.x == 5.0) return prop(0.0,p,float2(27,-36),float2(74,36));
    if (room.x == 3.0) return prop(4.0, p, float2(84,-32), float2(19,32));
    return half4(0);
  }

  half4 maple(float2 p) {
    if (action.x != 5.0) return half4(0);
    float t = min(action.y, 1.0);
    float after = max(0.0, action.y - 1.0);
    // 잎이 출발하는 곳은 호담이의 실제 발끝이다. 앞발을 내리면 잎이 바닥 쪽으로 떨어진다.
    float2 center = mix(float2(115,-308), hand, t);
    center.x += sin(t * 11.0) * (1.0-t)*15.0;
    center = mix(center, float2(109,-5), after);
    center.x += 6.0 * sin(after * 6.283);
    float angle = (1.0-t)*sin(t*11.0) + after;
    half4 leaf = prop(6.0, unrotate(p, center, angle), center - float2(12,11), float2(24,22));
    return leaf * (1.0 - smoothstep(0.80, 1.0, after));
  }
  half4 main(float2 screen) {
    float2 p = screen;
    if (room.z < 0.0) p.x = 480.0 - p.x;
    float2 destination = p - float2(room.y,destinationFloor);
    if (foreground > 0.5) {
      if (room.x == 2.0 && watering.x > 0.08) {
        float2 spout = unrotate(hand+float2(33,-4),hand,-watering.x);
        float2 delta=destination-spout;
        float t=delta.y/(-57.0-spout.y);
        if (t>0.0 && t<1.0) {
          float spread = 1.8*t;
          float dx=delta.x-5.0*t;
          float lines=min(abs(dx-spread),abs(dx+spread));
          float a=(1.-smoothstep(.25,1.05,lines))*smoothstep(.08,.32,watering.x)*.64;
          return half4(.67,.82,.90,1)*a;
        }
      }
      if (room.x == 4.0) return maple(destination);
      return half4(0);
    }
    half4 back=over(furniture(destination),shadow(p-actor,room.w));
    return back;
  }
`);
if (!source) throw new Error('방의 소품을 표시할 수 없습니다.');
export const roomShader = source;
