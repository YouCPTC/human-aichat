import {useCallback, useEffect, useRef, useState} from 'react';

export type TiltSensorSource = 'off' | 'gyro' | 'pointer';

export interface TiltPreferences {
  /** Ambient damped light & shadow reacting to gravity (default: true) */
  ambientLightEnabled: boolean;
  /** 3D card surface rotation (default: false to guarantee zero UI interference) */
  cardTiltEnabled: boolean;
  /** Effect strength multiplier: 0.6 (soft) | 1.0 (balanced) | 1.5 (vivid) */
  intensity: number;
}

export type MotionSubscriber = (x: number, y: number, intensity: number) => void;

const TILT_PREF_KEY = 'directlink_spatial_pref_v2';

export function loadTiltPreferences(): TiltPreferences {
  try {
    const raw = localStorage.getItem(TILT_PREF_KEY);
    if (!raw) {
      return {
        ambientLightEnabled: true,
        cardTiltEnabled: false,
        intensity: 1.0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<TiltPreferences>;
    return {
      ambientLightEnabled: parsed.ambientLightEnabled ?? true,
      cardTiltEnabled: parsed.cardTiltEnabled ?? false,
      intensity:
        typeof parsed.intensity === 'number' && parsed.intensity >= 0.4 && parsed.intensity <= 1.8
          ? parsed.intensity
          : 1.0,
    };
  } catch {
    return {
      ambientLightEnabled: true,
      cardTiltEnabled: false,
      intensity: 1.0,
    };
  }
}

export function saveTiltPreferences(pref: TiltPreferences): void {
  try {
    localStorage.setItem(TILT_PREF_KEY, JSON.stringify(pref));
  } catch {
    // ignore storage errors
  }
}

interface DeviceOrientationEventiOS extends DeviceOrientationEvent {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function getIOSPermissionFn(): (() => Promise<'granted' | 'denied'>) | null {
  if (typeof window === 'undefined' || typeof DeviceOrientationEvent === 'undefined') {
    return null;
  }
  const ctor = DeviceOrientationEvent as unknown as DeviceOrientationEventiOS;
  return typeof ctor.requestPermission === 'function' ? ctor.requestPermission.bind(ctor) : null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function applyDeadzone(delta: number, deadzone: number): number {
  if (Math.abs(delta) <= deadzone) return 0;
  return delta > 0 ? delta - deadzone : delta + deadzone;
}

function isEditingOrSelecting(): boolean {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (
    active &&
    (active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      (active as HTMLElement).isContentEditable)
  ) {
    return true;
  }
  const sel = window.getSelection?.();
  if (sel && !sel.isCollapsed && sel.toString().length > 0) {
    return true;
  }
  return false;
}

/**
 * Physically damped gravity motion controller (2nd-order spring-damper).
 * - Drives an isolated ambient light & shadow GPU layer via direct subscribers (ZERO `:root` style thrashing).
 * - Card 3D tilt defaults to OFF and only writes `:root` CSS vars when explicitly enabled & user is not interacting.
 */
export function useDeviceTilt(preferences: TiltPreferences) {
  const [sensorSource, setSensorSource] = useState<TiltSensorSource>('off');
  const [needsGyroPermission, setNeedsGyroPermission] = useState<boolean>(() =>
    Boolean(getIOSPermissionFn())
  );

  const targetRef = useRef({x: 0, y: 0});
  const posRef = useRef({x: 0, y: 0});
  const velRef = useRef({x: 0, y: 0});
  const baselineRef = useRef<{beta: number; gamma: number} | null>(null);
  const hasGyroSignalRef = useRef(false);
  const interactionPausedRef = useRef(false);
  const resumeTimerRef = useRef<number | null>(null);
  const subscribersRef = useRef<Set<MotionSubscriber>>(new Set());

  const subscribeMotion = useCallback((fn: MotionSubscriber) => {
    subscribersRef.current.add(fn);
    return () => {
      subscribersRef.current.delete(fn);
    };
  }, []);

  const recalibrate = useCallback(() => {
    baselineRef.current = null;
    targetRef.current = {x: 0, y: 0};
  }, []);

  const requestGyroPermission = useCallback(async (): Promise<boolean> => {
    const reqFn = getIOSPermissionFn();
    if (!reqFn) {
      setNeedsGyroPermission(false);
      return true;
    }
    try {
      const state = await reqFn();
      const granted = state === 'granted';
      if (granted) {
        setNeedsGyroPermission(false);
        baselineRef.current = null;
      }
      return granted;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const anyEnabled = (preferences.ambientLightEnabled || preferences.cardTiltEnabled) && !prefersReduced;

    // Ensure card tilt CSS variables are cleanly zeroed whenever cardTiltEnabled is OFF
    if (!preferences.cardTiltEnabled || prefersReduced) {
      root.style.setProperty('--tilt-x', '0');
      root.style.setProperty('--tilt-y', '0');
      root.style.setProperty('--tilt-intensity', '0');
    } else {
      root.style.setProperty('--tilt-intensity', String(preferences.intensity));
    }

    if (!anyEnabled) {
      setSensorSource('off');
      subscribersRef.current.forEach((fn) => fn(0, 0, 0));
      return;
    }

    hasGyroSignalRef.current = false;
    setSensorSource('pointer');

    const pauseForInteraction = () => {
      interactionPausedRef.current = true;
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
        resumeTimerRef.current = null;
      }
    };

    const scheduleResume = () => {
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
      resumeTimerRef.current = window.setTimeout(() => {
        interactionPausedRef.current = false;
        resumeTimerRef.current = null;
      }, 200);
    };

    const handleOrientation = (evt: DeviceOrientationEvent) => {
      if (evt.beta === null || evt.gamma === null) return;
      if (!hasGyroSignalRef.current) {
        hasGyroSignalRef.current = true;
        setSensorSource('gyro');
        setNeedsGyroPermission(false);
      }

      if (!baselineRef.current) {
        baselineRef.current = {beta: evt.beta, gamma: evt.gamma};
      } else {
        // Ultra-smooth resting posture adaptation
        baselineRef.current.beta += (evt.beta - baselineRef.current.beta) * 0.007;
        baselineRef.current.gamma += (evt.gamma - baselineRef.current.gamma) * 0.007;
      }

      const dGamma = applyDeadzone(evt.gamma - baselineRef.current.gamma, 1.5);
      const dBeta = applyDeadzone(evt.beta - baselineRef.current.beta, 1.5);

      targetRef.current.x = clamp(dGamma / 32, -1, 1);
      targetRef.current.y = clamp(dBeta / 32, -1, 1);
    };

    const handlePointerMove = (evt: PointerEvent) => {
      if (hasGyroSignalRef.current || evt.pointerType === 'touch' || evt.buttons > 0) return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      targetRef.current.x = clamp((evt.clientX / w - 0.5) * 1.5, -1, 1);
      targetRef.current.y = clamp((evt.clientY / h - 0.5) * 1.5, -1, 1);
    };

    const handlePointerLeave = () => {
      if (hasGyroSignalRef.current) return;
      targetRef.current.x = 0;
      targetRef.current.y = 0;
    };

    window.addEventListener('deviceorientation', handleOrientation, true);
    window.addEventListener('pointermove', handlePointerMove, {passive: true});
    if (preferences.cardTiltEnabled) {
      window.addEventListener('pointerdown', pauseForInteraction, {passive: true});
      window.addEventListener('pointerup', scheduleResume, {passive: true});
      window.addEventListener('pointercancel', scheduleResume, {passive: true});
    }
    document.addEventListener('mouseleave', handlePointerLeave);

    let rafId = 0;
    let lastTs = performance.now();
    let lastWrittenTiltX = 0;
    let lastWrittenTiltY = 0;

    // Second-order damped spring physics (smooth liquid inertia & zero jitter)
    const STIFFNESS = 42;
    const DAMPING = 9.2;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;

      const tx = targetRef.current.x;
      const ty = targetRef.current.y;

      const ax = (tx - posRef.current.x) * STIFFNESS - velRef.current.x * DAMPING;
      const ay = (ty - posRef.current.y) * STIFFNESS - velRef.current.y * DAMPING;

      velRef.current.x += ax * dt;
      velRef.current.y += ay * dt;
      posRef.current.x += velRef.current.x * dt;
      posRef.current.y += velRef.current.y * dt;

      // Clean rest snap
      if (
        Math.abs(tx - posRef.current.x) < 0.0008 &&
        Math.abs(velRef.current.x) < 0.001
      ) {
        posRef.current.x = tx;
        velRef.current.x = 0;
      }
      if (
        Math.abs(ty - posRef.current.y) < 0.0008 &&
        Math.abs(velRef.current.y) < 0.001
      ) {
        posRef.current.y = ty;
        velRef.current.y = 0;
      }

      // 1. Update isolated ambient light & shadow layer (never causes DOM reflow or selection flicker)
      if (preferences.ambientLightEnabled) {
        subscribersRef.current.forEach((fn) =>
          fn(posRef.current.x, posRef.current.y, preferences.intensity)
        );
      }

      // 2. Only update `:root` CSS vars when optional card tilt is explicitly ON
      if (preferences.cardTiltEnabled) {
        const paused = interactionPausedRef.current || isEditingOrSelecting();
        const cardX = paused ? 0 : posRef.current.x;
        const cardY = paused ? 0 : posRef.current.y;
        if (
          Math.abs(cardX - lastWrittenTiltX) > 0.0025 ||
          Math.abs(cardY - lastWrittenTiltY) > 0.0025
        ) {
          lastWrittenTiltX = cardX;
          lastWrittenTiltY = cardY;
          root.style.setProperty('--tilt-x', cardX.toFixed(3));
          root.style.setProperty('--tilt-y', cardY.toFixed(3));
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      if (resumeTimerRef.current !== null) {
        window.clearTimeout(resumeTimerRef.current);
      }
      window.removeEventListener('deviceorientation', handleOrientation, true);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', pauseForInteraction);
      window.removeEventListener('pointerup', scheduleResume);
      window.removeEventListener('pointercancel', scheduleResume);
      document.removeEventListener('mouseleave', handlePointerLeave);
      root.style.setProperty('--tilt-x', '0');
      root.style.setProperty('--tilt-y', '0');
    };
  }, [preferences.ambientLightEnabled, preferences.cardTiltEnabled, preferences.intensity]);

  return {
    sensorSource,
    needsGyroPermission,
    requestGyroPermission,
    recalibrate,
    subscribeMotion,
  };
}
