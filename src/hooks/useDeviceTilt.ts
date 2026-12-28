import {useCallback, useEffect, useRef, useState} from 'react';

export type TiltSensorSource = 'off' | 'gyro' | 'pointer';

export interface TiltPreferences {
  enabled: boolean;
  intensity: number; // 0.5 (soft) | 1.0 (balanced) | 1.5 (vivid)
}

const TILT_PREF_KEY = 'directlink_spatial_tilt_v1';

export function loadTiltPreferences(): TiltPreferences {
  try {
    const raw = localStorage.getItem(TILT_PREF_KEY);
    if (!raw) return {enabled: true, intensity: 1.0};
    const parsed = JSON.parse(raw) as Partial<TiltPreferences>;
    return {
      enabled: parsed.enabled ?? true,
      intensity:
        typeof parsed.intensity === 'number' && parsed.intensity >= 0.4 && parsed.intensity <= 1.8
          ? parsed.intensity
          : 1.0,
    };
  } catch {
    return {enabled: true, intensity: 1.0};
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

/**
 * 60fps zero-rerender 3D spatial tilt controller.
 * - Uses hardware DeviceOrientationEvent (beta/gamma) with auto-calibrated resting angle on mobile.
 * - Smoothly falls back to subtle viewport pointer parallax on desktop / devices without gyro.
 * - Writes spring-smoothed normalized values (-1..1) directly to CSS custom properties:
 *   `--tilt-x`, `--tilt-y`, `--tilt-intensity` on `:root`.
 */
export function useDeviceTilt(preferences: TiltPreferences) {
  const [sensorSource, setSensorSource] = useState<TiltSensorSource>('off');
  const [needsGyroPermission, setNeedsGyroPermission] = useState<boolean>(() =>
    Boolean(getIOSPermissionFn())
  );

  const targetRef = useRef({x: 0, y: 0});
  const currentRef = useRef({x: 0, y: 0});
  const baselineRef = useRef<{beta: number; gamma: number} | null>(null);
  const hasGyroSignalRef = useRef(false);
  const intensityRef = useRef(preferences.intensity);

  useEffect(() => {
    intensityRef.current = preferences.intensity;
    document.documentElement.style.setProperty(
      '--tilt-intensity',
      preferences.enabled ? String(preferences.intensity) : '0'
    );
  }, [preferences.enabled, preferences.intensity]);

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

    if (!preferences.enabled || prefersReduced) {
      root.style.setProperty('--tilt-x', '0');
      root.style.setProperty('--tilt-y', '0');
      root.style.setProperty('--tilt-intensity', '0');
      setSensorSource('off');
      return;
    }

    root.style.setProperty('--tilt-intensity', String(preferences.intensity));
    hasGyroSignalRef.current = false;
    setSensorSource('pointer');

    const handleOrientation = (evt: DeviceOrientationEvent) => {
      if (evt.beta === null || evt.gamma === null) return;
      if (!hasGyroSignalRef.current) {
        hasGyroSignalRef.current = true;
        setSensorSource('gyro');
        setNeedsGyroPermission(false);
      }

      // Establish comfortable holding baseline on first sample
      if (!baselineRef.current) {
        baselineRef.current = {beta: evt.beta, gamma: evt.gamma};
      } else {
        // Ultra-gentle drift adaptation so posture changes stay centered
        baselineRef.current.beta += (evt.beta - baselineRef.current.beta) * 0.006;
        baselineRef.current.gamma += (evt.gamma - baselineRef.current.gamma) * 0.006;
      }

      const dGamma = evt.gamma - baselineRef.current.gamma;
      const dBeta = evt.beta - baselineRef.current.beta;

      // Normalize +/- 26 degrees to [-1, 1]
      const nx = clamp(dGamma / 26, -1, 1);
      const ny = clamp(dBeta / 26, -1, 1);

      targetRef.current.x = nx;
      targetRef.current.y = ny;
    };

    const handlePointerMove = (evt: PointerEvent) => {
      // If hardware gyro is actively reporting, ignore pointer fallback
      if (hasGyroSignalRef.current || evt.pointerType === 'touch') return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      const nx = clamp((evt.clientX / w - 0.5) * 2, -1, 1);
      const ny = clamp((evt.clientY / h - 0.5) * 2, -1, 1);
      targetRef.current.x = nx;
      targetRef.current.y = ny;
    };

    const handlePointerLeave = () => {
      if (hasGyroSignalRef.current) return;
      targetRef.current.x = 0;
      targetRef.current.y = 0;
    };

    window.addEventListener('deviceorientation', handleOrientation, true);
    window.addEventListener('pointermove', handlePointerMove, {passive: true});
    document.addEventListener('mouseleave', handlePointerLeave);

    let rafId = 0;
    const tick = () => {
      // Smooth spring-like exponential easing (~60fps compositor updates, 0 React re-renders)
      const ease = hasGyroSignalRef.current ? 0.14 : 0.09;
      currentRef.current.x += (targetRef.current.x - currentRef.current.x) * ease;
      currentRef.current.y += (targetRef.current.y - currentRef.current.y) * ease;

      root.style.setProperty('--tilt-x', currentRef.current.x.toFixed(4));
      root.style.setProperty('--tilt-y', currentRef.current.y.toFixed(4));

      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('deviceorientation', handleOrientation, true);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
      root.style.setProperty('--tilt-x', '0');
      root.style.setProperty('--tilt-y', '0');
    };
  }, [preferences.enabled, preferences.intensity]);

  return {
    sensorSource,
    needsGyroPermission,
    requestGyroPermission,
    recalibrate,
  };
}
