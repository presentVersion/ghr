import { useState } from 'react';
import { Bell, CheckCircle2 } from 'lucide-react';
import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep';
import { UniversalReportCard } from '../components/UniversalReportCard';
import type {
  DoctorAlert,
  EmergencyCase,
  EventLog,
  HandoverEditableField,
  HandoverReport,
  Hospital,
  PrepItem,
  TranscriptLine,
} from '../types/domain';

const ROSE_SWEEP = ['#C83E58', '#E55A73', '#FAD4DC', '#FBF3F3'];
const SPECIALTY_PAGES = ['Cardiology / Cath Lab', 'Emergency Medicine', 'Trauma Surgery'];

interface S3HospitalDeskProps {
  cases: EmergencyCase[];
  activeCase: EmergencyCase | null;
  report: HandoverReport | null;
  transcripts: TranscriptLine[];
  eventLogs: EventLog[];
  prepItems: PrepItem[];
  alerts: DoctorAlert[];
  selectedHospital: Hospital | null;
  recentlyUpdatedFields: string[];
  onSelectCase: (id: string) => void;
  onAcceptCase: (id: string) => Promise<void>;
  onSaveField: (field: HandoverEditableField, value: string) => Promise<void>;
  onNotifyDoctor: (specialty: string) => Promise<void>;
  onConfirmReceipt: () => Promise<void>;
}

export function S3HospitalDesk({
  cases,
  activeCase,
  report,
  transcripts,
  eventLogs,
  prepItems,
  alerts,
  selectedHospital,
  recentlyUpdatedFields,
  onSelectCase,
  onAcceptCase,
  onSaveField,
  onNotifyDoctor,
  onConfirmReceipt,
}: S3HospitalDeskProps) {
  const [filter, setFilter] = useState<'all' | 'incoming'>('all');
  const [mobilePane, setMobilePane] = useState<'emergencies' | 'patient' | 'triage'>('emergencies');
  const [confirming, setConfirming] = useState(false);

  const visibleCases =
    filter === 'all' ? cases : cases.filter((c) => c.status === 'dispatched' || c.status === 'en_route');
  const readyCount = prepItems.filter((p) => p.done).length;

  const handleFloatingConfirm = (btn: Element) => {
    if (confirming || !activeCase) return;
    setConfirming(true);
    const work = onConfirmReceipt().finally(() => setConfirming(false));
    if (!sweepPage({ ...sweepFrom(btn, 'center'), colors: ROSE_SWEEP, work, change: () => {} })) {
      void work;
    }
  };

  return (
    <div className="h-full min-h-0 flex flex-col gap-1.5 overflow-hidden">
      <div className="lg:hidden grid grid-cols-3 gap-1 shrink-0">
        {([
          ['emergencies', 'Queue'],
          ['patient', 'Patient'],
          ['triage', 'Triage'],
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

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[28fr_44fr_28fr] gap-2 overflow-hidden">
        {/* COLUMN 1: Emergencies */}
        <section className={`${mobilePane === 'emergencies' ? 'flex' : 'hidden lg:flex'} flex-col h-full min-h-0 overflow-hidden`}>
          <article className="flex-1 min-h-0 glass-card rounded-lg p-3 flex flex-col gap-2 overflow-hidden">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <h1 className="font-headline text-[18px] font-extrabold text-on-surface">Emergencies</h1>
              <div className="flex items-center gap-0.5 bg-surface border border-outline rounded-full p-0.5">
                <button type="button" onClick={() => setFilter('all')} className={`px-2.5 py-0.5 rounded-full font-label text-[12px] ${filter === 'all' ? 'bg-on-surface text-surface' : 'text-on-surface'}`}>
                  All {cases.length}
                </button>
                <button type="button" onClick={() => setFilter('incoming')} className={`px-2.5 py-0.5 rounded-full font-label text-[12px] ${filter === 'incoming' ? 'bg-on-surface text-surface' : 'text-on-surface'}`}>
                  Live
                </button>
              </div>
            </div>

            {visibleCases.length === 0 ? (
              <div className="flex-1 glass-sub rounded-md p-4 flex items-center justify-center text-center">
                <p className="font-body text-[15px] text-on-surface-variant font-semibold">No active cases</p>
              </div>
            ) : (
              <div className="flex flex-col gap-2 flex-1 min-h-0 overflow-y-auto">
                {visibleCases.map((c) => {
                  const selected = c.id === activeCase?.id;
                  return (
                    <div
                      key={c.id}
                      onClick={() => onSelectCase(c.id)}
                      className={`cursor-pointer rounded-md p-3 bg-surface/90 flex flex-col gap-1.5 shrink-0 ${
                        selected ? 'border-2 border-primary' : 'border border-outline'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-headline text-[16px] font-extrabold text-on-surface tabular-nums">{c.case_code}</span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-label text-[11px] font-bold border ${
                            c.status === 'counter_accepted' || c.status === 'doctor_accepted'
                              ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-700'
                              : c.status === 'en_route'
                              ? 'bg-rose-deep/12 border-rose-deep/35 text-rose-deep'
                              : 'bg-surface-container border-outline text-on-surface'
                          }`}
                        >
                          {c.status.replace('_', ' ')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onAcceptCase(c.id);
                        }}
                        className={`min-h-[38px] rounded-full font-label text-[14px] font-bold transition-all active:scale-[0.98] ${
                          c.status === 'counter_accepted' || c.status === 'doctor_accepted'
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'btn-gradient text-on-primary border border-white/60'
                        }`}
                      >
                        {c.status === 'counter_accepted' || c.status === 'doctor_accepted' ? 'Accepted ✓' : 'Accept'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </article>
        </section>

        {/* COLUMN 2: Full-Height Patient Report */}
        <section className={`${mobilePane === 'patient' ? 'flex' : 'hidden lg:flex'} flex-col h-full min-h-0 overflow-hidden`}>
          <article className="flex-1 min-h-0 glass-card rounded-lg p-3 flex flex-col overflow-hidden">
            {!activeCase || !report ? (
              <div className="flex-1 flex items-center justify-center text-center">
                <p className="font-headline text-[18px] text-on-surface-variant">Select a case</p>
              </div>
            ) : (
              <UniversalReportCard
                title="Patient Report"
                report={report}
                transcripts={transcripts}
                eventLogs={eventLogs}
                recentlyUpdatedFields={recentlyUpdatedFields}
                onSaveField={onSaveField}
                showExtended
              />
            )}
          </article>
        </section>

        {/* COLUMN 3: Doctors + Prep */}
        <section className={`${mobilePane === 'triage' ? 'flex' : 'hidden lg:flex'} flex-col gap-2 h-full min-h-0 overflow-hidden`}>
          <div className="hidden lg:flex items-center gap-2 shrink-0">
            <div className="flex-1 h-12 px-4 glass-card rounded-full flex items-center justify-between gap-2">
              <span className="font-headline text-[15px] font-extrabold text-on-surface truncate">
                {selectedHospital?.name ?? 'Hospital'}
              </span>
              <span className="font-mono text-[14px] font-extrabold text-on-surface tabular-nums shrink-0">
                {selectedHospital ? `${selectedHospital.free_bays} free` : '—'}
              </span>
            </div>
            <div className="w-12 h-12 rounded-full bg-surface-card border border-outline text-primary flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" aria-hidden="true" />
            </div>
          </div>

          <article className="flex-1 min-h-0 glass-card rounded-lg p-3 flex flex-col justify-between gap-1.5 overflow-hidden">
            <div className="flex items-center justify-between shrink-0">
              <h2 className="font-headline text-[17px] font-extrabold text-on-surface">Doctors</h2>
              <span className="px-2.5 py-0.5 bg-surface border border-outline rounded-full font-mono text-[12px] font-bold">
                {alerts.filter((a) => a.status === 'active').length}
              </span>
            </div>
            <div className="flex flex-col gap-2 flex-1 justify-evenly">
              {SPECIALTY_PAGES.map((spec) => {
                const paged = alerts.some((a) => a.target_specialty === spec);
                return (
                  <div key={spec} className="glass-sub rounded-md px-3 py-2.5 flex items-center justify-between gap-2">
                    <span className="font-headline text-[14px] font-bold text-on-surface truncate">{spec}</span>
                    <button
                      type="button"
                      disabled={!activeCase}
                      onClick={() => void onNotifyDoctor(spec)}
                      className={`min-h-[34px] px-3.5 rounded-full font-label text-[12px] font-bold shrink-0 disabled:opacity-40 ${
                        paged ? 'bg-primary text-on-primary' : 'bg-surface-card border border-outline text-on-surface'
                      }`}
                    >
                      {paged ? 'Alerted ✓' : 'Alert'}
                    </button>
                  </div>
                );
              })}
            </div>
          </article>

          <article className="glass-card rounded-lg p-3 pr-16 flex flex-col gap-1.5 shrink-0">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-[17px] font-extrabold text-on-surface">Staff Prep</h2>
              <span className="px-2.5 py-0.5 bg-surface-container border border-outline rounded-full font-mono text-[12px] font-bold">
                {readyCount}/{prepItems.length}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 font-label text-[12px] font-bold">
              {prepItems.map((item) => (
                <div
                  key={item.id}
                  className={`px-2.5 py-1.5 rounded-sm border truncate ${
                    item.done ? 'bg-surface/95 border-outline text-on-surface' : 'bg-surface-container border-primary text-on-surface'
                  }`}
                >
                  {item.label} {item.done ? '✓' : '·'}
                </div>
              ))}
            </div>
          </article>
        </section>
      </div>

      {activeCase && (
        <button
          type="button"
          disabled={confirming}
          onClick={(e) => handleFloatingConfirm(e.currentTarget)}
          aria-label="Confirm receipt"
          title="Confirm receipt"
          className="fixed bottom-3 right-3 z-[850] w-14 h-14 rounded-full fab-primary text-on-primary border-2 border-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
        >
          <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
