import { Skia } from '@shopify/react-native-skia';
import { boksoonStoolHeight } from './idleActivities';

const source = Skia.RuntimeEffect.Make(`
  uniform shader furnishings;
  uniform float4 room;
  uniform float3 actor;
  uniform float2 hand, action;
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
    float inAir = clamp(actor.z / 24.0, 0.0, 1.0);
    float2 d = p / float2(width * (1.0 + 0.18 * inAir), 5.0 + 3.0 * inAir);
    float alpha = mix(0.21, 0.09, inAir) * exp(-2.0 * dot(d,d));
    return half4(0.21, 0.15, 0.11, 1.0) * alpha;
  }
  half4 furniture(float2 p) {
    if (room.x == 1.0) {
      float2 size = float2(1.15, 1.0) * ${boksoonStoolHeight.toFixed(1)};
      return prop(0.0, p, float2(-3.0 - size.x, -size.y), size);
    }
    if (room.x == 2.0) {
      half4 stand = prop(0.0,p,float2(-40,-134),float2(149,134));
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
    half4 back=over(furniture(destination),shadow(p-actor.xy,room.w));
    return back;
  }
`);
if (!source) throw new Error('방의 소품을 표시할 수 없습니다.');
export const roomShader = source;

// 동공과 하이라이트는 원래 자리에 둔다. 같은 얼굴 텍스처 안에서 눈꺼풀만 덮어 잔상을 없앤다.
const eyes = Skia.RuntimeEffect.Make(`
  uniform shader atlas;
  uniform float closed;
  uniform float4 eyeA, paintA, eyeB, paintB;
  half4 lid(half4 base, float2 uv, float4 eye, float4 paint) {
    float2 d = uv - eye.xy;
    float2 p = float2(dot(d, paint.zw), dot(d, float2(-paint.w, paint.z)));
    float2 q = p / eye.zw;
    float rim = dot(q,q);
    if (rim >= 1.0) return base;
    float arch = sqrt(max(0.0,1.0-q.x*q.x));
    float shut = 0.22 * eye.w * arch;
    float top = mix(-eye.w*arch, shut, closed);
    float bottom = mix(eye.w*arch, shut, closed);
    float cover = 1.0-smoothstep(top-0.65,top+0.65,p.y) + smoothstep(bottom-0.65,bottom+0.65,p.y);
    float line = (1.0-smoothstep(0.38,1.25,abs(p.y-top))) * arch * smoothstep(0.0,0.27,closed);
    half3 skin = atlas.eval(paint.xy + float2(q.x*1.5,q.y)).rgb;
    half3 color = mix(skin,half3(0.22,0.15,0.13),line);
    float mask = (1.0-smoothstep(0.84,1.0,rim)) * max(cover,line);
    return half4(mix(base.rgb,color*base.a,mask),base.a);
  }
  half4 main(float2 p) {
    half4 base = atlas.eval(p);
    if (closed <= 0.0 || base.a == 0.0) return base;
    return lid(lid(base,p,eyeA,paintA),p,eyeB,paintB);
  }`);
if (!eyes) throw new Error('캐릭터 눈꺼풀을 표시할 수 없습니다.');
export const eyelidShader = eyes;

// 같은 메시를 먼저 잉크색으로 한 번 그린다. 모든 조각의 원화를 그 위에 올려 겹친 관절에 이중 선이 남지 않는다.
const outline = Skia.RuntimeEffect.Make(`
  uniform shader atlas;
  half4 main(float2 p) {
    half a = atlas.eval(p).a;
    if (a < 0.98) {
      float r = 1.25;
      a = max(a,max(atlas.eval(p+float2(r,0)).a,atlas.eval(p-float2(r,0)).a));
      a = max(a,max(atlas.eval(p+float2(0,r)).a,atlas.eval(p-float2(0,r)).a));
    }
    return half4(0.23,0.17,0.15,1.0) * (a * 0.60);
  }`);
if (!outline) throw new Error('캐릭터 윤곽을 표시할 수 없습니다.');
export const outlineShader = outline;
