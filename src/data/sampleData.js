/**
 * Realistic rural Maharashtra ASHA morning queue records, initial visit log seed,
 * and one-tap demo voice transcripts across Hindi, Marathi, and Hinglish
 * covering LOW, MODERATE, HIGH, and CRITICAL risk tiers (BRIEF §3.3, §9, §17).
 */

import { computeFollowUpDate } from '../clinical/referral.js';

export const DEFAULT_ASHA_PROFILE = {
  ashaName: 'Sunanda Kulkarni',
  village: 'Wadgaon Sheri, Shirur Block (Pune)',
};

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function isoDateWithOffset(baseDate, offsetDays) {
  const d = new Date(baseDate.getTime() + offsetDays * MS_PER_DAY);
  return d.toISOString().slice(0, 10);
}

/**
 * 6 realistic rural Maharashtra ANC patients for the Morning Priority Queue (BRIEF §17).
 * Includes Sunita Devi (HIGH risk, 2 days overdue) for the NEXT_VISIT voice query demo.
 */
export function getSeededQueuePatients(baseDate = new Date()) {
  const patients = [
    {
      id: 'q-sunita-devi',
      patientName: 'Sunita Devi',
      village: 'Wadgaon',
      gestationMonth: 8,
      lastRiskLevel: 'HIGH',
      lastBP: '150/95',
      lastHb: 9.8,
      dueOffsetDays: -2,
      dueLabel: '2 days overdue',
      priorityNote: 'High BP on previous visit — check BP & danger signs today',
    },
    {
      id: 'q-archana-shinde',
      patientName: 'Archana Shinde',
      village: 'Ranjangaon',
      gestationMonth: 9,
      lastRiskLevel: 'CRITICAL',
      lastBP: '162/106',
      lastHb: 8.6,
      dueOffsetDays: -1,
      dueLabel: '1 day overdue',
      priorityNote: 'Previous severe BP — confirm hospital follow-up & 108 readiness',
    },
    {
      id: 'q-savita-more',
      patientName: 'Savita More',
      village: 'Koregaon Bhima',
      gestationMonth: 7,
      lastRiskLevel: 'HIGH',
      lastBP: '124/82',
      lastHb: 6.7,
      dueOffsetDays: 0,
      dueLabel: 'Due today',
      priorityNote: 'Severe anaemia (Hb 6.7) — PHC iron sucrose follow-up',
    },
    {
      id: 'q-priyanka-gaikwad',
      patientName: 'Priyanka Gaikwad',
      village: 'Shikrapur',
      gestationMonth: 6,
      lastRiskLevel: 'MODERATE',
      lastBP: '134/86',
      lastHb: 9.1,
      dueOffsetDays: 0,
      dueLabel: 'Due today',
      priorityNote: 'Borderline BP & moderate anaemia — recheck within 1 week',
    },
    {
      id: 'q-manisha-kale',
      patientName: 'Manisha Kale',
      village: 'Pabal',
      gestationMonth: 5,
      lastRiskLevel: 'MODERATE',
      lastBP: '118/76',
      lastHb: 8.8,
      dueOffsetDays: 3,
      dueLabel: 'Due in 3 days',
      priorityNote: 'IFA counselling & haemoglobin recheck',
    },
    {
      id: 'q-rohini-jadhav',
      patientName: 'Rohini Jadhav',
      village: 'Nighoj',
      gestationMonth: 4,
      lastRiskLevel: 'LOW',
      lastBP: '112/72',
      lastHb: 11.4,
      dueOffsetDays: 12,
      dueLabel: 'Due in 12 days',
      priorityNote: 'Routine ANC visit & TT/IFA adherence check',
    },
  ];

  return patients.map((p) => ({
    ...p,
    nextFollowUpDate: isoDateWithOffset(baseDate, p.dueOffsetDays),
  }));
}

export const MORNING_QUEUE_PATIENTS = getSeededQueuePatients();

const QUEUE_RISK_RANK = {
  CRITICAL: 3,
  EMERGENCY: 3,
  HIGH: 2,
  MODERATE: 1,
  LOW: 0,
  NORMAL: 0,
};

/**
 * Sorts morning queue patients per BRIEF §17:
 * CRITICAL/HIGH first -> overdue follow-ups (most overdue first) -> due today -> routine.
 */
export function sortQueuePatients(patients = []) {
  return [...patients].sort((a, b) => {
    const aUrgent = (QUEUE_RISK_RANK[a.lastRiskLevel] ?? 0) >= 2 ? 1 : 0;
    const bUrgent = (QUEUE_RISK_RANK[b.lastRiskLevel] ?? 0) >= 2 ? 1 : 0;
    if (bUrgent !== aUrgent) return bUrgent - aUrgent;

    const rDiff =
      (QUEUE_RISK_RANK[b.lastRiskLevel] ?? 0) -
      (QUEUE_RISK_RANK[a.lastRiskLevel] ?? 0);
    if (rDiff !== 0) return rDiff;

    const aOffset = a.dueOffsetDays ?? 999;
    const bOffset = b.dueOffsetDays ?? 999;
    return aOffset - bOffset;
  });
}

/**
 * Builds the combined Morning Priority Queue from seeded patients and saved visits.
 */
export function buildMorningQueue(savedVisits = [], baseDate = new Date()) {
  const byName = new Map();
  for (const p of getSeededQueuePatients(baseDate)) {
    byName.set(p.patientName.toLowerCase(), p);
  }

  for (const v of savedVisits) {
    if (!v?.patientName) continue;
    const key = v.patientName.trim().toLowerCase();
    const followUpDays = v.followUpDays ?? (v.riskLevel === 'LOW' ? 30 : 15);
    byName.set(key, {
      id: v.id || `q-${key.replace(/\s+/g, '-')}`,
      patientName: v.patientName,
      village: v.village || 'Wadgaon',
      gestationMonth: v.gestationMonth ?? null,
      lastRiskLevel: v.riskLevel || 'LOW',
      lastBP:
        v.systolicBP != null && v.diastolicBP != null
          ? `${v.systolicBP}/${v.diastolicBP}`
          : '—',
      lastHb: v.hemoglobin ?? null,
      dueOffsetDays: followUpDays,
      dueLabel: `Due in ${followUpDays} days`,
      nextFollowUpDate:
        v.nextFollowUpDate || isoDateWithOffset(baseDate, followUpDays),
      priorityNote: v.action || 'Follow up per ANC schedule',
      fromVisitLog: true,
    });
  }

  return sortQueuePatients([...byName.values()]);
}

/**
 * 2 initial seed records for Today's Visit Log (localStorage key `sahara.visits.v1`, BRIEF §9).
 */
export function getSeedVisits(baseDate = new Date()) {
  const nowMs = baseDate.getTime();
  const highFollowUp = computeFollowUpDate('HIGH', baseDate);
  const lowFollowUp = computeFollowUpDate('LOW', baseDate);

  return [
    {
      id: 'seed-visit-1',
      timestamp: nowMs - 90 * 60 * 1000,
      patientName: 'Suman Thorat',
      village: 'Wadgaon',
      gestationMonth: 8,
      gestationWeeks: 32,
      systolicBP: 148,
      diastolicBP: 94,
      hemoglobin: 9.4,
      symptoms: ['edema', 'headache'],
      negated: ['bleeding'],
      riskLevel: 'HIGH',
      briefLevel: 'HIGH',
      reasons: [
        'High BP: 148/94 (>= 140/90) — possible pre-eclampsia / gestational hypertension',
        'Edema with headache (possible pre-eclampsia / gestational hypertension)',
      ],
      action: 'Refer to PHC / CHC today. Danger signs -> call 108.',
      facility: 'PHC / CHC (today)',
      followUpDays: highFollowUp.days,
      nextFollowUpDate: highFollowUp.isoDate,
      followUpFormatted: highFollowUp.formatted,
      editedByAsha: false,
      editedFields: [],
      mode: 'quick',
      lang: 'mr',
    },
    {
      id: 'seed-visit-2',
      timestamp: nowMs - 45 * 60 * 1000,
      patientName: 'Vaishali Patil',
      village: 'Shikrapur',
      gestationMonth: 5,
      gestationWeeks: 20,
      systolicBP: 114,
      diastolicBP: 74,
      hemoglobin: 11.2,
      symptoms: [],
      negated: ['edema', 'bleeding'],
      riskLevel: 'LOW',
      briefLevel: 'NORMAL',
      reasons: ['All recorded vitals within normal range; no danger signs'],
      action:
        'Continue routine ANC schedule, daily IFA/calcium supplementation, and birth preparedness.',
      facility: 'Sub-Centre / AWC (routine ANC)',
      followUpDays: lowFollowUp.days,
      nextFollowUpDate: lowFollowUp.isoDate,
      followUpFormatted: lowFollowUp.formatted,
      editedByAsha: false,
      editedFields: [],
      mode: 'conversation',
      lang: 'hi',
    },
  ];
}

export const SEED_VISITS = getSeedVisits();

/**
 * 5 one-tap demo voice samples for mic-free testing (BRIEF §3.3 & §16).
 * Each segment streams through the exact same pipeline as live STT (~400 ms gap).
 */
export const VOICE_SAMPLES = [
  {
    id: 'normal-hindi',
    title: '1. Normal ANC (Hindi)',
    subtitle: 'Low Risk · Routine 30-day follow-up',
    lang: 'hi',
    expectedRisk: 'LOW',
    segments: [
      { text: 'रेखा जाधव छठा महीना', confidence: 0.94 },
      { text: 'बीपी ११२ बाय ७४ है', confidence: 0.92 },
      { text: 'हीमोग्लोबिन ग्यारह पॉइंट चार ग्राम', confidence: 0.91 },
      { text: 'क्या पैरों में सूजन या चक्कर हैं?', confidence: 0.9 },
      { text: 'नहीं दीदी', confidence: 0.95 },
      { text: 'खून तो नहीं आ रहा?', confidence: 0.93 },
      { text: 'नहीं', confidence: 0.96 },
    ],
  },
  {
    id: 'preeclampsia-hindi',
    title: '2. High-Risk Pre-eclampsia (Hindi)',
    subtitle: 'High Risk + Low-confidence BP (0.6) confirm check',
    lang: 'hi',
    expectedRisk: 'HIGH',
    segments: [
      { text: 'सुनीता पाटिल आठवां महीना', confidence: 0.93 },
      { text: 'बीपी १५० बाय ९५ है', confidence: 0.6 },
      { text: 'चक्कर आ रहे हैं क्या?', confidence: 0.91 },
      { text: 'हाँ दीदी, पैरों में सूजन भी है', confidence: 0.89 },
      { text: 'खून तो नहीं आ रहा?', confidence: 0.92 },
      { text: 'नहीं', confidence: 0.95 },
    ],
    lowConfidenceConfirmSample: {
      accept: 'हाँ सही है',
      correct: 'नहीं, बीपी 150 बाय 95 है',
    },
  },
  {
    id: 'missing-bp-hindi',
    title: '3. Incomplete — Missing BP (Hindi)',
    subtitle: 'Moderate Risk · Multi-turn re-ask demo',
    lang: 'hi',
    expectedRisk: 'MODERATE',
    segments: [
      { text: 'कविता पवार सातवां महीना', confidence: 0.92 },
      { text: 'हीमोग्लोबिन नौ पॉइंट दो ग्राम', confidence: 0.9 },
      { text: 'बहुत कमजोरी लग रही है', confidence: 0.88 },
    ],
    followUpSegments: [{ text: 'बीपी 134 बाय 86 है', confidence: 0.94 }],
  },
  {
    id: 'anaemia-marathi',
    title: '4. Marathi Visit with Anaemia',
    subtitle: 'High Risk · Marathi Q&A (हो / नाही)',
    lang: 'mr',
    expectedRisk: 'HIGH',
    segments: [
      { text: 'मनीषा भोसले सातवा महिना', confidence: 0.92 },
      { text: 'बीपी १२२ बाय ७८ आहे', confidence: 0.91 },
      { text: 'हिमोग्लोबिन साडे सहा ग्रॅम आहे', confidence: 0.89 },
      { text: 'दम लागतो का?', confidence: 0.9 },
      { text: 'हो ताई, खूप अशक्तपणा पण आहे', confidence: 0.88 },
      { text: 'अंगावरून रक्त जात आहे का?', confidence: 0.92 },
      { text: 'नाही ताई', confidence: 0.95 },
    ],
  },
  {
    id: 'emergency-hinglish',
    title: '5. Emergency — Bleeding (Hinglish)',
    subtitle: 'Critical Risk · Call 108 immediately',
    lang: 'hi',
    expectedRisk: 'CRITICAL',
    segments: [
      { text: 'Meena Pawar nauva mahina', confidence: 0.91 },
      { text: 'BP 164 by 112 hai', confidence: 0.9 },
      { text: 'Khoon aa raha hai aur tez sir dard bhi hai', confidence: 0.89 },
    ],
  },
];

export const QUEUE_QUERY_SAMPLES = [
  {
    id: 'queue-query-hi',
    lang: 'hi',
    label: 'Aaj kiske ghar pehle jaana hai?',
    text: 'आज किसके घर पहले जाना है?',
  },
  {
    id: 'queue-query-mr',
    lang: 'mr',
    label: 'आज पहिले कोणाकडे जायचं?',
    text: 'आज पहिले कोणाकडे जायचं?',
  },
];

export default {
  DEFAULT_ASHA_PROFILE,
  MORNING_QUEUE_PATIENTS,
  SEED_VISITS,
  VOICE_SAMPLES,
  QUEUE_QUERY_SAMPLES,
  getSeededQueuePatients,
  getSeedVisits,
  sortQueuePatients,
  buildMorningQueue,
};
