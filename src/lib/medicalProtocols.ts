export interface ProtocolStep {
  step: number;
  title: string;
  body: string;
  donts: string;
  image?: string;
  hasMetronome?: boolean;
}

export interface MedicalProtocol {
  id: string;
  title: string;
  body?: string;
  donts?: string;
  image?: string;
  steps?: ProtocolStep[];
}

export const CLINICAL_DISCLAIMER =
  'Decision support only (pending clinical review) — clinician confirmation required.';

export const MEDICAL_PROTOCOLS: MedicalProtocol[] = [
  {
    id: 'cpr',
    title: 'CPR — Adult Cardiac Arrest',
    steps: [
      {
        step: 1,
        title: 'Assess & Alert',
        body: 'Check responsiveness and breathing. Call 108/112 immediately and open airway.',
        donts: "Don't leave the person alone or delay calling emergency services.",
        image: '/first-aid/cpr-step-01-assess-alert.jpg',
      },
      {
        step: 2,
        title: 'Hand Position',
        body: 'Place heel of one hand on center of chest, interlock fingers, lock elbows at 90 degrees.',
        donts: "Don't press on the ribs or stomach.",
        image: '/first-aid/cpr-step-02-hand-placement.jpg',
      },
      {
        step: 3,
        title: 'Compress & Recoil',
        body: 'Push hard and fast 5–6 cm deep at 100–120 BPM. Allow full chest recoil.',
        donts: "Don't lean on the chest between compressions.",
        image: '/first-aid/cpr-step-03-chest-compressions.jpg',
        hasMetronome: true,
      },
      {
        step: 4,
        title: 'AED Defibrillation',
        body: 'Apply pads to upper right chest and lower left ribcage. Follow voice prompts.',
        donts: "Don't touch the patient while AED is analyzing or shocking.",
        image: '/first-aid/cpr-step-04-aed-defibrillation.jpg',
      },
    ],
  },
  {
    id: 'recovery',
    title: 'Unconscious but Breathing',
    body: 'Place in the recovery position: on their side, head tilted back, top leg bent to stop rolling. Watch breathing until help arrives.',
    donts: "Don't give food or drink.",
    image: '/first-aid/emergency-rescue-recovery-position.jpg',
  },
  {
    id: 'choking',
    title: 'Choking Relief (Heimlich)',
    body: 'Stand behind, place fist above navel, deliver quick inward and upward J-thrusts until airway clears.',
    donts: "Don't perform blind finger sweeps in the mouth.",
    image: '/first-aid/emergency-rescue-heimlich-choking.jpg',
  },
  {
    id: 'bleeding',
    title: 'Severe Bleeding (Tourniquet)',
    body: 'Apply firm direct pressure. If life-threatening limb bleed, apply windlass tourniquet 2–3 inches above wound and note time.',
    donts: "Don't loosen a locked tourniquet in transit.",
    image: '/first-aid/emergency-rescue-tourniquet-bleeding.jpg',
  },
  {
    id: 'burn',
    title: 'Burn',
    body: 'Cool with cool running water for at least 20 minutes. Remove jewellery before swelling starts. Cover loosely with clean cling film or cloth.',
    donts: "Don't apply ice, butter, toothpaste, or oil. Don't burst blisters.",
  },
  {
    id: 'seizure',
    title: 'Seizure',
    body: 'Time the seizure. Move hard objects away and cushion the head. Once it stops, place in recovery position.',
    donts: "Don't hold them down or restrain. Don't put anything in their mouth.",
  },
  {
    id: 'stroke',
    title: 'Suspected Stroke (FAST)',
    body: 'Use FAST: Face drooping, Arm weakness, Speech difficulty, Time to call. Note symptom onset time.',
    donts: "Don't give food, drink, or medicine.",
  },
  {
    id: 'chest_pain',
    title: 'Chest Pain',
    body: 'Keep person sitting and calm, loosen tight clothing, call emergency services. Start CPR if unresponsive.',
    donts: "Don't give aspirin or medicine unless dispatcher or doctor advises.",
  },
  {
    id: 'fracture',
    title: 'Fracture or Spine Injury',
    body: 'Support injured part where it lies. Keep person still. Apply splint only if safe.',
    donts: "Don't straighten a limb or move neck/back unless scene is dangerous.",
  },
  {
    id: 'snakebite',
    title: 'Snakebite',
    body: 'Keep person calm and still. Keep bitten limb at or slightly below heart level. Remove tight items. Get to hospital quickly.',
    donts: "Don't cut wound, suck venom, apply tourniquet, or use ice.",
  },
  {
    id: 'heatstroke',
    title: 'Heatstroke',
    body: 'Move person into shade. Cool with water and fanning. Call emergency services if confused or unresponsive.',
    donts: "Don't give iced drinks or alcohol.",
  },
  {
    id: 'drowning',
    title: 'Drowning',
    body: 'Get person out safely. Check breathing. If not breathing, start CPR with rescue breaths.',
    donts: "Don't do abdominal thrusts or try to drain water from lungs.",
  },
  {
    id: 'poisoning',
    title: 'Poisoning',
    body: 'Call national poison helpline or emergency services. Keep container or sample to show them.',
    donts: "Don't make person vomit unless poison helpline advises it.",
  },
];

export const PROTOCOL_IDS = MEDICAL_PROTOCOLS.map((p) => p.id);

export function buildClinicalSystemInstruction(role: string): string {
  const protocolSummary = MEDICAL_PROTOCOLS.map(
    (p) => `- ${p.id}: ${p.title}${p.steps ? ` (${p.steps.length} steps)` : ''}`,
  ).join('\n');

  return [
    `You are the embedded real-time clinical coordination engine inside GoldenHour AI (current role screen: ${role}).`,
    `CRITICAL UI RULE: There is NO chatbox. Never ask the user to look at a chat window. Operate directly on the live screen using function calls.`,
    `MEDICAL SAFETY & GROUNDING:`,
    `- All outputs are decision support only, never a confirmed medical diagnosis or prescription.`,
    `- Never invent patient data, vital signs, or drug dosages. Record only facts explicitly stated by the speaker.`,
    `- Follow the universal handover schema: age_sex, chief_symptom, mechanism_onset, breathing_consciousness, injuries, interventions, allergies, medications, mlc, destination, callback_contact, crew_notes.`,
    `- Use ESI 1–5 acuity framing when asked or clearly indicated (1=immediate life threat, 2=high risk, 3=urgent, 4=less urgent, 5=non-urgent).`,
    `- Keep spoken audio prompts calm, ultra-short (1–2 sentences max), imperative, and clear for high-stress 108/112 emergency calls.`,
    `WORKFLOW AUTOMATION:`,
    `1. Whenever new patient or incident facts are spoken, immediately call update_handover_fields with only the changed fields.`,
    `2. On Call Centre intake, always call set_next_question with the single highest-value next triage question and 2–3 short tap options (e.g., ["Yes", "No", "Unknown"]).`,
    `3. Whenever symptoms match a rescue protocol below, call show_first_aid_visual with the exact protocol_id and step (1–4 for cpr):`,
    protocolSummary,
    `4. When chief complaint + breathing/injuries indicate specialty care (e.g., STEMI/cath lab, Stroke/CT, Trauma), call suggest_hospital_routing.`,
    `5. If the user explicitly instructs to notify crew, send pre-alert, or page doctor, call send_handoff_alert.`,
  ].join('\n');
}

export const GEMINI_LIVE_TOOLS = [
  {
    type: 'function' as const,
    name: 'update_handover_fields',
    description:
      'Directly update one or more fields of the active handover report on screen. Every field change is persisted to Supabase and logged to the immutable event_logs audit trail.',
    parameters: {
      type: 'object',
      properties: {
        age_sex: { type: 'string', description: 'e.g. "58 · Male"' },
        chief_symptom: { type: 'string' },
        mechanism_onset: { type: 'string' },
        breathing_consciousness: { type: 'string' },
        injuries: { type: 'string' },
        interventions: { type: 'string' },
        allergies: { type: 'string' },
        medications: { type: 'string' },
        mlc: { type: 'string', description: '"Yes" or "No" or "Unknown"' },
        callback_contact: { type: 'string' },
        crew_notes: { type: 'string' },
        esi_level: { type: 'integer', description: 'Optional ESI acuity 1..5' },
      },
    },
  },
  {
    type: 'function' as const,
    name: 'set_next_question',
    description:
      'Auto-build and display the single most important next triage question with quick tap options on the Call Centre screen.',
    parameters: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        options: {
          type: 'array',
          items: { type: 'string' },
          description: '2 to 3 short tap choices',
        },
        rationale: { type: 'string', description: 'Short 1-line clinical rationale' },
      },
      required: ['question'],
    },
  },
  {
    type: 'function' as const,
    name: 'show_first_aid_visual',
    description:
      'Display the matching emergency rescue / first-aid visual protocol on screen.',
    parameters: {
      type: 'object',
      properties: {
        protocol_id: {
          type: 'string',
          enum: PROTOCOL_IDS,
        },
        step: { type: 'integer', description: '1-4 for cpr, 1 otherwise' },
      },
      required: ['protocol_id'],
    },
  },
  {
    type: 'function' as const,
    name: 'suggest_hospital_routing',
    description:
      'Recommend routing priority and specialty capability for nearest compatible hospitals.',
    parameters: {
      type: 'object',
      properties: {
        target_specialty: {
          type: 'string',
          description: 'e.g. Cardiac / Cath Lab, Trauma, Stroke / CT, Emergency',
        },
        reason: { type: 'string' },
      },
      required: ['target_specialty', 'reason'],
    },
  },
  {
    type: 'function' as const,
    name: 'send_handoff_alert',
    description:
      'Trigger a real handoff, pre-alert, or doctor alert in Supabase when instructed.',
    parameters: {
      type: 'object',
      properties: {
        target_role: {
          type: 'string',
          enum: ['crew', 'hospital-desk', 'doctor', 'staff'],
        },
        message: { type: 'string' },
      },
      required: ['target_role', 'message'],
    },
  },
];
