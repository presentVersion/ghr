import { useEffect, useId, useRef, useState } from 'react';

interface GoldenBubbleBotProps {
  size?: number;
  className?: string;
}

/**
 * Zero-WebGL, zero-dependency SVG + CSS Golden Bubble Bot matching the reference:
 * transparent glass shell, silver equator seam rings, top-right specular streaks,
 * glossy golden inner orb (#FFE58A -> #F2B705), and pointer-tracking blinking pill eyes.
 */
export function GoldenBubbleBot({ size = 56, className = '' }: GoldenBubbleBotProps) {
  const id = useId().replace(/:/g, '');
  const ref = useRef<HTMLDivElement>(null);
  const [gaze, setGaze] = useState({ x: 1.5, y: 1.2 });
  const [blink, setBlink] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) return;

    const onMove = (e: PointerEvent) => {
      if (!ref.current) return;
      const r = ref.current.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = Math.max(-1, Math.min(1, (e.clientX - cx) / 260));
      const dy = Math.max(-1, Math.min(1, (e.clientY - cy) / 260));
      setGaze({ x: dx * 4.5, y: dy * 3.5 });
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    const timer = window.setInterval(() => {
      setBlink(true);
      window.setTimeout(() => setBlink(false), 140);
    }, 3600);

    return () => {
      window.removeEventListener('pointermove', onMove);
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div
      ref={ref}
      style={{ width: size, height: size }}
      className={`relative select-none ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 120 120" className="w-full h-full block overflow-visible">
        <defs>
          <radialGradient id={`gold-${id}`} cx="38%" cy="30%" r="68%">
            <stop offset="0%" stopColor="#FFF2A8" />
            <stop offset="45%" stopColor="#FFE58A" />
            <stop offset="100%" stopColor="#F2B705" />
          </radialGradient>
          <radialGradient id={`glass-lower-${id}`} cx="50%" cy="80%" r="65%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.48)" />
            <stop offset="60%" stopColor="rgba(235,240,250,0.22)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.06)" />
          </radialGradient>
          <linearGradient id={`shell-rim-${id}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.95)" />
            <stop offset="50%" stopColor="rgba(220,226,238,0.65)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.9)" />
          </linearGradient>
        </defs>

        {/* Back upper seam arc */}
        <path
          d="M 15 62 A 45 16 0 0 1 105 62"
          fill="none"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1.6"
        />

        {/* Glossy golden inner orb */}
        <circle cx="60" cy="60" r="29" fill={`url(#gold-${id})`} />
        {/* Inner orb top-right specular pill */}
        <ellipse
          cx="73"
          cy="45"
          rx="5.5"
          ry="3.2"
          transform="rotate(35 73 45)"
          fill="rgba(255,255,255,0.85)"
        />

        {/* Two white rounded capsule eyes */}
        <g
          style={{
            transform: `translate(${gaze.x}px, ${gaze.y}px)`,
            transition: 'transform 90ms ease-out',
          }}
        >
          <rect
            x="49"
            y={blink ? 59 : 53}
            width="5.2"
            height={blink ? 2 : 12.5}
            rx="2.6"
            fill="#FFFFFF"
          />
          <rect
            x="66"
            y={blink ? 59 : 53}
            width="5.2"
            height={blink ? 2 : 12.5}
            rx="2.6"
            fill="#FFFFFF"
          />
        </g>

        {/* Lower frosted glass hemisphere */}
        <path
          d="M 15 62 A 45 45 0 0 0 105 62 A 45 16 0 0 1 15 62 Z"
          fill={`url(#glass-lower-${id})`}
        />

        {/* Front silver equator seam rings */}
        <path
          d="M 15 62 A 45 16 0 0 0 105 62"
          fill="none"
          stroke="rgba(255,255,255,0.92)"
          strokeWidth="2.1"
        />
        <path
          d="M 17 60.5 A 43 14.5 0 0 0 103 60.5"
          fill="none"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1.2"
        />

        {/* Outer glass sphere outline */}
        <circle
          cx="60"
          cy="60"
          r="46"
          fill="none"
          stroke={`url(#shell-rim-${id})`}
          strokeWidth="2.4"
        />

        {/* Top-right bright studio specular streaks */}
        <path
          d="M 67 19 A 42 42 0 0 1 93 34"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M 79 28 A 37 37 0 0 1 96 47"
          fill="none"
          stroke="rgba(255,255,255,0.9)"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <circle cx="59" cy="18.5" r="1.6" fill="#FFFFFF" />
      </svg>
    </div>
  );
}
