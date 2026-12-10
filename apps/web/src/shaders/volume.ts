// Raymarched scalar fields. Rust samples a field on a cubic grid (electron density, an atomic
// orbital, or a Hueckel molecular orbital); the grid is uploaded as a 3D texture and this
// shader marches the camera ray through its bounding box.
//   mode 0  electron cloud: emission-absorption volume tinted by element colour
//   mode 1  van der Waals surface: first crossing of the 0.06 density level, shaded as glass
//   mode 2  orbital: two phases, each a glowing contour shell around the iso level

export const volumeVert = /* glsl */ `
varying vec3 vPos;
void main() {
  vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const volumeFrag = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uVol;
uniform vec3 uCam;      // camera position in the box's local space (box spans -0.5..0.5)
uniform int uMode;
uniform float uIso;
uniform float uGain;
uniform float uDim;
uniform vec3 uPos;
uniform vec3 uNeg;

varying vec3 vPos;

vec2 boxHit(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / rd;
  vec3 t0 = (-0.5 - ro) * inv;
  vec3 t1 = (0.5 - ro) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  return vec2(max(max(tmin.x, tmin.y), tmin.z), min(min(tmax.x, tmax.y), tmax.z));
}

// grid nodes sit on the box corners; texels are cell-centred
vec4 field(vec3 p) {
  return textureLod(uVol, ((p + 0.5) * (uDim - 1.0) + 0.5) / uDim, 0.0);
}

void main() {
  vec3 ro = uCam;
  vec3 rd = normalize(vPos - uCam);
  vec2 hit = boxHit(ro, rd);
  float t0 = max(hit.x, 0.0);
  float t1 = hit.y;
  if (t1 <= t0) discard;

  const int STEPS = 72;
  float dt = (t1 - t0) / float(STEPS);
  // per-pixel start offset trades banding for fine grain
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  float t = t0 + dt * jitter;
  vec3 acc = vec3(0.0);
  float alpha = 0.0;
  float prev = 0.0;

  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    vec4 s = field(p);
    if (uMode == 0) {
      float d = s.a;
      if (d > 0.004) {
        vec3 c = mix(s.rgb / max(d, 1e-4), vec3(1.0), 0.16);
        float a = 1.0 - exp(-d * uGain * dt * 22.0);
        acc += (1.0 - alpha) * a * c * 1.2;
        alpha += (1.0 - alpha) * a;
      }
    } else if (uMode == 1) {
      float d = s.a;
      if (d > uIso) {
        // step back to the crossing, then shade with the field gradient as the normal
        float f = clamp((uIso - prev) / max(d - prev, 1e-5), 0.0, 1.0);
        vec3 q = p - rd * dt * (1.0 - f);
        float h = 1.0 / uDim;
        vec3 g = vec3(
          field(q + vec3(h, 0.0, 0.0)).a - field(q - vec3(h, 0.0, 0.0)).a,
          field(q + vec3(0.0, h, 0.0)).a - field(q - vec3(0.0, h, 0.0)).a,
          field(q + vec3(0.0, 0.0, h)).a - field(q - vec3(0.0, 0.0, h)).a
        );
        vec3 n = -normalize(g + 1e-6);
        vec4 sq = field(q);
        vec3 base = sq.rgb / max(sq.a, 1e-4);
        vec3 v = -rd;
        vec3 l = normalize(v + vec3(0.25, 0.35, 0.5));
        float diff = max(dot(n, l), 0.0);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 2.2);
        float spec = pow(max(dot(n, normalize(l + v)), 0.0), 64.0);
        // smoked glass: dark face-on so the skeleton reads through, lit along the outline
        vec3 col = base * (0.05 + 0.20 * diff) + mix(base, vec3(1.0), 0.25) * fres * 0.75 + vec3(spec) * 0.35;
        float a = clamp(0.46 + fres * 0.5, 0.0, 0.96);
        acc = col * a;
        alpha = a;
        break;
      }
      prev = d;
    } else {
      float d = max(s.r, s.g);
      if (d > uIso * 0.35) {
        vec3 c = s.r > s.g ? uPos : uNeg;
        float w = (d - uIso) / (0.42 * uIso);
        float shell = exp(-w * w);
        float body = smoothstep(uIso, uIso * 3.0, d);
        float a = 1.0 - exp(-(shell * 2.4 + body * 0.7) * uGain * dt * 10.0);
        acc += (1.0 - alpha) * a * c * (0.65 + 1.0 * shell);
        alpha += (1.0 - alpha) * a;
      }
    }
    if (alpha > 0.96) break;
    t += dt;
  }
  if (alpha < 0.003) discard;
  // encode the colour itself, then premultiply: encoding a premultiplied value turns thin
  // fog milky
  gl_FragColor = vec4(min(acc / alpha, vec3(1.0)), 1.0);
  #include <colorspace_fragment>
  gl_FragColor *= alpha;
}
`;

// Drafting grid under the sketch: one dot per bond length, a stronger one every fourth,
// fading out with distance so the plane has no visible edge.
export const gridVert = /* glsl */ `
varying vec2 vXY;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vXY = w.xy;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const gridFrag = /* glsl */ `
uniform float uOpacity;
uniform vec3 uColor;
uniform float uCell;
uniform vec2 uCentre;

varying vec2 vXY;

// a round dot of constant pixel size at every integer point of g
float dots(vec2 g, float px) {
  vec2 f = (fract(g - 0.5) - 0.5) / max(fwidth(g), vec2(1e-5));
  return 1.0 - smoothstep(px - 0.5, px + 0.5, length(f));
}

void main() {
  float minor = dots(vXY / uCell, 0.9);
  float major = dots(vXY / (uCell * 4.0), 1.5);
  vec2 d = vXY - uCentre;
  float fade = exp(-dot(d, d) / 900.0);
  float a = max(minor * 0.34, major * 0.62) * fade * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}
`;
