export type RoleId = 'call-centre' | 'crew' | 'hospital-desk' | 'doctor' | 'staff';

export type CaseStatus =
  | 'intake'
  | 'dispatched'
  | 'en_route'
  | 'counter_accepted'
  | 'doctor_accepted'
  | 'closed';

export type EventSource = 'gemini_live' | 'gemini_extract' | 'manual' | 'system';

export type EventType =
  | 'case_created'
  | 'field_edit'
  | 'handoff_sent'
  | 'pre_alert'
  | 'hospital_routed'
  | 'counter_accepted'
  | 'doctor_notified'
  | 'doctor_accepted'
  | 'alert_ack'
  | 'photo_added'
  | 'signature_saved'
  | 'prep_updated'
  | 'bay_status'
  | 'protocol_shown'
  | 'question_set'
  | 'case_closed';

export interface Hospital {
  id: string;
  osm_id: string | null;
  name: string;
  lat: number;
  lng: number;
  specialties: string[];
  total_beds: number;
  free_bays: number;
  held_bays: number;
  busy_bays: number;
  updated_at: string;
  distanceKm?: number;
  etaMin?: number;
  delayMin?: number;
  routeSummary?: string;
  nextTurn?: string;
  phone?: string;
  address?: string;
  rating?: number;
  openNow?: boolean;
  isFastest?: boolean;
}

export interface EmergencyCase {
  id: string;
  case_code: string;
  status: CaseStatus;
  esi_level: number | null;
  caller_lat: number | null;
  caller_lng: number | null;
  crew_lat: number | null;
  crew_lng: number | null;
  selected_hospital_id: string | null;
  assigned_bay: string | null;
  active_protocol_id: string | null;
  active_protocol_step: number;
  next_question: string | null;
  next_question_options: string[];
  next_question_rationale: string | null;
  dispatcher_signature_svg: string | null;
  crew_signature_svg: string | null;
  created_at: string;
  updated_at: string;
}

export interface HandoverReport {
  case_id: string;
  age_sex: string;
  chief_symptom: string;
  mechanism_onset: string;
  breathing_consciousness: string;
  injuries: string;
  interventions: string;
  allergies: string;
  medications: string;
  mlc: string;
  destination: string;
  callback_contact: string;
  crew_notes: string;
  ai_updated_fields: string[];
  updated_by_role: string;
  updated_at: string;
}

export type HandoverEditableField =
  | 'age_sex'
  | 'chief_symptom'
  | 'mechanism_onset'
  | 'breathing_consciousness'
  | 'injuries'
  | 'interventions'
  | 'allergies'
  | 'medications'
  | 'mlc'
  | 'destination'
  | 'callback_contact'
  | 'crew_notes';

export interface TranscriptLine {
  id: string;
  case_id: string;
  speaker: 'caller' | 'dispatcher' | 'crew' | 'doctor' | 'staff' | 'ai_prompt';
  text: string;
  source: 'gemini_live' | 'voice_note' | 'manual';
  duration_sec: number | null;
  created_at: string;
}

export interface EventLog {
  id: string;
  case_id: string;
  actor_role: string;
  event_type: EventType;
  field_key: string | null;
  old_value: string | null;
  new_value: string | null;
  source: EventSource;
  created_at: string;
}

export interface PrepItem {
  id: string;
  case_id: string;
  label: string;
  done: boolean;
  updated_by_role: string;
  updated_at: string;
}

export interface DoctorAlert {
  id: string;
  case_id: string;
  target_specialty: string;
  message: string;
  status: 'active' | 'acknowledged' | 'accepted';
  created_at: string;
  acknowledged_at: string | null;
}

export interface CasePhoto {
  id: string;
  case_id: string;
  storage_path: string;
  public_url: string;
  uploaded_by_role: string;
  created_at: string;
}

export const STANDARD_PREP_LABELS = [
  'Oxygen & Suction',
  'Defibrillator (Pads Ready)',
  'Emergency Drugs Tray',
  'IV & Airway Cart',
  'Blood Pack (Type & Cross)',
] as const;

export const REPORT_FIELD_META: {
  key: HandoverEditableField;
  label: string;
  full?: boolean;
}[] = [
  { key: 'age_sex', label: 'Age & Sex' },
  { key: 'chief_symptom', label: 'Chief Symptom' },
  { key: 'mechanism_onset', label: 'Mechanism / Onset', full: true },
  { key: 'breathing_consciousness', label: 'Breathing & Consciousness', full: true },
  { key: 'injuries', label: 'Injuries / Body Area' },
  { key: 'interventions', label: 'Interventions Given' },
  { key: 'allergies', label: 'Allergies' },
  { key: 'medications', label: 'Medications' },
  { key: 'mlc', label: 'MLC Flag' },
  { key: 'destination', label: 'Destination / Bay' },
];
