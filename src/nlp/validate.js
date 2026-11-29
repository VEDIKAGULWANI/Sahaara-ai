/**
 * Plausibility validation and localized Hindi/Marathi re-ask prompts
 * for ANC vitals (BRIEF §6 & §7).
 */

export const PLAUSIBILITY_BOUNDS = {
  systolic: { min: 70, max: 250 },
  diastolic: { min: 40, max: 150 },
  hemoglobin: { min: 3.0, max: 18.0 },
  gestationMonth: { min: 1, max: 9 },
  confidenceThreshold: 0.75,
};

function makePrompt(lang, hi, mr) {
  return lang === 'mr' ? mr : hi;
}

/**
 * Validates systolic & diastolic BP values against ANC plausibility bounds.
 */
export function validateBP(systolic, diastolic, lang = 'hi') {
  if (systolic == null && diastolic == null) {
    return {
      valid: false,
      missing: true,
      reason: 'missing_bp',
      reaskPrompt: makePrompt(
        lang,
        'दीदी, बीपी कितना है? कृपया ऊपर और नीचे का बीपी बताएं।',
        'ताई, बीपी किती आहे? कृपया वरचा आणि खालचा बीपी सांगा.'
      ),
      prompts: {
        hi: 'दीदी, बीपी कितना है? कृपया ऊपर और नीचे का बीपी बताएं।',
        mr: 'ताई, बीपी किती आहे? कृपया वरचा आणि खालचा बीपी सांगा.',
      },
    };
  }

  if (
    systolic == null ||
    diastolic == null ||
    !Number.isFinite(Number(systolic)) ||
    !Number.isFinite(Number(diastolic))
  ) {
    return {
      valid: false,
      missing: false,
      reason: 'incomplete_bp',
      reaskPrompt: makePrompt(
        lang,
        'दीदी, पूरा बीपी सुनाई नहीं दिया। कृपया ऊपर और नीचे दोनों का बीपी बताएं।',
        'ताई, पूर्ण बीपी ऐकू आलं नाही. कृपया वरचा आणि खालचा दोन्ही बीपी सांगा.'
      ),
      prompts: {
        hi: 'दीदी, पूरा बीपी सुनाई नहीं दिया। कृपया ऊपर और नीचे दोनों का बीपी बताएं।',
        mr: 'ताई, पूर्ण बीपी ऐकू आलं नाही. कृपया वरचा आणि खालचा दोन्ही बीपी सांगा.',
      },
    };
  }

  const sys = Number(systolic);
  const dia = Number(diastolic);

  const sysOut =
    sys < PLAUSIBILITY_BOUNDS.systolic.min ||
    sys > PLAUSIBILITY_BOUNDS.systolic.max;
  const diaOut =
    dia < PLAUSIBILITY_BOUNDS.diastolic.min ||
    dia > PLAUSIBILITY_BOUNDS.diastolic.max;
  const inverted = sys <= dia;

  if (sysOut || diaOut || inverted) {
    let reason = 'bp_out_of_range';
    if (inverted && !sysOut && !diaOut) {
      reason = 'diastolic_not_less_than_systolic';
    } else if (sysOut) {
      reason = 'systolic_out_of_range';
    } else if (diaOut) {
      reason = 'diastolic_out_of_range';
    }

    const hi = `दीदी, BP ${sys} by ${dia} सुनाई दिया, यह सही नहीं लग रहा। कृपया BP दोबारा बताएं।`;
    const mr = `ताई, बीपी ${sys} बाय ${dia} ऐकू आलं, हे बरोबर वाटत नाही. कृपया बीपी पुन्हा सांगा.`;

    return {
      valid: false,
      missing: false,
      reason,
      reaskPrompt: makePrompt(lang, hi, mr),
      prompts: { hi, mr },
    };
  }

  return {
    valid: true,
    missing: false,
    reason: null,
    reaskPrompt: null,
    prompts: { hi: null, mr: null },
  };
}

/**
 * Validates hemoglobin (optional field: null/undefined is valid, out-of-range triggers re-ask).
 */
export function validateHemoglobin(hb, lang = 'hi') {
  if (hb == null) {
    return {
      valid: true,
      missing: true,
      reason: null,
      reaskPrompt: null,
      prompts: { hi: null, mr: null },
    };
  }

  const val = Number(hb);
  if (
    !Number.isFinite(val) ||
    val < PLAUSIBILITY_BOUNDS.hemoglobin.min ||
    val > PLAUSIBILITY_BOUNDS.hemoglobin.max
  ) {
    const hi = `दीदी, हीमोग्लोबिन ${hb} ग्राम सुनाई दिया, यह सही नहीं लग रहा। कृपया दोबारा बताएं।`;
    const mr = `ताई, हिमोग्लोबिन ${hb} ग्रॅम ऐकू आलं, हे बरोबर वाटत नाही. कृपया पुन्हा सांगा.`;
    return {
      valid: false,
      missing: false,
      reason: 'hb_out_of_range',
      reaskPrompt: makePrompt(lang, hi, mr),
      prompts: { hi, mr },
    };
  }

  return {
    valid: true,
    missing: false,
    reason: null,
    reaskPrompt: null,
    prompts: { hi: null, mr: null },
  };
}

/**
 * Validates gestation month (required, 1-9).
 */
export function validateMonth(month, lang = 'hi') {
  if (month == null) {
    const hi = 'दीदी, गर्भावस्था का कौन सा महीना चल रहा है?';
    const mr = 'ताई, गरोदरपणाचा कितवा महिना चालू आहे?';
    return {
      valid: false,
      missing: true,
      reason: 'missing_month',
      reaskPrompt: makePrompt(lang, hi, mr),
      prompts: { hi, mr },
    };
  }

  const val = Number(month);
  if (
    !Number.isInteger(val) ||
    val < PLAUSIBILITY_BOUNDS.gestationMonth.min ||
    val > PLAUSIBILITY_BOUNDS.gestationMonth.max
  ) {
    const hi = `दीदी, महीना ${month} सुनाई दिया, गर्भावस्था का महीना 1 से 9 के बीच होना चाहिए। कृपया दोबारा बताएं।`;
    const mr = `ताई, महिना ${month} ऐकू आला, गरोदरपणाचा महिना 1 ते 9 मध्ये असायला हवा. कृपया पुन्हा सांगा.`;
    return {
      valid: false,
      missing: false,
      reason: 'month_out_of_range',
      reaskPrompt: makePrompt(lang, hi, mr),
      prompts: { hi, mr },
    };
  }

  return {
    valid: true,
    missing: false,
    reason: null,
    reaskPrompt: null,
    prompts: { hi: null, mr: null },
  };
}

/**
 * Runs full plausibility, missing-field, and low-confidence checks on a visit record.
 * Out-of-range values are stripped from `sanitized` so clinical triage never runs on a mishearing.
 * Order of re-ask follows BRIEF §7: invalid/missing BP first, then month, then invalid Hb.
 */
export function validateVisit(visit = {}, opts = {}) {
  const lang = opts.lang === 'mr' ? 'mr' : 'hi';
  const sttConfidence = opts.sttConfidence ?? {};

  const sanitized = { ...visit };
  const missingFields = [];
  const invalidFields = [];
  const lowConfidenceFields = [];

  const bpCheck = validateBP(visit.systolicBP, visit.diastolicBP, lang);
  if (!bpCheck.valid) {
    if (bpCheck.missing) {
      missingFields.push('bp');
    } else {
      invalidFields.push({
        field: 'bp',
        value: `${visit.systolicBP}/${visit.diastolicBP}`,
        reason: bpCheck.reason,
        reaskPrompt: bpCheck.reaskPrompt,
        prompts: bpCheck.prompts,
      });
      sanitized.systolicBP = null;
      sanitized.diastolicBP = null;
    }
  } else if (
    typeof sttConfidence.bp === 'number' &&
    sttConfidence.bp > 0 &&
    sttConfidence.bp < PLAUSIBILITY_BOUNDS.confidenceThreshold
  ) {
    const hi = `दीदी, आपने बीपी ${visit.systolicBP} बाय ${visit.diastolicBP} बोला, सही है?`;
    const mr = `ताई, तुम्ही बीपी ${visit.systolicBP} बाय ${visit.diastolicBP} सांगितलं, बरोबर आहे का?`;
    lowConfidenceFields.push({
      field: 'bp',
      value: `${visit.systolicBP}/${visit.diastolicBP}`,
      confidence: sttConfidence.bp,
      confirmPrompt: makePrompt(lang, hi, mr),
      prompts: { hi, mr },
    });
  }

  const monthCheck = validateMonth(visit.gestationMonth, lang);
  if (!monthCheck.valid) {
    if (monthCheck.missing) {
      missingFields.push('gestationMonth');
    } else {
      invalidFields.push({
        field: 'gestationMonth',
        value: visit.gestationMonth,
        reason: monthCheck.reason,
        reaskPrompt: monthCheck.reaskPrompt,
        prompts: monthCheck.prompts,
      });
      sanitized.gestationMonth = null;
    }
  } else if (
    typeof sttConfidence.month === 'number' &&
    sttConfidence.month > 0 &&
    sttConfidence.month < PLAUSIBILITY_BOUNDS.confidenceThreshold
  ) {
    const hi = `दीदी, आपने ${visit.gestationMonth}वां महीना बोला, सही है?`;
    const mr = `ताई, तुम्ही ${visit.gestationMonth}वा महिना सांगितला, बरोबर आहे का?`;
    lowConfidenceFields.push({
      field: 'gestationMonth',
      value: visit.gestationMonth,
      confidence: sttConfidence.month,
      confirmPrompt: makePrompt(lang, hi, mr),
      prompts: { hi, mr },
    });
  }

  const hbCheck = validateHemoglobin(visit.hemoglobin, lang);
  if (!hbCheck.valid) {
    invalidFields.push({
      field: 'hemoglobin',
      value: visit.hemoglobin,
      reason: hbCheck.reason,
      reaskPrompt: hbCheck.reaskPrompt,
      prompts: hbCheck.prompts,
    });
    sanitized.hemoglobin = null;
  } else if (
    visit.hemoglobin != null &&
    typeof sttConfidence.hb === 'number' &&
    sttConfidence.hb > 0 &&
    sttConfidence.hb < PLAUSIBILITY_BOUNDS.confidenceThreshold
  ) {
    const hi = `दीदी, आपने हीमोग्लोबिन ${visit.hemoglobin} ग्राम बोला, सही है?`;
    const mr = `ताई, तुम्ही हिमोग्लोबिन ${visit.hemoglobin} ग्रॅम सांगितलं, बरोबर आहे का?`;
    lowConfidenceFields.push({
      field: 'hemoglobin',
      value: visit.hemoglobin,
      confidence: sttConfidence.hb,
      confirmPrompt: makePrompt(lang, hi, mr),
      prompts: { hi, mr },
    });
  }

  // Priority for nextReask: invalid values -> low confidence -> missing required fields (BP before month)
  let nextReask = null;
  if (invalidFields.length > 0) {
    const first = invalidFields[0];
    nextReask = {
      field: first.field,
      kind: 'invalid',
      reason: first.reason,
      prompt: first.reaskPrompt,
      prompts: first.prompts,
    };
  } else if (lowConfidenceFields.length > 0) {
    const first = lowConfidenceFields[0];
    nextReask = {
      field: first.field,
      kind: 'low_confidence',
      reason: 'low_stt_confidence',
      prompt: first.confirmPrompt,
      prompts: first.prompts,
    };
  } else if (missingFields.length > 0) {
    const firstField = missingFields[0];
    const check = firstField === 'bp' ? bpCheck : monthCheck;
    nextReask = {
      field: firstField,
      kind: 'missing',
      reason: check.reason,
      prompt: check.reaskPrompt,
      prompts: check.prompts,
    };
  }

  return {
    valid: invalidFields.length === 0 && missingFields.length === 0,
    needsReask: nextReask !== null,
    sanitized,
    missingFields,
    invalidFields,
    lowConfidenceFields,
    nextReask,
    reaskPrompt: nextReask ? nextReask.prompt : null,
    prompts: nextReask ? nextReask.prompts : { hi: null, mr: null },
  };
}

export default validateVisit;
