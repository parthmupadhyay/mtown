import type { EngineEventMap, IEventBus } from './types';

type ListenerFn = (payload: unknown) => void;

interface PendingRemoval {
  event: keyof EngineEventMap;
  listener: ListenerFn;
}

export class EventBus implements IEventBus {
  private readonly listeners = new Map<keyof EngineEventMap, ListenerFn[]>();
  private readonly pendingRemovals: PendingRemoval[] = [];
  private emitDepth = 0;
  private pendingClear = false;

  on<K extends keyof EngineEventMap>(
    event: K,
    listener: (payload: EngineEventMap[K]) => void
  ): () => void {
    const fn = listener as ListenerFn;

    // Cancel a deferred removal if the same listener is re-subscribed mid-emit.
    for (let i = this.pendingRemovals.length - 1; i >= 0; i--) {
      const pending = this.pendingRemovals[i];
      if (pending.event === event && pending.listener === fn) {
        this.pendingRemovals.splice(i, 1);
      }
    }

    let list = this.listeners.get(event);
    if (!list) {
      list = [];
      this.listeners.set(event, list);
    }
    if (!list.includes(fn)) {
      list.push(fn);
    }

    return () => {
      this.off(event, listener);
    };
  }

  off<K extends keyof EngineEventMap>(
    event: K,
    listener: (payload: EngineEventMap[K]) => void
  ): void {
    const fn = listener as ListenerFn;
    if (this.emitDepth > 0) {
      this.pendingRemovals.push({ event, listener: fn });
      return;
    }
    this.removeListenerNow(event, fn);
  }

  emit<K extends keyof EngineEventMap>(event: K, payload: EngineEventMap[K]): void {
    const list = this.listeners.get(event);
    if (!list || list.length === 0) {
      return;
    }

    this.emitDepth++;
    try {
      // Snapshot length to avoid executing listeners added during emit and allocate nothing.
      for (let i = 0, len = list.length; i < len; i++) {
        list[i](payload);
      }
    } finally {
      this.emitDepth--;
      if (this.emitDepth === 0) {
        if (this.pendingClear) {
          this.pendingClear = false;
          this.pendingRemovals.length = 0;
          this.listeners.clear();
        } else if (this.pendingRemovals.length > 0) {
          this.flushPendingRemovals();
        }
      }
    }
  }

  clear(): void {
    if (this.emitDepth > 0) {
      this.pendingClear = true;
      return;
    }
    this.pendingRemovals.length = 0;
    this.listeners.clear();
  }

  private removeListenerNow(event: keyof EngineEventMap, fn: ListenerFn): void {
    const list = this.listeners.get(event);
    if (!list) {
      return;
    }
    const idx = list.indexOf(fn);
    if (idx !== -1) {
      list.splice(idx, 1);
      if (list.length === 0) {
        this.listeners.delete(event);
      }
    }
  }

  private flushPendingRemovals(): void {
    for (let i = 0; i < this.pendingRemovals.length; i++) {
      const entry = this.pendingRemovals[i];
      this.removeListenerNow(entry.event, entry.listener);
    }
    this.pendingRemovals.length = 0;
  }
}
