// Ball-and-stick atoms: instanced spheres whose centres come straight from the solver's
// position buffer. Shading is a wrapped key light, a hemisphere fill, per-atom ambient
// occlusion computed in Rust, and a rim in the element's own colour (the neon edge).

export const lighting = /* glsl */ `
vec3 shade(vec3 base, vec3 n, vec3 v, float ao) {
  vec3 key = normalize(vec3(0.35, 0.55, 0.75));
  vec3 fill = normalize(vec3(-0.6, -0.25, 0.5));
  float diff = max(dot(n, key), 0.0) * 0.78 + max(dot(n, fill), 0.0) * 0.22;
  float hemi = 0.5 + 0.5 * n.y;
  float fres = pow(1.0 - max(dot(n, v), 0.0), 2.6);
  float spec = pow(max(dot(n, normalize(key + v)), 0.0), 56.0);
  vec3 lit = base * (0.16 + 0.22 * hemi + 0.80 * diff) * mix(0.42, 1.0, ao);
  lit += vec3(1.0) * spec * 0.30 * ao;
  lit += mix(base, vec3(1.0), 0.35) * fres * 0.85 * (0.55 + 0.45 * ao);
  return lit;
}
`;

export const atomVert = /* glsl */ `
attribute vec3 aOffset;
attribute vec3 aColor;
attribute float aRadius;
attribute float aAo;
attribute float aState; // bit 0 hydrogen, bit 1 selected, bit 2 hovered

uniform float uBall;
uniform float uHReveal;
uniform float uFlat;
uniform float uGrow;

varying vec3 vNormal;
varying vec3 vView;
varying vec3 vColor;
varying float vAo;
varying float vSel;
varying float vHover;

void main() {
  float isH = mod(aState, 2.0);
  vSel = mod(floor(aState / 2.0), 2.0);
  vHover = mod(floor(aState / 4.0), 2.0);
  float r = mix(aRadius * uBall, 0.1, uFlat) * mix(1.0, uHReveal, isH);
  // lattice growth: atoms appear as the growth front passes them
  r *= 1.0 - smoothstep(uGrow - 1.5, uGrow, length(aOffset));
  r *= 1.0 + 0.12 * max(vSel, vHover);
  vec4 mv = modelViewMatrix * vec4(aOffset + position * r, 1.0);
  vNormal = normalMatrix * normal;
  vView = -mv.xyz;
  vColor = aColor;
  vAo = aAo;
  gl_Position = projectionMatrix * mv;
}
`;

export const atomFrag = /* glsl */ `
uniform vec3 uAccent;
uniform vec3 uInk;
uniform float uFlat;

varying vec3 vNormal;
varying vec3 vView;
varying vec3 vColor;
varying float vAo;
varying float vSel;
varying float vHover;

${lighting}

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  vec3 col = shade(vColor, n, v, vAo);
  float fres = pow(1.0 - max(dot(n, v), 0.0), 2.0);
  col += uAccent * (vSel * (0.22 + fres * 1.4) + vHover * (0.10 + fres * 0.8));
  // on the drafting grid atoms are flat ink dots
  col = mix(col, mix(uInk, uAccent, max(vSel, vHover)), uFlat);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Space-filling shell at the van der Waals radius: mostly transparent face-on, bright at
// grazing angles, blended additively so the ball-and-stick skeleton stays visible inside.
export const glassFrag = /* glsl */ `
uniform float uOpacity;

varying vec3 vNormal;
varying vec3 vView;
varying vec3 vColor;
varying float vAo;

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  float ndv = abs(dot(n, v));
  float fres = pow(1.0 - ndv, 1.7);
  vec3 key = normalize(vec3(0.35, 0.55, 0.75));
  float spec = pow(max(dot(n, normalize(key + v)), 0.0), 90.0);
  vec3 tint = mix(vColor, vec3(1.0), 0.22);
  vec3 col = tint * (0.045 + fres * 0.62) + vec3(1.0) * spec * 0.4;
  gl_FragColor = vec4(col * uOpacity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const glassVert = /* glsl */ `
attribute vec3 aOffset;
attribute vec3 aColor;
attribute float aShell;
attribute float aState;

uniform float uHReveal;
uniform float uShell;

varying vec3 vNormal;
varying vec3 vView;
varying vec3 vColor;
varying float vAo;

void main() {
  float isH = mod(aState, 2.0);
  float r = aShell * uShell * mix(1.0, uHReveal, isH);
  vec4 mv = modelViewMatrix * vec4(aOffset + position * r, 1.0);
  vNormal = normalMatrix * normal;
  vView = -mv.xyz;
  vColor = aColor;
  vAo = 1.0;
  gl_Position = projectionMatrix * mv;
}
`;
