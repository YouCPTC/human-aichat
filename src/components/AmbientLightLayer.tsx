import React, {useEffect, useRef} from 'react';
import {MotionSubscriber} from '../hooks/useDeviceTilt';

interface AmbientLightLayerProps {
  enabled: boolean;
  subscribeMotion: (fn: MotionSubscriber) => () => void;
}

/**
 * Isolated GPU-composited ambient light & shadow overlay driven by damped gravity physics.
 * - Pure `pointer-events-none` visual layer; never alters layout, hit targets, or text selection.
 * - Primary warm amber caustic glides smoothly with gravity; counter-moving rim shadow adds depth.
 */
export const AmbientLightLayer: React.FC<AmbientLightLayerProps> = ({
  enabled,
  subscribeMotion,
}) => {
  const primaryOrbRef = useRef<HTMLDivElement | null>(null);
  const secondaryOrbRef = useRef<HTMLDivElement | null>(null);
  const shadowVeilRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled) return;

    return subscribeMotion((x, y, intensity) => {
      const k = Math.max(0.4, Math.min(1.6, intensity));
      // Warm caustic moves fluidly across the canvas (px offsets scaled to viewport)
      const px = x * 130 * k;
      const py = y * 110 * k;

      if (primaryOrbRef.current) {
        primaryOrbRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
        primaryOrbRef.current.style.opacity = String(Math.min(1, 0.55 + k * 0.25));
      }

      // Secondary counter-phase champagne highlight for realistic light refraction
      if (secondaryOrbRef.current) {
        const sx = -x * 95 * k;
        const sy = -y * 85 * k;
        secondaryOrbRef.current.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
        secondaryOrbRef.current.style.opacity = String(Math.min(0.95, 0.4 + k * 0.2));
      }

      // Subtle directional shadow cast opposite the light source
      if (shadowVeilRef.current) {
        const vx = -x * 60 * k;
        const vy = -y * 55 * k;
        shadowVeilRef.current.style.transform = `translate3d(${vx.toFixed(1)}px, ${vy.toFixed(1)}px, 0)`;
      }
    });
  }, [enabled, subscribeMotion]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-30 overflow-hidden"
    >
      {/* Primary warm amber gravity-driven light orb */}
      <div
        ref={primaryOrbRef}
        className="absolute -top-[22%] left-1/2 h-[64vmax] w-[64vmax] -translate-x-1/2 rounded-full will-change-transform"
        style={{
          background:
            'radial-gradient(circle, rgba(255, 213, 128, 0.16) 0%, rgba(255, 198, 92, 0.065) 36%, transparent 70%)',
        }}
      />

      {/* Secondary soft counter-phase rim glow */}
      <div
        ref={secondaryOrbRef}
        className="absolute -bottom-[26%] right-[-10%] h-[52vmax] w-[52vmax] rounded-full will-change-transform"
        style={{
          background:
            'radial-gradient(circle, rgba(255, 232, 184, 0.095) 0%, rgba(255, 213, 128, 0.03) 42%, transparent 70%)',
        }}
      />

      {/* Subtle counter-shifting shadow vignette for tactile light-shadow contrast */}
      <div
        ref={shadowVeilRef}
        className="absolute -inset-[12%] will-change-transform"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, transparent 48%, rgba(0, 0, 0, 0.28) 100%)',
        }}
      />
    </div>
  );
};
