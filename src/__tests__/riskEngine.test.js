import { describe, expect, it } from 'vitest';
import {
  CLINICAL_DISCLAIMER,
  CLINICAL_THRESHOLDS,
  RISK_LEVELS,
  triage,
} from '../clinical/riskEngine.js';
import {
  computeFollowUpDate,
  formatReferralSlip,
  getAshaActionChecklist,
  getReferralRouting,
  getWhatsAppShareUrl,
  sortVisitsByRisk,
} from '../clinical/referral.js';
import {
  CONSENT_SCRIPTS,
  DANGER_SIGN_SCRIPTS,
  REASK_SCRIPTS,
  STEP_PROMPTS,
  buildRiskTtsScript,
} from '../clinical/scripts.js';

describe('triage() — risk tiers, boundaries, gestation context, and danger signs', () => {
  it('classifies normal vitals with no danger signs as LOW (NORMAL)', () => {
    const res = triage({
      patientName: 'Rekha Sharma',
      gestationMonth: 6,
      systolicBP: 110,
      diastolicBP: 70,
      hemoglobin: 11.5,
      symptoms: [],
    });
    expect(res.level).toBe(RISK_LEVELS.LOW);
    expect(res.briefLevel).toBe('NORMAL');
    expect(res.urgency).toBe('ROUTINE');
    expect(res.followUpDays).toBe(30);
    expect(res.disclaimer).toBe(CLINICAL_DISCLAIMER);
    expect(CLINICAL_THRESHOLDS.bp.highSystolic).toBe(140);
  });

  it('evaluates exact BP boundaries (129/84 -> LOW, 139/89 -> MODERATE, 140/90 & 159/109 -> HIGH, 160/110 -> CRITICAL)', () => {
    expect(
      triage({ systolicBP: 129, diastolicBP: 84, gestationMonth: 7 }).level
    ).toBe('LOW');

    expect(
      triage({ systolicBP: 130, diastolicBP: 80, gestationMonth: 7 }).level
    ).toBe('MODERATE');
    expect(
      triage({ systolicBP: 120, diastolicBP: 85, gestationMonth: 7 }).level
    ).toBe('MODERATE');
    expect(
      triage({ systolicBP: 139, diastolicBP: 89, gestationMonth: 7 }).level
    ).toBe('MODERATE');

    expect(
      triage({ systolicBP: 140, diastolicBP: 90, gestationMonth: 7 }).level
    ).toBe('HIGH');
    expect(
      triage({ systolicBP: 140, diastolicBP: 80, gestationMonth: 7 }).level
    ).toBe('HIGH');
    expect(
      triage({ systolicBP: 120, diastolicBP: 90, gestationMonth: 7 }).level
    ).toBe('HIGH');
    expect(
      triage({ systolicBP: 159, diastolicBP: 109, gestationMonth: 7 }).level
    ).toBe('HIGH');

    const crit = triage({ systolicBP: 160, diastolicBP: 110, gestationMonth: 7 });
    expect(crit.level).toBe('CRITICAL');
    expect(crit.briefLevel).toBe('EMERGENCY');
    expect(crit.matchedRules).toContain('BP_SEVERE');
    expect(crit.flags).toContain('SEVERE_HYPERTENSION');

    expect(
      triage({ systolicBP: 120, diastolicBP: 110, gestationMonth: 7 }).level
    ).toBe('CRITICAL');
  });

  it('evaluates exact Hemoglobin boundaries (6.9 -> HIGH, 7.0 & 9.9 -> MODERATE, 10.0 & 10.9 -> LOW mild note, 11.0 -> normal)', () => {
    const severe = triage({
      systolicBP: 110,
      diastolicBP: 70,
      gestationMonth: 7,
      hemoglobin: 6.9,
    });
    expect(severe.level).toBe('HIGH');
    expect(severe.matchedRules).toContain('HB_SEVERE');
    expect(severe.flags).toContain('SEVERE_ANAEMIA');

    const modLow = triage({
      systolicBP: 110,
      diastolicBP: 70,
      gestationMonth: 7,
      hemoglobin: 7.0,
    });
    expect(modLow.level).toBe('MODERATE');
    expect(modLow.matchedRules).toContain('HB_MODERATE');

    const modHigh = triage({
      systolicBP: 110,
      diastolicBP: 70,
      gestationMonth: 7,
      hemoglobin: 9.9,
    });
    expect(modHigh.level).toBe('MODERATE');

    const mildStart = triage({
      systolicBP: 110,
      diastolicBP: 70,
      gestationMonth: 7,
      hemoglobin: 10.0,
    });
    expect(mildStart.level).toBe('LOW');
    expect(mildStart.flags).toContain('MILD_ANAEMIA');

    const mildEnd = triage({
      systolicBP: 110,
      diastolicBP: 70,
      gestationMonth: 7,
      hemoglobin: 10.9,
    });
    expect(mildEnd.level).toBe('LOW');
    expect(mildEnd.matchedRules).toContain('HB_MILD');

    const normal = triage({
      systolicBP: 110,
      diastolicBP: 70,
      gestationMonth: 7,
      hemoglobin: 11.0,
    });
    expect(normal.level).toBe('LOW');
    expect(normal.flags).not.toContain('MILD_ANAEMIA');
  });

  it('applies gestation-aware hypertension labels (<= 5 months chronic vs > 5 months pre-eclampsia)', () => {
    const early = triage({ systolicBP: 146, diastolicBP: 94, gestationMonth: 4 });
    expect(early.level).toBe('HIGH');
    expect(early.flags).toContain('POSSIBLE_CHRONIC_HYPERTENSION');
    expect(early.reasons.join(' ')).toContain('possible chronic hypertension');

    const late = triage({ systolicBP: 146, diastolicBP: 94, gestationMonth: 8 });
    expect(late.level).toBe('HIGH');
    expect(late.flags).toContain('POSSIBLE_PRE_ECLAMPSIA');
    expect(late.reasons.join(' ')).toContain('possible pre-eclampsia');
  });

  it('triggers CRITICAL for vaginal bleeding, convulsions, BP >=140/90 + danger signs, and preterm leaking fluid', () => {
    const bleeding = triage({
      systolicBP: 110,
      diastolicBP: 70,
      gestationMonth: 6,
      symptoms: ['bleeding'],
    });
    expect(bleeding.level).toBe('CRITICAL');
    expect(bleeding.matchedRules).toContain('VAGINAL_BLEEDING');

    const convulsions = triage({
      systolicBP: 120,
      diastolicBP: 80,
      gestationMonth: 8,
      symptoms: ['convulsions'],
    });
    expect(convulsions.level).toBe('CRITICAL');
    expect(convulsions.matchedRules).toContain('CONVULSIONS');

    const impending = triage({
      systolicBP: 142,
      diastolicBP: 92,
      gestationMonth: 8,
      symptoms: ['blurredVision', 'headache'],
    });
    expect(impending.level).toBe('CRITICAL');
    expect(impending.flags).toContain('IMPENDING_ECLAMPSIA');

    const pretermLeak = triage({
      systolicBP: 115,
      diastolicBP: 75,
      gestationMonth: 7,
      symptoms: ['leakingFluid'],
    });
    expect(pretermLeak.level).toBe('CRITICAL');
    expect(pretermLeak.flags).toContain('PRETERM_PROM');

    const termLeak = triage({
      systolicBP: 115,
      diastolicBP: 75,
      gestationMonth: 9,
      symptoms: ['leakingFluid'],
    });
    expect(termLeak.level).toBe('HIGH');
    expect(termLeak.flags).toContain('TERM_PROM');
  });

  it('does NOT trigger CRITICAL when bleeding is negated', () => {
    const res = triage({
      systolicBP: 116,
      diastolicBP: 74,
      gestationMonth: 7,
      hemoglobin: 11.4,
      symptoms: [],
      negated: ['bleeding'],
    });
    expect(res.level).toBe('LOW');
    expect(res.flags).not.toContain('VAGINAL_BLEEDING');
  });

  it('evaluates HIGH and MODERATE symptom combinations and preserves all firing rules when highest tier wins', () => {
    const edemaCluster = triage({
      systolicBP: 125,
      diastolicBP: 80,
      gestationMonth: 8,
      symptoms: ['edema', 'dizziness'],
    });
    expect(edemaCluster.level).toBe('HIGH');
    expect(edemaCluster.matchedRules).toContain('EDEMA_WITH_NEURO_SYMPTOMS');

    const isolatedEdema = triage({
      systolicBP: 120,
      diastolicBP: 80,
      gestationMonth: 8,
      symptoms: ['edema'],
    });
    expect(isolatedEdema.level).toBe('MODERATE');
    expect(isolatedEdema.matchedRules).toContain('ISOLATED_EDEMA');

    const neuroPair = triage({
      systolicBP: 122,
      diastolicBP: 78,
      gestationMonth: 7,
      symptoms: ['blurredVision', 'headache'],
    });
    expect(neuroPair.level).toBe('HIGH');
    expect(neuroPair.flags).toContain('BLURRED_VISION_HEADACHE');

    const rfmBreath = triage({
      systolicBP: 118,
      diastolicBP: 76,
      gestationMonth: 8,
      symptoms: ['reducedFetalMovement', 'breathlessness', 'severeAbdominalPain'],
    });
    expect(rfmBreath.level).toBe('HIGH');
    expect(rfmBreath.matchedRules).toEqual(
      expect.arrayContaining([
        'REDUCED_FETAL_MOVEMENT',
        'BREATHLESSNESS',
        'SEVERE_ABDOMINAL_PAIN',
      ])
    );

    const modSymptoms = triage({
      systolicBP: 118,
      diastolicBP: 76,
      gestationMonth: 6,
      symptoms: ['fever', 'weakness'],
    });
    expect(modSymptoms.level).toBe('MODERATE');
    expect(modSymptoms.matchedRules).toEqual(
      expect.arrayContaining(['FEVER', 'WEAKNESS'])
    );

    // Highest tier wins while keeping lower-tier rules in matchedRules
    const combined = triage({
      systolicBP: 165,
      diastolicBP: 112,
      gestationMonth: 8,
      hemoglobin: 6.5,
      symptoms: ['fever', 'bleeding'],
    });
    expect(combined.level).toBe('CRITICAL');
    expect(combined.matchedRules).toEqual(
      expect.arrayContaining(['BP_SEVERE', 'HB_SEVERE', 'VAGINAL_BLEEDING', 'FEVER'])
    );
  });
});

describe('referral.js — routing, follow-up dates, ASHA checklist, and referral slips', () => {
  it('routes CRITICAL, HIGH, MODERATE, and LOW to appropriate facilities and follow-up windows', () => {
    const baseDate = new Date('2026-11-29T10:00:00Z');

    const crit = getReferralRouting(
      { level: 'CRITICAL', flags: ['SEVERE_HYPERTENSION'] },
      { date: baseDate }
    );
    expect(crit.transport).toContain('108');
    expect(crit.facility).toContain('FRU');
    expect(crit.followUp.days).toBe(15);

    const high = getReferralRouting({ level: 'HIGH', flags: ['SEVERE_ANAEMIA'] }, { date: baseDate });
    expect(high.facility).toContain('PHC');
    expect(high.urgencyTimeline).toContain('Today');
    expect(high.followUp.days).toBe(15);

    const mod = getReferralRouting({ level: 'MODERATE', flags: ['MODERATE_ANAEMIA'] }, { date: baseDate });
    expect(mod.facility).toBe('PHC');
    expect(mod.followUp.days).toBe(15);

    const low = getReferralRouting({ level: 'LOW', flags: [] }, { date: baseDate });
    expect(low.facility).toContain('Sub-Centre');
    expect(low.followUp.days).toBe(30);

    expect(computeFollowUpDate('LOW', baseDate).formatted).toBe('29 Dec 2026');
    expect(computeFollowUpDate('HIGH', baseDate).formatted).toBe('14 Dec 2026');
  });

  it('builds complete referral slip, WhatsApp URL, ASHA checklist, and sorts visit logs by severity', () => {
    const visit = {
      patientName: 'Sunita Patil',
      gestationMonth: 8,
      systolicBP: 150,
      diastolicBP: 95,
      hemoglobin: null,
      symptoms: ['edema', 'dizziness'],
      negated: ['bleeding'],
    };
    const triaged = triage(visit, { lang: 'hi' });
    const slip = formatReferralSlip(triaged, visit, {
      ashaName: 'Meena',
      village: 'Wadgaon',
      date: '2026-11-29T12:40:00',
    });

    expect(slip.text).toContain('HIGH RISK');
    expect(slip.text).toContain('Sunita Patil');
    expect(slip.text).toContain('BP: 150/95 | Hb: not recorded');
    expect(slip.text).toContain('swelling of feet, dizziness');
    expect(slip.text).toContain('ASHA: Meena  Village: Wadgaon');
    expect(slip.whatsappUrl).toBe(getWhatsAppShareUrl(slip.text));
    expect(slip.whatsappUrl.startsWith('https://wa.me/?text=')).toBe(true);

    const checklist = getAshaActionChecklist(triaged, visit);
    expect(checklist.some((item) => item.includes('PHC / CHC'))).toBe(true);
    expect(checklist.some((item) => item.includes('Hb not recorded'))).toBe(true);

    const sorted = sortVisitsByRisk([
      { id: 1, riskLevel: 'LOW', timestamp: 300 },
      { id: 2, riskLevel: 'CRITICAL', timestamp: 100 },
      { id: 3, riskLevel: 'HIGH', timestamp: 200 },
    ]);
    expect(sorted.map((v) => v.id)).toEqual([2, 3, 1]);
  });
});

describe('scripts.js — Devanagari Hindi & Marathi TTS script coverage', () => {
  it('provides Devanagari Hindi and Marathi scripts for consent, steps, re-asks, and all 12 danger signs', () => {
    expect(CONSENT_SCRIPTS.hi).toContain('सहारा एआई');
    expect(CONSENT_SCRIPTS.mr).toContain('सहारा एआय');

    expect(Object.keys(STEP_PROMPTS)).toEqual(
      expect.arrayContaining([
        'patientName',
        'gestationMonth',
        'bp',
        'hemoglobin',
        'symptoms',
        'confirm',
      ])
    );

    expect(REASK_SCRIPTS.invalidBp(150, 950, 'hi')).toContain('150 बाय 950');
    expect(REASK_SCRIPTS.invalidBp(150, 950, 'mr')).toContain('150 बाय 950');

    const expectedTags = [
      'edema',
      'headache',
      'blurredVision',
      'dizziness',
      'bleeding',
      'convulsions',
      'reducedFetalMovement',
      'leakingFluid',
      'severeAbdominalPain',
      'fever',
      'weakness',
      'breathlessness',
    ];
    expect(Object.keys(DANGER_SIGN_SCRIPTS)).toHaveLength(12);
    for (const tag of expectedTags) {
      expect(DANGER_SIGN_SCRIPTS[tag].question.hi).toMatch(/[\u0900-\u097F]/);
      expect(DANGER_SIGN_SCRIPTS[tag].question.mr).toMatch(/[\u0900-\u097F]/);
      expect(DANGER_SIGN_SCRIPTS[tag].guidance.hi).toMatch(/[\u0900-\u097F]/);
      expect(DANGER_SIGN_SCRIPTS[tag].guidance.mr).toMatch(/[\u0900-\u097F]/);
    }
  });

  it('generates natural Hindi and Marathi spoken TTS summaries for each risk tier', () => {
    const critVisit = {
      patientName: 'सुनीता पाटिल',
      gestationMonth: 8,
      systolicBP: 165,
      diastolicBP: 112,
      symptoms: ['bleeding'],
    };
    const critHi = triage(critVisit, { lang: 'hi' });
    const critMr = triage(critVisit, { lang: 'mr' });
    expect(critHi.ttsScript).toContain('108');
    expect(critHi.ttsScript).toContain('सुनीता पाटिल');
    expect(critMr.ttsScript).toContain('108');
    expect(critMr.ttsScript).toContain('आणीबाणीची');

    const modMr = buildRiskTtsScript(
      { level: 'MODERATE' },
      { patientName: 'कविता शिंदे', systolicBP: 132, diastolicBP: 86, hemoglobin: 8.5 },
      'mr'
    );
    expect(modMr).toContain('कविता शिंदे');
    expect(modMr).toContain('132 बाय 86');
    expect(modMr).toContain('15 दिवसांनी');

    const lowHi = buildRiskTtsScript(
      { level: 'LOW' },
      { patientName: 'रेखा', systolicBP: 110, diastolicBP: 70 },
      'hi'
    );
    expect(lowHi).toContain('सामान्य');
    expect(lowHi).toContain('30 दिन बाद');
  });
});
