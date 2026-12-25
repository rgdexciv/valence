// Ball-and-stick atoms: instanced spheres whose centres come straight from the solver's
// position buffer, lit by the studio in ./studio.

import { studioFrag, studioVert } from "./studio";

export const atomVert = /* glsl */ `
attribute vec3 aOffset;
attribute vec3 aColor;
attribute float aRadius;
attribute float aAo;
attribute float aState; // bit 0 hydrogen, bit 1 selected, bit 2 hovered, bit 3 metal

uniform float uBall;
uniform float uHReveal;
uniform float uShowH;
uniform float uMono;
uniform float uFlat;
uniform float uGrow;

centroid varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vColor;
varying float vAo;
varying float vSel;
varying float vHover;
varying float vMetal;

${studioVert}

void main() {
  float isH = mod(aState, 2.0);
  vSel = mod(floor(aState / 2.0), 2.0);
  vHover = mod(floor(aState / 4.0), 2.0);
  vMetal = mod(floor(aState / 8.0), 2.0);
  float touched = max(vSel, vHover);
  // on the grid a carbon is only a corner, as in any skeletal formula, until you point at it
  float r = mix(aRadius * uBall * (1.0 + 0.06 * touched), mix(0.027, 0.17, touched), uFlat) * mix(1.0, uHReveal * uShowH, isH);
  // lattice growth: atoms appear as the growth front passes them
  r *= 1.0 - smoothstep(uGrow - 1.5, uGrow, length(aOffset));
  vec3 world = aOffset + position * r;
  vec4 mv = modelViewMatrix * vec4(world, 1.0);
  castFrom(world, normal);
  vNormal = normalMatrix * normal;
  vViewPos = -mv.xyz;
  vColor = mix(aColor, vec3(dot(aColor, vec3(0.213, 0.715, 0.072))), uMono);
  vAo = aAo;
  gl_Position = projectionMatrix * mv;
}
`;

export const atomFrag = /* glsl */ `
uniform vec3 uAccent;
uniform vec3 uInk;
uniform float uFlat;

centroid varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vColor;
varying float vAo;
varying float vSel;
varying float vHover;
varying float vMetal;

${studioFrag}

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vViewPos);
  vec3 col = studio(vColor, n, v, vAo, vMetal);
  // selection is a lit edge, so the element's own colour stays readable
  float edge = 1.0 - max(dot(n, v), 0.0);
  float ring = smoothstep(0.42, 0.80, edge);
  col = mix(col, uAccent * 1.25, ring * max(vSel, vHover * 0.55));
  col = mix(col, mix(uInk, uAccent, max(vSel, vHover)), uFlat);
  gl_FragColor = vec4(col, 1.0);
}
`;

// Space-filling shell at the van der Waals radius: clear face-on, bright at grazing angles,
// blended additively so the skeleton stays visible inside.
export const glassVert = /* glsl */ `
attribute vec3 aOffset;
attribute vec3 aColor;
attribute float aShell;
attribute float aState;

uniform float uHReveal;
uniform float uShowH;
uniform float uMono;
uniform float uShell;

varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vColor;

void main() {
  float isH = mod(aState, 2.0);
  float r = aShell * uShell * mix(1.0, uHReveal * uShowH, isH);
  vec4 mv = modelViewMatrix * vec4(aOffset + position * r, 1.0);
  vNormal = normalMatrix * normal;
  vViewPos = -mv.xyz;
  vColor = mix(aColor, vec3(dot(aColor, vec3(0.213, 0.715, 0.072))), uMono);
  gl_Position = projectionMatrix * mv;
}
`;

export const glassFrag = /* glsl */ `
uniform float uOpacity;

varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vColor;

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vViewPos);
  float fres = pow(1.0 - abs(dot(n, v)), 2.4);
  vec3 key = normalize(vec3(0.42, 0.72, 0.62));
  float spec = pow(max(dot(n, normalize(key + v)), 0.0), 140.0);
  vec3 col = vColor * (0.035 + fres * 0.62) + vec3(1.0) * (spec * 0.35 + fres * fres * 0.10);
  gl_FragColor = vec4(col, (0.09 + fres * 0.58) * uOpacity);
  #include <colorspace_fragment>
}
`;
