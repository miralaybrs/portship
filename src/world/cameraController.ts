import * as THREE from 'three/webgpu';
import { BALANCE } from '../data/balance';
import { sampleGerstnerWave } from './waves';

export type CameraMode = 'isometric' | 'topdown' | 'chase';

const CAMERA_MODES: readonly CameraMode[] = ['isometric', 'topdown', 'chase'];

export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  private mode: CameraMode = 'isometric';

  private targetYaw: number = BALANCE.camera.presets.isometric.yawOffset;
  private targetPitch: number = BALANCE.camera.presets.isometric.pitch;
  private targetDistance: number = BALANCE.camera.presets.isometric.distance;

  private currentYaw: number = this.targetYaw;
  private currentPitch: number = this.targetPitch;
  private currentDistance: number = this.targetDistance;

  private readonly lookAtPos = new THREE.Vector3();
  private initialized = false;
  private dragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private userYawOffset = 0;
  private readonly domElement: HTMLElement;

  constructor(domElement: HTMLElement, aspect: number) {
    this.domElement = domElement;
    this.camera = new THREE.PerspectiveCamera(
      BALANCE.camera.fov,
      aspect,
      BALANCE.camera.near,
      BALANCE.camera.far,
    );

    this.domElement.addEventListener('contextmenu', this.handleContextMenu);
    this.domElement.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.domElement.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  getMode(): CameraMode {
    return this.mode;
  }

  cycleMode(): CameraMode {
    const idx = (CAMERA_MODES.indexOf(this.mode) + 1) % CAMERA_MODES.length;
    this.setMode(CAMERA_MODES[idx]);
    return this.mode;
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    const preset = BALANCE.camera.presets[mode];
    this.targetPitch = preset.pitch;
    this.targetDistance = preset.distance;
    this.userYawOffset = 0;
    if (mode !== 'chase') {
      this.targetYaw = preset.yawOffset;
    }
  }

  resetToShip(shipHeading: number): void {
    this.userYawOffset = 0;
    const preset = BALANCE.camera.presets[this.mode];
    this.targetPitch = preset.pitch;
    this.targetDistance = preset.distance;
    if (this.mode === 'chase') {
      this.targetYaw = shipHeading + Math.PI;
    } else {
      this.targetYaw = shipHeading + preset.yawOffset;
    }
  }

  resize(width: number, height: number): void {
    this.camera.aspect = Math.max(0.1, width / Math.max(1, height));
    this.camera.updateProjectionMatrix();
  }

  update(
    dt: number,
    shipX: number,
    shipY: number,
    shipZ: number,
    shipHeading: number,
    waveTime: number,
    waveAmplitudeScale: number,
  ): void {
    if (this.mode === 'chase') {
      this.targetYaw = shipHeading + Math.PI + this.userYawOffset;
    }

    const desiredTarget = new THREE.Vector3(shipX, shipY + 2.2, shipZ);
    if (!this.initialized) {
      this.lookAtPos.copy(desiredTarget);
      this.currentYaw = this.targetYaw;
      this.currentPitch = this.targetPitch;
      this.currentDistance = this.targetDistance;
      this.initialized = true;
    } else {
      const k = 1 - Math.exp(-BALANCE.camera.smoothSpeed * dt);
      this.lookAtPos.lerp(desiredTarget, k);

      // Shortest-angle interpolation for yaw
      let diff = ((this.targetYaw - this.currentYaw + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      this.currentYaw += diff * k;
      this.currentPitch += (this.targetPitch - this.currentPitch) * k;
      this.currentDistance += (this.targetDistance - this.currentDistance) * k;
    }

    const horizDist = Math.cos(this.currentPitch) * this.currentDistance;
    const vertDist = Math.sin(this.currentPitch) * this.currentDistance;

    const camX = this.lookAtPos.x + Math.sin(this.currentYaw) * horizDist;
    const camZ = this.lookAtPos.z + Math.cos(this.currentYaw) * horizDist;
    let camY = this.lookAtPos.y + vertDist;

    // Never allow camera to dip below ocean surface
    const waveAtCam = sampleGerstnerWave(camX, camZ, waveTime, waveAmplitudeScale).y;
    const minY = waveAtCam + BALANCE.camera.waterClearance;
    if (camY < minY) camY = minY;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(this.lookAtPos);
  }

  dispose(): void {
    this.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.domElement.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.domElement.removeEventListener('wheel', this.handleWheel);
  }

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (e.button === 2) {
      this.dragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;

    if (this.mode === 'chase') {
      this.userYawOffset -= dx * BALANCE.camera.orbitSensitivity;
    } else {
      this.targetYaw -= dx * BALANCE.camera.orbitSensitivity;
    }
    this.targetPitch = Math.max(
      BALANCE.camera.minPitch,
      Math.min(BALANCE.camera.maxPitch, this.targetPitch + dy * BALANCE.camera.orbitSensitivity),
    );
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 2) {
      this.dragging = false;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const delta = Math.sign(e.deltaY) * BALANCE.camera.zoomSensitivity * this.targetDistance;
    this.targetDistance = Math.max(
      BALANCE.camera.minDistance,
      Math.min(BALANCE.camera.maxDistance, this.targetDistance + delta),
    );
  };
}
