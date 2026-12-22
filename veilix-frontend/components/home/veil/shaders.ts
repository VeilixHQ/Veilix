const CAMERA = `
uniform vec3 uC, uR, uU, uF;
uniform vec4 uLens;
vec4 lens(vec3 p) {
  vec3 r = p - uC;
  float d = dot(r, uF);
  return vec4(dot(r, uR) / uLens.x + uLens.z * d, dot(r, uU) / uLens.y + uLens.w * d, 1.0134 * d - 0.2013, d);
}`
export const SHADERS = {
  room: [`#version 300 es
in vec2 aP;
void main() { gl_Position = vec4(aP, 0.9999, 1.0); }`, `#version 300 es
precision highp float;
uniform vec3 uC, uR, uU, uF;
uniform vec4 uLens;
uniform vec2 uRes, uHalo;
uniform vec4 uMail;
uniform float uPush;
out vec4 o;
void main() {
  vec2 e = gl_FragCoord.xy / uRes;
  vec2 p = (e - uHalo) * vec2(uRes.x / uRes.y, 1.0);
  float k = exp(-dot(p, p) * 5.5) * smoothstep(0.0, 0.34, e.y) * smoothstep(0.0, 0.34, 1.0 - e.y);
  k *= smoothstep(0.0, 0.3, e.x) * smoothstep(0.0, 0.3, 1.0 - e.x);
  float glow = k * 0.9, sh = 0.0;
  vec2 n = e * 2.0 - 1.0 - uLens.zw;
  vec3 r = uF + uR * n.x * uLens.x + uU * n.y * uLens.y;
  if (r.y < -0.001) {
    vec2 g = (uC - r * (uC.y / r.y)).xz;
    vec2 b = abs(g - vec2(uMail.x + 0.08, -0.8 * uMail.y)) - vec2(0.65 * uMail.w, 0.33 * uMail.z);
    float s = (1.0 - smoothstep(-0.09, 0.13, length(max(b, 0.0)) + min(max(b.x, b.y), 0.0))) * uMail.w;
    float far = clamp((1.35 - g.y) / 4.0, 0.0, 1.0);
    float mid = uPush * exp(-g.y * g.y * 1.6 - max(0.0, -g.y) * 0.4);
    float w = 0.05 + 0.13 * far;
    float x = (g.x - 0.08 * far * 4.0 * 0.4 - mid) / w;
    float v = exp(-x * x) * smoothstep(1.5, 1.2, g.y) * (1.0 - smoothstep(0.35, 0.95, far));
    vec2 q = vec2((g.x - uMail.x) * 1.35, g.y * 3.2);
    float a1 = exp(-dot(g * vec2(1.9, 0.62), g * vec2(1.9, 0.62)));
    sh = clamp(max(s * 0.36, v * 0.44) + a1 * 0.15 + exp(-dot(q, q)) * 0.2 * uMail.w, 0.0, 0.8);
    sh *= smoothstep(0.0, 0.1, e.x) * smoothstep(0.0, 0.1, 1.0 - e.x) * smoothstep(0.0, 0.08, e.y);
  }
  float a = sh + glow * (1.0 - sh);
  o = vec4(vec3(0.42, 0.52, 0.82) * sh + vec3(glow * (1.0 - sh)), a);
}`],
  mail: [`#version 300 es
in vec2 aP;
uniform vec4 uPose;
uniform vec3 uAt;
${CAMERA}
out vec2 vP;
out float vX;
void main() {
  vP = aP * vec2(0.65, 0.42) * 1.02;
  vec3 p = vec3(vP, uAt.z) * uPose.w;
  float c = cos(uPose.z), s = sin(uPose.z);
  p.xy = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  c = cos(uPose.y); s = sin(uPose.y);
  p = vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s) + vec3(uAt.xy, 0.0);
  vX = p.x;
  gl_Position = lens(p);
}`, `#version 300 es
precision highp float;
uniform sampler2D uA, uB;
uniform float uSeam, uFace;
in vec2 vP;
in float vX;
out vec4 o;
void main() {
  vec2 q = abs(vP) - vec2(0.65, 0.42) + 0.034;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.034;
  float a = 1.0 - smoothstep(-0.5, 0.5, d / fwidth(d));
  if (a < 0.02) discard;
  vec3 c = vec3(0.80, 0.85, 0.95);
  if (uFace > 0.5) {
    vec2 t = vec2(vP.x / 1.3 + 0.5, 0.5 - vP.y / 0.84);
    c = mix(texture(uA, t, -0.7).rgb, texture(uB, t, -0.7).rgb, smoothstep(uSeam - 0.01, uSeam + 0.01, vX));
    c *= 1.0 - 0.10 * smoothstep(-0.012, 0.0, d);
    c *= 1.0 - vec3(0.20, 0.15, 0.05) * exp(-abs(vX - uSeam) * 13.0);
  }
  o = vec4(c, a);
}`],
  veil: [`#version 300 es
in vec2 aG;
in vec3 aD;
${CAMERA}
out vec2 vC;
out vec3 vN, vE;
void main() {
  vec3 p = vec3(aD.x, aG);
  vC = vec2(aG.y / 2.7 + 0.5, (aG.x - 0.09) / 2.96);
  vN = vec3(1.0, -aD.y, -aD.z);
  vE = uC - p;
  gl_Position = lens(p);
}`, `#version 300 es
precision highp float;
uniform sampler2D uA;
uniform vec3 uC;
uniform float uClose;
uniform vec2 uFade;
in vec2 vC;
in vec3 vN, vE;
out vec4 o;
void main() {
  vec3 n = normalize(vN), e = normalize(vE);
  float f = dot(n, e);
  n = f < 0.0 ? -n : n;
  float nv = abs(f);
  float dense = 1.0 - exp(-0.36 / max(nv, 0.1));
  float lit = dot(n, normalize(vec3(-0.12 * sign(-uC.x), 0.55, 0.62)));
  vec3 pale = mix(vec3(0.775, 0.85, 0.985), vec3(0.70, 0.775, 0.985), uClose);
  vec3 deep = mix(vec3(0.44, 0.57, 0.965), vec3(0.30, 0.44, 0.93), uClose);
  vec3 c = mix(pale, deep, clamp(dense * 1.02 - 0.12 + (1.0 - vC.y) * 0.05, 0.0, 1.0));
  c += vec3(0.055, 0.05, 0.03) * lit;
  c += 0.10 * pow(max(lit, 0.0), 6.0);
  float x = uC.x > 0.0 ? 1.0 - vC.x : vC.x;
  float crest = texture(uA, vec2(x, 1.0 - vC.y), -0.7).r;
  c = mix(c, vec3(0.27, 0.36, 0.70), crest * 0.42);
  float hem = clamp(smoothstep(0.017, 0.014, vC.y) + smoothstep(0.007, 0.005, vC.x) + smoothstep(0.993, 0.995, vC.x), 0.0, 1.0);
  c = mix(c, deep, hem * 0.55);
  float a = mix(0.62 + dense * 0.34, 0.74 + dense * 0.26, uClose) + hem * 0.2 + crest * 0.08;
  a = min(a, 0.97) * (1.0 - smoothstep(uFade.y, uFade.x, vC.y));
  o = vec4(c, a);
}`]
}
