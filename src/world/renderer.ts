import * as THREE from 'three/webgpu';
import { BALANCE, type QualityLevel } from '../data/balance';

export interface RendererContext {
  renderer: THREE.WebGPURenderer;
  backendName: 'WebGPU' | 'WebGL 2';
  applyQuality: (quality: QualityLevel) => void;
  resize: (width: number, height: number) => void;
  dispose: () => void;
}

export async function createRenderer(
  container: HTMLElement,
  initialQuality: QualityLevel,
): Promise<RendererContext> {
  const params = new URLSearchParams(window.location.search);
  const forceWebGL = params.get('webgl') === '1' || !('gpu' in navigator);

  const createInstance = async (useForceWebGL: boolean): Promise<THREE.WebGPURenderer> => {
    const renderer = new THREE.WebGPURenderer({
      antialias: true,
      forceWebGL: useForceWebGL,
      powerPreference: 'high-performance',
    });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    await renderer.init();
    return renderer;
  };

  let renderer: THREE.WebGPURenderer;
  if (forceWebGL) {
    renderer = await createInstance(true);
  } else {
    try {
      renderer = await createInstance(false);
    } catch {
      renderer = await createInstance(true);
    }
  }

  const isWebGPU = Boolean(
    (renderer.backend as unknown as { isWebGPUBackend?: boolean })?.isWebGPUBackend,
  );
  const backendName: 'WebGPU' | 'WebGL 2' = isWebGPU ? 'WebGPU' : 'WebGL 2';

  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const applyQuality = (quality: QualityLevel): void => {
    const preset = BALANCE.quality[quality];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatioMax));
    renderer.shadowMap.enabled = preset.shadows;
  };

  const resize = (width: number, height: number): void => {
    renderer.setSize(Math.max(1, width), Math.max(1, height), false);
  };

  applyQuality(initialQuality);
  resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

  return {
    renderer,
    backendName,
    applyQuality,
    resize,
    dispose: () => {
      renderer.dispose();
    },
  };
}
