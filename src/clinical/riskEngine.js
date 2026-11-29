import { buildRiskTtsScript } from './scripts.js';

/**
 * Clinical decision-support thresholds based on:
 * - MoHFW / NHM Antenatal Care (ANC) Guidelines
 * - Pradhan Mantri Surakshit Matritva Abhiyan (PMSMA) High-Risk Pregnancy Criteria
 */
export const CLINICAL_THRESHOLDS = {
  bp: {
    severeSystolic: 160,
    severeDiastolic: 110,
    highSystolic: 140,
    highDiastolic: 90,
    moderateSystolicMin: 130,
    moderateSystolicMax: 139,
    moderateDiastolicMin: 85,
    moderateDiastolicMax: 89,
  },
  hemoglobin: {
    severeBelow: 7.0,
    moderateMin: 7.0,
    moderateMax: 9.9,
    mildMin: 10.0,
    mildMax: 10.9,
  },
  gestation: {
    chronicHypertensionCutoffMonth: 5, // <= 20 weeks
    termMonth: 9,
  },
};

export const RISK_LEVELS = {
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MODERATE: 'MODERATE',
  LOW: 'LOW',
};

const LEVEL_RANK = {
  LOW: 0,
  MODERATE: 1,
  HIGH: 2,
  CRITICAL: 3,
};

const BRIEF_LEVEL_MAP = {
  CRITICAL: 'EMERGENCY',
  HIGH: 'HIGH',
  MODERATE: 'MODERATE',
  LOW: 'NORMAL',
};

const URGENCY_MAP = {
  CRITICAL: 'IMMEDIATE',
  HIGH: 'SAME_DAY',
  MODERATE: 'WITHIN_1_WEEK',
  LOW: 'ROUTINE',
};

const FACILITY_MAP = {
  CRITICAL: '108 Ambulance -> FRU / District Hospital',
  HIGH: 'PHC / CHC (today)',
  MODERATE: 'PHC (within 1 week)',
  LOW: 'Sub-Centre / AWC (routine ANC)',
};

const ACTION_MAP = {
  CRITICAL: 'Call 108 immediately and refer to FRU / District Hospital.',
  HIGH: 'Refer to PHC / CHC today. Danger signs -> call 108.',
  MODERATE: 'Schedule early ANC visit / PHC review within 1 week; counsel on IFA and diet.',
  LOW: 'Continue routine ANC schedule, daily IFA/calcium supplementation, and birth preparedness.',
};

export const CLINICAL_DISCLAIMER =
  'Decision support based on standard ANC danger signs. Not a diagnosis. Follow ANM / MO advice.';

/**
 * Deterministic NHM/PMSMA-grounded antenatal risk stratification engine.
 * Highest tier wins; every triggered rule, flag, and reason is returned for explainability.
 *
 * @param {object} visit
 * @param {{ lang?: 'hi' | 'mr' }} [options]
 */
export function triage(visit = {}, options = {}) {
  const lang = options.lang === 'mr' ? 'mr' : 'hi';
  const matchedRules = [];
  const flags = [];
  const reasons = [];

  let highestLevel = RISK_LEVELS.LOW;
  const elevate = (candidate) => {
    if (LEVEL_RANK[candidate] > LEVEL_RANK[highestLevel]) {
      highestLevel = candidate;
    }
  };

  const sys =
    visit.systolicBP != null && Number.isFinite(Number(visit.systolicBP))
      ? Number(visit.systolicBP)
      : null;
  const dia =
    visit.diastolicBP != null && Number.isFinite(Number(visit.diastolicBP))
      ? Number(visit.diastolicBP)
      : null;
  const hb =
    visit.hemoglobin != null && Number.isFinite(Number(visit.hemoglobin))
      ? Number(visit.hemoglobin)
      : null;
  const month =
    visit.gestationMonth != null && Number.isFinite(Number(visit.gestationMonth))
      ? Number(visit.gestationMonth)
      : null;

  const negatedSet = new Set(visit.negated || []);
  const activeSymptoms = new Set(
    (visit.symptoms || []).filter((s) => !negatedSet.has(s))
  );

  // 1. Blood pressure evaluation (systolic OR diastolic, whichever is worse)
  const hasBP = sys !== null && dia !== null;
  const isChronicWindow =
    month !== null && month <= CLINICAL_THRESHOLDS.gestation.chronicHypertensionCutoffMonth;
  const bpContextFlag = isChronicWindow
    ? 'POSSIBLE_CHRONIC_HYPERTENSION'
    : 'POSSIBLE_PRE_ECLAMPSIA';
  const bpContextLabel = isChronicWindow
    ? 'possible chronic hypertension'
    : 'possible pre-eclampsia / gestational hypertension';

  const hasSevereNeuroOrEpigastric =
    activeSymptoms.has('headache') ||
    activeSymptoms.has('blurredVision') ||
    activeSymptoms.has('severeAbdominalPain');

  if (
    hasBP &&
    (sys >= CLINICAL_THRESHOLDS.bp.severeSystolic ||
      dia >= CLINICAL_THRESHOLDS.bp.severeDiastolic)
  ) {
    elevate(RISK_LEVELS.CRITICAL);
    matchedRules.push('BP_SEVERE');
    flags.push('SEVERE_HYPERTENSION', bpContextFlag);
    reasons.push(
      `Severe hypertension: BP ${sys}/${dia} (>= 160/110) — ${bpContextLabel}`
    );
  } else if (
    hasBP &&
    (sys >= CLINICAL_THRESHOLDS.bp.highSystolic ||
      dia >= CLINICAL_THRESHOLDS.bp.highDiastolic)
  ) {
    if (hasSevereNeuroOrEpigastric) {
      elevate(RISK_LEVELS.CRITICAL);
      matchedRules.push('BP_HIGH_WITH_DANGER_SIGNS');
      flags.push('GESTATIONAL_HYPERTENSION', 'IMPENDING_ECLAMPSIA', bpContextFlag);
      reasons.push(
        `BP ${sys}/${dia} (>= 140/90) with headache/blurred vision/severe abdominal pain — ${bpContextLabel}`
      );
    } else {
      elevate(RISK_LEVELS.HIGH);
      matchedRules.push('BP_HIGH');
      flags.push('GESTATIONAL_HYPERTENSION', bpContextFlag);
      reasons.push(`High BP: ${sys}/${dia} (>= 140/90) — ${bpContextLabel}`);
    }
  } else if (
    hasBP &&
    ((sys >= CLINICAL_THRESHOLDS.bp.moderateSystolicMin &&
      sys <= CLINICAL_THRESHOLDS.bp.moderateSystolicMax) ||
      (dia >= CLINICAL_THRESHOLDS.bp.moderateDiastolicMin &&
        dia <= CLINICAL_THRESHOLDS.bp.moderateDiastolicMax))
  ) {
    elevate(RISK_LEVELS.MODERATE);
    matchedRules.push('BP_BORDERLINE');
    flags.push('BORDERLINE_HYPERTENSION');
    reasons.push(`Borderline BP: ${sys}/${dia} (130-139 / 85-89) — recheck in 1 week`);
  }

  // 2. Hemoglobin evaluation
  if (hb !== null) {
    if (hb < CLINICAL_THRESHOLDS.hemoglobin.severeBelow) {
      elevate(RISK_LEVELS.HIGH);
      matchedRules.push('HB_SEVERE');
      flags.push('SEVERE_ANAEMIA');
      reasons.push(`Severe anaemia: Hb ${hb} g/dL (< 7.0)`);
    } else if (
      hb >= CLINICAL_THRESHOLDS.hemoglobin.moderateMin &&
      hb <= CLINICAL_THRESHOLDS.hemoglobin.moderateMax
    ) {
      elevate(RISK_LEVELS.MODERATE);
      matchedRules.push('HB_MODERATE');
      flags.push('MODERATE_ANAEMIA');
      reasons.push(`Moderate anaemia: Hb ${hb} g/dL (7.0-9.9)`);
    } else if (
      hb >= CLINICAL_THRESHOLDS.hemoglobin.mildMin &&
      hb <= CLINICAL_THRESHOLDS.hemoglobin.mildMax
    ) {
      // Stays LOW (NORMAL) with mild anaemia counselling note per BRIEF §8
      matchedRules.push('HB_MILD');
      flags.push('MILD_ANAEMIA');
      reasons.push(`Mild anaemia: Hb ${hb} g/dL (10.0-10.9) — IFA & dietary counselling`);
    }
  }

  // 3. Obstetric danger signs & symptoms
  if (activeSymptoms.has('bleeding')) {
    elevate(RISK_LEVELS.CRITICAL);
    matchedRules.push('VAGINAL_BLEEDING');
    flags.push('VAGINAL_BLEEDING');
    reasons.push('Vaginal bleeding during pregnancy');
  }

  if (activeSymptoms.has('convulsions')) {
    elevate(RISK_LEVELS.CRITICAL);
    matchedRules.push('CONVULSIONS');
    flags.push('CONVULSIONS');
    reasons.push('Convulsions / fits');
  }

  if (activeSymptoms.has('leakingFluid')) {
    if (month === null || month < CLINICAL_THRESHOLDS.gestation.termMonth) {
      elevate(RISK_LEVELS.CRITICAL);
      matchedRules.push('LEAKING_FLUID_PRETERM');
      flags.push('PRETERM_PROM');
      reasons.push(
        month !== null
          ? `Leaking fluid before month 9 (month ${month})`
          : 'Leaking fluid (possible preterm rupture of membranes)'
      );
    } else {
      elevate(RISK_LEVELS.HIGH);
      matchedRules.push('LEAKING_FLUID_TERM');
      flags.push('TERM_PROM');
      reasons.push('Leaking fluid at term (month 9) — evaluate at PHC/CHC today');
    }
  }

  const hasNeuroWithEdema =
    activeSymptoms.has('edema') &&
    (activeSymptoms.has('headache') ||
      activeSymptoms.has('dizziness') ||
      activeSymptoms.has('blurredVision'));

  if (hasNeuroWithEdema) {
    elevate(RISK_LEVELS.HIGH);
    matchedRules.push('EDEMA_WITH_NEURO_SYMPTOMS');
    flags.push('PRE_ECLAMPSIA_SYMPTOM_CLUSTER');
    reasons.push(
      `Edema with ${
        ['headache', 'dizziness', 'blurredVision']
          .filter((s) => activeSymptoms.has(s))
          .join(' / ')
      } (${bpContextLabel})`
    );
  }

  if (activeSymptoms.has('blurredVision') && activeSymptoms.has('headache')) {
    if (LEVEL_RANK[highestLevel] < LEVEL_RANK.HIGH) {
      elevate(RISK_LEVELS.HIGH);
    }
    matchedRules.push('BLURRED_VISION_WITH_HEADACHE');
    flags.push('BLURRED_VISION_HEADACHE');
    reasons.push('Blurred vision with severe headache');
  } else if (activeSymptoms.has('blurredVision') && !hasNeuroWithEdema) {
    elevate(RISK_LEVELS.HIGH);
    matchedRules.push('BLURRED_VISION');
    flags.push('BLURRED_VISION');
    reasons.push('Blurred vision');
  }

  if (activeSymptoms.has('reducedFetalMovement')) {
    elevate(RISK_LEVELS.HIGH);
    matchedRules.push('REDUCED_FETAL_MOVEMENT');
    flags.push('REDUCED_FETAL_MOVEMENT');
    reasons.push('Reduced fetal movement');
  }

  if (activeSymptoms.has('breathlessness')) {
    elevate(RISK_LEVELS.HIGH);
    matchedRules.push('BREATHLESSNESS');
    flags.push('BREATHLESSNESS');
    reasons.push('Breathlessness / difficulty breathing');
  }

  if (activeSymptoms.has('severeAbdominalPain')) {
    if (LEVEL_RANK[highestLevel] < LEVEL_RANK.HIGH) {
      elevate(RISK_LEVELS.HIGH);
    }
    matchedRules.push('SEVERE_ABDOMINAL_PAIN');
    flags.push('SEVERE_ABDOMINAL_PAIN');
    reasons.push('Severe abdominal pain');
  }

  if (activeSymptoms.has('fever')) {
    elevate(RISK_LEVELS.MODERATE);
    matchedRules.push('FEVER');
    flags.push('FEVER');
    reasons.push('Fever during pregnancy');
  }

  if (activeSymptoms.has('weakness')) {
    elevate(RISK_LEVELS.MODERATE);
    matchedRules.push('WEAKNESS');
    flags.push('WEAKNESS');
    reasons.push('Marked weakness / fatigue');
  }

  if (activeSymptoms.has('edema') && !hasNeuroWithEdema) {
    elevate(RISK_LEVELS.MODERATE);
    matchedRules.push('ISOLATED_EDEMA');
    flags.push('ISOLATED_EDEMA');
    reasons.push('Isolated swelling / edema of feet');
  }

  // Standalone headache or dizziness (not already captured by BP/edema/blurredVision clusters)
  if (
    activeSymptoms.has('headache') &&
    !hasNeuroWithEdema &&
    !activeSymptoms.has('blurredVision') &&
    !matchedRules.includes('BP_HIGH_WITH_DANGER_SIGNS')
  ) {
    elevate(RISK_LEVELS.MODERATE);
    matchedRules.push('HEADACHE');
    flags.push('HEADACHE');
    reasons.push('Headache — monitor BP and danger signs');
  }

  if (activeSymptoms.has('dizziness') && !hasNeuroWithEdema) {
    elevate(RISK_LEVELS.MODERATE);
    matchedRules.push('DIZZINESS');
    flags.push('DIZZINESS');
    reasons.push('Dizziness — check BP and hemoglobin');
  }

  if (reasons.length === 0) {
    reasons.push('All recorded vitals within normal range; no danger signs');
  }

  const uniqueFlags = [...new Set(flags)];
  const uniqueRules = [...new Set(matchedRules)];
  const followUpDays = highestLevel === RISK_LEVELS.LOW ? 30 : 15;

  const resultBase = {
    level: highestLevel,
    briefLevel: BRIEF_LEVEL_MAP[highestLevel],
    urgency: URGENCY_MAP[highestLevel],
    matchedRules: uniqueRules,
    flags: uniqueFlags,
    reasons,
    action: ACTION_MAP[highestLevel],
    facility: FACILITY_MAP[highestLevel],
    followUpDays,
    disclaimer: CLINICAL_DISCLAIMER,
  };

  return {
    ...resultBase,
    ttsScript: buildRiskTtsScript(resultBase, visit, lang),
  };
}

export default triage;
