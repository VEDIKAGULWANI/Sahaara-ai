import { RISK_LEVELS } from './riskEngine.js';

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const SYMPTOM_ENGLISH = {
  edema: 'swelling of feet',
  headache: 'severe headache',
  blurredVision: 'blurred vision',
  dizziness: 'dizziness',
  bleeding: 'vaginal bleeding',
  convulsions: 'convulsions',
  reducedFetalMovement: 'reduced fetal movement',
  leakingFluid: 'leaking fluid',
  severeAbdominalPain: 'severe abdominal pain',
  fever: 'fever',
  weakness: 'weakness',
  breathlessness: 'breathlessness',
};

const TIER_ROUTING = {
  [RISK_LEVELS.CRITICAL]: {
    badge: '🔴 CRITICAL RISK (EMERGENCY)',
    transport: '108 Ambulance',
    facility: 'FRU / District Hospital',
    facilityType: 'FRU',
    urgencyTimeline: 'Immediate (Call 108 now)',
    followUpDays: 15,
  },
  [RISK_LEVELS.HIGH]: {
    badge: '🟠 HIGH RISK',
    transport: 'ASHA accompaniment / family / 102 or 108 if worsening',
    facility: 'PHC / CHC',
    facilityType: 'PHC_CHC',
    urgencyTimeline: 'Today (same day referral)',
    followUpDays: 15,
  },
  [RISK_LEVELS.MODERATE]: {
    badge: '🟡 MODERATE RISK',
    transport: 'Routine / family transport',
    facility: 'PHC',
    facilityType: 'PHC',
    urgencyTimeline: 'Within 1 week (early ANC follow-up)',
    followUpDays: 15,
  },
  [RISK_LEVELS.LOW]: {
    badge: '🟢 LOW RISK (ROUTINE)',
    transport: 'Routine',
    facility: 'Sub-Centre / AWC / PHC',
    facilityType: 'SUB_CENTRE',
    urgencyTimeline: 'Routine ANC schedule',
    followUpDays: 30,
  },
};

export function formatShortDate(date) {
  const d = date instanceof Date ? date : new Date(date);
  const day = String(d.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${mon} ${year}`;
}

export function formatDateTime(date) {
  const d = date instanceof Date ? date : new Date(date);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${formatShortDate(d)}, ${hh}:${mm}`;
}

/**
 * Computes next ANC follow-up date per BRIEF §9:
 * CRITICAL / HIGH / MODERATE -> +15 days, LOW -> +30 days.
 */
export function computeFollowUpDate(level, baseDate = new Date()) {
  const days = level === RISK_LEVELS.LOW ? 30 : 15;
  const target = new Date(baseDate.getTime());
  target.setDate(target.getDate() + days);

  return {
    days,
    isoDate: target.toISOString().slice(0, 10),
    formatted: formatShortDate(target),
    words: {
      en: `${days} days later`,
      hi: `${days} दिन बाद`,
      hinglish: `${days} din baad`,
      mr: `${days} दिवसांनी`,
    },
  };
}

/**
 * Resolves facility routing, transport, and urgency timeline for a risk tier & flags.
 */
export function getReferralRouting(triageResult, options = {}) {
  const level = triageResult?.level || RISK_LEVELS.LOW;
  const base = TIER_ROUTING[level] || TIER_ROUTING[RISK_LEVELS.LOW];
  const flags = new Set(triageResult?.flags || []);
  const followUp = computeFollowUpDate(level, options.date || new Date());

  let specialNotes = [];
  if (flags.has('SEVERE_HYPERTENSION') || flags.has('IMPENDING_ECLAMPSIA')) {
    specialNotes.push('Urgent antihypertensive & magnesium sulphate readiness at FRU');
  }
  if (flags.has('VAGINAL_BLEEDING')) {
    specialNotes.push('Obstetric haemorrhage emergency — blood bank / CEmOC readiness');
  }
  if (flags.has('SEVERE_ANAEMIA')) {
    specialNotes.push('Evaluate at PHC/CHC today for parenteral iron / blood transfusion');
  }

  return {
    level,
    badge: base.badge,
    transport: base.transport,
    facility: base.facility,
    facilityType: base.facilityType,
    urgencyTimeline: base.urgencyTimeline,
    followUp,
    specialNotes,
  };
}

/**
 * Generates an ASHA action checklist tailored to the risk tier and clinical flags.
 */
export function getAshaActionChecklist(triageResult, visit = {}) {
  const level = triageResult?.level || RISK_LEVELS.LOW;
  const flags = new Set(triageResult?.flags || []);
  const checklist = [];

  if (level === RISK_LEVELS.CRITICAL) {
    checklist.push('Call 108 ambulance immediately and inform receiving FRU / District Hospital');
    checklist.push('Position mother on her left side; keep airway clear (nothing by mouth if convulsing)');
    if (flags.has('VAGINAL_BLEEDING')) {
      checklist.push('Do not perform vaginal examination; monitor pad soakage and pulse');
    }
    checklist.push('Accompany patient with MCP card and completed referral slip');
  } else if (level === RISK_LEVELS.HIGH) {
    checklist.push('Arrange same-day referral to PHC / CHC Medical Officer');
    checklist.push('Educate family on danger signs (bleeding, fits, severe headache/blurred vision -> call 108)');
    if (flags.has('SEVERE_ANAEMIA')) {
      checklist.push('Flag Hb < 7 g/dL for IV iron sucrose / blood transfusion assessment');
    }
    if (flags.has('GESTATIONAL_HYPERTENSION')) {
      checklist.push('Ensure repeat BP check and urine albumin testing at PHC today');
    }
    checklist.push('Send MCP card and schedule 15-day follow-up home visit');
  } else if (level === RISK_LEVELS.MODERATE) {
    checklist.push('Schedule PHC/ANM check-up within 1 week');
    if (flags.has('BORDERLINE_HYPERTENSION')) {
      checklist.push('Recheck blood pressure within 1 week and watch for swelling or headache');
    }
    if (flags.has('MODERATE_ANAEMIA')) {
      checklist.push('Counsel on therapeutic IFA dosing (2 tablets/day as per ANM), iron-rich diet, and vitamin C');
    }
    if (flags.has('FEVER')) {
      checklist.push('Coordinate with ANM for malaria/infection screening');
    }
    checklist.push('Follow up at home in 15 days');
  } else {
    checklist.push('Continue routine ANC schedule and daily IFA + calcium tablets');
    if (flags.has('MILD_ANAEMIA')) {
      checklist.push('Provide dietary counselling for mild anaemia (green leafy vegetables, jaggery, pulses, citrus)');
    }
    checklist.push('Reinforce birth preparedness and danger-sign awareness');
    checklist.push('Next routine home visit in 30 days');
  }

  if (visit.hemoglobin == null) {
    checklist.push('Record Hemoglobin at next ANM/VHND session (Hb not recorded today)');
  }

  return checklist;
}

/**
 * Generates bilingual plain-text referral slip suitable for copying or WhatsApp share (BRIEF §9).
 */
export function formatReferralSlip(triageResult, visit = {}, meta = {}) {
  const now = meta.date ? new Date(meta.date) : new Date();
  const routing = getReferralRouting(triageResult, { date: now });
  const checklist = getAshaActionChecklist(triageResult, visit);

  const patient = visit.patientName || 'Unknown';
  const month = visit.gestationMonth != null ? String(visit.gestationMonth) : 'not recorded';
  const bp =
    visit.systolicBP != null && visit.diastolicBP != null
      ? `${visit.systolicBP}/${visit.diastolicBP}`
      : 'not recorded';
  const hb = visit.hemoglobin != null ? `${visit.hemoglobin} g/dL` : 'not recorded';

  const negatedSet = new Set(visit.negated || []);
  const activeSymptoms = (visit.symptoms || []).filter((s) => !negatedSet.has(s));
  const symptomText =
    activeSymptoms.length > 0
      ? activeSymptoms.map((s) => SYMPTOM_ENGLISH[s] || s).join(', ')
      : 'none reported';

  const reasonsText = (triageResult?.reasons || []).join('; ');
  const ashaName = meta.ashaName || '______';
  const village = meta.village || '______';

  const lines = [
    `${routing.badge} — ANC Referral | Sahaara AI`,
    `Date: ${formatDateTime(now)}`,
    `Patient: ${patient} | Month: ${month}`,
    `BP: ${bp} | Hb: ${hb}`,
    `Symptoms: ${symptomText}`,
    `Reasons: ${reasonsText}`,
    `Facility: ${routing.facility} (${routing.urgencyTimeline})`,
    `Action: ${triageResult?.action || ''}`,
    `Follow-up: ${routing.followUp.formatted} (${routing.followUp.words.hinglish})`,
    `ASHA: ${ashaName}  Village: ${village}`,
  ];

  const text = lines.join('\n');

  return {
    text,
    whatsappUrl: getWhatsAppShareUrl(text),
    routing,
    checklist,
    followUp: routing.followUp,
  };
}

export function getWhatsAppShareUrl(slipText) {
  return `https://wa.me/?text=${encodeURIComponent(slipText || '')}`;
}

/**
 * Sorts saved visit log records by risk severity (CRITICAL first), then newest timestamp.
 */
export function sortVisitsByRisk(visits = []) {
  const rank = {
    CRITICAL: 3,
    EMERGENCY: 3,
    HIGH: 2,
    MODERATE: 1,
    LOW: 0,
    NORMAL: 0,
  };
  return [...visits].sort((a, b) => {
    const rDiff = (rank[b?.riskLevel] ?? 0) - (rank[a?.riskLevel] ?? 0);
    if (rDiff !== 0) return rDiff;
    return (b?.timestamp ?? 0) - (a?.timestamp ?? 0);
  });
}

export default {
  formatShortDate,
  formatDateTime,
  computeFollowUpDate,
  getReferralRouting,
  getAshaActionChecklist,
  formatReferralSlip,
  getWhatsAppShareUrl,
  sortVisitsByRisk,
};
