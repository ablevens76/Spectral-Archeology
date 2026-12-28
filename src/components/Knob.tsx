import React, { useRef, useState } from 'react';

export interface KnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  color?: string;
  size?: number;
  format?: (val: number) => string;
  onChange: (val: number) => void;
}

/**
 * Accessible hardware rotary knob supporting pointer drag (mouse + touch),
 * keyboard arrows / Home / End, and double-click reset.
 */
export const Knob: React.FC<KnobProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue,
  unit = '',
  color = '#f59e0b',
  size = 50,
  format,
  onChange,
}) => {
  const [dragging, setDragging] = useState(false);
  const startY = useRef(0);
  const startVal = useRef(value);

  const range = Math.max(1e-9, max - min);
  const clamped = Math.max(min, Math.min(max, value));
  const norm = (clamped - min) / range;
  const angle = norm * 270 - 135;

  const r = 20;
  const circ = 2 * Math.PI * r;
  const arcLen = circ * 0.75;
  const filled = arcLen * norm;

  const snap = (v: number) => {
    const bounded = Math.max(min, Math.min(max, v));
    return step > 0 ? Math.round(bounded / step) * step : bounded;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    startY.current = e.clientY;
    startVal.current = clamped;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const fine = e.shiftKey ? 0.25 : 1.0;
    const dy = startY.current - e.clientY;
    const next = startVal.current + (dy / 140) * range * fine;
    onChange(snap(next));
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mult = e.shiftKey ? 10 : 1;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(snap(clamped + step * mult));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(snap(clamped - step * mult));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  const displayVal = format
    ? format(clamped)
    : `${step >= 1 ? Math.round(clamped) : clamped.toFixed(step >= 0.1 ? 1 : 2)}${unit}`;

  return (
    <div className="knob-wrap">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Number(clamped.toFixed(4))}
        aria-valuetext={displayVal}
        title={`${label}: ${displayVal} (drag up/down, Shift=fine, double-click=reset)`}
        className="knob-control"
        style={{ width: size, height: size }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={handleKeyDown}
        onDoubleClick={() => {
          if (defaultValue !== undefined) onChange(defaultValue);
        }}
      >
        <svg width={size} height={size} viewBox="0 0 60 60" aria-hidden="true">
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="#0c1018"
            stroke="#242c3c"
            strokeWidth="5"
            strokeDasharray={`${arcLen} ${circ}`}
            strokeLinecap="round"
            transform="rotate(135 30 30)"
          />
          <circle
            cx="30"
            cy="30"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="5"
            strokeDasharray={`${filled} ${circ}`}
            strokeLinecap="round"
            transform="rotate(135 30 30)"
            style={{ filter: dragging ? `drop-shadow(0 0 6px ${color})` : 'none' }}
          />
          <g transform={`rotate(${angle} 30 30)`}>
            <circle cx="30" cy="30" r="14" fill="#171d29" stroke="#2c3547" strokeWidth="1" />
            <line x1="30" y1="18" x2="30" y2="25" stroke="#f8fafc" strokeWidth="2.4" strokeLinecap="round" />
          </g>
        </svg>
      </div>
      <div className="knob-label">{label}</div>
      <div className="knob-value">{displayVal}</div>
    </div>
  );
};
