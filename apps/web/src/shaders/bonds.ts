// Bond sticks: one instanced cylinder per drawn line. Start and end points are an
// interleaved view over the solver's stick buffer; the vertex shader builds the cylinder
// frame from them, so a moving bond costs no JavaScript at all.

import { lighting } from "./atoms";

export const bondVert = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aEnd;
attribute vec3 aColorA;
attribute vec3 aColorB;
attribute float aWidth;
attribute float aHide; // 1 when both ends are hydrogens being revealed

uniform float uStick;
uniform float uFlat;
uniform float uHReveal;

varying vec3 vNormal;
varying vec3 vView;
varying vec3 vColorA;
varying vec3 vColorB;
varying float vT;
varying float vLen;

void main() {
  vec3 axis = aEnd - aStart;
  float len = max(length(axis), 1e-5);
  vec3 d = axis / len;
  vec3 up = abs(d.z) < 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 bx = normalize(cross(up, d));
  vec3 bz = cross(d, bx);
  float t = position.y + 0.5;
  // a bond to a hydrogen grows out of the heavy atom during the fold
  float reach = mix(1.0, uHReveal, aHide);
  float rad = mix(uStick, 0.032, uFlat) * aWidth * mix(1.0, uHReveal, aHide);
  vec3 world = aStart + d * (t * len * reach) + (bx * position.x + bz * position.z) * rad;
  vec4 mv = modelViewMatrix * vec4(world, 1.0);
  vNormal = normalMatrix * (bx * normal.x + bz * normal.z);
  vView = -mv.xyz;
  vColorA = aColorA;
  vColorB = aColorB;
  vT = t;
  vLen = len;
  gl_Position = projectionMatrix * mv;
}
`;

export const bondFrag = /* glsl */ `
uniform vec3 uInk;
uniform float uFlat;

varying vec3 vNormal;
varying vec3 vView;
varying vec3 vColorA;
varying vec3 vColorB;
varying float vT;
varying float vLen;

${lighting}

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  vec3 base = mix(vColorA, vColorB, smoothstep(0.48, 0.52, vT));
  // contact shadow where the stick meets each atom
  float edge = min(vT, 1.0 - vT) * vLen;
  float ao = mix(0.45, 1.0, smoothstep(0.25, 0.62, edge));
  vec3 col = shade(base, n, v, ao);
  col = mix(col, uInk * 0.9, uFlat);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
