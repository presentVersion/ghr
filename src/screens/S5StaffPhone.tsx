import { useState } from 'react';
import { BadgeCheck, CheckCircle2, Circle, CheckCheck } from 'lucide-react';
import { sweepFrom, sweepPage } from '@/components/liquid-glass/glass-sweep';
import type { EmergencyCase, Hospital, PrepItem } from '../types/domain';

const ROSE_SWEEP = ['#C83E58', '#E55A73', '#FAD4DC', '#FBF3F3'];

interface S5StaffPhoneProps {
  activeCase: EmergencyCase | null;
  hospital: Hospital | null;
  prepItems: PrepItem[];
  onAdjustBay: (field: 'free_bays' | 'held_bays' | 'busy_bays', delta: number) => Promise<void>;
  onTogglePrepItem: (item: PrepItem) => Promise<void>;
  onMarkPrepDone: () => Promise<void>;
}

export function S5StaffPhone({
  activeCase,
  hospital,
  prepItems,
  onAdjustBay,
  onTogglePrepItem,
  onMarkPrepDone,
}: S5StaffPhoneProps) {
  const [completing, setCompleting] = useState(false);
  const doneItems = prepItems.filter((i) => i.done).length;

  const handleDone = (btn: Element) => {
    if (completing || prepItems.length === 0) return;
    setCompleting(true);
    const work = onMarkPrepDone().finally(() => setCompleting(false));
    if (!sweepPage({ ...sweepFrom(btn, 'center'), colors: ROSE_SWEEP, work, change: () => {} })) {
      void work;
    }
  };

  return (
    <div className="h-full min-h-0 max-w-[520px] mx-auto w-full flex flex-col gap-2 overflow-hidden">
      <header className="flex items-center gap-2 shrink-0">
        <div className="flex-1 h-12 px-4 glass-card rounded-full flex items-center justify-between gap-2">
          <span className="font-headline text-[16px] font-extrabold text-on-surface truncate">
            {hospital?.name ?? 'Bay Readiness'}
          </span>
          <span className="font-mono text-[14px] font-extrabold text-on-surface tabular-nums shrink-0">
            {activeCase?.case_code ?? '—'}
          </span>
        </div>
        <div className="w-12 h-12 rounded-full bg-surface-card border border-outline text-primary flex items-center justify-center shrink-0">
          <BadgeCheck className="w-6 h-6" aria-hidden="true" />
        </div>
      </header>

      <section className="glass-card rounded-lg p-3 flex flex-col gap-2 shrink-0">
        <h1 className="font-headline text-[18px] font-extrabold text-on-surface">Room Availability</h1>
        <div className="grid grid-cols-3 gap-2 text-center">
          {([
            ['free_bays', 'Free', hospital?.free_bays ?? 0, 'bg-emerald-500/[0.08] border-emerald-500/35 text-emerald-700'],
            ['held_bays', 'Held', hospital?.held_bays ?? 0, 'bg-amber-500/[0.09] border-amber-500/35 text-amber-800'],
            ['busy_bays', 'Busy', hospital?.busy_bays ?? 0, 'bg-rose-deep/[0.08] border-rose-deep/35 text-rose-deep'],
          ] as const).map(([key, label, val, tone]) => (
            <div key={key} className={`p-2.5 border rounded-md flex flex-col items-center gap-1.5 ${tone}`}>
              <div className="font-mono text-[28px] leading-none font-extrabold tabular-nums">{val}</div>
              <div className="font-label text-[12px] font-bold opacity-85">{label}</div>
              <div className="flex items-center gap-1.5">
                <button type="button" disabled={!hospital || val <= 0} onClick={() => void onAdjustBay(key, -1)} className="w-8 h-8 rounded-full bg-white/95 border border-outline text-on-surface font-bold text-[15px] shadow-sm active:scale-95 disabled:opacity-40">−</button>
                <button type="button" disabled={!hospital} onClick={() => void onAdjustBay(key, 1)} className="w-8 h-8 rounded-full bg-white/95 border border-outline text-on-surface font-bold text-[15px] shadow-sm active:scale-95 disabled:opacity-40">+</button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="flex-1 min-h-0 glass-card rounded-lg p-3 flex flex-col gap-2 overflow-hidden">
        <div className="flex items-center justify-between shrink-0">
          <h2 className="font-headline text-[18px] font-extrabold text-on-surface">Med Prep</h2>
          <span className="px-3 py-0.5 bg-white border border-outline rounded-full font-mono text-[14px] font-extrabold text-on-surface tabular-nums shadow-sm">
            {doneItems}/{prepItems.length}
          </span>
        </div>
        {prepItems.length > 0 && (
          <div className="w-full h-1.5 rounded-full bg-white/80 overflow-hidden shrink-0">
            <div
              className="h-full rounded-full btn-gradient transition-all duration-300"
              style={{ width: `${Math.round((doneItems / prepItems.length) * 100)}%` }}
            />
          </div>
        )}

        {prepItems.length === 0 ? (
          <div className="flex-1 glass-sub rounded-md p-4 flex items-center justify-center text-center">
            <p className="font-headline text-[16px] text-on-surface-variant">Waiting for case</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2 flex-1 min-h-0 justify-evenly">
            {prepItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => void onTogglePrepItem(item)}
                className="flex-1 min-h-[44px] px-4 bg-surface/95 border border-outline rounded-full flex items-center justify-between font-label text-[15px] font-bold text-on-surface hover:bg-surface-container-low"
              >
                <span className="truncate">{item.label}</span>
                {item.done ? (
                  <CheckCircle2 className="w-6 h-6 text-primary shrink-0" aria-hidden="true" />
                ) : (
                  <Circle className="w-6 h-6 text-on-surface-variant shrink-0" aria-hidden="true" />
                )}
              </button>
            ))}
          </div>
        )}
      </section>

      {prepItems.length > 0 && (
        <button
          type="button"
          disabled={completing}
          onClick={(e) => handleDone(e.currentTarget)}
          aria-label="Mark prep done"
          title="Mark prep done"
          className="fixed bottom-3 right-3 z-[850] w-14 h-14 rounded-full fab-primary text-on-primary border-2 border-white flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
        >
          <CheckCheck className="w-7 h-7" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
