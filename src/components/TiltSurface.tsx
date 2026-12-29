import React from 'react';

interface TiltSurfaceProps {
  children: React.ReactNode;
  className?: string;
  /** Maximum tilt angle in degrees at full intensity (default 7deg) */
  maxDeg?: number;
  /** Subtle parallax shift in px for layered depth feel (default 3px) */
  shiftPx?: number;
  /** Optional subtle depth/phase multiplier so neighboring cards feel spatially distinct */
  depth?: number;
  /** Render warm #FFD580 specular surface sheen */
  glare?: boolean;
}

/**
 * GPU-composited 3D tilt container driven purely by `--tilt-x`, `--tilt-y`,
 * and `--tilt-intensity` CSS variables (zero React re-renders per frame).
 */
export const TiltSurface: React.FC<TiltSurfaceProps> = ({
  children,
  className = '',
  maxDeg = 4.2,
  depth = 1,
  glare = true,
}) => {
  // Keep rotation subtle so touch targets and text remain effortless to interact with
  const clampedDeg = Math.min(5.2, maxDeg * 0.65 * depth);
  const style = {
    '--card-max-deg': `${clampedDeg.toFixed(2)}deg`,
  } as React.CSSProperties;

  return (
    <div style={style} className={`tilt-surface relative ${className}`}>
      {children}
      {glare && <div aria-hidden="true" className="tilt-glare" />}
    </div>
  );
};
