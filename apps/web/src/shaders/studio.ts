// The photographic studio every atom and bond is lit in: one large key softbox with real cast
// shadows, two tall strip lights behind the subject for edges, and a dim room. Everything is
// analytic and lives in view space, so the lights stay put while the molecule turns.

/** Direction to the key light in view space. Shared with the shadow camera. */
export const KEY_LIGHT: [number, number, number] = [0.42, 0.72, 0.62];

export const studioVert = /* glsl */ `
uniform mat4 uShadowMat;
varying vec3 vShadow;

// pushing the sample point off the surface stops a curved surface shadowing itself
void castFrom(vec3 world, vec3 normal) {
  vShadow = (uShadowMat * vec4(world + normal * 0.045, 1.0)).xyz;
}
`;

export const studioFrag = /* glsl */ `
precision highp sampler2DShadow;

uniform sampler2DShadow uShadow;
uniform float uShadowMix;
uniform vec2 uFog; // view distance where the light starts to fall off, and where it has

varying vec3 vShadow;

const vec3 KEY = vec3(${KEY_LIGHT.map((v) => v.toFixed(4)).join(", ")});

float keyShadow() {
  vec3 s = vShadow;
  float lit = 0.0;
  for (int i = 0; i < 12; i++) {
    float f = (float(i) + 0.5) / 12.0;
    float a = float(i) * 2.3999632;
    lit += textureLod(uShadow, vec3(s.xy + vec2(cos(a), sin(a)) * sqrt(f) * 0.0105, s.z - 0.0012), 0.0);
  }
  vec3 inside = step(vec3(0.0), s) * step(s, vec3(1.0));
  return mix(1.0, lit / 12.0, uShadowMix * inside.x * inside.y * inside.z);
}

// a rectangular light seen along r: 1 inside, soft edges set by roughness
float panel(vec3 r, vec3 dir, vec2 size, float soft) {
  vec3 w = normalize(dir);
  float d = dot(r, w);
  if (d <= 0.0) return 0.0;
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), w));
  vec2 p = abs(vec2(dot(r, u), dot(r, cross(w, u))) / d) - size;
  return (1.0 - smoothstep(-soft, soft, p.x)) * (1.0 - smoothstep(-soft, soft, p.y));
}

vec3 room(vec3 r, float soft, float sh) {
  float up = 0.5 + 0.5 * r.y;
  vec3 c = mix(vec3(0.012), vec3(0.11), up * up);
  c += vec3(1.0, 0.985, 0.96) * 4.2 * panel(r, KEY, vec2(0.42, 0.3), soft) * mix(0.25, 1.0, sh);
  c += vec3(0.34, 0.85, 1.0) * 2.8 * panel(r, vec3(-0.95, 0.12, -0.18), vec2(0.2, 1.3), soft);
  c += vec3(0.54, 0.68, 1.0) * 1.8 * panel(r, vec3(0.96, -0.05, -0.28), vec2(0.14, 1.3), soft);
  return c;
}

vec3 studio(vec3 base, vec3 n, vec3 v, float ao, float metal) {
  vec3 key = normalize(KEY);
  float ndl = dot(n, key);
  float sh = keyShadow();
  float diff = max(ndl, 0.0) * sh;
  float front = max(dot(n, v), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  // key, a broad fill from the camera side, and a little bounce from below
  vec3 light = vec3(1.0, 0.985, 0.965) * diff * 1.32 + vec3(0.78, 0.88, 1.0) * (0.06 + 0.19 * front + 0.15 * hemi);
  // A cool grazing light separates the unlit edges of neighbouring spheres.
  vec3 rim = vec3(0.19, 0.58, 0.72) * pow(1.0 - front, 2.8) * (0.55 - 0.35 * n.x);
  vec3 body = rim + pow(base, vec3(1.38)) * light * mix(0.78, 1.0, ao);

  float f = pow(1.0 - front, 5.0);
  vec3 r = reflect(-v, n);
  vec3 coat = room(r, 0.115, sh) * (0.085 + 0.55 * f) * mix(0.5, 1.0, ao);
  vec3 steel = room(r, 0.34, sh) * mix(base, vec3(1.0), f) * 0.95 + base * light * 0.34;
  vec3 col = mix(body + coat, steel, metal);

  float dist = length(vViewPos);
  return col * mix(1.0, 0.42, smoothstep(uFog.x, uFog.y, dist));
}
`;
