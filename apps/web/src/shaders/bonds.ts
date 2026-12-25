// Bond sticks: one instanced cylinder per drawn line. Start and end points are an
// interleaved view over the solver's stick buffer; the vertex shader builds the cylinder
// frame from them, so a moving bond costs no JavaScript at all.

import { studioFrag, studioVert } from "./studio";

export const bondVert = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aEnd;
attribute vec3 aColorA;
attribute vec3 aColorB;
attribute vec2 aMetalAB;
attribute float aWidth;
attribute float aHide; // 1 when one end is a hydrogen being revealed

uniform float uStick;
uniform float uFlat;
uniform float uHReveal;
uniform float uShowH;
uniform float uMono;

centroid varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vColorA;
varying vec3 vColorB;
varying vec2 vMetalAB;
varying float vT;

${studioVert}

void main() {
  vec3 axis = aEnd - aStart;
  float len = max(length(axis), 1e-5);
  vec3 d = axis / len;
  vec3 up = abs(d.z) < 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
  vec3 bx = normalize(cross(up, d));
  // right-handed with d as the cylinder's y axis, or the faces wind inside out
  vec3 bz = cross(bx, d);
  float t = position.y + 0.5;
  // a bond to a hydrogen grows out of the heavy atom during the fold
  float reach = mix(1.0, uHReveal * uShowH, aHide);
  float rad = mix(uStick * aWidth, 0.027, uFlat) * reach;
  vec3 nrm = bx * normal.x + bz * normal.z;
  vec3 world = aStart + d * (t * len * reach) + (bx * position.x + bz * position.z) * rad;
  vec4 mv = modelViewMatrix * vec4(world, 1.0);
  castFrom(world, nrm);
  vNormal = normalMatrix * nrm;
  vViewPos = -mv.xyz;
  vColorA = mix(aColorA, vec3(dot(aColorA, vec3(0.213, 0.715, 0.072))), uMono);
  vColorB = mix(aColorB, vec3(dot(aColorB, vec3(0.213, 0.715, 0.072))), uMono);
  vMetalAB = aMetalAB;
  vT = t;
  gl_Position = projectionMatrix * mv;
}
`;

export const bondFrag = /* glsl */ `
uniform vec3 uInk;
uniform float uFlat;

centroid varying vec3 vNormal;
varying vec3 vViewPos;
varying vec3 vColorA;
varying vec3 vColorB;
varying vec2 vMetalAB;
varying float vT;

${studioFrag}

void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vViewPos);
  // each half belongs to its atom; the seam is one pixel wide at any zoom
  float w = max(fwidth(vT), 1e-4);
  float s = smoothstep(0.5 - w, 0.5 + w, vT);
  vec3 col = studio(mix(vColorA, vColorB, s), n, v, 0.85, mix(vMetalAB.x, vMetalAB.y, s));
  col = mix(col, uInk, uFlat);
  gl_FragColor = vec4(col, 1.0);
}
`;
