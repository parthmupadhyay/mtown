import type * as THREE from 'three';
import type { IInputManager, MouseButton } from './types';

export type InputPhase = 'fixed' | 'render';

export class InputManager implements IInputManager {
  private pointerLockElement: HTMLElement;
  private phase: InputPhase = 'render';

  private readonly keysDown = new Set<string>();
  private readonly justPressedFixed = new Set<string>();
  private readonly justReleasedFixed = new Set<string>();
  private readonly justPressedRender = new Set<string>();
  private readonly justPressedRenderCounts = new Map<string, number>();
  private readonly justReleasedRender = new Set<string>();

  private readonly mouseDown = new Set<MouseButton>();
  private readonly mousePressedFixed = new Set<MouseButton>();
  private readonly mousePressedRender = new Set<MouseButton>();

  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private scrollDelta = 0;

  private lastClientX = 0;
  private lastClientY = 0;
  private hasLastClient = false;
  private disposed = false;
  /** Hover-look + click-to-capture for players; disabled under automation for deterministic tests. */
  private readonly freeLook =
    typeof navigator === 'undefined' || !navigator.webdriver;

  constructor(domElement: HTMLElement = document.body) {
    this.pointerLockElement = domElement;
    this.bindWindowListeners();
    this.bindElementListeners(this.pointerLockElement);
  }

  setPhase(phase: InputPhase): void {
    this.phase = phase;
  }

  setPointerLockElement(element: HTMLElement): void {
    if (element === this.pointerLockElement) {
      return;
    }
    this.unbindElementListeners(this.pointerLockElement);
    this.pointerLockElement = element;
    if (!this.disposed) {
      this.bindElementListeners(this.pointerLockElement);
    }
  }

  isKeyDown(code: string): boolean {
    return this.keysDown.has(code);
  }

  wasKeyPressed(code: string): boolean {
    return this.phase === 'fixed'
      ? this.justPressedFixed.has(code)
      : this.justPressedRender.has(code);
  }

  getKeyPressCount(code: string): number {
    return this.phase === 'fixed'
      ? this.justPressedFixed.has(code)
        ? 1
        : 0
      : (this.justPressedRenderCounts.get(code) ?? 0);
  }

  wasKeyReleased(code: string): boolean {
    return this.phase === 'fixed'
      ? this.justReleasedFixed.has(code)
      : this.justReleasedRender.has(code);
  }

  isMouseDown(button: MouseButton): boolean {
    return this.mouseDown.has(button);
  }

  wasMousePressed(button: MouseButton): boolean {
    return this.phase === 'fixed'
      ? this.mousePressedFixed.has(button)
      : this.mousePressedRender.has(button);
  }

  getLookDelta(out: THREE.Vector2): THREE.Vector2 {
    return out.set(this.lookDeltaX, this.lookDeltaY);
  }

  consumeLookDelta(out: THREE.Vector2): void {
    out.set(this.lookDeltaX, this.lookDeltaY);
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
  }

  getScrollDelta(): number {
    return this.scrollDelta;
  }

  isPointerLocked(): boolean {
    return document.pointerLockElement === this.pointerLockElement;
  }

  requestPointerLock(): void {
    if (this.disposed) {
      return;
    }
    try {
      const maybePromise = this.pointerLockElement.requestPointerLock?.() as unknown;
      if (
        maybePromise &&
        typeof (maybePromise as Promise<void>).catch === 'function'
      ) {
        (maybePromise as Promise<void>).catch(() => {
          // Headless browsers without a user gesture may reject pointer lock.
        });
      }
    } catch {
      // Ignore pointer lock rejection in restricted/headless environments.
    }
  }

  endFixedStep(): void {
    this.justPressedFixed.clear();
    this.justReleasedFixed.clear();
    this.mousePressedFixed.clear();
  }

  endFrame(): void {
    this.justPressedRender.clear();
    this.justPressedRenderCounts.clear();
    this.justReleasedRender.clear();
    this.mousePressedRender.clear();
    this.scrollDelta = 0;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.unbindWindowListeners();
    this.unbindElementListeners(this.pointerLockElement);
    this.resetAllState();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    this.keysDown.add(e.code);
    if (!e.repeat) {
      this.justPressedFixed.add(e.code);
      this.justPressedRender.add(e.code);
      this.justPressedRenderCounts.set(
        e.code,
        (this.justPressedRenderCounts.get(e.code) ?? 0) + 1
      );
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keysDown.delete(e.code);
    this.justReleasedFixed.add(e.code);
    this.justReleasedRender.add(e.code);
  };

  private readonly onMouseDown = (e: MouseEvent): void => {
    if (e.button === 0 || e.button === 1 || e.button === 2) {
      const btn = e.button as MouseButton;
      if (!this.mouseDown.has(btn)) {
        this.mousePressedFixed.add(btn);
        this.mousePressedRender.add(btn);
      }
      this.mouseDown.add(btn);
    }
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    this.hasLastClient = true;
    // Capture the pointer on the first click so mouse movement alone steers the camera
    if (!this.isPointerLocked()) {
      this.requestPointerLock();
    }
  };

  private readonly onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0 || e.button === 1 || e.button === 2) {
      this.mouseDown.delete(e.button as MouseButton);
    }
  };

  private readonly onMouseEnter = (e: MouseEvent): void => {
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    this.hasLastClient = true;
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.isPointerLocked()) {
      this.lookDeltaX += e.movementX;
      this.lookDeltaY += e.movementY;
      return;
    }

    // Unlocked hover-look (no button required) & headless Playwright fallback.
    if (this.hasLastClient) {
      const dx =
        e.movementX !== 0 || e.movementY !== 0
          ? e.movementX
          : e.clientX - this.lastClientX;
      const dy =
        e.movementX !== 0 || e.movementY !== 0
          ? e.movementY
          : e.clientY - this.lastClientY;
      this.lookDeltaX += dx;
      this.lookDeltaY += dy;
    }
    this.lastClientX = e.clientX;
    this.lastClientY = e.clientY;
    this.hasLastClient = true;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    this.scrollDelta += e.deltaY;
  };

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly onBlur = (): void => {
    this.resetAllState();
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.resetAllState();
    }
  };

  private resetAllState(): void {
    this.keysDown.clear();
    this.justPressedFixed.clear();
    this.justReleasedFixed.clear();
    this.justPressedRender.clear();
    this.justPressedRenderCounts.clear();
    this.justReleasedRender.clear();
    this.mouseDown.clear();
    this.mousePressedFixed.clear();
    this.mousePressedRender.clear();
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.scrollDelta = 0;
    this.hasLastClient = false;
  }

  private bindWindowListeners(): void {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private unbindWindowListeners(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  private bindElementListeners(el: HTMLElement): void {
    el.addEventListener('mousedown', this.onMouseDown);
    el.addEventListener('mouseenter', this.onMouseEnter);
    el.addEventListener('wheel', this.onWheel, { passive: true });
    el.addEventListener('contextmenu', this.onContextMenu);
  }

  private unbindElementListeners(el: HTMLElement): void {
    el.removeEventListener('mousedown', this.onMouseDown);
    el.removeEventListener('mouseenter', this.onMouseEnter);
    el.removeEventListener('wheel', this.onWheel);
    el.removeEventListener('contextmenu', this.onContextMenu);
  }
}
