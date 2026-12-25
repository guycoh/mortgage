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
  vec3 paper = gl_FrontFacing ? ink : mix(vec3(0.99, 0.974, 0.982), ink, 0.16);

  float d = dot(n, SUN) - SUN.z;
  float lit = 1.0 + (d < 0.0 ? d * 0.62 : d * 0.1);
  float shade = uUnder * (0.05 + 0.2 * exp(-(1.0 - vUv.x) * 2.6));
  lit = clamp(lit - shade, 0.0, 1.05);
  vec3 col = paper * mix(vec3(0.66, 0.52, 0.6), vec3(1.0), lit);

  // the cut edge of the sheet
  float edge = 1.0 - smoothstep(0.0, 1.3, min(e.x, e.y));
  col = mix(col, vec3(0.85, 0.76, 0.81), edge * 0.6);
  gl_FragColor = vec4(col, 1.0) * (cover * uAlpha);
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
  gl_FragColor = vec4(vec3(0.2, 0.05, 0.15) * a, a);
}
`;
