-- GoldenHour AI — Real-Time Emergency Coordination Schema
-- Zero mock patients: all cases, transcripts, event logs, photos, and alerts are live.

-- Updated-at trigger helper (SECURITY INVOKER + fixed search_path)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Append-only guard for immutable audit logs
CREATE OR REPLACE FUNCTION public.prevent_event_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'event_logs is append-only and cannot be updated or deleted';
END;
$$;

-- 1. Hospitals (populated live from Overpass API around real GPS or operator input)
CREATE TABLE IF NOT EXISTS public.hospitals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  osm_id text UNIQUE,
  name text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  specialties text[] NOT NULL DEFAULT ARRAY['Emergency'],
  total_beds integer NOT NULL DEFAULT 0 CHECK (total_beds >= 0),
  free_bays integer NOT NULL DEFAULT 0 CHECK (free_bays >= 0),
  held_bays integer NOT NULL DEFAULT 0 CHECK (held_bays >= 0),
  busy_bays integer NOT NULL DEFAULT 0 CHECK (busy_bays >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Cases (created live by Call Centre — never seeded with fake patients)
CREATE TABLE IF NOT EXISTS public.cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'intake'
    CHECK (status IN ('intake', 'dispatched', 'en_route', 'counter_accepted', 'doctor_accepted', 'closed')),
  esi_level integer CHECK (esi_level BETWEEN 1 AND 5),
  caller_lat double precision,
  caller_lng double precision,
  crew_lat double precision,
  crew_lng double precision,
  selected_hospital_id uuid REFERENCES public.hospitals(id) ON DELETE SET NULL,
  assigned_bay text,
  active_protocol_id text,
  active_protocol_step integer NOT NULL DEFAULT 1,
  next_question text,
  next_question_options text[] NOT NULL DEFAULT ARRAY[]::text[],
  next_question_rationale text,
  dispatcher_signature_svg text,
  crew_signature_svg text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Universal Handover Reports (no live medical-device vitals)
CREATE TABLE IF NOT EXISTS public.handover_reports (
  case_id uuid PRIMARY KEY REFERENCES public.cases(id) ON DELETE CASCADE,
  age_sex text NOT NULL DEFAULT '',
  chief_symptom text NOT NULL DEFAULT '',
  mechanism_onset text NOT NULL DEFAULT '',
  breathing_consciousness text NOT NULL DEFAULT '',
  injuries text NOT NULL DEFAULT '',
  interventions text NOT NULL DEFAULT '',
  allergies text NOT NULL DEFAULT '',
  medications text NOT NULL DEFAULT '',
  mlc text NOT NULL DEFAULT '',
  destination text NOT NULL DEFAULT '',
  callback_contact text NOT NULL DEFAULT '',
  crew_notes text NOT NULL DEFAULT '',
  ai_updated_fields text[] NOT NULL DEFAULT ARRAY[]::text[],
  updated_by_role text NOT NULL DEFAULT 'call-centre',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Voice & STT Transcripts (every utterance travels with the case)
CREATE TABLE IF NOT EXISTS public.transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  speaker text NOT NULL CHECK (speaker IN ('caller', 'dispatcher', 'crew', 'doctor', 'staff', 'ai_prompt')),
  text text NOT NULL,
  source text NOT NULL CHECK (source IN ('gemini_live', 'voice_note', 'manual')),
  duration_sec integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Immutable Event Logs (append-only audit trail for every edit & action)
CREATE TABLE IF NOT EXISTS public.event_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  actor_role text NOT NULL,
  event_type text NOT NULL CHECK (
    event_type IN (
      'case_created', 'field_edit', 'handoff_sent', 'pre_alert',
      'hospital_routed', 'counter_accepted', 'doctor_notified',
      'doctor_accepted', 'alert_ack', 'photo_added', 'signature_saved',
      'prep_updated', 'bay_status', 'protocol_shown', 'question_set',
      'case_closed'
    )
  ),
  field_key text,
  old_value text,
  new_value text,
  source text NOT NULL CHECK (source IN ('gemini_live', 'gemini_extract', 'manual', 'system')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. ED Bay Preparation Checklist Items (initialized on hospital dispatch)
CREATE TABLE IF NOT EXISTS public.prep_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  label text NOT NULL,
  done boolean NOT NULL DEFAULT false,
  updated_by_role text NOT NULL DEFAULT 'system',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Doctor Triage Alerts
CREATE TABLE IF NOT EXISTS public.doctor_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  target_specialty text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'acknowledged', 'accepted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  acknowledged_at timestamptz
);

-- 8. Crew Scene / Injury Photos (stored in Supabase Storage bucket scene-photos)
CREATE TABLE IF NOT EXISTS public.case_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  public_url text NOT NULL,
  uploaded_by_role text NOT NULL DEFAULT 'crew',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for FK lookups and live feeds
CREATE INDEX IF NOT EXISTS idx_cases_status_created ON public.cases (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cases_hospital ON public.cases (selected_hospital_id);
CREATE INDEX IF NOT EXISTS idx_transcripts_case_created ON public.transcripts (case_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_event_logs_case_created ON public.event_logs (case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_prep_items_case ON public.prep_items (case_id);
CREATE INDEX IF NOT EXISTS idx_doctor_alerts_case_status ON public.doctor_alerts (case_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_case_photos_case ON public.case_photos (case_id, created_at DESC);

-- Triggers
DROP TRIGGER IF EXISTS trg_hospitals_updated_at ON public.hospitals;
CREATE TRIGGER trg_hospitals_updated_at BEFORE UPDATE ON public.hospitals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_cases_updated_at ON public.cases;
CREATE TRIGGER trg_cases_updated_at BEFORE UPDATE ON public.cases
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_handover_reports_updated_at ON public.handover_reports;
CREATE TRIGGER trg_handover_reports_updated_at BEFORE UPDATE ON public.handover_reports
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_prep_items_updated_at ON public.prep_items;
CREATE TRIGGER trg_prep_items_updated_at BEFORE UPDATE ON public.prep_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_event_logs_immutable_upd ON public.event_logs;
CREATE TRIGGER trg_event_logs_immutable_upd BEFORE UPDATE ON public.event_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_event_log_mutation();

DROP TRIGGER IF EXISTS trg_event_logs_immutable_del ON public.event_logs;
CREATE TRIGGER trg_event_logs_immutable_del BEFORE DELETE ON public.event_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_event_log_mutation();

-- Explicit grants for Data API
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.hospitals, public.cases, public.handover_reports, public.transcripts, public.prep_items, public.doctor_alerts, public.case_photos TO anon, authenticated;
GRANT SELECT, INSERT ON public.event_logs TO anon, authenticated;

-- Enable RLS on all exposed tables
ALTER TABLE public.hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcripts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prep_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.case_photos ENABLE ROW LEVEL SECURITY;

-- Hackathon demo RLS policies (explicitly TO anon, authenticated; no deprecated auth.role())
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hospitals', 'cases', 'handover_reports', 'transcripts', 'prep_items', 'doctor_alerts', 'case_photos']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "demo_select_%s" ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "demo_insert_%s" ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "demo_update_%s" ON public.%I', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "demo_delete_%s" ON public.%I', t, t);

    EXECUTE format('CREATE POLICY "demo_select_%s" ON public.%I FOR SELECT TO anon, authenticated USING (true)', t, t);
    EXECUTE format('CREATE POLICY "demo_insert_%s" ON public.%I FOR INSERT TO anon, authenticated WITH CHECK (true)', t, t);
    EXECUTE format('CREATE POLICY "demo_update_%s" ON public.%I FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true)', t, t);
    EXECUTE format('CREATE POLICY "demo_delete_%s" ON public.%I FOR DELETE TO anon, authenticated USING (true)', t, t);
  END LOOP;
END $$;

-- Strictly append-only policies for event_logs
DROP POLICY IF EXISTS "demo_select_event_logs" ON public.event_logs;
DROP POLICY IF EXISTS "demo_insert_event_logs" ON public.event_logs;
CREATE POLICY "demo_select_event_logs" ON public.event_logs FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "demo_insert_event_logs" ON public.event_logs FOR INSERT TO anon, authenticated WITH CHECK (true);

-- Storage bucket for crew scene photos
INSERT INTO storage.buckets (id, name, public)
VALUES ('scene-photos', 'scene-photos', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "demo_scene_photos_select" ON storage.objects;
DROP POLICY IF EXISTS "demo_scene_photos_insert" ON storage.objects;
DROP POLICY IF EXISTS "demo_scene_photos_update" ON storage.objects;
CREATE POLICY "demo_scene_photos_select" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'scene-photos');
CREATE POLICY "demo_scene_photos_insert" ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'scene-photos');
CREATE POLICY "demo_scene_photos_update" ON storage.objects FOR UPDATE TO anon, authenticated USING (bucket_id = 'scene-photos') WITH CHECK (bucket_id = 'scene-photos');

-- Realtime publication for live cross-stakeholder sync
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hospitals', 'cases', 'handover_reports', 'transcripts', 'event_logs', 'prep_items', 'doctor_alerts', 'case_photos']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
