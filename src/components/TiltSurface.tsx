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
  maxDeg = 7,
  shiftPx = 3,
  depth = 1,
  glare = true,
}) => {
  const style = {
    '--card-max-deg': `${(maxDeg * depth).toFixed(2)}deg`,
    '--card-shift-px': `${(shiftPx * depth).toFixed(2)}px`,
  } as React.CSSProperties;

  return (
    <div style={style} className={`tilt-surface relative ${className}`}>
      {children}
      {glare && <div aria-hidden="true" className="tilt-glare" />}
    </div>
  );
};
