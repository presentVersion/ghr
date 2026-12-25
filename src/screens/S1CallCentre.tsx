import { useState } from 'react';
import { Phone, MessageSquare, Sparkles, Send, Volume2, Plus, PenTool, Check, Bell } from 'lucide-react';
import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep';
import { LiquidGlassVoiceRecorder } from '../components/LiquidGlassVoiceRecorder';
import { Signature } from '../components/SignaturePad';
import { UniversalReportCard } from '../components/UniversalReportCard';
import { FirstAidGuideCard } from '../components/FirstAidGuideCard';
import { LiveRoutingMap } from '../components/LiveRoutingMap';
import type {
  EmergencyCase,
  EventLog,
  HandoverEditableField,
  HandoverReport,
  Hospital,
  TranscriptLine,
} from '../types/domain';

const ROSE_SWEEP = ['#C83E58', '#E55A73', '#FAD4DC', '#FBF3F3'];

interface S1CallCentreProps {
  activeCase: EmergencyCase | null;
  report: HandoverReport | null;
  transcripts: TranscriptLine[];
  eventLogs: EventLog[];
  hospitals: Hospital[];
  recentlyUpdatedFields: string[];
  recommendedSpecialty: string | null;
  voiceActive: boolean;
  voiceStatus: 'idle' | 'connecting' | 'listening' | 'speaking' | 'updating' | 'error';
  voiceStatusNote?: string;
  voiceLevel: number;
  partialTranscript: string;
  outputMuted: boolean;
  onToggleOutputMute: () => void;
  onStartVoice: () => void;
  onStopVoice: (sec: number) => void;
  onCreateCase: () => Promise<void>;
  onSaveField: (field: HandoverEditableField, value: string) => Promise<void>;
  onRunExtraction: () => Promise<void>;
  onAnswerQuestion: (answer: string) => Promise<void>;
  onSpeakText: (text: string) => void;
  onSelectProtocol: (id: string, step: number) => void;
  onLocationUpdate: (lat: number, lng: number) => void;
  onHospitalsDiscovered: (list: Omit<Hospital, 'id' | 'updated_at'>[]) => void;
  onSelectHospital: (hospital: Hospital) => Promise<void>;
  onNotifyHospital: (hospital: Hospital) => Promise<void>;
  onSaveSignature: (signed: boolean) => void;
  onSendHandoff: () => Promise<void>;
}

export function S1CallCentre({
  activeCase,
  report,
  transcripts,
  eventLogs,
  hospitals,
  recentlyUpdatedFields,
  recommendedSpecialty,
  voiceActive,
  voiceStatus,
  voiceStatusNote,
  voiceLevel,
  partialTranscript,
  outputMuted,
  onToggleOutputMute,
  onStartVoice,
  onStopVoice,
  onCreateCase,
  onSaveField,
  onRunExtraction,
  onAnswerQuestion,
  onSpeakText,
  onSelectProtocol,
  onLocationUpdate,
  onHospitalsDiscovered,
  onSelectHospital,
  onNotifyHospital,
  onSaveSignature,
  onSendHandoff,
}: S1CallCentreProps) {
  const [crewConnected, setCrewConnected] = useState<'none' | 'call' | 'chat'>('none');
  const [showSignature, setShowSignature] = useState(false);
  const [signed, setSigned] = useState(false);
  const [sending, setSending] = useState(false);
  const [mobilePane, setMobilePane] = useState<'crew' | 'intake' | 'cpr'>('intake');
  const [extracting, setExtracting] = useState(false);

  if (!activeCase || !report) {
    return (
      <div className="h-full w-full flex items-center justify-center p-4">
        <div className="glass-card rounded-lg p-8 max-w-md w-full flex flex-col items-center text-center gap-4">
          <h1 className="font-display text-[32px] leading-tight text-on-surface">Ready for Live Call</h1>
          <button
            type="button"
            onClick={() => void onCreateCase()}
            className="min-h-[56px] px-8 rounded-full bg-primary text-on-primary font-label text-[18px] inline-flex items-center gap-2 shadow-md hover:opacity-95"
          >
            <Plus className="w-6 h-6" aria-hidden="true" />
            <span>Start Live Case</span>
          </button>
        </div>
      </div>
    );
  }

  const handleExtract = async () => {
    setExtracting(true);
    try {
      await onRunExtraction();
    } finally {
      setExtracting(false);
    }
  };

  const handleFloatingSend = (btn: Element) => {
    if (sending) return;
    setSending(true);
    const work = onSendHandoff().finally(() => setSending(false));
    if (!sweepPage({ ...sweepFrom(btn, 'center'), colors: ROSE_SWEEP, work, change: () => {} })) {
      void work;
    }
  };

  return (
    <div className="h-full min-h-0 flex flex-col gap-1.5 overflow-hidden">
      <div className="lg:hidden grid grid-cols-3 gap-1 shrink-0">
        {([
          ['crew', 'Map'],
          ['intake', 'Report'],
          ['cpr', 'Guide'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setMobilePane(id)}
            className={`min-h-[34px] rounded-full font-label text-[13px] ${
              mobilePane === id ? 'bg-primary text-on-primary' : 'bg-surface border border-outline text-on-surface'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[27fr_43fr_30fr] gap-2 overflow-hidden">
        {/* COLUMN 1: Compact Crew Controls + Full-Height Live Map */}
        <section className={`${mobilePane === 'crew' ? 'flex' : 'hidden lg:flex'} flex-col gap-2 h-full min-h-0 overflow-hidden`}>
          <div className="glass-card rounded-full px-3.5 py-2 flex items-center justify-between gap-2 shrink-0">
            <span className="font-headline text-[16px] font-extrabold text-on-surface truncate">
              {crewConnected === 'none' ? 'Crew Link' : `${crewConnected.toUpperCase()} LIVE`}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                aria-label="Toggle crew chat channel"
                onClick={() => setCrewConnected((v) => (v === 'chat' ? 'none' : 'chat'))}
                className={`w-10 h-10 rounded-full border flex items-center justify-center ${
                  crewConnected === 'chat' ? 'bg-on-surface text-surface border-on-surface' : 'bg-surface border-outline text-on-surface'
                }`}
              >
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Toggle crew voice call"
                onClick={() => setCrewConnected((v) => (v === 'call' ? 'none' : 'call'))}
                className={`w-10 h-10 rounded-full flex items-center justify-center ${
                  crewConnected === 'call' ? 'bg-rose-deep text-on-rose-deep' : 'btn-gradient text-on-primary border border-outline'
                }`}
              >
                <Phone className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <article className="flex-1 min-h-0 glass-card rounded-lg p-2 flex flex-col gap-1.5 overflow-hidden">
            {recommendedSpecialty && (
              <div className="px-3 py-1 rounded-full bg-surface-container border border-primary font-label text-[12px] text-rose-deep font-bold text-center shrink-0 truncate">
                AI Route: {recommendedSpecialty}
              </div>
            )}
            <LiveRoutingMap
              originLat={activeCase.caller_lat}
              originLng={activeCase.caller_lng}
              hospitals={hospitals}
              selectedHospitalId={activeCase.selected_hospital_id}
              specialtyQuery={recommendedSpecialty}
              onLocationUpdate={onLocationUpdate}
              onHospitalsDiscovered={onHospitalsDiscovered}
            />
          </article>
        </section>

        {/* COLUMN 2: Voice Transcript + Next Question + Full-Height Universal Handover */}
        <section className={`${mobilePane === 'intake' ? 'flex' : 'hidden lg:flex'} flex-col h-full min-h-0 overflow-hidden`}>
          <article className="flex-1 min-h-0 glass-card rounded-lg p-2.5 sm:p-3 flex flex-col gap-2 overflow-hidden">
            {/* Compact Top Action Row: Transcript + Live Voice + Generate */}
            <div className="glass-sub rounded-full pl-3.5 pr-1.5 py-1 flex items-center justify-between gap-2 shrink-0">
              <p className="font-body text-[13px] sm:text-[14px] text-on-surface truncate flex-1 min-w-0 font-semibold">
                {partialTranscript ||
                  (transcripts.length > 0
                    ? transcripts[transcripts.length - 1].text
                    : 'Live transcript')}
              </p>
              <button
                type="button"
                disabled={extracting}
                onClick={() => void handleExtract()}
                className="h-9 px-3 rounded-full bg-surface-container border border-outline font-label text-[12px] font-bold text-on-surface inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-rose-deep" aria-hidden="true" />
                <span>{extracting ? '…' : 'AI Fill'}</span>
              </button>
              <LiquidGlassVoiceRecorder
                idleLabel="Live"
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

            {/* Auto-Built Next Triage Question */}
            {activeCase.next_question && (
              <div className="rounded-md px-3.5 py-2.5 bg-gradient-to-r from-white/95 via-surface-container-low/95 to-surface-container/60 border border-primary/40 border-l-4 border-l-rose-deep shadow-sm flex flex-col gap-2 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-headline text-[14.5px] sm:text-[16px] font-extrabold text-on-surface leading-tight truncate">
                    {activeCase.next_question}
                  </span>
                  <button
                    type="button"
                    aria-label="Read next question aloud"
                    onClick={() => onSpeakText(activeCase.next_question!)}
                    className="w-8 h-8 rounded-full bg-white border border-outline/80 flex items-center justify-center shrink-0 hover:border-primary/60 shadow-sm active:scale-95 transition-all"
                  >
                    <Volume2 className="w-4 h-4 text-rose-deep" aria-hidden="true" />
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  {(activeCase.next_question_options?.length ? activeCase.next_question_options : ['Yes', 'No', 'Unknown']).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => void onAnswerQuestion(opt)}
                      className="flex-1 min-h-[34px] px-2.5 rounded-full bg-white/95 border border-outline/85 font-label text-[13px] font-bold text-on-surface hover:bg-[#181113] hover:text-white hover:border-[#181113] active:scale-[0.98] transition-all shadow-sm"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <UniversalReportCard
              title="Handover Report"
              report={report}
              transcripts={transcripts}
              eventLogs={eventLogs}
              recentlyUpdatedFields={recentlyUpdatedFields}
              onSaveField={onSaveField}
            />
          </article>
        </section>

        {/* COLUMN 3: Full-Bleed Rescue Visual Guide + Nearby Hospitals */}
        <section className={`${mobilePane === 'cpr' ? 'flex' : 'hidden lg:flex'} flex-col gap-2 h-full min-h-0 overflow-hidden`}>
          <FirstAidGuideCard
            protocolId={activeCase.active_protocol_id}
            step={activeCase.active_protocol_step}
            onSelectProtocol={onSelectProtocol}
            onSpeak={onSpeakText}
          />

          <article className="glass-card rounded-lg p-2.5 pr-16 flex flex-col gap-1.5 shrink-0 max-h-[36%] overflow-hidden">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <h2 className="font-headline text-[15px] font-extrabold text-on-surface">Hospitals</h2>
              <span className="px-2.5 py-0.5 bg-white border border-outline/80 rounded-full font-mono text-[12px] font-bold text-on-surface shadow-sm">
                {hospitals.length}
              </span>
            </div>

            {hospitals.length === 0 ? (
              <p className="font-body text-[13px] text-on-surface-variant glass-sub rounded-md p-2.5 text-center">
                Tap Live GPS or click map
              </p>
            ) : (
              <div className="flex flex-col gap-1.5 overflow-y-auto min-h-0">
                {hospitals.slice(0, 4).map((h) => {
                  const selected = h.id === activeCase.selected_hospital_id;
                  const notified = selected && (activeCase.status === 'en_route' || activeCase.status === 'counter_accepted' || activeCase.status === 'doctor_accepted');
                  return (
                    <div
                      key={h.id}
                      className={`glass-sub rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0 ${
                        selected ? 'ring-1 ring-primary border-primary/60' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="font-headline text-[13px] font-bold text-on-surface truncate">{h.name}</span>
                          {h.isFastest && (
                            <span className="px-1.5 py-px rounded-full bg-rose-deep/12 text-rose-deep text-[9px] font-extrabold shrink-0">
                              Fastest
                            </span>
                          )}
                        </div>
                        <div className="font-body text-[11px] text-on-surface-variant truncate flex items-center gap-1">
                          {h.etaMin != null && <strong className="text-on-surface font-mono">{h.etaMin}m</strong>}
                          {h.distanceKm != null && <span>· {h.distanceKm} km</span>}
                          {h.delayMin != null && h.delayMin > 0 && (
                            <span className="text-rose-deep font-bold">+{h.delayMin}m</span>
                          )}
                          {h.rating != null && <span>· ★{h.rating}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void onSelectHospital(h)}
                          className={`min-h-[28px] px-2.5 rounded-full font-label text-[11px] font-bold ${
                            selected ? 'bg-[#181113] text-white' : 'bg-white border border-outline text-on-surface'
                          }`}
                        >
                          {selected ? 'Routed' : 'Route'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onNotifyHospital(h)}
                          aria-label={`Notify ${h.name}`}
                          title={h.phone ? `Notify hospital (${h.phone})` : 'Notify hospital'}
                          className={`min-h-[28px] px-2 rounded-full font-label text-[11px] font-bold inline-flex items-center gap-0.5 ${
                            notified
                              ? 'bg-emerald-600 text-white'
                              : 'btn-gradient text-white border border-white/50'
                          }`}
                        >
                          <Bell className="w-3 h-3" aria-hidden="true" />
                          <span>{notified ? 'Sent' : 'Notify'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </article>
        </section>
      </div>

      {/* Floating Bottom-Right Circular FABs (Zero card space consumed) */}
      <div className="fixed bottom-3 right-3 z-[850] flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={() => setShowSignature(true)}
          aria-label="Dispatcher signature"
          title="Sign handover"
          className={`w-12 h-12 rounded-full border-2 shadow-lg flex items-center justify-center transition-transform hover:scale-105 ${
            signed || activeCase.dispatcher_signature_svg
              ? 'bg-on-surface text-surface border-surface'
              : 'bg-surface/95 text-on-surface border-outline'
          }`}
        >
          {signed || activeCase.dispatcher_signature_svg ? (
            <Check className="w-5 h-5" aria-hidden="true" />
          ) : (
            <PenTool className="w-5 h-5" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          disabled={sending}
          onClick={(e) => handleFloatingSend(e.currentTarget)}
          aria-label="Send handoff to crew"
          title="Send handoff to crew"
          className="w-14 h-14 rounded-full fab-primary text-on-primary border-2 border-white flex items-center justify-center transition-transform hover:scale-105 active:scale-95 disabled:opacity-70"
        >
          <Send className="w-6 h-6" aria-hidden="true" />
        </button>
      </div>

      {showSignature && (
        <div className="fixed inset-0 z-[1300] bg-[#181113]/45 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card rounded-lg p-4 w-full max-w-sm flex flex-col items-center gap-3">
            <div className="w-full flex items-center justify-between">
              <h3 className="font-headline text-headline-sm text-on-surface">Sign</h3>
              <button
                type="button"
                onClick={() => setShowSignature(false)}
                className="px-3.5 py-1 rounded-full bg-surface border border-outline font-label text-[13px]"
              >
                Done
              </button>
            </div>
            <Signature
              ink="Blue"
              corner={24}
              onSignedChange={(s) => {
                setSigned(s);
                onSaveSignature(s);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
