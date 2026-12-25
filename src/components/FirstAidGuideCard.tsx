import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, Volume2 } from 'lucide-react';
import { MEDICAL_PROTOCOLS } from '../lib/medicalProtocols';

interface FirstAidGuideCardProps {
  protocolId: string | null;
  step: number;
  onSelectProtocol: (protocolId: string, step: number) => void;
  onSpeak?: (text: string) => void;
}

export function FirstAidGuideCard({
  protocolId,
  step,
  onSelectProtocol,
  onSpeak,
}: FirstAidGuideCardProps) {
  const protocol = MEDICAL_PROTOCOLS.find((p) => p.id === protocolId) ?? MEDICAL_PROTOCOLS[0];
  const steps = protocol.steps;
  const activeIdx = steps ? Math.max(0, Math.min(steps.length - 1, step - 1)) : 0;
  const activeStep = steps ? steps[activeIdx] : null;

  const title = activeStep ? `${activeStep.step}. ${activeStep.title}` : protocol.title;
  const body = activeStep ? activeStep.body : protocol.body ?? '';
  const donts = activeStep ? activeStep.donts : protocol.donts ?? '';
  const image = activeStep?.image ?? protocol.image;

  return (
    <article className="glass-card rounded-lg p-2.5 flex flex-col gap-2 flex-1 min-h-0 overflow-hidden">
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="relative flex-1 min-w-0">
          <select
            aria-label="Select first-aid protocol"
            value={protocol.id}
            onChange={(e) => onSelectProtocol(e.target.value, 1)}
            className="w-full appearance-none h-9 rounded-full border border-outline/85 bg-white/95 pl-3.5 pr-8 font-headline text-[14px] font-bold text-on-surface focus:outline-none focus:border-primary shadow-sm truncate cursor-pointer"
          >
            {MEDICAL_PROTOCOLS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <ChevronDown className="w-4 h-4 text-on-surface-variant pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
        </div>
        {onSpeak && (
          <button
            type="button"
            aria-label="Read instruction aloud with Gemini TTS"
            onClick={() => onSpeak(`${title}. ${body}. ${donts}`)}
            className="w-9 h-9 rounded-full bg-white/95 border border-outline/85 flex items-center justify-center shrink-0 hover:border-primary/60 shadow-sm active:scale-95 transition-all"
          >
            <Volume2 className="w-4 h-4 text-rose-deep" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="relative flex-1 min-h-0 rounded-md border border-outline/75 overflow-hidden bg-white shadow-inner">
        {image ? (
          <img src={image} alt={title} className="w-full h-full object-cover block" />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-surface-container-low to-surface-container/60 flex items-center justify-center p-4 text-center">
            <p className="font-headline text-[22px] font-extrabold text-on-surface">{protocol.title}</p>
          </div>
        )}

        {steps && (
          <>
            <div className="absolute top-2 right-2 flex items-center gap-0.5 bg-white/90 backdrop-blur-md border border-outline/75 rounded-full p-0.5 shadow-md">
              <button
                type="button"
                aria-label="Previous step"
                onClick={() => onSelectProtocol(protocol.id, ((activeIdx - 1 + steps.length) % steps.length) + 1)}
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-surface-container transition-colors"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="font-mono text-[12px] font-extrabold px-1 tabular-nums">{activeIdx + 1}/{steps.length}</span>
              <button
                type="button"
                aria-label="Next step"
                onClick={() => onSelectProtocol(protocol.id, ((activeIdx + 1) % steps.length) + 1)}
                className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-surface-container transition-colors"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#181113]/55 backdrop-blur-md">
              {steps.map((s, idx) => (
                <button
                  key={s.step}
                  type="button"
                  aria-label={`Go to step ${s.step}`}
                  onClick={() => onSelectProtocol(protocol.id, s.step)}
                  className={`h-1.5 rounded-full transition-all ${idx === activeIdx ? 'w-5 bg-white' : 'w-1.5 bg-white/50'}`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      <div className="glass-sub rounded-md px-3 py-2 shrink-0 flex flex-col gap-0.5">
        <div className="font-headline text-[15px] font-extrabold text-on-surface leading-tight truncate">{title}</div>
        <p className="font-body text-[13px] text-on-surface/90 leading-snug line-clamp-2">{body}</p>
        {donts && (
          <p className="font-label text-[11.5px] text-rose-deep font-bold leading-tight flex items-center gap-1 mt-0.5 truncate">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{donts}</span>
          </p>
        )}
      </div>
    </article>
  );
}
