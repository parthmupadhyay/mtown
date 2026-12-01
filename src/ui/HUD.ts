import type {
  HUDViewState,
  IHUD,
  IInputManager,
  PlayerMode,
  TimeOfDay,
  WeaponSlot,
} from '../core/types';

const HUD_STYLE_ID = 'mtown-hud-style';

const HUD_CSS = `
#hud-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 10;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-variant-numeric: tabular-nums;
  color: #f8fafc;
}

.mt-hud-panel {
  background: rgba(11, 16, 32, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.28);
  border-radius: 8px;
  backdrop-filter: blur(4px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
}

.mt-top-left {
  position: fixed;
  top: 16px;
  left: 16px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.mt-perf-btn {
  pointer-events: auto;
  cursor: pointer;
  background: rgba(15, 23, 42, 0.82);
  color: #cbd5e1;
  border: 1px solid rgba(148, 163, 184, 0.35);
  border-radius: 6px;
  padding: 5px 10px;
  font: 600 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.03em;
}

.mt-perf-btn:hover {
  background: rgba(30, 41, 59, 0.95);
  color: #ffffff;
}

.mt-perf-readout {
  padding: 5px 10px;
  font: 600 12px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
  color: #38bdf8;
}

.mt-top-right {
  position: fixed;
  top: 16px;
  right: 16px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.mt-status-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mt-tod-badge {
  padding: 5px 12px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.mt-tod-day {
  border-color: rgba(56, 189, 248, 0.55);
  color: #bae6fd;
}

.mt-tod-sunset {
  border-color: rgba(251, 146, 60, 0.65);
  color: #fed7aa;
}

.mt-tod-night {
  border-color: rgba(129, 140, 248, 0.65);
  color: #c7d2fe;
}

.mt-stars {
  padding: 4px 10px;
  font-size: 18px;
  line-height: 1;
  letter-spacing: 3px;
}

.mt-star-off {
  color: rgba(148, 163, 184, 0.32);
}

.mt-star-on {
  color: #fbbf24;
  text-shadow: 0 0 8px rgba(251, 191, 36, 0.7);
}

.mt-stars.is-wanted {
  border-color: rgba(239, 68, 68, 0.72);
  animation: mt-siren-border 0.6s infinite alternate;
}

@keyframes mt-siren-border {
  0% {
    border-color: rgba(239, 68, 68, 0.85);
    box-shadow: 0 0 10px rgba(239, 68, 68, 0.35);
  }
  100% {
    border-color: rgba(59, 130, 246, 0.85);
    box-shadow: 0 0 10px rgba(59, 130, 246, 0.35);
  }
}

.mt-health-box {
  width: 196px;
  padding: 7px 10px;
}

.mt-health-label {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 5px;
  color: #e2e8f0;
}

.mt-health-track {
  width: 100%;
  height: 7px;
  border-radius: 4px;
  background: rgba(148, 163, 184, 0.22);
  overflow: hidden;
}

.mt-health-fill {
  height: 100%;
  width: 100%;
  border-radius: 4px;
  background: linear-gradient(90deg, #10b981, #34d399);
  transition: width 80ms linear;
}

.mt-bottom-right {
  position: fixed;
  right: 16px;
  bottom: 16px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.mt-speed-box {
  padding: 8px 14px;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: #facc15;
}

.mt-weapon-box {
  padding: 7px 14px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.03em;
  color: #f8fafc;
}

.mt-prompt {
  position: fixed;
  left: 50%;
  bottom: 42px;
  transform: translateX(-50%);
  padding: 8px 16px;
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.02em;
  color: #fef08a;
}

.mt-crosshair {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 0;
  height: 0;
  transform: translate(-50%, -50%);
}

.mt-ch-tick {
  position: absolute;
  background: rgba(248, 250, 252, 0.9);
  box-shadow: 0 0 2px rgba(0, 0, 0, 0.8);
}

.mt-ch-top {
  width: 2px;
  height: 7px;
  left: -1px;
  top: -14px;
}

.mt-ch-bot {
  width: 2px;
  height: 7px;
  left: -1px;
  top: 7px;
}

.mt-ch-left {
  width: 7px;
  height: 2px;
  left: -14px;
  top: -1px;
}

.mt-ch-right {
  width: 7px;
  height: 2px;
  left: 7px;
  top: -1px;
}

.mt-crosshair.is-aiming .mt-ch-top {
  top: -10px;
}
.mt-crosshair.is-aiming .mt-ch-bot {
  top: 3px;
}
.mt-crosshair.is-aiming .mt-ch-left {
  left: -10px;
}
.mt-crosshair.is-aiming .mt-ch-right {
  left: 3px;
}

.is-hidden {
  display: none !important;
}
`;

export class HUD implements IHUD {
  private readonly input: IInputManager;

  private root: HTMLElement | null = null;
  private styleEl: HTMLStyleElement | null = null;

  private perfBtn: HTMLButtonElement | null = null;
  private perfPanel: HTMLDivElement | null = null;
  private todBadge: HTMLDivElement | null = null;
  private starsBox: HTMLDivElement | null = null;
  private readonly starSpans: HTMLSpanElement[] = [];
  private healthText: HTMLSpanElement | null = null;
  private healthFill: HTMLDivElement | null = null;
  private speedBox: HTMLDivElement | null = null;
  private weaponBox: HTMLDivElement | null = null;
  private promptBox: HTMLDivElement | null = null;
  private crosshair: HTMLDivElement | null = null;

  private perfVisible = false;
  private initialized = false;
  private disposed = false;

  // Cached primitive state for zero-mutation no-op frames
  private lastPerfVisible: boolean | null = null;
  private lastFps = -1;
  private lastDraws = -1;
  private lastTimeOfDay: TimeOfDay | null = null;
  private lastStars = -1;
  private lastHealth = -1;
  private lastMaxHealth = -1;
  private lastMode: PlayerMode | null = null;
  private lastSpeed = -1;
  private lastSlot: WeaponSlot | 0 = 0;
  private lastWeaponName = '';
  private lastPrompt: string | null | undefined = undefined;
  private lastAiming: boolean | null = null;
  private lastCrosshairVisible: boolean | null = null;

  constructor(input: IInputManager) {
    this.input = input;
  }

  init(): void {
    if (this.initialized || this.disposed) return;
    this.initialized = true;

    let style = document.getElementById(HUD_STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement('style');
      style.id = HUD_STYLE_ID;
      style.textContent = HUD_CSS;
      document.head.appendChild(style);
    }
    this.styleEl = style;

    let root = document.getElementById('hud-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'hud-root';
      document.body.appendChild(root);
    }
    root.style.pointerEvents = 'none';
    root.textContent = '';
    this.root = root;

    // Top-left perf overlay & toggle button
    const topLeft = document.createElement('div');
    topLeft.className = 'mt-top-left';

    const perfBtn = document.createElement('button');
    perfBtn.type = 'button';
    perfBtn.className = 'mt-perf-btn';
    perfBtn.textContent = '[F3] Perf';
    perfBtn.addEventListener('click', this.onPerfButtonClick);

    const perfPanel = document.createElement('div');
    perfPanel.className = 'mt-hud-panel mt-perf-readout is-hidden';
    perfPanel.textContent = 'FPS: 0 | Draw Calls: 0';

    topLeft.appendChild(perfBtn);
    topLeft.appendChild(perfPanel);
    root.appendChild(topLeft);
    this.perfBtn = perfBtn;
    this.perfPanel = perfPanel;

    // Top-right status cluster (TimeOfDay, Wanted Stars, Health)
    const topRight = document.createElement('div');
    topRight.className = 'mt-top-right';

    const statusRow = document.createElement('div');
    statusRow.className = 'mt-status-row';

    const todBadge = document.createElement('div');
    todBadge.className = 'mt-hud-panel mt-tod-badge mt-tod-day';
    todBadge.textContent = 'DAY';

    const starsBox = document.createElement('div');
    starsBox.className = 'mt-hud-panel mt-stars';
    this.starSpans.length = 0;
    for (let i = 0; i < 5; i++) {
      const sp = document.createElement('span');
      sp.className = 'mt-star-off';
      sp.textContent = '☆';
      starsBox.appendChild(sp);
      this.starSpans.push(sp);
    }

    statusRow.appendChild(todBadge);
    statusRow.appendChild(starsBox);
    topRight.appendChild(statusRow);

    const healthBox = document.createElement('div');
    healthBox.className = 'mt-hud-panel mt-health-box';

    const healthLabel = document.createElement('div');
    healthLabel.className = 'mt-health-label';
    const healthTitle = document.createElement('span');
    healthTitle.textContent = 'HEALTH';
    const healthText = document.createElement('span');
    healthText.textContent = '100 / 100';
    healthLabel.appendChild(healthTitle);
    healthLabel.appendChild(healthText);

    const healthTrack = document.createElement('div');
    healthTrack.className = 'mt-health-track';
    const healthFill = document.createElement('div');
    healthFill.className = 'mt-health-fill';
    healthTrack.appendChild(healthFill);

    healthBox.appendChild(healthLabel);
    healthBox.appendChild(healthTrack);
    topRight.appendChild(healthBox);
    root.appendChild(topRight);

    this.todBadge = todBadge;
    this.starsBox = starsBox;
    this.healthText = healthText;
    this.healthFill = healthFill;

    // Bottom-right speedometer & active weapon
    const bottomRight = document.createElement('div');
    bottomRight.className = 'mt-bottom-right';

    const speedBox = document.createElement('div');
    speedBox.className = 'mt-hud-panel mt-speed-box is-hidden';
    speedBox.textContent = '';

    const weaponBox = document.createElement('div');
    weaponBox.className = 'mt-hud-panel mt-weapon-box';
    weaponBox.textContent = '[1] Unarmed';

    bottomRight.appendChild(speedBox);
    bottomRight.appendChild(weaponBox);
    root.appendChild(bottomRight);
    this.speedBox = speedBox;
    this.weaponBox = weaponBox;

    // Bottom-center interaction prompt
    const promptBox = document.createElement('div');
    promptBox.className = 'mt-hud-panel mt-prompt is-hidden';
    promptBox.textContent = '';
    root.appendChild(promptBox);
    this.promptBox = promptBox;

    // Center reticle crosshair
    const crosshair = document.createElement('div');
    crosshair.className = 'mt-crosshair is-hidden';
    for (const cls of ['mt-ch-top', 'mt-ch-bot', 'mt-ch-left', 'mt-ch-right']) {
      const tick = document.createElement('div');
      tick.className = `mt-ch-tick ${cls}`;
      crosshair.appendChild(tick);
    }
    root.appendChild(crosshair);
    this.crosshair = crosshair;

    window.addEventListener('keydown', this.onKeyDownPreventF3);
  }

  togglePerfOverlay(): boolean {
    this.perfVisible = !this.perfVisible;
    this.syncPerfVisibility();
    return this.perfVisible;
  }

  setInteractionPrompt(text: string | null): void {
    if (!this.promptBox || text === this.lastPrompt) return;
    this.lastPrompt = text;
    if (text && text.length > 0) {
      this.promptBox.textContent = text;
      this.promptBox.classList.remove('is-hidden');
    } else {
      this.promptBox.textContent = '';
      this.promptBox.classList.add('is-hidden');
    }
  }

  update(_dt: number, _alpha: number): void {
    if (!this.initialized || this.disposed) return;
    if (this.input.wasKeyPressed('F3')) {
      this.togglePerfOverlay();
    }
  }

  updateState(snapshot: HUDViewState): void {
    if (!this.initialized || this.disposed) return;

    this.syncPerfVisibility();

    // Perf telemetry text
    const fps = Math.round(snapshot.fps);
    const draws = Math.round(snapshot.drawCalls);
    if (
      this.perfPanel &&
      this.perfVisible &&
      (fps !== this.lastFps || draws !== this.lastDraws)
    ) {
      this.lastFps = fps;
      this.lastDraws = draws;
      this.perfPanel.textContent = `FPS: ${fps} | Draw Calls: ${draws}`;
    }

    // Time of Day badge
    if (this.todBadge && snapshot.timeOfDay !== this.lastTimeOfDay) {
      this.lastTimeOfDay = snapshot.timeOfDay;
      this.todBadge.textContent = snapshot.timeOfDay;
      this.todBadge.classList.remove(
        'mt-tod-day',
        'mt-tod-sunset',
        'mt-tod-night'
      );
      if (snapshot.timeOfDay === 'DAY') {
        this.todBadge.classList.add('mt-tod-day');
      } else if (snapshot.timeOfDay === 'SUNSET') {
        this.todBadge.classList.add('mt-tod-sunset');
      } else {
        this.todBadge.classList.add('mt-tod-night');
      }
    }

    // Wanted stars
    const stars = Math.max(0, Math.min(5, Math.round(snapshot.wantedStars)));
    if (this.starsBox && stars !== this.lastStars) {
      this.lastStars = stars;
      for (let i = 0; i < 5; i++) {
        const span = this.starSpans[i];
        if (i < stars) {
          span.textContent = '★';
          span.className = 'mt-star-on';
        } else {
          span.textContent = '☆';
          span.className = 'mt-star-off';
        }
      }
      if (stars > 0) {
        this.starsBox.classList.add('is-wanted');
      } else {
        this.starsBox.classList.remove('is-wanted');
      }
    }

    // Health bar
    const hp = Math.max(0, Math.round(snapshot.health));
    const maxHp = Math.max(1, Math.round(snapshot.maxHealth));
    if (hp !== this.lastHealth || maxHp !== this.lastMaxHealth) {
      this.lastHealth = hp;
      this.lastMaxHealth = maxHp;
      if (this.healthText) {
        this.healthText.textContent = `${hp} / ${maxHp}`;
      }
      if (this.healthFill) {
        const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
        this.healthFill.style.width = `${pct}%`;
        this.healthFill.style.background =
          pct <= 30
            ? 'linear-gradient(90deg, #dc2626, #f87171)'
            : 'linear-gradient(90deg, #10b981, #34d399)';
      }
    }

    // Speedometer (cleared immediately when ON_FOOT)
    const speed = Math.max(0, Math.round(snapshot.speedKmh));
    if (
      this.speedBox &&
      (snapshot.mode !== this.lastMode ||
        (snapshot.mode === 'IN_VEHICLE' && speed !== this.lastSpeed))
    ) {
      this.lastMode = snapshot.mode;
      this.lastSpeed = speed;
      if (snapshot.mode === 'IN_VEHICLE') {
        this.speedBox.textContent = `${speed} KM/H`;
        this.speedBox.classList.remove('is-hidden');
      } else {
        this.speedBox.textContent = '';
        this.speedBox.classList.add('is-hidden');
      }
    }

    // Active Weapon
    if (
      this.weaponBox &&
      (snapshot.weaponSlot !== this.lastSlot ||
        snapshot.weaponName !== this.lastWeaponName)
    ) {
      this.lastSlot = snapshot.weaponSlot;
      this.lastWeaponName = snapshot.weaponName;
      this.weaponBox.textContent = `[${snapshot.weaponSlot}] ${snapshot.weaponName}`;
    }

    // Interaction Prompt
    if (snapshot.interactionPrompt !== this.lastPrompt) {
      this.setInteractionPrompt(snapshot.interactionPrompt);
    }

    // Dynamic Crosshair
    const showCrosshair =
      snapshot.mode === 'ON_FOOT' &&
      (snapshot.weaponSlot !== 1 || snapshot.isAiming);
    if (
      this.crosshair &&
      (showCrosshair !== this.lastCrosshairVisible ||
        snapshot.isAiming !== this.lastAiming)
    ) {
      this.lastCrosshairVisible = showCrosshair;
      this.lastAiming = snapshot.isAiming;
      this.crosshair.classList.toggle('is-hidden', !showCrosshair);
      this.crosshair.classList.toggle('is-aiming', snapshot.isAiming);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    window.removeEventListener('keydown', this.onKeyDownPreventF3);
    if (this.perfBtn) {
      this.perfBtn.removeEventListener('click', this.onPerfButtonClick);
    }
    if (this.root) {
      this.root.textContent = '';
    }
    if (this.styleEl && this.styleEl.parentNode) {
      this.styleEl.parentNode.removeChild(this.styleEl);
    }
    this.starSpans.length = 0;
  }

  private syncPerfVisibility(): void {
    if (!this.perfPanel || this.perfVisible === this.lastPerfVisible) return;
    this.lastPerfVisible = this.perfVisible;
    this.perfPanel.classList.toggle('is-hidden', !this.perfVisible);
  }

  private readonly onPerfButtonClick = (): void => {
    this.togglePerfOverlay();
  };

  private readonly onKeyDownPreventF3 = (e: KeyboardEvent): void => {
    if (e.code === 'F3') {
      e.preventDefault();
    }
  };
}
