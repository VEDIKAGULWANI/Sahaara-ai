import { formatReferralSlip, getWhatsAppShareUrl } from '../clinical/referral.js';
import { localizePatient } from '../i18n/uiStrings.js';

const SYMPTOMS = {
  edema: ['सूजन', 'सूज'], headache: ['सिरदर्द', 'डोकेदुखी'], blurredVision: ['धुंधला दिखना', 'अंधुक दिसणे'], dizziness: ['चक्कर', 'चक्कर'], bleeding: ['रक्तस्राव', 'रक्तस्राव'], convulsions: ['दौरे / झटके', 'झटके / आकडी'], reducedFetalMovement: ['बच्चे की हलचल कम', 'बाळाची हालचाल कमी'], leakingFluid: ['पानी जाना', 'पाणी जाणे'], severeAbdominalPain: ['तेज़ पेट दर्द', 'तीव्र पोटदुखी'], fever: ['बुखार', 'ताप'], weakness: ['कमज़ोरी', 'अशक्तपणा'], breathlessness: ['सांस फूलना', 'दम लागणे'],
};

export default function ReferralPreview({ entry, lang = 'hi', onClose }) {
  if (!entry) return null;
  const level = ['CRITICAL', 'EMERGENCY'].includes(entry.riskLevel) ? 'CRITICAL' : entry.riskLevel;
  const result = { level, reasons: entry.reasons || [], flags: entry.flags || [], action: entry.action || '' };
  const routing = formatReferralSlip(result, entry).routing;
  const isMr = lang === 'mr'; const isEn = lang === 'en';
  const dangerSigns = (entry.symptoms || []).filter((sign) => !(entry.negated || []).includes(sign));
  const symptomLabels = dangerSigns.map((sign) => SYMPTOMS[sign]?.[isMr ? 1 : 0] || sign);
  const riskLabel = level === 'CRITICAL' ? (isEn ? 'CRITICAL / EMERGENCY' : isMr ? 'तातडीचा धोका' : 'गंभीर जोखिम / इमरजेंसी') : (isEn ? 'HIGH' : isMr ? 'उच्च धोका' : 'उच्च जोखिम');
  const action = level === 'CRITICAL'
    ? (isEn ? 'Call 108 now and refer to an FRU / district hospital.' : isMr ? 'आत्ताच 108 वर फोन करा आणि FRU / जिल्हा रुग्णालयात न्या.' : 'अभी 108 पर कॉल करें और FRU / जिला अस्पताल ले जाएँ।')
    : (isEn ? 'Refer to a PHC / CHC today.' : isMr ? 'आजच PHC / CHC येथे तपासणीसाठी पाठवा.' : 'आज ही PHC / CHC में जाँच के लिए भेजें।');
  const labels = isEn
    ? { title: 'Referral preview', mother: 'Mother’s name', month: 'Pregnancy month', bp: 'Blood pressure', signs: 'Danger signs', risk: 'Risk level', action: 'Next action', close: 'Close', share: 'Share on WhatsApp', none: 'Not recorded' }
    : isMr
      ? { title: 'रेफरलचा आढावा', mother: 'मातेचे नाव', month: 'गर्भधारणेचा महिना', bp: 'रक्तदाब', signs: 'धोक्याची लक्षणे', risk: 'धोका स्तर', action: 'पुढील कृती', close: 'बंद करा', share: 'WhatsApp रेफरल पाठवा', none: 'नोंद नाही' }
      : { title: 'रेफ़रल की जानकारी', mother: 'माँ का नाम', month: 'गर्भावस्था का महीना', bp: 'ब्लड प्रेशर', signs: 'खतरे के संकेत', risk: 'जोखिम स्तर', action: 'अगला कदम', close: 'बंद करें', share: 'WhatsApp रेफ़रल भेजें', none: 'दर्ज नहीं' };
  const bp = entry.systolicBP != null && entry.diastolicBP != null ? `${entry.systolicBP}/${entry.diastolicBP} mmHg` : labels.none;
  const followup = routing.followUp.formatted;
  const slip = [
    `${riskLabel} — Sahaara AI ANC Referral`,
    `${labels.mother}: ${localizePatient(entry.patientName, lang) || labels.none}`,
    `${labels.month}: ${entry.gestationMonth ?? labels.none}`,
    `${labels.bp}: ${bp}`,
    `${labels.signs}: ${symptomLabels.join(', ') || labels.none}`,
    `${labels.risk}: ${riskLabel}`,
    `${labels.action}: ${action}`,
    `${isEn ? 'Next check-in' : isMr ? 'पुढील तपासणी' : 'अगली जाँच'}: ${followup}`,
  ].join('\n');
  const shareUrl = getWhatsAppShareUrl(slip);

  return <div className="referral-backdrop" role="presentation" onClick={onClose}><section className="referral-modal" role="dialog" aria-modal="true" aria-labelledby="referral-title" onClick={(event) => event.stopPropagation()}><header><div><p className="eyebrow">Sahaara AI</p><h2 id="referral-title">{labels.title}</h2></div><button className="icon-button" onClick={onClose} aria-label={labels.close}>×</button></header><div className="referral-preview"><div className="referral-preview-row"><span>{labels.mother}</span><strong>{localizePatient(entry.patientName, lang) || labels.none}</strong></div><div className="referral-preview-row"><span>{labels.month}</span><strong>{entry.gestationMonth ?? labels.none}</strong></div><div className="referral-preview-row"><span>{labels.bp}</span><strong>{bp}</strong></div><div className="referral-preview-row"><span>{labels.signs}</span><strong>{symptomLabels.join(', ') || labels.none}</strong></div><div className="referral-preview-row"><span>{labels.risk}</span><strong className={`risk-badge risk-${level}`}>{riskLabel}</strong></div><div className="referral-action-box"><span>{labels.action}</span><strong>{action}</strong></div><small>{isEn ? 'Next check-in' : isMr ? 'पुढील तपासणी' : 'अगली जाँच'}: {followup}</small></div><a className="button button-whatsapp-referral" href={shareUrl} target="_blank" rel="noreferrer">{labels.share}</a></section></div>;
}
