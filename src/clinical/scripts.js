/**
 * Natural, culturally grounded Devanagari Hindi (hi-IN) and Devanagari Marathi (mr-IN)
 * voice scripts and prompts for TTS (BRIEF §3.2, §6, §7, §9, §17).
 * Marathi scripts are written in Devanagari so hi-IN fallback voices read them clearly.
 */

export const CONSENT_SCRIPTS = {
  hi: 'नमस्ते, मैं सहारा एआई हूँ। दीदी आपकी बातचीत नोट करने के लिए रिकॉर्डिंग करूँगी। क्या आप राज़ी हैं?',
  mr: 'नमस्कार, मी सहारा एआय आहे. ताई तुमची माहिती नोंदवण्यासाठी मी ऐकून घेईन. तुमची परवानगी आहे का?',
};

export const CONSENT_REFUSAL_SCRIPTS = {
  hi: 'ठीक है, रिकॉर्डिंग नहीं होगी। आप नीचे दिए गए फॉर्म में जानकारी भर सकती हैं।',
  mr: 'ठीक आहे, रेकॉर्डिंग होणार नाही. तुम्ही खालील फॉर्ममध्ये माहिती भरू शकता.',
};

export const STEP_PROMPTS = {
  patientName: {
    hi: 'पेशेंट का पूरा नाम बताइए।',
    mr: 'पेशंटचे पूर्ण नाव सांगा.',
  },
  gestationMonth: {
    hi: 'गर्भावस्था का कौन सा महीना चल रहा है?',
    mr: 'गरोदरपणाचा कितवा महिना चालू आहे?',
  },
  bp: {
    hi: 'बीपी कितना आया है? ऊपर और नीचे का बीपी बताएं।',
    mr: 'बीपी किती आलं आहे? वरचा आणि खालचा बीपी सांगा.',
  },
  hemoglobin: {
    hi: 'हीमोग्लोबिन कितना है? अगर पता न हो तो छोड़ो बोलें।',
    mr: 'हिमोग्लोबिन किती आहे? माहीत नसेल तर सोडून द्या म्हणा.',
  },
  symptoms: {
    hi: 'क्या पैरों में सूजन, चक्कर, सिरदर्द, धुंधला दिखना, या खून आने जैसी कोई तकलीफ है?',
    mr: 'पायांना सूज, चक्कर, डोकेदुखी, अंधुक दिसणे किंवा रक्तस्राव असा काही त्रास आहे का?',
  },
  confirm: {
    hi: 'सारी जानकारी जांच लें। सेव करने के लिए ठीक है या सेव करो बोलें।',
    mr: 'सर्व माहिती तपासा. जतन करण्यासाठी सेव्ह करा किंवा बरोबर आहे म्हणा.',
  },
};

export const REASK_SCRIPTS = {
  missingBp: {
    hi: 'दीदी, बीपी नहीं सुनाई दिया। कृपया ऊपर और नीचे का बीपी बताएं।',
    mr: 'ताई, बीपी ऐकू आलं नाही. कृपया वरचा आणि खालचा बीपी सांगा.',
  },
  missingMonth: {
    hi: 'दीदी, गर्भावस्था का कौन सा महीना चल रहा है?',
    mr: 'ताई, गरोदरपणाचा कितवा महिना चालू आहे?',
  },
  invalidBp: (sys, dia, lang = 'hi') =>
    lang === 'mr'
      ? `ताई, बीपी ${sys} बाय ${dia} ऐकू आलं, हे बरोबर वाटत नाही. कृपया बीपी पुन्हा सांगा.`
      : `दीदी, बीपी ${sys} बाय ${dia} सुनाई दिया, यह सही नहीं लग रहा। कृपया बीपी दोबारा बताएं।`,
  invalidHb: (hb, lang = 'hi') =>
    lang === 'mr'
      ? `ताई, हिमोग्लोबिन ${hb} ग्रॅम ऐकू आलं, हे बरोबर वाटत नाही. कृपया पुन्हा सांगा.`
      : `दीदी, हीमोग्लोबिन ${hb} ग्राम सुनाई दिया, यह सही नहीं लग रहा। कृपया दोबारा बताएं।`,
  confirmBp: (sys, dia, lang = 'hi') =>
    lang === 'mr'
      ? `ताई, तुम्ही बीपी ${sys} बाय ${dia} सांगितलं, हे बरोबर आहे का?`
      : `दीदी, आपने बीपी ${sys} बाय ${dia} बोला, क्या यह सही है?`,
};

/**
 * Natural ASHA questions & guidance for all 12 ANC danger signs / symptoms.
 */
export const DANGER_SIGN_SCRIPTS = {
  edema: {
    label: { hi: 'पैरों में सूजन', mr: 'पायांना सूज' },
    question: {
      hi: 'क्या पैरों, हाथों या चेहरे पर सूजन है?',
      mr: 'पायांवर, हातांवर किंवा चेहऱ्यावर सूज आहे का?',
    },
    guidance: {
      hi: 'सूजन के साथ सिरदर्द या चक्कर हों तो तुरंत बीपी जांचें और पीएचसी भेजें।',
      mr: 'सुजेसोबत डोकेदुखी किंवा चक्कर येत असतील तर लगेच बीपी तपासा आणि पीएचसीला पाठवा.',
    },
  },
  headache: {
    label: { hi: 'तेज सिरदर्द', mr: 'डोकेदुखी' },
    question: {
      hi: 'क्या तेज सिरदर्द हो रहा है?',
      mr: 'खूप डोके दुखत आहे का?',
    },
    guidance: {
      hi: 'गर्भावस्था में तेज सिरदर्द बढ़े हुए बीपी का संकेत हो सकता है, तुरंत बीपी जांचें।',
      mr: 'गरोदरपणात तीव्र डोकेदुखी वाढलेल्या बीपीचे लक्षण असू शकते, लगेच बीपी तपासा.',
    },
  },
  blurredVision: {
    label: { hi: 'धुंधला दिखना', mr: 'अंधुक दिसणे' },
    question: {
      hi: 'क्या आंखों के सामने धुंधला दिख रहा है या अंधेरा छा रहा है?',
      mr: 'डोळ्यांसमोर अंधुक दिसतं किंवा अंधारी येते का?',
    },
    guidance: {
      hi: 'धुंधला दिखना प्री-एक्लेम्पसिया का गंभीर लक्षण है, तुरंत डॉक्टर को दिखाएं।',
      mr: 'अंधुक दिसणे हे प्री-एक्लेम्पसियाचे गंभीर लक्षण आहे, तात्काळ डॉक्टरांना दाखवा.',
    },
  },
  dizziness: {
    label: { hi: 'चक्कर आना', mr: 'चक्कर येणे' },
    question: {
      hi: 'क्या चक्कर आ रहे हैं?',
      mr: 'चक्कर किंवा भोवळ येते का?',
    },
    guidance: {
      hi: 'चक्कर आने पर महिला को बाईं करवट लिटाएं और बीपी व हीमोग्लोबिन की जांच करें।',
      mr: 'चक्कर येत असल्यास मातेला डाव्या कुशीवर झोपवा आणि बीपी व हिमोग्लोबिन तपासा.',
    },
  },
  bleeding: {
    label: { hi: 'रक्तस्राव (खून आना)', mr: 'रक्तस्राव (अंगावरून जाणे)' },
    question: {
      hi: 'क्या योनि से खून आ रहा है?',
      mr: 'अंगावरून रक्त जात आहे का?',
    },
    guidance: {
      hi: 'गर्भावस्था में खून आना इमरजेंसी है। अभी 108 एम्बुलेंस बुलाएं और एफआरयू अस्पताल ले जाएं।',
      mr: 'गरोदरपणात रक्तस्राव ही आणीबाणीची स्थिती आहे. ताबडतोब 108 अ‍ॅम्ब्युलन्स बोलवा आणि एफआरयू रुग्णालयात न्या.',
    },
  },
  convulsions: {
    label: { hi: 'झटके या दौरे', mr: 'झटके किंवा आकडी' },
    question: {
      hi: 'क्या झटके या दौरे पड़ रहे हैं?',
      mr: 'झटके किंवा आकडी येत आहे का?',
    },
    guidance: {
      hi: 'झटके आना जानलेवा इमरजेंसी है। बाईं करवट रखें, मुंह में कुछ न डालें और तुरंत 108 बुलाएं।',
      mr: 'झटके येणे ही अतिगंभीर स्थिती आहे. डाव्या कुशीवर ठेवा, तोंडात काही देऊ नका आणि लगेच 108 बोलवा.',
    },
  },
  reducedFetalMovement: {
    label: { hi: 'बच्चे की हलचल कम', mr: 'बाळाची हालचाल कमी' },
    question: {
      hi: 'क्या पेट में बच्चा कम हिल रहा है?',
      mr: 'पोटात बाळाची हालचाल कमी झाली आहे का?',
    },
    guidance: {
      hi: 'बच्चे की हलचल कम होना खतरे की निशानी है, आज ही पीएचसी या सीएचसी में जांच कराएं।',
      mr: 'बाळाची हालचाल कमी होणे हे धोक्याचे लक्षण आहे, आजच पीएचसी किंवा सीएचसीमध्ये तपासणी करा.',
    },
  },
  leakingFluid: {
    label: { hi: 'पानी गिरना', mr: 'पाणी जाणे' },
    question: {
      hi: 'क्या नीचे से पानी गिर रहा है?',
      mr: 'खालीून पाणी जात आहे का?',
    },
    guidance: {
      hi: 'समय से पहले पानी गिरने पर संक्रमण का खतरा रहता है, तुरंत 108 से अस्पताल भेजें।',
      mr: 'वेळेआधी पाणी गेल्यास संसर्गाचा धोका असतो, ताबडतोब 108 मधून रुग्णालयात पाठवा.',
    },
  },
  severeAbdominalPain: {
    label: { hi: 'पेट में तेज दर्द', mr: 'पोटात तीव्र वेदना' },
    question: {
      hi: 'क्या पेट में बहुत तेज दर्द हो रहा है?',
      mr: 'पोटात खूप जोरात दुखत आहे का?',
    },
    guidance: {
      hi: 'पेट में तेज दर्द के लिए आज ही सीएचसी या जिला अस्पताल में जांच कराना जरूरी है।',
      mr: 'पोटात तीव्र वेदना असल्यास आजच सीएचसी किंवा जिल्हा रुग्णालयात तपासणी करणे आवश्यक आहे.',
    },
  },
  fever: {
    label: { hi: 'बुखार', mr: 'ताप' },
    question: {
      hi: 'क्या बुखार आ रहा है?',
      mr: 'ताप येत आहे का?',
    },
    guidance: {
      hi: 'बुखार के लिए एएनएम दीदी को दिखाएं और संक्रमण व मलेरिया की जांच कराएं।',
      mr: 'तापासाठी एएनएम ताईंना दाखवा आणि संसर्ग व मलेरियाची तपासणी करून घ्या.',
    },
  },
  weakness: {
    label: { hi: 'कमजोरी', mr: 'अशक्तपणा' },
    question: {
      hi: 'क्या बहुत कमजोरी या थकान लग रही है?',
      mr: 'खूप अशक्तपणा किंवा थकवा जाणवतो का?',
    },
    guidance: {
      hi: 'कमजोरी में हीमोग्लोबिन जांचें, रोज आयरन की गोली और पौष्टिक आहार लेने की सलाह दें।',
      mr: 'अशक्तपणात हिमोग्लोबिन तपासा, रोज आयर्नची गोळी आणि पौष्टिक आहार घेण्याचा सल्ला द्या.',
    },
  },
  breathlessness: {
    label: { hi: 'सांस फूलना', mr: 'दम लागणे' },
    question: {
      hi: 'क्या थोड़ा चलने या लेटने पर सांस फूल रही है?',
      mr: 'थोडं चालल्यावर किंवा झोपल्यावर दम लागतो का?',
    },
    guidance: {
      hi: 'सांस फूलना गंभीर एनीमिया या हृदय की समस्या हो सकती है, आज ही पीएचसी भेजें।',
      mr: 'दम लागणे हे गंभीर अ‍ॅनिमिया किंवा हृदयाच्या त्रासाचे लक्षण असू शकते, आजच पीएचसीला पाठवा.',
    },
  },
};

export const RISK_LEVEL_SPEECH = {
  CRITICAL: {
    hi: {
      label: 'गंभीर खतरा (इमरजेंसी)',
      action: 'यह इमरजेंसी स्थिति है। अभी 108 पर कॉल करें और तुरंत एफआरयू या जिला अस्पताल ले जाएं।',
    },
    mr: {
      label: 'अतिगंभीर धोका (इमर्जन्सी)',
      action: 'ही आणीबाणीची स्थिती आहे. आत्ताच 108 वर कॉल करा आणि ताबडतोब एफआरयू किंवा जिल्हा रुग्णालयात न्या.',
    },
  },
  HIGH: {
    hi: {
      label: 'उच्च जोखिम (हाई रिस्क)',
      action: 'यह हाई रिस्क है। कृपया आज ही पीएचसी या सीएचसी केंद्र पर भेजें।',
    },
    mr: {
      label: 'उच्च धोका (हाय रिस्क)',
      action: 'हा हाय रिस्क आहे. कृपया आजच पीएचसी किंवा सीएचसी केंद्रात पाठवा.',
    },
  },
  MODERATE: {
    hi: {
      label: 'मध्यम जोखिम',
      action: 'यह मध्यम जोखिम है। एक हफ्ते के भीतर पीएचसी में जांच कराएं और आयरन की गोली व पोषण की सलाह दें।',
    },
    mr: {
      label: 'मध्यम धोका',
      action: 'हा मध्यम धोका आहे. एका आठवड्यात पीएचसीमध्ये तपासणी करा आणि आयर्नची गोळी व आहाराचा सल्ला द्या.',
    },
  },
  LOW: {
    hi: {
      label: 'सामान्य स्थिति',
      action: 'स्थिति सामान्य है। नियमित एएनसी जांच और आयरन-कैल्शियम की गोलियां जारी रखें।',
    },
    mr: {
      label: 'सामान्य स्थिती',
      action: 'स्थिती सामान्य आहे. नियमित तपासणी आणि आयर्न-कॅल्शियमच्या गोळ्या सुरू ठेवा.',
    },
  },
};

function joinList(items, lang) {
  if (!items || items.length === 0) return '';
  if (items.length === 1) return items[0];
  const conj = lang === 'mr' ? ' आणि ' : ' और ';
  return `${items.slice(0, -1).join(', ')}${conj}${items[items.length - 1]}`;
}

/**
 * Generates a natural spoken TTS summary for a triaged ANC visit in Devanagari Hindi or Marathi.
 */
export function buildRiskTtsScript(triageResult, visit = {}, lang = 'hi') {
  const language = lang === 'mr' ? 'mr' : 'hi';
  const name =
    visit.patientName || (language === 'mr' ? 'माते' : 'मरीज़');
  const level = triageResult?.level || 'LOW';
  const speechMeta = RISK_LEVEL_SPEECH[level]?.[language] || RISK_LEVEL_SPEECH.LOW[language];

  const parts = [];

  if (visit.systolicBP != null && visit.diastolicBP != null) {
    parts.push(
      language === 'mr'
        ? `बीपी ${visit.systolicBP} बाय ${visit.diastolicBP}`
        : `बीपी ${visit.systolicBP} बाय ${visit.diastolicBP}`
    );
  }

  if (visit.hemoglobin != null) {
    parts.push(
      language === 'mr'
        ? `हिमोग्लोबिन ${visit.hemoglobin} ग्रॅम`
        : `हीमोग्लोबिन ${visit.hemoglobin} ग्राम`
    );
  }

  const negatedSet = new Set(visit.negated || []);
  const activeSymptoms = (visit.symptoms || []).filter((s) => !negatedSet.has(s));
  if (activeSymptoms.length > 0) {
    const localizedSymptoms = activeSymptoms.map(
      (tag) => DANGER_SIGN_SCRIPTS[tag]?.label?.[language] || tag
    );
    parts.push(joinList(localizedSymptoms, language));
  }

  const details =
    parts.length > 0
      ? language === 'mr'
        ? `${name} यांचा ${joinList(parts, language)} आहे.`
        : `${name} का ${joinList(parts, language)} है।`
      : language === 'mr'
        ? `${name} यांची तपासणी पूर्ण झाली आहे.`
        : `${name} की जांच पूरी हो गई है।`;

  const followUpDays = level === 'LOW' ? 30 : 15;
  const followUpLine =
    level === 'CRITICAL'
      ? ''
      : language === 'mr'
        ? ` पुढची तपासणी ${followUpDays} दिवसांनी करा.`
        : ` अगली जांच ${followUpDays} दिन बाद कराएं।`;

  return `${details} ${speechMeta.label}। ${speechMeta.action}${followUpLine}`.trim();
}

export function getAskDidiFallbackScript(lang = 'hi') {
  return lang === 'mr'
    ? 'यासाठी एएनएम ताई किंवा पीएचसी डॉक्टरांशी संपर्क साधा.'
    : 'इसके लिए एएनएम दीदी या पीएचसी से बात करें।';
}

export default {
  CONSENT_SCRIPTS,
  CONSENT_REFUSAL_SCRIPTS,
  STEP_PROMPTS,
  REASK_SCRIPTS,
  DANGER_SIGN_SCRIPTS,
  RISK_LEVEL_SPEECH,
  buildRiskTtsScript,
  getAskDidiFallbackScript,
};
