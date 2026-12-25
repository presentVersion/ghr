import { createClient, type RealtimeChannel } from '@supabase/supabase-js';
import {
  STANDARD_PREP_LABELS,
  type CasePhoto,
  type DoctorAlert,
  type EmergencyCase,
  type EventLog,
  type EventSource,
  type EventType,
  type HandoverEditableField,
  type HandoverReport,
  type Hospital,
  type PrepItem,
  type RoleId,
  type TranscriptLine,
} from '../types/domain';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseKey!)
  : null;

function requireDb() {
  if (!supabase) throw new Error('Supabase environment variables missing in .env.local');
  return supabase;
}

export async function logEvent(params: {
  caseId: string;
  actorRole: RoleId | string;
  eventType: EventType;
  fieldKey?: string | null;
  oldValue?: string | null;
  newValue?: string | null;
  source: EventSource;
}): Promise<void> {
  const db = requireDb();
  const { error } = await db.from('event_logs').insert({
    case_id: params.caseId,
    actor_role: params.actorRole,
    event_type: params.eventType,
    field_key: params.fieldKey ?? null,
    old_value: params.oldValue ?? null,
    new_value: params.newValue ?? null,
    source: params.source,
  });
  if (error) console.error('logEvent error:', error);
}

export async function fetchCases(): Promise<EmergencyCase[]> {
  const db = requireDb();
  const { data, error } = await db
    .from('cases')
    .select('*')
    .neq('status', 'closed')
    .order('created_at', { ascending: false });
  if (error) throw error;
  return (data ?? []) as EmergencyCase[];
}

export async function fetchHospitals(): Promise<Hospital[]> {
  const db = requireDb();
  const { data, error } = await db
    .from('hospitals')
    .select('*')
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Hospital[];
}

export async function upsertHospital(
  input: Omit<Hospital, 'id' | 'updated_at'>,
): Promise<Hospital> {
  const db = requireDb();
  const dbRow = {
    osm_id: input.osm_id,
    name: input.name,
    lat: input.lat,
    lng: input.lng,
    specialties: input.specialties,
    total_beds: input.total_beds,
    free_bays: input.free_bays,
    held_bays: input.held_bays,
    busy_bays: input.busy_bays,
  };
  const { data, error } = await db
    .from('hospitals')
    .upsert(dbRow, { onConflict: 'osm_id' })
    .select('*')
    .single();
  if (error) throw error;
  return {
    ...(data as Hospital),
    distanceKm: input.distanceKm,
    etaMin: input.etaMin,
    delayMin: input.delayMin,
    routeSummary: input.routeSummary,
    nextTurn: input.nextTurn,
    phone: input.phone,
    address: input.address,
    rating: input.rating,
    openNow: input.openNow,
    isFastest: input.isFastest,
  };
}

export async function updateHospitalBays(
  hospitalId: string,
  bays: Partial<Pick<Hospital, 'total_beds' | 'free_bays' | 'held_bays' | 'busy_bays'>>,
): Promise<Hospital> {
  const db = requireDb();
  const { data, error } = await db
    .from('hospitals')
    .update(bays)
    .eq('id', hospitalId)
    .select('*')
    .single();
  if (error) throw error;
  return data as Hospital;
}

export async function createLiveCase(params: {
  callerLat?: number | null;
  callerLng?: number | null;
}): Promise<{ emergencyCase: EmergencyCase; report: HandoverReport }> {
  const db = requireDb();
  const stamp = new Date();
  const ymd = `${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(stamp.getDate()).padStart(2, '0')}`;
  const suffix = String(Math.floor(100 + Math.random() * 900));
  const caseCode = `GH-${ymd}-${suffix}`;

  const { data: caseRow, error: caseErr } = await db
    .from('cases')
    .insert({
      case_code: caseCode,
      status: 'intake',
      caller_lat: params.callerLat ?? null,
      caller_lng: params.callerLng ?? null,
      active_protocol_id: 'cpr',
      active_protocol_step: 1,
      next_question: 'Is the patient awake and breathing normally?',
      next_question_options: ['Yes', 'No', 'Unknown'],
      next_question_rationale: 'Primary ABC screen to detect immediate cardiac or airway arrest.',
    })
    .select('*')
    .single();
  if (caseErr) throw caseErr;

  const { data: reportRow, error: repErr } = await db
    .from('handover_reports')
    .insert({ case_id: caseRow.id, updated_by_role: 'call-centre' })
    .select('*')
    .single();
  if (repErr) throw repErr;

  // Standard 5-item ED readiness workflow checklist
  await db.from('prep_items').insert(
    STANDARD_PREP_LABELS.map((label) => ({
      case_id: caseRow.id,
      label,
      done: false,
      updated_by_role: 'system',
    })),
  );

  await logEvent({
    caseId: caseRow.id,
    actorRole: 'call-centre',
    eventType: 'case_created',
    newValue: caseCode,
    source: 'manual',
  });

  return {
    emergencyCase: caseRow as EmergencyCase,
    report: reportRow as HandoverReport,
  };
}

export async function fetchCaseBundle(caseId: string): Promise<{
  report: HandoverReport | null;
  transcripts: TranscriptLine[];
  eventLogs: EventLog[];
  prepItems: PrepItem[];
  alerts: DoctorAlert[];
  photos: CasePhoto[];
}> {
  const db = requireDb();
  const [rep, tr, ev, pr, al, ph] = await Promise.all([
    db.from('handover_reports').select('*').eq('case_id', caseId).maybeSingle(),
    db.from('transcripts').select('*').eq('case_id', caseId).order('created_at', { ascending: true }),
    db.from('event_logs').select('*').eq('case_id', caseId).order('created_at', { ascending: false }).limit(80),
    db.from('prep_items').select('*').eq('case_id', caseId).order('label', { ascending: true }),
    db.from('doctor_alerts').select('*').eq('case_id', caseId).order('created_at', { ascending: false }),
    db.from('case_photos').select('*').eq('case_id', caseId).order('created_at', { ascending: false }),
  ]);

  return {
    report: (rep.data as HandoverReport | null) ?? null,
    transcripts: (tr.data as TranscriptLine[]) ?? [],
    eventLogs: (ev.data as EventLog[]) ?? [],
    prepItems: (pr.data as PrepItem[]) ?? [],
    alerts: (al.data as DoctorAlert[]) ?? [],
    photos: (ph.data as CasePhoto[]) ?? [],
  };
}

export async function appendTranscript(params: {
  caseId: string;
  speaker: TranscriptLine['speaker'];
  text: string;
  source: TranscriptLine['source'];
  durationSec?: number | null;
}): Promise<TranscriptLine> {
  const db = requireDb();
  const { data, error } = await db
    .from('transcripts')
    .insert({
      case_id: params.caseId,
      speaker: params.speaker,
      text: params.text.trim(),
      source: params.source,
      duration_sec: params.durationSec ?? null,
    })
    .select('*')
    .single();
  if (error) throw error;
  return data as TranscriptLine;
}

export async function updateReportFieldsWithAudit(params: {
  caseId: string;
  currentReport: HandoverReport;
  patch: Partial<Record<HandoverEditableField, string>>;
  actorRole: RoleId;
  source: EventSource;
}): Promise<HandoverReport> {
  const db = requireDb();
  const changedEntries = Object.entries(params.patch).filter(([key, val]) => {
    if (typeof val !== 'string') return false;
    const prev = (params.currentReport[key as HandoverEditableField] ?? '').trim();
    return val.trim() !== prev;
  }) as [HandoverEditableField, string][];

  if (changedEntries.length === 0) return params.currentReport;

  const isAi = params.source === 'gemini_live' || params.source === 'gemini_extract';
  const aiSet = new Set(params.currentReport.ai_updated_fields ?? []);
  const dbPatch: Record<string, unknown> = { updated_by_role: params.actorRole };

  for (const [k, v] of changedEntries) {
    dbPatch[k] = v.trim();
    if (isAi) aiSet.add(k);
    else aiSet.delete(k);
  }
  dbPatch.ai_updated_fields = Array.from(aiSet);

  const { data, error } = await db
    .from('handover_reports')
    .update(dbPatch)
    .eq('case_id', params.caseId)
    .select('*')
    .single();
  if (error) throw error;

  // Write one immutable audit log per changed field
  await db.from('event_logs').insert(
    changedEntries.map(([fieldKey, newValue]) => ({
      case_id: params.caseId,
      actor_role: params.actorRole,
      event_type: 'field_edit',
      field_key: fieldKey,
      old_value: params.currentReport[fieldKey] || '(empty)',
      new_value: newValue.trim() || '(empty)',
      source: params.source,
    })),
  );

  return data as HandoverReport;
}

export async function updateCaseFields(
  caseId: string,
  patch: Partial<EmergencyCase>,
  audit?: { actorRole: RoleId; eventType: EventType; newValue?: string; source: EventSource },
): Promise<EmergencyCase> {
  const db = requireDb();
  const { data, error } = await db
    .from('cases')
    .update(patch)
    .eq('id', caseId)
    .select('*')
    .single();
  if (error) throw error;

  if (audit) {
    await logEvent({
      caseId,
      actorRole: audit.actorRole,
      eventType: audit.eventType,
      newValue: audit.newValue ?? null,
      source: audit.source,
    });
  }

  return data as EmergencyCase;
}

export async function togglePrepItemDb(item: PrepItem, actorRole: RoleId): Promise<PrepItem> {
  const db = requireDb();
  const { data, error } = await db
    .from('prep_items')
    .update({ done: !item.done, updated_by_role: actorRole })
    .eq('id', item.id)
    .select('*')
    .single();
  if (error) throw error;

  await logEvent({
    caseId: item.case_id,
    actorRole,
    eventType: 'prep_updated',
    fieldKey: item.label,
    oldValue: item.done ? 'Ready' : 'Pending',
    newValue: !item.done ? 'Ready' : 'Pending',
    source: 'manual',
  });

  return data as PrepItem;
}

export async function createDoctorAlert(params: {
  caseId: string;
  targetSpecialty: string;
  message: string;
  actorRole: RoleId;
  source: EventSource;
}): Promise<DoctorAlert> {
  const db = requireDb();
  const { data, error } = await db
    .from('doctor_alerts')
    .insert({
      case_id: params.caseId,
      target_specialty: params.targetSpecialty,
      message: params.message,
      status: 'active',
    })
    .select('*')
    .single();
  if (error) throw error;

  await logEvent({
    caseId: params.caseId,
    actorRole: params.actorRole,
    eventType: 'doctor_notified',
    fieldKey: params.targetSpecialty,
    newValue: params.message,
    source: params.source,
  });

  return data as DoctorAlert;
}

export async function updateDoctorAlertStatus(
  alertId: string,
  caseId: string,
  status: 'acknowledged' | 'accepted',
  actorRole: RoleId,
): Promise<DoctorAlert> {
  const db = requireDb();
  const { data, error } = await db
    .from('doctor_alerts')
    .update({ status, acknowledged_at: new Date().toISOString() })
    .eq('id', alertId)
    .select('*')
    .single();
  if (error) throw error;

  await logEvent({
    caseId,
    actorRole,
    eventType: status === 'accepted' ? 'doctor_accepted' : 'alert_ack',
    newValue: status,
    source: 'manual',
  });

  return data as DoctorAlert;
}

export async function uploadCasePhoto(
  caseId: string,
  file: File,
  actorRole: RoleId,
): Promise<CasePhoto> {
  const db = requireDb();
  const ext = file.name.split('.').pop() || 'jpg';
  const path = `${caseId}/${Date.now()}.${ext}`;
  const { error: upErr } = await db.storage
    .from('scene-photos')
    .upload(path, file, { upsert: true, contentType: file.type || 'image/jpeg' });
  if (upErr) throw upErr;

  const { data: pub } = db.storage.from('scene-photos').getPublicUrl(path);
  const { data, error } = await db
    .from('case_photos')
    .insert({
      case_id: caseId,
      storage_path: path,
      public_url: pub.publicUrl,
      uploaded_by_role: actorRole,
    })
    .select('*')
    .single();
  if (error) throw error;

  await logEvent({
    caseId,
    actorRole,
    eventType: 'photo_added',
    newValue: file.name,
    source: 'manual',
  });

  return data as CasePhoto;
}

export function subscribeRealtime(
  onAnyChange: (table: string) => void,
): RealtimeChannel | null {
  if (!supabase) return null;
  const channel = supabase
    .channel('goldenhour-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cases' }, () => onAnyChange('cases'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'handover_reports' }, () => onAnyChange('handover_reports'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'transcripts' }, () => onAnyChange('transcripts'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'event_logs' }, () => onAnyChange('event_logs'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'hospitals' }, () => onAnyChange('hospitals'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'prep_items' }, () => onAnyChange('prep_items'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'doctor_alerts' }, () => onAnyChange('doctor_alerts'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'case_photos' }, () => onAnyChange('case_photos'))
    .subscribe();

  return channel;
}
