import type { ShipControlInput } from './shipPhysics';

export interface ControlActions {
  onCycleCamera?: () => void;
  onResetCamera?: () => void;
  onTogglePause?: () => void;
  onHorn?: () => void;
}

export class ShipControls {
  private readonly keys = new Set<string>();
  private actions: ControlActions = {};
  private enabled = true;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  setActions(actions: ControlActions): void {
    this.actions = actions;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.keys.clear();
  }

  getInput(): ShipControlInput {
    if (!this.enabled) {
      return { throttleInput: 0, steerInput: 0 };
    }
    let throttleInput = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttleInput += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) throttleInput -= 1;

    let steerInput = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steerInput += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steerInput -= 1;

    return { throttleInput, steerInput };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
      return;
    }

    if (e.code === 'Escape') {
      e.preventDefault();
      this.actions.onTogglePause?.();
      return;
    }

    if (!this.enabled) return;

    if (e.code === 'KeyC' && !e.repeat) {
      e.preventDefault();
      this.actions.onCycleCamera?.();
      return;
    }
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      this.actions.onResetCamera?.();
      return;
    }
    if (e.code === 'KeyH' && !e.repeat) {
      this.actions.onHorn?.();
      return;
    }

    this.keys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleBlur = (): void => {
    this.keys.clear();
  };
}
