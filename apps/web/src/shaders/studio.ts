// Broad overhead illumination with soft self-shadowing, fixed in view space.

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

vec3 studio(vec3 base, vec3 n, vec3 v, float ao, float metal) {
  vec3 key = normalize(KEY);
  float shade = keyShadow();
  float diffuse = max(dot(n, key), 0.0) * shade;
  float facing = max(dot(n, v), 0.0);
  float fill = 0.28 + 0.13 * n.y + 0.13 * facing;
  float sheen = pow(max(dot(n, normalize(key + v)), 0.0), mix(12.0, 32.0, metal));
  vec3 col = base * (fill + diffuse * 0.64);
  col += vec3(0.023 + sheen * mix(0.074, 0.25, metal) * shade);
  col *= mix(0.72, 1.0, ao);
  float fog = smoothstep(uFog.x, uFog.y, length(vViewPos));
  return mix(col, vec3(0.58), fog * 0.18);
}
`;
