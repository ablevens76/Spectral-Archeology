import React, { useState, useEffect, useRef } from 'react';

interface KnobProps {
  value: number; // 0 to 1
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  label: string;
  color?: string;
  size?: number;
}

export const Knob: React.FC<KnobProps> = ({ 
  value, 
  onChange, 
  label, 
  color = "#06b6d4", 
  size = 64,
  min = 0,
  max = 1
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const startY = useRef<number>(0);
  const startVal = useRef<number>(0);

  // Convert normalized value (0-1) to angle (-145 to 145 degrees)
  const normalizedValue = (value - min) / (max - min);
  const angle = normalizedValue * 290 - 145;
  
  // SVG calculation
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (normalizedValue * circumference * 0.8); // Leave gap at bottom

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    startY.current = e.clientY;
    startVal.current = value;
    document.body.style.cursor = 'ns-resize';
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const dy = startY.current - e.clientY;
      const sensitivity = 0.005;
      let newVal = startVal.current + dy * sensitivity * (max - min);
      newVal = Math.max(min, Math.min(max, newVal));
      onChange(newVal);
    };

    const handleMouseUp = () => {
      setIsDragging(false);
      document.body.style.cursor = 'default';
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, max, min, onChange]);

  return (
    <div className="flex flex-col items-center gap-2 group select-none">
      <div 
        className="relative cursor-pointer transform active:scale-95 transition-transform"
        style={{ width: size, height: size }}
        onMouseDown={handleMouseDown}
      >
        {/* Background Tick Ring */}
        <svg width={size} height={size} viewBox="0 0 60 60" className="transform rotate-90">
          <circle 
            cx="30" cy="30" r="20" 
            className="stroke-gray-800 fill-gray-900/50"
            strokeWidth="6"
          />
          <circle 
            cx="30" cy="30" r="20" 
            stroke={color}
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-all duration-75 fill-none stroke-[4px] drop-shadow-[0_0_8px_rgba(0,0,0,0.5)]"
            style={{ 
                filter: `drop-shadow(0 0 5px ${color})`,
                transformOrigin: 'center',
                transform: 'rotate(145deg)' // Start offset
            }}
          />
        </svg>
        
        {/* Indicator Dot */}
        <div 
          className="absolute top-0 left-0 w-full h-full pointer-events-none flex items-center justify-center"
          style={{ transform: `rotate(${angle}deg)` }}
        >
          <div className="w-1 h-3 bg-white absolute -top-[2px] rounded-full shadow-md" />
        </div>
      </div>
      <div className="text-center">
        <div className="text-[10px] font-mono uppercase tracking-widest text-gray-400 group-hover:text-gray-200 transition-colors">
            {label}
        </div>
        <div className="text-xs font-bold font-mono text-gray-500">
            {value.toFixed(2)}
        </div>
      </div>
    </div>
  );
};