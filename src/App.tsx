import { useCallback, useEffect, useRef, useState } from 'react';
import { GoldenBubbleBot } from './components/GoldenBubbleBot';
import { GeminiLiveController, extractFromTranscript, speakWithGeminiTTS } from './lib/geminiLive';
import {
  appendTranscript,
  createDoctorAlert,
  createLiveCase,
  fetchCaseBundle,
  fetchCases,
  fetchHospitals,
  isSupabaseConfigured,
  logEvent,
  subscribeRealtime,
  togglePrepItemDb,
  updateCaseFields,
  updateDoctorAlertStatus,
  updateHospitalBays,
  updateReportFieldsWithAudit,
  uploadCasePhoto,
  upsertHospital,
} from './lib/supabase';
import type {
  CasePhoto,
  DoctorAlert,
  EmergencyCase,
  EventLog,
  HandoverEditableField,
  HandoverReport,
  Hospital,
  PrepItem,
  RoleId,
  TranscriptLine,
} from './types/domain';
import { S1CallCentre } from './screens/S1CallCentre';
import { S2CrewPhone } from './screens/S2CrewPhone';
import { S3HospitalDesk } from './screens/S3HospitalDesk';
import { S4DoctorPhone } from './screens/S4DoctorPhone';
import { S5StaffPhone } from './screens/S5StaffPhone';

const ROLES: { id: RoleId; label: string; short: string }[] = [
  { id: 'call-centre', label: 'Call Centre', short: 'Call' },
  { id: 'crew', label: 'Ambulance Crew', short: 'Crew' },
  { id: 'hospital-desk', label: 'Hospital Desk', short: 'Desk' },
  { id: 'doctor', label: 'Doctor', short: 'Doc' },
  { id: 'staff', label: 'Staff', short: 'Staff' },
];

export function App() {
  const [role, setRole] = useState<RoleId>('call-centre');
  const [cases, setCases] = useState<EmergencyCase[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [report, setReport] = useState<HandoverReport | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptLine[]>([]);
  const [eventLogs, setEventLogs] = useState<EventLog[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const hospitalMetaRef = useRef<Map<string, Partial<Hospital>>>(new Map());
  const [prepItems, setPrepItems] = useState<PrepItem[]>([]);
  const [alerts, setAlerts] = useState<DoctorAlert[]>([]);
  const [photos, setPhotos] = useState<CasePhoto[]>([]);
  const [recommendedSpecialty, setRecommendedSpecialty] = useState<string | null>(null);
  const [recentlyUpdatedFields, setRecentlyUpdatedFields] = useState<string[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [rtConnected, setRtConnected] = useState(false);
  const [initialLoading, setInitialLoading] = useState(isSupabaseConfigured);
  const toastTimerRef = useRef<number>(0);

  // Voice & Gemini Live state
  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'connecting' | 'listening' | 'speaking' | 'updating' | 'error'>('idle');
  const [voiceStatusNote, setVoiceStatusNote] = useState<string>('');
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [partialTranscript, setPartialTranscript] = useState('');
  const [outputMuted, setOutputMuted] = useState(false);

  const liveRef = useRef<GeminiLiveController | null>(null);
  const activeCaseRef = useRef<EmergencyCase | null>(null);
  const activeCaseIdRef = useRef<string | null>(null);
  const reportRef = useRef<HandoverReport | null>(null);
  const roleRef = useRef<RoleId>(role);

  const activeCase = cases.find((c) => c.id === activeCaseId) ?? cases[0] ?? null;
  const selectedHospital = hospitals.find((h) => h.id === activeCase?.selected_hospital_id) ?? hospitals[0] ?? null;

  activeCaseRef.current = activeCase;
  activeCaseIdRef.current = activeCaseId;
  reportRef.current = report;
  roleRef.current = role;

  const showToast = useCallback((msg: string, ms = 3200) => {
    window.clearTimeout(toastTimerRef.current);
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, ms);
  }, []);

  const flashFields = useCallback((keys: string[]) => {
    setRecentlyUpdatedFields(keys);
    window.setTimeout(() => setRecentlyUpdatedFields([]), 1600);
  }, []);

  const reloadAll = useCallback(async (preferredCaseId?: string | null) => {
    if (!isSupabaseConfigured) return;
    try {
      const [caseList, hospList] = await Promise.all([fetchCases(), fetchHospitals()]);
      const targetId = preferredCaseId ?? activeCaseIdRef.current ?? caseList[0]?.id ?? null;
      const mergeMeta = (rows: Hospital[]) =>
        rows
          .map((row) => ({ ...row, ...(row.osm_id ? hospitalMetaRef.current.get(row.osm_id) : undefined) }))
          .sort((a, b) => (a.etaMin ?? 999) - (b.etaMin ?? 999));

      if (targetId && caseList.some((c) => c.id === targetId)) {
        const bundle = await fetchCaseBundle(targetId);
        setCases(caseList);
        setHospitals(mergeMeta(hospList));
        setActiveCaseId(targetId);
        setReport(bundle.report);
        setTranscripts(bundle.transcripts);
        setEventLogs(bundle.eventLogs);
        setPrepItems(bundle.prepItems);
        setAlerts(bundle.alerts);
        setPhotos(bundle.photos);
      } else {
        setCases(caseList);
        setHospitals(mergeMeta(hospList));
        setReport(null);
        setTranscripts([]);
        setEventLogs([]);
        setPrepItems([]);
        setAlerts([]);
        setPhotos([]);
      }
      setRtConnected(true);
    } catch (err) {
      setRtConnected(false);
      console.error('Supabase reload error:', err);
    } finally {
      setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    void reloadAll();
    const channel = subscribeRealtime(() => {
      void reloadAll(activeCaseRef.current?.id ?? null);
    });
    return () => {
      channel?.unsubscribe();
    };
  }, [reloadAll]);

  // Apply AI or manual field patch + immutable audit log
  const applyReportPatch = useCallback(
    async (
      patch: Partial<Record<HandoverEditableField, string>>,
      source: 'gemini_live' | 'gemini_extract' | 'manual',
      esiLevel?: number,
    ) => {
      const c = activeCaseRef.current;
      const r = reportRef.current;
      if (!c || !r) return;
      const updated = await updateReportFieldsWithAudit({
        caseId: c.id,
        currentReport: r,
        patch,
        actorRole: roleRef.current,
        source,
      });
      setReport(updated);
      flashFields(Object.keys(patch));
      if (esiLevel != null && esiLevel >= 1 && esiLevel <= 5) {
        const upCase = await updateCaseFields(
          c.id,
          { esi_level: esiLevel },
          { actorRole: roleRef.current, eventType: 'field_edit', newValue: `ESI ${esiLevel}`, source },
        );
        setCases((prev) => prev.map((x) => (x.id === upCase.id ? upCase : x)));
      }
    },
    [flashFields],
  );

  // Stop voice on unmount
  useEffect(() => () => liveRef.current?.stop(), []);

  const handleStartVoice = async () => {
    if (!activeCaseRef.current) {
      showToast('Start a live case first');
      return;
    }

    const controller = new GeminiLiveController({
      onStatusChange: (status, note) => {
        setVoiceStatus(status);
        setVoiceStatusNote(note ?? '');
        if (status === 'error' && note) showToast(note, 7000);
        if (status === 'idle') setVoiceActive(false);
      },
      onLevelChange: (rms) => setVoiceLevel(rms),
      onTranscript: (speaker, text, isFinal) => {
        if (!isFinal) {
          setPartialTranscript(text);
          return;
        }
        setPartialTranscript('');
        const c = activeCaseRef.current;
        if (c) {
          void appendTranscript({
            caseId: c.id,
            speaker,
            text,
            source: 'gemini_live',
          }).then((line) => setTranscripts((prev) => [...prev, line]));
        }
      },
      onUpdateFields: async (patch, esiLevel) => {
        await applyReportPatch(patch, 'gemini_live', esiLevel);
        showToast(`AI updated ${Object.keys(patch).length} field(s)`);
      },
      onSetNextQuestion: async (q) => {
        const c = activeCaseRef.current;
        if (!c) return;
        const up = await updateCaseFields(
          c.id,
          {
            next_question: q.question,
            next_question_options: q.options,
            next_question_rationale: q.rationale ?? null,
          },
          { actorRole: 'call-centre', eventType: 'question_set', newValue: q.question, source: 'gemini_live' },
        );
        setCases((prev) => prev.map((x) => (x.id === up.id ? up : x)));
      },
      onShowProtocol: async (protocolId, step) => {
        const c = activeCaseRef.current;
        if (!c) return;
        const up = await updateCaseFields(
          c.id,
          { active_protocol_id: protocolId, active_protocol_step: step },
          { actorRole: roleRef.current, eventType: 'protocol_shown', newValue: `${protocolId} step ${step}`, source: 'gemini_live' },
        );
        setCases((prev) => prev.map((x) => (x.id === up.id ? up : x)));
        showToast(`Protocol switched: ${protocolId}`);
      },
      onSuggestRouting: (specialty, reason) => {
        setRecommendedSpecialty(specialty);
        showToast(`AI routing: ${specialty} — ${reason}`);
      },
      onSendAlert: async (targetRole, message) => {
        const c = activeCaseRef.current;
        if (!c) return;
        if (targetRole === 'doctor') {
          await createDoctorAlert({
            caseId: c.id,
            targetSpecialty: recommendedSpecialty ?? 'Emergency Medicine',
            message,
            actorRole: roleRef.current,
            source: 'gemini_live',
          });
        } else {
          await updateCaseFields(
            c.id,
            { status: targetRole === 'crew' ? 'dispatched' : 'en_route' },
            { actorRole: roleRef.current, eventType: 'handoff_sent', newValue: message, source: 'gemini_live' },
          );
        }
        showToast(`Sent alert to ${targetRole}`);
      },
    });

    controller.setOutputMuted(outputMuted);
    liveRef.current = controller;
    setVoiceActive(true);
    try {
      await controller.start(roleRef.current);
    } catch (err) {
      setVoiceActive(false);
      setVoiceStatus('error');
      const errMsg = err instanceof Error ? err.message : 'Unable to start Gemini Live';
      setVoiceStatusNote(errMsg);
      showToast(errMsg, 7000);
    }
  };

  const handleStopVoice = () => {
    liveRef.current?.stop();
    setVoiceActive(false);
    setPartialTranscript('');
  };

  const handleToggleOutputMute = () => {
    setOutputMuted((prev) => {
      const next = !prev;
      liveRef.current?.setOutputMuted(next);
      return next;
    });
  };

  const handleCreateCase = async () => {
    try {
      const { emergencyCase, report: newReport } = await createLiveCase({});
      setCases((prev) => [emergencyCase, ...prev]);
      setActiveCaseId(emergencyCase.id);
      setReport(newReport);
      setTranscripts([]);
      await reloadAll(emergencyCase.id);
      showToast(`Live case created: ${emergencyCase.case_code}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create case');
    }
  };

  const handleRunExtraction = async () => {
    if (!activeCase || !report) return;
    const text = transcripts.map((t) => `${t.speaker}: ${t.text}`).join('\n');
    if (!text.trim()) {
      showToast('Record or add transcript speech first');
      return;
    }
    try {
      const res = await extractFromTranscript({
        role,
        transcript: text,
        currentReport: report,
      });
      if (res.report_updates) {
        await applyReportPatch(res.report_updates, 'gemini_extract', res.esi_level);
      }
      if (res.next_question) {
        await updateCaseFields(activeCase.id, {
          next_question: res.next_question,
          next_question_options: res.next_question_options ?? ['Yes', 'No', 'Unknown'],
          next_question_rationale: res.next_question_rationale ?? null,
        });
      }
      if (res.protocol_id) {
        await updateCaseFields(activeCase.id, {
          active_protocol_id: res.protocol_id,
          active_protocol_step: res.protocol_step ?? 1,
        });
      }
      if (res.target_specialty) setRecommendedSpecialty(res.target_specialty);
      await reloadAll(activeCase.id);
      showToast('Gemini extracted handover updates');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Extraction failed');
    }
  };

  const handleAnswerQuestion = async (answer: string) => {
    if (!activeCase) return;
    await appendTranscript({
      caseId: activeCase.id,
      speaker: 'dispatcher',
      text: `Q: ${activeCase.next_question} → A: ${answer}`,
      source: 'manual',
    });
    await reloadAll(activeCase.id);
    await handleRunExtraction();
  };

  const handleSpeakText = (text: string) => {
    void speakWithGeminiTTS(text).catch((err) => {
      showToast(err instanceof Error ? err.message : 'TTS failed');
    });
  };

  const handleLocationUpdate = async (lat: number, lng: number) => {
    if (!activeCase) return;
    const patch = role === 'crew' ? { crew_lat: lat, crew_lng: lng } : { caller_lat: lat, caller_lng: lng };
    const up = await updateCaseFields(activeCase.id, patch);
    setCases((prev) => prev.map((c) => (c.id === up.id ? up : c)));
  };

  const handleHospitalsDiscovered = async (list: Omit<Hospital, 'id' | 'updated_at'>[]) => {
    try {
      const saved: Hospital[] = [];
      for (const h of list) {
        if (h.osm_id) {
          hospitalMetaRef.current.set(h.osm_id, {
            distanceKm: h.distanceKm,
            etaMin: h.etaMin,
            delayMin: h.delayMin,
            routeSummary: h.routeSummary,
            nextTurn: h.nextTurn,
            phone: h.phone,
            address: h.address,
            rating: h.rating,
            openNow: h.openNow,
            isFastest: h.isFastest,
          });
        }
        saved.push(await upsertHospital(h));
      }
      setHospitals(saved);
      const top = saved[0];
      showToast(
        top?.etaMin != null
          ? `Found ${saved.length} hospitals · fastest ${top.name} (${top.etaMin}m)`
          : `Saved ${saved.length} real nearby hospitals`,
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleSelectHospital = async (hospital: Hospital) => {
    if (!activeCase || !report) return;
    await updateCaseFields(
      activeCase.id,
      { selected_hospital_id: hospital.id, assigned_bay: 'Bay 01' },
      {
        actorRole: role,
        eventType: 'hospital_routed',
        newValue: `${hospital.name}${hospital.etaMin ? ` (${hospital.etaMin} min ETA)` : ''}`,
        source: 'manual',
      },
    );
    await applyReportPatch({ destination: hospital.name }, 'manual');
    await reloadAll(activeCase.id);
    showToast(`Routed to ${hospital.name}${hospital.etaMin ? ` · ${hospital.etaMin}m` : ''}`);
  };

  const handleNotifyHospital = async (hospital: Hospital) => {
    if (!activeCase || !report) return;
    const etaNote = hospital.etaMin != null ? ` · ETA ${hospital.etaMin} min` : '';
    const phoneNote = hospital.phone ? ` · ${hospital.phone}` : '';
    await updateCaseFields(
      activeCase.id,
      { selected_hospital_id: hospital.id, assigned_bay: 'Bay 01', status: 'en_route' },
      {
        actorRole: role,
        eventType: 'pre_alert',
        newValue: `Notified ${hospital.name}${etaNote}${phoneNote}`,
        source: 'manual',
      },
    );
    await applyReportPatch({ destination: hospital.name }, 'manual');
    await reloadAll(activeCase.id);
    showToast(`Notified ${hospital.name}${etaNote}`, 4500);
  };

  const handleSendHandoff = async () => {
    if (!activeCase) return;
    await updateCaseFields(
      activeCase.id,
      { status: 'dispatched' },
      { actorRole: 'call-centre', eventType: 'handoff_sent', newValue: 'Dispatched to Ambulance Crew', source: 'manual' },
    );
    await reloadAll(activeCase.id);
    showToast(`Handover ${activeCase.case_code} sent live to Crew`);
  };

  const handleSendPreAlert = async () => {
    if (!activeCase) return;
    await updateCaseFields(
      activeCase.id,
      { status: 'en_route' },
      { actorRole: 'crew', eventType: 'pre_alert', newValue: 'Ambulance en route — pre-alert sent', source: 'manual' },
    );
    await reloadAll(activeCase.id);
    showToast('Pre-alert pushed live to Hospital Desk');
  };

  const handleAcceptCase = async (caseId: string) => {
    await updateCaseFields(
      caseId,
      { status: 'counter_accepted' },
      { actorRole: 'hospital-desk', eventType: 'counter_accepted', newValue: 'Accepted by counter', source: 'manual' },
    );
    await reloadAll(caseId);
    showToast('Incoming case accepted');
  };

  const handleConfirmReceipt = async () => {
    if (!activeCase) return;
    await handleAcceptCase(activeCase.id);
  };

  const handleNotifyDoctor = async (specialty: string) => {
    if (!activeCase) return;
    await createDoctorAlert({
      caseId: activeCase.id,
      targetSpecialty: specialty,
      message: `${activeCase.case_code} en route · review live report & log`,
      actorRole: 'hospital-desk',
      source: 'manual',
    });
    await reloadAll(activeCase.id);
    showToast(`Paged ${specialty}`);
  };

  const handleAckAlert = async (alertId: string) => {
    if (!activeCase) return;
    await updateDoctorAlertStatus(alertId, activeCase.id, 'acknowledged', 'doctor');
    await reloadAll(activeCase.id);
    showToast('Alert acknowledged');
  };

  const handleAcceptTakeover = async () => {
    if (!activeCase) return;
    await updateCaseFields(
      activeCase.id,
      { status: 'doctor_accepted' },
      { actorRole: 'doctor', eventType: 'doctor_accepted', newValue: 'Doctor assumed care', source: 'manual' },
    );
    const activeAlert = alerts.find((a) => a.status === 'active');
    if (activeAlert) await updateDoctorAlertStatus(activeAlert.id, activeCase.id, 'accepted', 'doctor');
    await reloadAll(activeCase.id);
    showToast('Doctor takeover confirmed');
  };

  const handleAdjustBay = async (field: 'free_bays' | 'held_bays' | 'busy_bays', delta: number) => {
    if (!selectedHospital) return;
    const nextVal = Math.max(0, (selectedHospital[field] ?? 0) + delta);
    await updateHospitalBays(selectedHospital.id, { [field]: nextVal });
    if (activeCase) {
      await logEvent({
        caseId: activeCase.id,
        actorRole: 'staff',
        eventType: 'bay_status',
        fieldKey: field,
        oldValue: String(selectedHospital[field]),
        newValue: String(nextVal),
        source: 'manual',
      });
    }
    await reloadAll(activeCase?.id ?? null);
  };

  const handleMarkPrepDone = async () => {
    if (!activeCase) return;
    for (const item of prepItems) {
      if (!item.done) await togglePrepItemDb(item, 'staff');
    }
    await reloadAll(activeCase.id);
    showToast('All prep items confirmed & synced');
  };

  const handleUploadPhoto = async (file: File) => {
    if (!activeCase) return;
    await uploadCasePhoto(activeCase.id, file, 'crew');
    await reloadAll(activeCase.id);
    showToast('Photo uploaded to Supabase Storage');
  };

  return (
    <div className="w-screen h-[100dvh] overflow-hidden gh-canvas text-on-surface p-1.5 sm:p-2.5 flex flex-col gap-2">
      {/* Full-width compact header — NO chatbox popup, ambient GoldenBubbleBot status */}
      <header className="glass-card rounded-full px-2.5 sm:px-3.5 py-1.5 flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <span className="w-2.5 h-2.5 rounded-full bg-gradient-to-br from-[#C83E58] to-[#F39BB0] shadow-[0_0_8px_rgba(200,62,88,0.55)] ml-1 shrink-0" aria-hidden="true" />
          <span className="font-display text-[14px] sm:text-[18px] text-on-surface font-extrabold tracking-tight">
            <span className="sm:hidden">GH AI</span>
            <span className="hidden sm:inline">GoldenHour AI</span>
          </span>
          <span
            title={rtConnected ? 'Supabase Realtime connected' : 'Supabase connecting'}
            className={`hidden sm:inline-block w-2 h-2 rounded-full ${rtConnected ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.7)]' : 'bg-outline'}`}
          />
          <span className="hidden md:inline-block px-2.5 py-0.5 rounded-full bg-white/85 border border-outline/80 font-mono text-[11px] font-bold text-on-surface tabular-nums shadow-sm">
            {activeCase?.case_code ?? 'Ready'}
          </span>
        </div>

        <nav aria-label="Role Screens" className="flex items-center gap-1 bg-white/55 border border-outline/55 rounded-full p-0.5">
          {ROLES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setRole(r.id)}
              className={`min-h-[30px] px-2.5 sm:px-3.5 rounded-full font-label text-[11px] sm:text-[13px] font-bold transition-all whitespace-nowrap ${
                role === r.id
                  ? 'bg-[#181113] text-white shadow-sm'
                  : 'text-on-surface hover:bg-white/85'
              }`}
            >
              <span className="sm:hidden">{r.short}</span>
              <span className="hidden sm:inline">{r.label}</span>
            </button>
          ))}
        </nav>

        {/* Ambient AI Status Bot — NO popup/chatbox; tap toggles live voice */}
        <button
          type="button"
          onClick={voiceActive ? handleStopVoice : () => void handleStartVoice()}
          aria-label={voiceActive ? 'Stop Gemini Live Voice' : 'Start Gemini Live Voice'}
          title={voiceActive ? `AI ${voiceStatus} — tap to stop` : 'Tap to start live voice screen control'}
          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#181113] flex items-center justify-center shrink-0 transition-all ${
            voiceActive ? 'ring-2 ring-primary shadow-[0_0_16px_rgba(229,90,115,0.65)]' : 'border border-outline'
          }`}
        >
          <GoldenBubbleBot size={34} />
        </button>
      </header>

      <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {initialLoading ? (
          <div className="h-full w-full flex items-center justify-center p-4">
            <div className="glass-card rounded-lg px-8 py-6 flex items-center gap-3">
              <span className="w-3 h-3 rounded-full bg-primary animate-pulse" aria-hidden="true" />
              <span className="font-label text-[16px] text-on-surface">Syncing live cases…</span>
            </div>
          </div>
        ) : (
          <>
        {role === 'call-centre' && (
          <S1CallCentre
            activeCase={activeCase}
            report={report}
            transcripts={transcripts}
            eventLogs={eventLogs}
            hospitals={hospitals}
            recentlyUpdatedFields={recentlyUpdatedFields}
            recommendedSpecialty={recommendedSpecialty}
            voiceActive={voiceActive}
            voiceStatus={voiceStatus}
            voiceStatusNote={voiceStatusNote}
            voiceLevel={voiceLevel}
            partialTranscript={partialTranscript}
            outputMuted={outputMuted}
            onToggleOutputMute={handleToggleOutputMute}
            onStartVoice={() => void handleStartVoice()}
            onStopVoice={handleStopVoice}
            onCreateCase={handleCreateCase}
            onSaveField={(f, v) => applyReportPatch({ [f]: v }, 'manual')}
            onRunExtraction={handleRunExtraction}
            onAnswerQuestion={handleAnswerQuestion}
            onSpeakText={handleSpeakText}
            onSelectProtocol={(id, step) => {
              if (!activeCase) return;
              void updateCaseFields(activeCase.id, { active_protocol_id: id, active_protocol_step: step }).then(() =>
                reloadAll(activeCase.id),
              );
            }}
            onLocationUpdate={(lat, lng) => void handleLocationUpdate(lat, lng)}
            onHospitalsDiscovered={(list) => void handleHospitalsDiscovered(list)}
            onSelectHospital={handleSelectHospital}
            onNotifyHospital={handleNotifyHospital}
            onSaveSignature={(signed) => {
              if (signed && activeCase) {
                void updateCaseFields(
                  activeCase.id,
                  { dispatcher_signature_svg: `signed-${Date.now()}` },
                  { actorRole: 'call-centre', eventType: 'signature_saved', newValue: 'Dispatcher signed', source: 'manual' },
                );
              }
            }}
            onSendHandoff={handleSendHandoff}
          />
        )}

        {role === 'crew' && (
          <S2CrewPhone
            activeCase={activeCase}
            report={report}
            transcripts={transcripts}
            eventLogs={eventLogs}
            photos={photos}
            hospitals={hospitals}
            recentlyUpdatedFields={recentlyUpdatedFields}
            voiceActive={voiceActive}
            voiceStatus={voiceStatus}
            voiceStatusNote={voiceStatusNote}
            voiceLevel={voiceLevel}
            partialTranscript={partialTranscript}
            outputMuted={outputMuted}
            onToggleOutputMute={handleToggleOutputMute}
            onStartVoice={() => void handleStartVoice()}
            onStopVoice={handleStopVoice}
            onSaveField={(f, v) => applyReportPatch({ [f]: v }, 'manual')}
            onUploadPhoto={handleUploadPhoto}
            onLocationUpdate={(lat, lng) => void handleLocationUpdate(lat, lng)}
            onHospitalsDiscovered={(list) => void handleHospitalsDiscovered(list)}
            onSaveSignature={(signed) => {
              if (signed && activeCase) {
                void updateCaseFields(
                  activeCase.id,
                  { crew_signature_svg: `signed-${Date.now()}` },
                  { actorRole: 'crew', eventType: 'signature_saved', newValue: 'Crew signed', source: 'manual' },
                );
              }
            }}
            onSendPreAlert={handleSendPreAlert}
          />
        )}

        {role === 'hospital-desk' && (
          <S3HospitalDesk
            cases={cases}
            activeCase={activeCase}
            report={report}
            transcripts={transcripts}
            eventLogs={eventLogs}
            prepItems={prepItems}
            alerts={alerts}
            selectedHospital={selectedHospital}
            recentlyUpdatedFields={recentlyUpdatedFields}
            onSelectCase={(id) => void reloadAll(id)}
            onAcceptCase={handleAcceptCase}
            onSaveField={(f, v) => applyReportPatch({ [f]: v }, 'manual')}
            onNotifyDoctor={handleNotifyDoctor}
            onConfirmReceipt={handleConfirmReceipt}
          />
        )}

        {role === 'doctor' && (
          <S4DoctorPhone
            activeCase={activeCase}
            report={report}
            transcripts={transcripts}
            eventLogs={eventLogs}
            alerts={alerts}
            recentlyUpdatedFields={recentlyUpdatedFields}
            voiceActive={voiceActive}
            voiceStatus={voiceStatus}
            voiceStatusNote={voiceStatusNote}
            voiceLevel={voiceLevel}
            partialTranscript={partialTranscript}
            outputMuted={outputMuted}
            onToggleOutputMute={handleToggleOutputMute}
            onStartVoice={() => void handleStartVoice()}
            onStopVoice={handleStopVoice}
            onSaveField={(f, v) => applyReportPatch({ [f]: v }, 'manual')}
            onAckAlert={handleAckAlert}
            onAcceptTakeover={handleAcceptTakeover}
          />
        )}

        {role === 'staff' && (
          <S5StaffPhone
            activeCase={activeCase}
            hospital={selectedHospital}
            prepItems={prepItems}
            onAdjustBay={handleAdjustBay}
            onTogglePrepItem={async (item) => {
              await togglePrepItemDb(item, 'staff');
              await reloadAll(activeCase?.id ?? null);
            }}
            onMarkPrepDone={handleMarkPrepDone}
          />
        )}
          </>
        )}
      </main>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-14 left-1/2 -translate-x-1/2 z-[1400] max-w-[calc(100vw-24px)] px-4 py-1.5 rounded-full bg-on-surface text-surface font-label text-[12px] shadow-lg text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
