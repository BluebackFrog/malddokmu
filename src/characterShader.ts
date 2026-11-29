import { Skia } from '@shopify/react-native-skia';

const source = Skia.RuntimeEffect.Make(`
  uniform shader furnishings;
  uniform float4 room;
  uniform float2 actor, hand, action;
  uniform float seconds, destinationFloor, foreground;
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
  // 방의 가구는 목적지 좌표에 계속 그린다. 걸상은 인물 뒤, 찻잔은 손 앞에 놓인다.
  half4 furniture(float2 p) {
    if (room.x == 1.0) {
      half4 stool = prop(0.0, p, float2(-92,-79), float2(91,79));
      half4 table = prop(1.0, p, float2(-3,-131), float2(100,131));
      return over(table, stool);
    }
    if (room.x == 2.0) {
      half4 stand = prop(0.0,p,float2(-45,-92),float2(132,92));
      return over(prop(5.0,p,float2(66,-66),float2(45,66)), stand);
    }
    if (room.x == 5.0) return prop(0.0,p,float2(27,-36),float2(74,36));
    if (room.x == 3.0) return prop(4.0, p, float2(84,-32), float2(19,32));
    return half4(0);
  }

  half4 tea(float2 p) {
    float2 restingGrip = float2(54,-128);
    float angle = -0.60 * action.y;
    half4 effects = half4(0);
    if (action.x == 1.0) {
      float height = (restingGrip.y + 4.0 - p.y) / 23.0;
      if (height > 0.0 && height < 1.0) {
        float center = restingGrip.x - 10.0 + 1.9 * sin(9.0 * height - seconds * 3.2);
        float alpha = 0.42 * sin(3.14159 * height) * (1.0 - smoothstep(0.25, 1.5, abs(p.x - center)));
        effects = half4(alpha);
      }
    }
    if (action.x == 3.0 && action.y > 0.6) {
      float2 spout = unrotate(hand + float2(-11,7), hand, -angle);
      float2 rim = float2(23,-129);
      float2 line = rim - spout;
      float u = clamp(dot(p - spout,line) / max(1.0,dot(line,line)),0.0,1.0);
      float alpha = 0.75 * smoothstep(0.6,0.95,action.y) * (1.0 - smoothstep(0.25,1.25,length(p-spout-u*line)));
      effects = half4(0.84,0.79,0.66,1.0) * alpha;
    }
    return effects;
  }
  half4 maple(float2 p) {
    if (action.x != 5.0) return half4(0);
    float t = min(action.y, 1.0);
    float after = max(0.0, action.y - 1.0);
    float2 palm = after > 0.0 ? float2(84,-84) : hand;
    float2 center = mix(float2(115,-308), palm, t);
    center.x += sin(t * 11.0) * (1.0-t)*15.0 + 25.0 * after;
    center.y += 86.0 * after;
    float angle = (1.0-t)*sin(t*11.0) + after;
    return prop(6.0, unrotate(p, center, angle), center - float2(12,11), float2(24,22));
  }
  half4 main(float2 screen) {
    float2 p = screen;
    if (room.z < 0.0) p.x = 480.0 - p.x;
    float2 destination = p - float2(room.y,destinationFloor);
    if (foreground > 0.5) {
      if (room.x == 1.0) return tea(destination);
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
