import { useRef, useState } from 'react';
import { Camera, Phone, MessageSquare, Send, PenTool, Check } from 'lucide-react';
import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep';
import { LiquidGlassVoiceRecorder } from '../components/LiquidGlassVoiceRecorder';
import { Signature } from '../components/SignaturePad';
import { UniversalReportCard } from '../components/UniversalReportCard';
import { LiveRoutingMap } from '../components/LiveRoutingMap';
import type {
  CasePhoto,
  EmergencyCase,
  EventLog,
  HandoverEditableField,
  HandoverReport,
  Hospital,
  TranscriptLine,
} from '../types/domain';

const ROSE_SWEEP = ['#C83E58', '#E55A73', '#FAD4DC', '#FBF3F3'];

interface S2CrewPhoneProps {
  activeCase: EmergencyCase | null;
  report: HandoverReport | null;
  transcripts: TranscriptLine[];
  eventLogs: EventLog[];
  photos: CasePhoto[];
  hospitals: Hospital[];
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
  onUploadPhoto: (file: File) => Promise<void>;
  onLocationUpdate: (lat: number, lng: number) => void;
  onHospitalsDiscovered: (list: Omit<Hospital, 'id' | 'updated_at'>[]) => void;
  onSaveSignature: (signed: boolean) => void;
  onSendPreAlert: () => Promise<void>;
}

export function S2CrewPhone({
  activeCase,
  report,
  transcripts,
  eventLogs,
  photos,
  hospitals,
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
  onUploadPhoto,
  onLocationUpdate,
  onHospitalsDiscovered,
  onSaveSignature,
  onSendPreAlert,
}: S2CrewPhoneProps) {
  const [centreComms, setCentreComms] = useState<'none' | 'call' | 'chat'>('none');
  const [etaMin, setEtaMin] = useState<number | null>(null);
  const [showPhotos, setShowPhotos] = useState(false);
  const [showSignature, setShowSignature] = useState(false);
  const [signed, setSigned] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!activeCase || !report) {
    return (
      <div className="h-full w-full flex items-center justify-center p-4">
        <div className="glass-card rounded-lg p-8 max-w-sm w-full text-center">
          <h1 className="font-display text-[28px] text-on-surface">Crew Standby</h1>
        </div>
      </div>
    );
  }

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      await onUploadPhoto(file);
      setShowPhotos(true);
    } finally {
      setUploading(false);
    }
  };

  const handleFloatingSend = (btn: Element) => {
    if (sending) return;
    setSending(true);
    const work = onSendPreAlert().finally(() => setSending(false));
    if (!sweepPage({ ...sweepFrom(btn, 'center'), colors: ROSE_SWEEP, work, change: () => {} })) {
      void work;
    }
  };

  return (
    <div className="h-full min-h-0 max-w-[520px] mx-auto w-full flex flex-col gap-2 overflow-hidden">
      {/* TOP: 72% Real Map | 28% Call + ETA */}
      <section className="grid grid-cols-[72fr_28fr] gap-2 h-[146px] sm:h-[180px] shrink-0">
        <LiveRoutingMap
          compact
          originLat={activeCase.crew_lat ?? activeCase.caller_lat}
          originLng={activeCase.crew_lng ?? activeCase.caller_lng}
          hospitals={hospitals}
          selectedHospitalId={activeCase.selected_hospital_id}
          onLocationUpdate={onLocationUpdate}
          onHospitalsDiscovered={onHospitalsDiscovered}
          onRouteInfo={(_, min) => setEtaMin(min)}
        />

        <div className="flex flex-col gap-1.5 items-center min-h-0">
          <div className="flex gap-1.5 shrink-0">
            <button
              type="button"
              aria-label="Call Centre voice bridge"
              onClick={() => setCentreComms((v) => (v === 'call' ? 'none' : 'call'))}
              className={`w-10 h-10 rounded-full border flex items-center justify-center ${
                centreComms === 'call' ? 'bg-rose-deep text-on-rose-deep border-rose-deep' : 'bg-surface-card border-outline text-primary'
              }`}
            >
              <Phone className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Chat with Centre"
              onClick={() => setCentreComms((v) => (v === 'chat' ? 'none' : 'chat'))}
              className={`w-10 h-10 rounded-full border flex items-center justify-center ${
                centreComms === 'chat' ? 'bg-on-surface text-surface border-on-surface' : 'bg-surface-card border-outline text-on-surface'
              }`}
            >
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 w-full glass-card rounded-md px-2 py-1 flex flex-col items-center justify-center text-center leading-tight">
            <span className="font-label text-[11px] text-rose-deep font-bold uppercase tracking-wider">ETA</span>
            <span className="font-mono text-[24px] sm:text-[28px] font-extrabold text-on-surface tabular-nums">
              {etaMin != null ? `${etaMin}m` : '—'}
            </span>
          </div>
        </div>
      </section>

      {/* MAIN FULL-HEIGHT BLUSH GLASS CARD (Zero bottom button bar!) */}
      <section className="flex-1 min-h-0 glass-card rounded-lg p-2.5 sm:p-3 flex flex-col gap-2 overflow-hidden">
        <div className="glass-sub rounded-full pl-3.5 pr-1.5 py-1 flex items-center justify-between gap-2 shrink-0">
          <p className="font-body text-[13px] text-on-surface truncate flex-1 min-w-0 font-semibold">
            {partialTranscript ||
              (transcripts.length > 0 ? transcripts[transcripts.length - 1].text : 'Centre transcript')}
          </p>
          <LiquidGlassVoiceRecorder
            idleLabel="Voice"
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

        <UniversalReportCard
          title="Handover"
          report={report}
          transcripts={transcripts}
          eventLogs={eventLogs}
          recentlyUpdatedFields={recentlyUpdatedFields}
          onSaveField={onSaveField}
          showExtended
        />
      </section>

      {/* Floating Bottom-Right Circular FABs: Photo, Sign, Send */}
      <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={(e) => void handleFile(e)} className="hidden" />
      <div className="fixed bottom-3 right-3 z-[850] flex flex-col items-center gap-2">
        <button
          type="button"
          disabled={uploading}
          onClick={() => (photos.length > 0 ? setShowPhotos(true) : fileRef.current?.click())}
          aria-label="Take or view scene photo"
          className="relative w-12 h-12 rounded-full bg-surface/95 border-2 border-outline text-on-surface shadow-lg flex items-center justify-center hover:scale-105 transition-transform"
        >
          <Camera className="w-5 h-5" aria-hidden="true" />
          {photos.length > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-rose-deep text-white font-mono text-[10px] font-bold flex items-center justify-center">
              {photos.length}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setShowSignature(true)}
          aria-label="Crew signature"
          className={`w-12 h-12 rounded-full border-2 shadow-lg flex items-center justify-center hover:scale-105 transition-transform ${
            signed || activeCase.crew_signature_svg
              ? 'bg-on-surface text-surface border-surface'
              : 'bg-surface/95 text-on-surface border-outline'
          }`}
        >
          {signed || activeCase.crew_signature_svg ? <Check className="w-5 h-5" aria-hidden="true" /> : <PenTool className="w-5 h-5" aria-hidden="true" />}
        </button>
        <button
          type="button"
          disabled={sending}
          onClick={(e) => handleFloatingSend(e.currentTarget)}
          aria-label="Send pre-alert to hospital"
          className="w-14 h-14 rounded-full fab-primary text-on-primary border-2 border-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform disabled:opacity-70"
        >
          <Send className="w-6 h-6" aria-hidden="true" />
        </button>
      </div>

      {showSignature && (
        <div className="fixed inset-0 z-[1300] bg-[#181113]/45 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card rounded-lg p-4 w-full max-w-sm flex flex-col items-center gap-3">
            <div className="w-full flex items-center justify-between">
              <h3 className="font-headline text-headline-sm text-on-surface">Sign</h3>
              <button type="button" onClick={() => setShowSignature(false)} className="px-3.5 py-1 rounded-full bg-surface border border-outline font-label text-[13px]">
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

      {showPhotos && (
        <div className="fixed inset-0 z-[1300] bg-[#181113]/45 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card rounded-lg p-4 w-full max-w-sm flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-headline-sm text-on-surface">Photos ({photos.length})</h3>
              <div className="flex gap-1.5">
                <button type="button" onClick={() => fileRef.current?.click()} className="px-3 py-1 rounded-full bg-primary text-on-primary font-label text-[12px]">
                  + Take
                </button>
                <button type="button" onClick={() => setShowPhotos(false)} className="px-3 py-1 rounded-full bg-surface border border-outline font-label text-[12px]">
                  Close
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto">
              {photos.map((p) => (
                <img key={p.id} src={p.public_url} alt="Uploaded scene" className="w-full h-28 object-cover rounded-sm border border-outline" />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
