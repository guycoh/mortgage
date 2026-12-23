// THE PAPER, AND THE STRIPS IT IS CUT INTO. World units are CSS pixels, and the
// page of the site is the plane z = 0, so a sheet lying flat is exactly as large
// as the same box in HTML. Colours are written as they are on screen (sRGB in,
// sRGB out), and anything lying flat and facing the reader is lit by exactly 1:
// a strip that lands on the band has the band's own colour.

const COMMON = /* glsl */ `
precision highp float;
const float PI = 3.14159265359;
// from above and a little to the left, in front of the page
const vec3 SUN = vec3(-0.3511, 0.5618, 0.7490);

vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
float soft(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
`;

/** In the shadow pass a point is where its shadow falls on the page, and what
 *  is written is how near the page it was: near is dark and tight, far is pale
 *  and wide. The two are blurred apart (BLUR) and laid down together (CAST). */
const PROJECT = /* glsl */ `
#ifdef SHADOW
  vHeight = max(0.0, world.z);
  world = vec3(world.xy - SUN.xy / SUN.z * vHeight * 0.55, 0.0);
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
`;

const SHADE = /* glsl */ `
#ifdef SHADOW
  float near = exp(-vHeight / 26.0);
  gl_FragColor = vec4(near, (1.0 - near) / (1.0 + vHeight / 420.0), 0.0, 1.0) * thrown;
  return;
#endif
`;

/* ------------------------------------------------------------------- a page */
export const SHEET_VERT = /* glsl */ `
${COMMON}
uniform vec2 uSize;
uniform vec3 uPos;
uniform vec4 uQuat;
uniform float uScale;
uniform float uLift;   // its place in the stack
uniform float uSlide;  // read pages, tucked back under the unread ones
uniform float uTurn;   // 0 unread, 1 lying face down on the right
uniform vec2 uAxis;    // the way it bends
uniform float uCurl;   // how much, in radians over half its height
uniform float uCorner; // the free corner, lifted
uniform float uWave;
uniform float uTime;
varying vec2 vUv;
varying vec3 vNormal;
varying float vHeight;

vec3 sheet(vec2 p) {
  vec3 q = vec3(p, 0.0);
  float half_ = uSize.y * 0.5;

  // the free corner comes up first
  float c = max(0.0, dot(p / uSize, vec2(-0.8, -0.62)) - 0.34);
  q.z += uCorner * c * c * 900.0;

  // the whole sheet, rolled about one axis: paper cannot bend both ways at once
  float k = uCurl / half_;
  if (abs(k) > 1e-6) {
    float u = dot(q.xy, uAxis);
    q.xy += uAxis * (sin(k * u) / k - u);
    q.z += (1.0 - cos(k * u)) / k;
  }
  q.z += uWave * sin(dot(p, uAxis) / half_ * 3.4 - uTime * 11.0) * (0.35 + 0.65 * length(p) / half_);

  // turning, like the page of a book that is bound on the right: the free edge
  // is pulled over first, and drags behind once the page is past the middle
  if (uTurn > 0.0) {
    float s = uSize.x * 0.5 - p.x;
    float t = clamp(uTurn * 1.16 - 0.16 * (p.y / uSize.y + 0.5), 0.0, 1.0);
    float e = t * t * (3.0 - 2.0 * t);
    float a = PI * e;
    float b = 2.3 * sin(PI * e) * cos(PI * e) / uSize.x;
    float x = abs(b) < 1e-6 ? s * cos(a) : (sin(a + b * s) - sin(a)) / b;
    float z = abs(b) < 1e-6 ? s * sin(a) : (cos(a) - cos(a + b * s)) / b;
    q = vec3(uSize.x * 0.5 - x, p.y, q.z + z);
  }
  q.x += uSlide * uSize.x;
  q.z += uLift;
  return q;
}

void main() {
  vUv = uv;
  vec2 p = position.xy * uSize;
  vec3 at = sheet(p);
  vec3 n = normalize(cross(sheet(p + vec2(1.5, 0.0)) - at, sheet(p + vec2(0.0, 1.5)) - at));
  vNormal = turned(uQuat, n);
  vec3 world = uPos + turned(uQuat, at * uScale);
  vHeight = 0.0;
  ${PROJECT}
}
`;

export const SHEET_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D uMap;
uniform vec2 uSize;
uniform float uAlpha;
uniform float uUnder;  // the shade a page being turned throws on the next one
varying vec2 vUv;
varying vec3 vNormal;
varying float vHeight;

void main() {
  // three pixels of corner
  vec2 e = (0.5 - abs(vUv - 0.5)) * uSize;
  vec2 r = max(vec2(0.0), 3.0 - e);
  float cover = 1.0 - smoothstep(2.4, 3.4, length(r));
  if (cover < 0.01) discard;
  float thrown = uAlpha;
  ${SHADE}
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 ink = texture2D(uMap, vUv).rgb;
  // the back shows what is printed on the front, faintly
  vec3 paper = gl_FrontFacing ? ink : mix(vec3(0.968, 0.976, 0.99), ink, 0.16);

  float d = dot(n, SUN) - SUN.z;
  float lit = 1.0 + (d < 0.0 ? d * 0.62 : d * 0.1);
  float shade = uUnder * (0.05 + 0.2 * exp(-(1.0 - vUv.x) * 2.6));
  lit = clamp(lit - shade, 0.0, 1.05);
  vec3 col = paper * mix(vec3(0.47, 0.54, 0.7), vec3(1.0), lit);

  // the cut edge of the sheet
  float edge = 1.0 - smoothstep(0.0, 1.3, min(e.x, e.y));
  col = mix(col, vec3(0.70, 0.755, 0.85), edge * 0.6);
  gl_FragColor = vec4(col, 1.0) * (cover * uAlpha);
}
`;

/* ---------------------------------------------------------------- the strips */
export const STRIP_VERT = /* glsl */ `
${COMMON}
attribute vec4 aFrom;  // centre and size on the page
attribute vec4 aTo;    // centre and size on the band
attribute vec2 aCut;   // the part of the page it carries, bottom and top
attribute vec4 aMark;  // the printed line: from, to, middle, half height (page units, 0..1)
attribute vec3 aInk;
attribute vec4 aTime;  // marked at, leaves at, how high it flies, which way it turns
uniform vec3 uPos;
uniform vec4 uQuat;
uniform float uScale;
uniform float uLift;
uniform float uT;
uniform float uFly;
varying vec2 vUv;
varying vec3 vNormal;
varying float vHeight;
varying vec3 vInk;
varying vec4 vMark;
varying float vMarked;
varying float vLand;
varying vec2 vAt;

vec3 along(float e, vec3 a, vec3 b, vec3 c, vec3 d) {
  float i = 1.0 - e;
  return i * i * i * a + 3.0 * i * i * e * b + 3.0 * i * e * e * c + e * e * e * d;
}

vec3 strip(vec2 q, float t, float loose) {
  // leaves gently, arrives slowing down
  float e = mix(t * t * (3.0 - 2.0 * t), 1.0 - pow(1.0 - t, 3.0), t);
  vec3 a = uPos + turned(uQuat, vec3(aFrom.xy, uLift) * uScale);
  vec3 d = vec3(aTo.xy, 0.0);
  vec3 way = d - a;
  vec3 b = a + vec3(way.x * 0.06, way.y * 0.1, aTime.z);
  vec3 c = d + vec3(-way.x * 0.2, -way.y * 0.02 - 26.0, aTime.z * 0.55);
  vec3 mid = along(e, a, b, c, d);

  float w = mix(aFrom.z * uScale, aTo.z, soft(0.16, 0.9, e));
  float h = mix(aFrom.w * uScale, aTo.w, soft(0.5, 0.98, e));

  // it turns over once, and the turn runs along it like a ribbon
  float run = aTime.w > 0.0 ? q.x + 0.5 : 0.5 - q.x;
  float over = soft(0.0, 1.0, clamp(t * 1.62 - 0.16 - 0.42 * run, 0.0, 1.0));
  float ang = PI * over * sign(aTime.w) + loose * 0.22 * sign(aTime.w) * (1.0 - t);
  float air = sin(PI * clamp(t, 0.0, 1.0));
  vec3 at = vec3(q.x * w, q.y * h * cos(ang), q.y * h * sin(ang));
  at.z += sin(q.x * 5.2 + t * 8.0 + aFrom.y) * air * min(w, 240.0) * 0.085;
  at.y += sin(q.x * 3.1 - t * 5.0 + aFrom.y * 0.7) * air * min(w, 240.0) * 0.05;
  // a long one tips less, or its ends would sweep the whole screen
  float roll = air * 0.3 * aTime.w * min(1.0, 230.0 / w);
  at.xy = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * at.xy;
  at.z += loose * 9.0 * (1.0 - t);
  return mid + at;
}

void main() {
  vec2 q = position.xy;
  float t = clamp((uT - aTime.y) / uFly, 0.0, 1.0);
  // the page comes apart a moment before its strips leave
  float loose = soft(aTime.y - 210.0, aTime.y, uT);
  vec3 world = strip(q, t, loose);
  vec3 dx = strip(q + vec2(0.006, 0.0), t, loose) - world;
  vec3 dy = strip(q + vec2(0.0, 0.05), t, loose) - world;
  vNormal = normalize(cross(dx, dy));
  vUv = vec2(q.x + 0.5, mix(aCut.x, aCut.y, q.y + 0.5));
  vInk = aInk;
  vMark = aMark;
  vMarked = clamp((uT - aTime.x) / 240.0, 0.0, 1.0);
  vLand = soft(0.72, 1.0, t);
  vAt = world.xy;
  vHeight = 0.0;
  ${PROJECT}
}
`;

export const STRIP_FRAG = /* glsl */ `
${COMMON}
uniform sampler2D uMap;
uniform float uAlpha;
uniform vec4 uBand;    // the band's box: centre and half size
uniform float uRound;
varying vec2 vUv;
varying vec3 vNormal;
varying float vHeight;
varying vec3 vInk;
varying vec4 vMark;
varying float vMarked;
varying float vLand;
varying vec2 vAt;

void main() {
  float thrown = uAlpha * (1.0 - vLand);
  ${SHADE}
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float d = dot(n, SUN) - SUN.z;
  float alpha = uAlpha;
  vec3 col;
  if (gl_FrontFacing) {
    vec3 paper = texture2D(uMap, vUv).rgb;
    // the line it is printed on takes its colour, from the right as it is read
    float done = 1.0 - pow(1.0 - vMarked, 3.0);
    float from = mix(vMark.y, vMark.x, done);
    vec2 px = fwidth(vUv) + 1e-6;
    float inX = clamp((vUv.x - from) / px.x + 0.5, 0.0, 1.0) * clamp((vMark.y - vUv.x) / px.x + 0.5, 0.0, 1.0);
    float inY = clamp((vMark.w - abs(vUv.y - vMark.z)) / px.y + 0.5, 0.0, 1.0);
    paper = mix(paper, vInk, inX * inY * step(0.001, vMarked));
    float lit = clamp(1.0 + (d < 0.0 ? d * 0.62 : d * 0.1), 0.0, 1.05);
    col = paper * mix(vec3(0.47, 0.54, 0.7), vec3(1.0), lit);
  } else {
    // the other side is the colour of its track, with the sheen of coated paper
    float lit = 1.0 + (d < 0.0 ? d * 0.6 : d * 0.55);
    vec3 h = normalize(SUN + vec3(0.0, 0.0, 1.0));
    float shine = max(0.0, pow(max(0.0, dot(n, h)), 26.0) - pow(h.z, 26.0)) * 0.34;
    col = mix(vInk * vec3(0.5, 0.52, 0.62), vInk, clamp(lit, 0.0, 1.0)) + max(0.0, lit - 1.0) * 0.5 * vInk + shine;
  }
  // the band has round ends
  vec2 e = abs(vAt - uBand.xy) - uBand.zw + uRound;
  float past = min(max(e.x, e.y), 0.0) + length(max(e, 0.0)) - uRound;
  alpha *= mix(1.0, clamp(0.5 - past, 0.0, 1.0), vLand);
  gl_FragColor = vec4(col, 1.0) * alpha;
}
`;

/* ---------------------------------------------------------------- the shadow */
export const FULL_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }
`;

/** Red is blurred a little, green a lot. uWide: how far apart the two samples of
 *  the same step are taken; the second round is wide enough only because the
 *  first has already smoothed what it would step over. */
export const BLUR_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
uniform vec2 uStep;
uniform vec2 uWide;
varying vec2 vUv;
void main() {
  vec2 sum = vec2(0.0);
  float all = 0.0;
  for (int i = -7; i <= 7; i++) {
    float g = exp(-float(i * i) / 18.0);
    sum += g * vec2(texture2D(uMap, vUv + uStep * float(i) * uWide.x).r, texture2D(uMap, vUv + uStep * float(i) * uWide.y).g);
    all += g;
  }
  gl_FragColor = vec4(sum / all, 0.0, 1.0);
}
`;

export const CAST_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  vec2 s = texture2D(uMap, vUv).rg;
  float a = min(0.42, s.r * 0.13 + s.g * 0.32);
  gl_FragColor = vec4(vec3(0.075, 0.118, 0.263) * a, a);
}
`;
