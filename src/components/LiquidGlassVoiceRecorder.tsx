import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Mic, Square, Volume2, VolumeX } from 'lucide-react';

interface LiquidGlassVoiceRecorderProps {
  idleLabel?: string;
  active: boolean;
  status: 'idle' | 'connecting' | 'listening' | 'speaking' | 'updating' | 'error';
  statusNote?: string;
  level: number; // Real AnalyserNode RMS 0..1
  partialText?: string;
  outputMuted?: boolean;
  onToggleOutputMute?: () => void;
  onStart: () => void;
  onStop: (durationSec: number) => void;
}

/**
 * Properly scaled Liquid Glass Voice Recorder:
 * - Idle: compact inline pill fitting cleanly inside headers/toolbars with zero wrap.
 * - Active: fixed bottom-center floating glass capsule via portal so expanding
 *   NEVER pushes, squashes, or causes viewport scroll on desktop or 390x844 mobile.
 * - Driven by real microphone RMS level (no Math.random()).
 */
export function LiquidGlassVoiceRecorder({
  idleLabel = 'Live Voice',
  active,
  status,
  statusNote,
  level,
  partialText,
  outputMuted = false,
  onToggleOutputMute,
  onStart,
  onStop,
}: LiquidGlassVoiceRecorderProps) {
  const [seconds, setSeconds] = useState(0);
  const shouldReduceMotion = useReducedMotion();
  const filterId = useId().replace(/:/g, '');

  useEffect(() => {
    if (!active) {
      setSeconds(0);
      return;
    }
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  const formatted = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const spring = shouldReduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, visualDuration: 0.42, bounce: 0.38 };

  const statusLabel =
    status === 'connecting'
      ? statusNote || 'Connecting…'
      : status === 'speaking'
      ? `Speaking${statusNote ? ` · ${statusNote}` : ''}`
      : status === 'updating'
      ? `Updating${statusNote ? ` · ${statusNote}` : ' report…'}`
      : status === 'error'
      ? statusNote || 'Reconnect needed'
      : statusNote
      ? `Listening · ${statusNote}`
      : 'Listening';

  return (
    <>
      <button
        type="button"
        onClick={active ? () => onStop(seconds) : onStart}
        className={`min-h-[34px] h-9 px-3.5 rounded-full border font-label text-[12px] inline-flex items-center gap-1.5 shrink-0 transition-all duration-state-change whitespace-nowrap ${
          active
            ? 'bg-rose-deep text-on-rose-deep border-rose-deep shadow-sm'
            : 'btn-gradient text-on-primary border-outline shadow-sm hover:opacity-95'
        }`}
      >
        {active ? (
          <>
            <span className="w-2 h-2 rounded-full bg-white animate-pulse" aria-hidden="true" />
            <span className="font-mono tabular-nums">{formatted}</span>
            <Square className="w-3 h-3 fill-white" aria-hidden="true" />
          </>
        ) : (
          <>
            <Mic className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{idleLabel}</span>
          </>
        )}
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {active && (
              <motion.div
                key={`lg-capsule-${filterId}`}
                initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.9 }}
                animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.92 }}
                transition={spring}
                className="fixed bottom-3 left-3 z-[1200] w-[min(370px,calc(100vw-88px))] h-[66px] sm:h-[74px] rounded-full px-3 flex items-center justify-between gap-2.5 overflow-hidden border border-white/80 bg-[#181113]/90 text-white backdrop-blur-2xl shadow-[0_18px_40px_-14px_rgba(200,62,88,0.55),inset_0_1px_1px_rgba(255,255,255,0.65)]"
              >
                {/* Real-mic reactive liquid glow */}
                <motion.div
                  aria-hidden="true"
                  animate={
                    shouldReduceMotion
                      ? { opacity: 0.45 }
                      : { opacity: 0.28 + level * 0.65, scale: 0.95 + level * 0.14 }
                  }
                  transition={{ duration: 0.12, ease: 'easeOut' }}
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'radial-gradient(circle at 18% 50%, rgba(229,90,115,0.9), transparent 52%), radial-gradient(circle at 72% 45%, rgba(192,132,252,0.7), transparent 55%), radial-gradient(circle at 50% 95%, rgba(251,146,60,0.55), transparent 60%)',
                  }}
                />

                {/* Mic + live level bars */}
                <div className="relative z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/15 border border-white/40 flex items-center justify-center shrink-0">
                  <Mic className="w-4 h-4 sm:w-5 sm:h-5 text-white" aria-hidden="true" />
                </div>

                {/* Live status + single clipped transcript line */}
                <div className="relative z-10 flex-1 min-w-0 flex flex-col justify-center leading-tight">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-[12px] text-white/90 truncate">{statusLabel}</span>
                    <span className="font-mono text-[16px] sm:text-[18px] font-extrabold tabular-nums text-white shrink-0">
                      {formatted}
                    </span>
                  </div>
                  <p className="font-body text-[11px] text-white/75 truncate">
                    {partialText || 'Speak symptoms, onset, interventions, or commands…'}
                  </p>
                </div>

                <div className="relative z-10 flex items-center gap-1.5 shrink-0">
                  {onToggleOutputMute && (
                    <button
                      type="button"
                      onClick={onToggleOutputMute}
                      aria-label={outputMuted ? 'Unmute AI voice' : 'Mute AI voice'}
                      className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 border border-white/40 flex items-center justify-center"
                    >
                      {outputMuted ? (
                        <VolumeX className="w-4 h-4 text-white" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4 text-white" aria-hidden="true" />
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onStop(seconds)}
                    aria-label="Stop live voice session"
                    className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/25 hover:bg-white/35 border border-white/70 flex items-center justify-center"
                  >
                    <Square className="w-3.5 h-3.5 fill-white text-white rounded-[2px]" aria-hidden="true" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
