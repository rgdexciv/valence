// Render pipeline: key-light shadow map, lit subject into a multisampled HDR target, ambient
// occlusion at half resolution, then one finishing pass to the canvas. Overlays (grid, glass,
// orbitals, gizmos) are drawn on top against the finished depth.

import * as THREE from "three";
import { aoFrag, finishFrag, screenVert } from "@/shaders/post";
import { KEY_LIGHT } from "@/shaders/studio";

export class Studio {
  /** Shared by every lit material. */
  readonly uniforms = {
    uShadow: { value: null as THREE.Texture | null },
    uShadowMat: { value: new THREE.Matrix4() },
    uShadowMix: { value: 0 },
    uFog: { value: new THREE.Vector2(1e5, 2e5) },
  };
  /** Ambient occlusion can be dropped on slow GPUs. */
  occlusion = true;

  private shadow: THREE.WebGLRenderTarget;
  private color: THREE.WebGLRenderTarget;
  private ao: THREE.WebGLRenderTarget;
  private light = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  private bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  private screen = new THREE.Scene();
  private quad: THREE.Mesh;
  private flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private aoMat: THREE.ShaderMaterial;
  private finishMat: THREE.ShaderMaterial;
  private casters = new THREE.Scene();
  private pairs: { from: THREE.InstancedMesh; cast: THREE.InstancedMesh }[] = [];
  private dir = new THREE.Vector3();

  constructor(private renderer: THREE.WebGLRenderer) {
    const shadowDepth = new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType);
    shadowDepth.compareFunction = THREE.LessEqualCompare;
    shadowDepth.minFilter = THREE.LinearFilter;
    shadowDepth.magFilter = THREE.LinearFilter;
    this.shadow = new THREE.WebGLRenderTarget(1024, 1024, { depthTexture: shadowDepth });
    this.uniforms.uShadow.value = shadowDepth;
    // the lit shaders bind this from the first frame, before any shadow has been drawn
    renderer.initRenderTarget(this.shadow);

    const depth = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);
    this.color = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth });
    this.ao = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: false });

    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: screenVert,
      fragmentShader: aoFrag,
      uniforms: { uDepth: { value: depth }, uProj: { value: new THREE.Matrix4() }, uProjInv: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() } },
      depthTest: false,
      depthWrite: false,
    });
    this.finishMat = new THREE.ShaderMaterial({
      vertexShader: screenVert,
      fragmentShader: finishFrag,
      uniforms: {
        uColor: { value: this.color.texture },
        uDepth: { value: depth },
        uAo: { value: this.ao.texture },
        uRes: { value: new THREE.Vector2() },
        uAoRes: { value: new THREE.Vector2() },
        uAoMix: { value: 0 },
        uPaper: { value: 1 },
        uGrid: { value: 0 },
        uPitch: { value: 100 },
        uPixelRatio: { value: 1 },
        uSolid: { value: 0 },
      },
      depthFunc: THREE.AlwaysDepth,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finishMat);
    this.quad.frustumCulled = false;
    this.screen.add(this.quad);
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
  }

  /** Register a lit mesh as a shadow caster. It shares geometry, so it costs no memory. */
  addCaster(from: THREE.InstancedMesh) {
    const src = from.material as THREE.ShaderMaterial;
    const mat = new THREE.ShaderMaterial({ vertexShader: src.vertexShader, fragmentShader: "void main() { gl_FragColor = vec4(1.0); }", uniforms: src.uniforms, colorWrite: false });
    const cast = new THREE.InstancedMesh(from.geometry, mat, 1);
    cast.frustumCulled = false;
    this.casters.add(cast);
    this.pairs.push({ from, cast });
  }

  setPaper(brightness: number, grid: number) {
    this.finishMat.uniforms.uPaper.value = brightness;
    this.finishMat.uniforms.uGrid.value = grid;
  }

  setGridSpacing(width: number) {
    const ratio = this.renderer.getPixelRatio();
    this.finishMat.uniforms.uPitch.value = width * ratio;
    this.finishMat.uniforms.uPixelRatio.value = ratio;
  }

  resize() {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const half = new THREE.Vector2(Math.max(1, Math.ceil(s.x / 2)), Math.max(1, Math.ceil(s.y / 2)));
    this.color.setSize(s.x, s.y);
    this.ao.setSize(half.x, half.y);
    this.aoMat.uniforms.uRes.value.copy(s);
    this.finishMat.uniforms.uRes.value.copy(s);
    this.finishMat.uniforms.uAoRes.value.copy(half);
  }

  /**
   * @param depth 0 on the drafting grid, 1 for a 3D model: fades shadows, occlusion and the
   *              backdrop light in and out with the fold
   */
  render(subject: THREE.Scene, overlays: THREE.Scene, camera: THREE.PerspectiveCamera, centre: THREE.Vector3, radius: number, depth: number) {
    const r = this.renderer;
    const solid = depth > 0.01;
    this.uniforms.uShadowMix.value = depth;
    const dist = camera.position.distanceTo(centre);
    this.uniforms.uFog.value.set(dist - radius * 0.1, dist + radius * 1.9);

    if (solid) {
      // the key light is fixed to the camera, like a lamp beside the photographer
      this.dir.set(...KEY_LIGHT).normalize().applyQuaternion(camera.quaternion);
      const l = this.light;
      l.left = l.bottom = -radius;
      l.right = l.top = radius;
      l.near = 0.1;
      l.far = radius * 4;
      l.position.copy(centre).addScaledVector(this.dir, radius * 2);
      l.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
      l.lookAt(centre);
      l.updateProjectionMatrix();
      l.updateMatrixWorld();
      this.uniforms.uShadowMat.value.multiplyMatrices(this.bias, l.projectionMatrix).multiply(l.matrixWorldInverse);
      for (const { from, cast } of this.pairs) {
        cast.geometry = from.geometry;
        cast.count = from.count;
        cast.visible = from.visible;
      }
      r.setRenderTarget(this.shadow);
      r.clear();
      r.render(this.casters, l);
    }

    r.setRenderTarget(this.color);
    r.clear();
    r.render(subject, camera);

    const withAo = solid && this.occlusion;
    if (withAo) {
      this.aoMat.uniforms.uProj.value.copy(camera.projectionMatrix);
      this.aoMat.uniforms.uProjInv.value.copy(camera.projectionMatrixInverse);
      this.quad.material = this.aoMat;
      r.setRenderTarget(this.ao);
      r.render(this.screen, this.flatCam);
    }
    this.finishMat.uniforms.uAoMix.value = withAo ? depth : 0;
    this.finishMat.uniforms.uSolid.value = depth;
    this.quad.material = this.finishMat;
    r.setRenderTarget(null);
    r.clear();
    r.render(this.screen, this.flatCam);
    r.render(overlays, camera);
  }

  dispose() {
    this.shadow.depthTexture?.dispose();
    this.color.depthTexture?.dispose();
    this.shadow.dispose();
    this.color.dispose();
    this.ao.dispose();
    this.aoMat.dispose();
    this.finishMat.dispose();
    this.quad.geometry.dispose();
    for (const p of this.pairs) (p.cast.material as THREE.Material).dispose();
  }
}
