import { useState } from 'react';
import { Pencil, Check, History, FileText, Sparkles } from 'lucide-react';
import {
  REPORT_FIELD_META,
  type EventLog,
  type HandoverEditableField,
  type HandoverReport,
  type TranscriptLine,
} from '../types/domain';

const CRITICAL_RE = /\b(unresponsive|not breathing|cardiac arrest|arrest|choking|crushing|severe|stroke|bleeding|unconscious|no pulse)\b/i;

interface UniversalReportCardProps {
  title: string;
  report: HandoverReport;
  transcripts: TranscriptLine[];
  eventLogs: EventLog[];
  recentlyUpdatedFields: string[];
  onSaveField: (field: HandoverEditableField, value: string) => Promise<void>;
  showExtended?: boolean;
}

export function UniversalReportCard({
  title,
  report,
  transcripts,
  eventLogs,
  recentlyUpdatedFields,
  onSaveField,
  showExtended = false,
}: UniversalReportCardProps) {
  const [view, setView] = useState<'report' | 'audit'>('report');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<Record<HandoverEditableField, string>>>({});

  const beginEdit = () => {
    setDraft({});
    setEditing(true);
    setView('report');
  };

  const commitEdit = async () => {
    const entries = Object.entries(draft) as [HandoverEditableField, string][];
    for (const [field, value] of entries) {
      if (value !== (report[field] ?? '')) {
        await onSaveField(field, value);
      }
    }
    setEditing(false);
    setDraft({});
  };

  return (
    <div className="glass-sub rounded-md p-2.5 sm:p-3 flex flex-col gap-2 flex-1 min-h-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-outline-variant/80 pb-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-headline text-[16px] sm:text-[19px] text-on-surface font-extrabold tracking-tight truncate">
            {title}
          </h2>
          {report.ai_updated_fields?.length > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-deep/10 border border-rose-deep/20 text-[10px] font-bold text-rose-deep shrink-0">
              <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
              {report.ai_updated_fields.length} AI
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-surface-container-low/80 border border-outline/80 rounded-full p-0.5 shadow-inner">
            <button
              type="button"
              onClick={() => setView('report')}
              className={`px-2.5 py-1 rounded-full font-label text-[12px] font-bold inline-flex items-center gap-1 transition-all ${
                view === 'report' ? 'bg-[#181113] text-white shadow-sm' : 'text-on-surface hover:bg-white/70'
              }`}
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Report</span>
            </button>
            <button
              type="button"
              onClick={() => setView('audit')}
              className={`px-2.5 py-1 rounded-full font-label text-[12px] font-bold inline-flex items-center gap-1 transition-all ${
                view === 'audit' ? 'bg-[#181113] text-white shadow-sm' : 'text-on-surface hover:bg-white/70'
              }`}
            >
              <History className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">Log {eventLogs.length}</span>
            </button>
          </div>

          {view === 'report' && (
            <button
              type="button"
              onClick={editing ? () => void commitEdit() : beginEdit}
              className={`min-h-[32px] px-3 rounded-full font-label text-[12px] font-bold inline-flex items-center gap-1 transition-all active:scale-95 ${
                editing
                  ? 'btn-gradient text-white border border-white/60'
                  : 'bg-white border border-outline text-on-surface hover:border-primary/60 shadow-sm'
              }`}
            >
              {editing ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Pencil className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{editing ? 'Save' : 'Edit'}</span>
            </button>
          )}
        </div>
      </div>

      {view === 'report' ? (
        <div className="grid grid-cols-2 gap-1.5 sm:gap-2 flex-1 min-h-0 auto-rows-fr overflow-hidden">
          {REPORT_FIELD_META.map(({ key, label, full }) => {
            const val = editing && key in draft ? draft[key]! : report[key];
            const isAi = report.ai_updated_fields?.includes(key);
            const isFlash = recentlyUpdatedFields.includes(key);
            const isCritical = Boolean(val && CRITICAL_RE.test(val) && (key === 'breathing_consciousness' || key === 'chief_symptom' || key === 'injuries'));
            return (
              <div
                key={key}
                className={`${full ? 'col-span-2' : ''} rounded-sm border px-2.5 sm:px-3 py-1.5 flex flex-col justify-center min-h-0 transition-all duration-300 ${
                  isFlash
                    ? 'bg-surface-container border-primary ring-2 ring-primary/40 shadow-sm'
                    : isCritical
                    ? 'bg-rose-deep/[0.06] border-rose-deep/35'
                    : 'bg-white/90 border-outline-variant/85 hover:border-outline shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className={`font-label text-[11px] sm:text-[12px] font-semibold leading-none truncate ${isCritical ? 'text-rose-deep' : 'text-on-surface-variant'}`}>
                    {label}
                  </span>
                  {isAi && (
                    <span className="px-1.5 py-[2px] rounded-full bg-rose-deep/10 text-[9.5px] font-extrabold text-rose-deep leading-none shrink-0">
                      AI
                    </span>
                  )}
                </div>
                {editing ? (
                  <input
                    type="text"
                    value={val}
                    onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
                    placeholder="—"
                    className="mt-1 w-full rounded-sm border border-primary bg-white px-2 py-0.5 font-body text-[14px] sm:text-[15px] text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/25"
                  />
                ) : (
                  <strong
                    title={val || undefined}
                    className={`mt-0.5 font-body text-[13.5px] sm:text-[16px] leading-[1.2] line-clamp-2 break-words ${
                      isCritical
                        ? 'text-rose-deep font-extrabold'
                        : val
                        ? 'text-on-surface font-extrabold'
                        : 'text-on-surface-variant/45 font-semibold'
                    }`}
                  >
                    {val || '—'}
                  </strong>
                )}
              </div>
            );
          })}

          {showExtended && (
            <div className="col-span-2 rounded-sm border border-outline-variant/85 bg-white/90 px-2.5 sm:px-3 py-1.5 pr-16 flex flex-col justify-center min-h-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]">
              <span className="text-on-surface-variant font-label text-[11px] sm:text-[12px] font-semibold leading-none">
                Clinical Notes
              </span>
              {editing ? (
                <input
                  type="text"
                  value={'crew_notes' in draft ? draft.crew_notes! : report.crew_notes}
                  onChange={(e) => setDraft((d) => ({ ...d, crew_notes: e.target.value }))}
                  placeholder="—"
                  className="mt-1 w-full rounded-sm border border-primary bg-white px-2 py-0.5 font-body text-[14px] text-on-surface focus:outline-none focus:ring-2 focus:ring-primary/25"
                />
              ) : (
                <strong
                  className={`mt-0.5 font-body text-[13px] sm:text-[15px] leading-tight line-clamp-2 ${
                    report.crew_notes ? 'text-on-surface font-bold' : 'text-on-surface-variant/45 font-semibold'
                  }`}
                >
                  {report.crew_notes || '—'}
                </strong>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 rounded-sm bg-white/95 border border-outline-variant/80 p-2.5 overflow-y-auto flex flex-col gap-2">
          {eventLogs.length === 0 && transcripts.length === 0 ? (
            <p className="font-body text-[14px] text-on-surface-variant">No transcript or edits logged yet.</p>
          ) : (
            <>
              <div className="flex flex-col gap-1.5 border-l-2 border-primary/35 pl-2.5">
                {eventLogs.map((ev) => (
                  <div key={ev.id} className="relative text-[12.5px] leading-snug bg-surface-container-low/55 rounded-sm px-2.5 py-1.5 border border-outline-variant/60">
                    <span className="absolute -left-[15px] top-2.5 w-2 h-2 rounded-full bg-rose-deep ring-2 ring-white" aria-hidden="true" />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-on-surface truncate">{ev.field_key ?? ev.event_type}</span>
                      <span className="font-mono text-[10px] text-on-surface-variant tabular-nums shrink-0">
                        {new Date(ev.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <div className="text-on-surface-variant mt-0.5">
                      {ev.old_value != null && ev.new_value != null ? (
                        <>
                          {ev.old_value} → <strong className="text-on-surface">{ev.new_value}</strong>
                        </>
                      ) : (
                        ev.new_value
                      )}
                    </div>
                    <span className="inline-block mt-1 px-1.5 py-[1px] rounded-full bg-rose-deep/10 text-[10px] text-rose-deep font-bold">
                      {ev.source} · {ev.actor_role}
                    </span>
                  </div>
                ))}
              </div>
              {transcripts.length > 0 && (
                <div className="flex flex-col gap-1 pt-1 border-t border-outline-variant/60">
                  {transcripts.slice(-10).map((t) => (
                    <div key={t.id} className="text-[12.5px] leading-snug text-on-surface-variant bg-surface-container-low/40 rounded-sm px-2 py-1">
                      <strong className="text-on-surface uppercase text-[10px] tracking-wide">{t.speaker}:</strong> {t.text}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
