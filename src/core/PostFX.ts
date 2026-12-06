import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/**
 * Bloom post-processing: neon signs, headlights, brake lights and lane
 * markings glow without blowing out the dusk sky. The bloom blur runs at
 * half resolution to keep the cost small (and the SwiftShader test path
 * usable). Tone mapping / sRGB stay in OutputPass, so the existing
 * exposure keys in Game.applyDusk keep working unchanged.
 */
export class PostFX {
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly bufSize = new THREE.Vector2();

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));
    renderer.getDrawingBufferSize(this.bufSize);
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(Math.max(1, this.bufSize.x / 2), Math.max(1, this.bufSize.y / 2)),
      0.55, // strength — neon glows, sky stays put
      0.4, // radius
      0.7, // threshold — below the dusk sky's luminance, above lit paint
    );
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  /** CSS-pixel size (same units as resizeRenderer). */
  setSize(width: number, height: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    // The composer just told the bloom pass to use full resolution; pull it
    // back to half — the blur hides the difference and it halves the cost.
    this.renderer.getDrawingBufferSize(this.bufSize);
    this.bloom.setSize(Math.max(1, Math.floor(this.bufSize.x / 2)), Math.max(1, Math.floor(this.bufSize.y / 2)));
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.composer.dispose();
  }
}
