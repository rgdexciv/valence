// Full-screen passes that finish the studio render.

export const screenVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Ambient occlusion from the depth buffer alone (scalable ambient obscurance): the soft dark
// seam where a bond enters an atom and where two atoms nearly touch.
export const aoFrag = /* glsl */ `
precision highp float;
uniform sampler2D uDepth;
uniform mat4 uProj;
uniform mat4 uProjInv;
uniform vec2 uRes;
varying vec2 vUv;

const float R = 1.05; // reach in angstrom
const int N = 14;

vec3 at(vec2 uv) {
  vec4 c = uProjInv * vec4(vec3(uv, textureLod(uDepth, uv, 0.0).r) * 2.0 - 1.0, 1.0);
  return c.xyz / c.w;
}

void main() {
  if (textureLod(uDepth, vUv, 0.0).r >= 1.0) {
    gl_FragColor = vec4(1.0);
    return;
  }
  vec3 p = at(vUv);
  vec2 px = 1.0 / uRes;
  vec3 r = at(vUv + vec2(px.x, 0.0)), l = at(vUv - vec2(px.x, 0.0));
  vec3 t = at(vUv + vec2(0.0, px.y)), b = at(vUv - vec2(0.0, px.y));
  // the nearer neighbour on each axis keeps normals clean at silhouettes
  vec3 dx = abs(r.z - p.z) < abs(l.z - p.z) ? r - p : p - l;
  vec3 dy = abs(t.z - p.z) < abs(b.z - p.z) ? t - p : p - b;
  vec3 n = normalize(cross(dx, dy));
  // ordered 4x4 pattern: every 4x4 block holds each rotation once, so the 4x4 blur in the
  // finishing pass averages it away completely
  vec2 g = mod(floor(gl_FragCoord.xy), 4.0);
  vec2 h = mod(g, 2.0), k = floor(g * 0.5);
  float noise = (4.0 * mod(2.0 * h.x + 3.0 * h.y, 4.0) + mod(2.0 * k.x + 3.0 * k.y, 4.0) + 0.5) / 16.0;
  vec2 reach = R * 0.5 * uProj[1][1] / -p.z * vec2(uRes.y / uRes.x, 1.0);
  float sum = 0.0;
  for (int i = 0; i < N; i++) {
    float a = (float(i) + 0.5 + 0.5 * noise) / float(N);
    float th = a * 31.4159 + noise * 6.2831853;
    vec3 q = at(vUv + vec2(cos(th), sin(th)) * a * reach) - p;
    float qq = dot(q, q);
    float f = max(R * R - qq, 0.0);
    sum += f * f * f * max((dot(q, n) - 0.03) / (qq + 0.02), 0.0);
  }
  float occ = sum * 4.6 / (pow(R, 6.0) * float(N));
  gl_FragColor = vec4(vec3(clamp(1.0 - occ, 0.0, 1.0)), 1.0);
}
`;

// Combine, tone-map and hand the depth on, so overlays drawn afterwards sit correctly in 3D.
export const finishFrag = /* glsl */ `
precision highp float;
uniform sampler2D uColor;
uniform sampler2D uDepth;
uniform sampler2D uAo;
uniform vec2 uRes;
uniform vec2 uAoRes;
uniform float uAoMix;
uniform float uPaper;
uniform float uGrid; // signed contrast, positive for lines and negative for dots
uniform float uPitch; // one scale bar in drawing-buffer pixels
uniform float uPixelRatio;
uniform float uSolid; // 0 on the drafting grid, 1 for a model
varying vec2 vUv;

// depth-aware blur: occlusion never bleeds from one atom onto another behind it
float occlusion(float d) {
  // a box exactly four texels wide that slides smoothly with the pixel: the end texels are
  // weighted by how much of them it covers
  float sum = 0.0, w = 0.0;
  vec2 p = vUv * uAoRes - 2.0;
  vec2 base = floor(p);
  vec2 f = p - base;
  for (int j = 0; j < 5; j++) {
    float wy = j == 0 ? 1.0 - f.y : j == 4 ? f.y : 1.0;
    for (int i = 0; i < 5; i++) {
      float wx = i == 0 ? 1.0 - f.x : i == 4 ? f.x : 1.0;
      vec2 uv = (base + vec2(float(i), float(j)) + 0.5) / uAoRes;
      float k = wx * wy * (exp(-abs(textureLod(uDepth, uv, 0.0).r - d) * 2600.0) + 1e-4);
      sum += textureLod(uAo, uv, 0.0).r * k;
      w += k;
    }
  }
  return sum / w;
}

// Khronos PBR Neutral: keeps saturated element colours true and only rolls off highlights
vec3 neutral(vec3 c) {
  const float start = 0.76;
  const float desat = 0.15;
  float x = min(c.r, min(c.g, c.b));
  c -= x < 0.08 ? x - 6.25 * x * x : 0.04;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < start) return c;
  float d = 1.0 - start;
  float np = 1.0 - d * d / (peak + d - start);
  c *= np / peak;
  return mix(vec3(np), c, 1.0 / (desat * (peak - np) + 1.0));
}

void main() {
  vec4 c = textureLod(uColor, vUv, 0.0);
  float d = textureLod(uDepth, vUv, 0.0).r;
  vec3 col = c.rgb;
  if (uAoMix > 0.01 && d < 1.0) col *= mix(1.0, occlusion(d), uAoMix);
  col = mix(col, neutral(col), uSolid);
  vec3 backdrop = vec3(uPaper);
  if (uGrid != 0.0 && uSolid > 0.0) {
    // Centre the paper on the optical axis. Only uncovered pixels get ink.
    vec2 p = gl_FragCoord.xy - floor(uRes * 0.5) - 0.5;
    vec2 major = abs(p - uPitch * round(p / uPitch)) / uPixelRatio;
    vec2 minor = abs(p - (uPitch / 5.0) * round(p * 5.0 / uPitch)) / uPixelRatio;
    float weight;
    if (uGrid > 0.0) {
      float fine = 1.0 - smoothstep(0.0, 1.0, min(minor.x, minor.y));
      float bold = 1.0 - smoothstep(0.1, 1.1, min(major.x, major.y));
      weight = max(fine * 0.21, bold * 0.42);
    } else {
      weight = 0.72 * (1.0 - smoothstep(0.35, 1.45, length(minor)));
    }
    // Soften the graph under the title and instruments at the canvas edges.
    float edge = min(vUv.y, 1.0 - vUv.y) * uRes.y / uPixelRatio;
    float fade = mix(0.52, 1.0, smoothstep(0.0, 140.0, edge));
    backdrop -= vec3(1.02, 0.94, 0.84) * weight * abs(uGrid) * uSolid * fade;
  }
  col += (1.0 - c.a) * backdrop;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  gl_FragDepth = d;
}
`;
