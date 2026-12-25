import { useState } from 'react';
import { Stethoscope, BellRing, Check } from 'lucide-react';
import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep';
import { LiquidGlassVoiceRecorder } from '../components/LiquidGlassVoiceRecorder';
import { UniversalReportCard } from '../components/UniversalReportCard';
import type {
  DoctorAlert,
  EmergencyCase,
  EventLog,
  HandoverEditableField,
  HandoverReport,
  TranscriptLine,
} from '../types/domain';

const ROSE_SWEEP = ['#C83E58', '#E55A73', '#FAD4DC', '#FBF3F3'];

interface S4DoctorPhoneProps {
  activeCase: EmergencyCase | null;
  report: HandoverReport | null;
  transcripts: TranscriptLine[];
  eventLogs: EventLog[];
  alerts: DoctorAlert[];
  recentlyUpdatedFields: string[];
  voiceActive: boolean;
  voiceStatus: 'idle' | 'connecting' | 'listening' | 'speaking' | 'updating' | 'error';
  voiceStatusNote?: string;
  voiceLevel: number;
  partialTranscript: string;
  outputMuted: boolean;
  onToggleOutputMute: () => void;
  onStartVoice: () => void;
  onStopVoice: (sec: number) => void;
  onSaveField: (field: HandoverEditableField, value: string) => Promise<void>;
  onAckAlert: (alertId: string) => Promise<void>;
  onAcceptTakeover: () => Promise<void>;
}

export function S4DoctorPhone({
  activeCase,
  report,
  transcripts,
  eventLogs,
  alerts,
  recentlyUpdatedFields,
  voiceActive,
  voiceStatus,
  voiceStatusNote,
  voiceLevel,
  partialTranscript,
  outputMuted,
  onToggleOutputMute,
  onStartVoice,
  onStopVoice,
  onSaveField,
  onAckAlert,
  onAcceptTakeover,
}: S4DoctorPhoneProps) {
  const [accepting, setAccepting] = useState(false);
  const activeAlert = alerts.find((a) => a.status === 'active') ?? null;

  if (!activeCase || !report) {
    return (
      <div className="h-full w-full flex items-center justify-center p-4">
        <div className="glass-card rounded-lg p-8 max-w-sm w-full text-center">
          <h1 className="font-display text-[28px] text-on-surface">Doctor Standby</h1>
        </div>
      </div>
    );
  }

  const handleAccept = (btn: Element) => {
    if (accepting) return;
    setAccepting(true);
    const work = onAcceptTakeover().finally(() => setAccepting(false));
    if (!sweepPage({ ...sweepFrom(btn, 'center'), colors: ROSE_SWEEP, work, change: () => {} })) {
      void work;
    }
  };

  return (
    <div className="h-full min-h-0 max-w-[520px] mx-auto w-full flex flex-col gap-2 overflow-hidden">
      <header className="flex items-center gap-2 shrink-0">
        <div className="flex-1 h-12 px-4 glass-card rounded-full flex items-center justify-between gap-2">
          <span
            className={`px-3 py-1 rounded-full font-mono text-[13px] sm:text-[14px] font-extrabold tabular-nums truncate border ${
              activeCase.esi_level && activeCase.esi_level <= 2
                ? 'bg-rose-deep text-white border-rose-deep'
                : activeCase.esi_level === 3
                ? 'bg-amber-500/15 text-amber-800 border-amber-500/40'
                : 'bg-white/90 text-on-surface border-outline'
            }`}
          >
            {activeCase.esi_level ? `ESI ${activeCase.esi_level}` : activeCase.status.replace('_', ' ')}
          </span>
          <LiquidGlassVoiceRecorder
            idleLabel="Voice Edit"
            active={voiceActive}
            status={voiceStatus}
            statusNote={voiceStatusNote}
            level={voiceLevel}
            partialText={partialTranscript}
            outputMuted={outputMuted}
            onToggleOutputMute={onToggleOutputMute}
            onStart={onStartVoice}
            onStop={onStopVoice}
          />
        </div>
        <div className="w-12 h-12 rounded-full bg-surface-card border border-outline text-primary flex items-center justify-center shrink-0">
          <Stethoscope className="w-6 h-6" aria-hidden="true" />
        </div>
      </header>

      {activeAlert && (
        <div className="rounded-md bg-rose-deep text-on-rose-deep px-3.5 py-2.5 flex items-center justify-between gap-2 shrink-0 shadow-md">
          <div className="flex items-center gap-2 min-w-0">
            <BellRing className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="font-headline text-[15px] font-extrabold truncate">{activeAlert.target_specialty}</span>
          </div>
          <button
            type="button"
            onClick={() => void onAckAlert(activeAlert.id)}
            className="min-h-[32px] px-3 rounded-full bg-white text-on-surface font-label text-[12px] font-bold shrink-0"
          >
            Ack
          </button>
        </div>
      )}

      <section className="flex-1 min-h-0 glass-card rounded-lg p-2.5 sm:p-3 flex flex-col overflow-hidden">
        <UniversalReportCard
          title="Doctor Report"
          report={report}
          transcripts={transcripts}
          eventLogs={eventLogs}
          recentlyUpdatedFields={recentlyUpdatedFields}
          onSaveField={onSaveField}
          showExtended
        />
      </section>

      <button
        type="button"
        disabled={accepting}
        onClick={(e) => handleAccept(e.currentTarget)}
        aria-label="Accept takeover"
        title="Accept takeover"
        className="fixed bottom-3 right-3 z-[850] w-14 h-14 rounded-full fab-primary text-on-primary border-2 border-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
      >
        <Check className="w-7 h-7" aria-hidden="true" />
      </button>
    </div>
  );
}
