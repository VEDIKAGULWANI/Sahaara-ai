import { useState } from 'react';
import { formatReferralSlip } from '../clinical/referral.js';
const icons = { CRITICAL: '🔴', HIGH: '🟠', MODERATE: '🟡', LOW: '🟢' };
const names = { CRITICAL: 'गंभीर जोखिम', HIGH: 'उच्च जोखिम', MODERATE: 'मध्यम जोखिम', LOW: 'कम जोखिम · नियमित देखभाल' };
export default function RiskResult({ result, visit, lang = 'hi', onSpeak }) {
  const [copied, setCopied] = useState(false); if (!result) return null;
  const slip = formatReferralSlip(result, visit).text;
  const copy = async () => { try { await navigator.clipboard.writeText(slip); setCopied(true); } catch { setCopied(false); } };
  return <section className={`risk-result risk-${result.level}`}><div className="risk-title"><span>{icons[result.level]}</span><div><p className="eyebrow">NHM जोखिम जाँच</p><h2>{names[result.level] || result.level}</h2></div></div><p className="risk-action">{result.action}</p><h3>इसका कारण</h3><div className="reason-list">{result.reasons.map((r) => <span key={r}>{r}</span>)}</div><h3>आशा के अगले कदम</h3><ul>{formatReferralSlip(result, visit).checklist.map((x) => <li key={x}>{x}</li>)}</ul><p className="followup">अगली जाँच: <strong>{visit.nextFollowUpDate || ''}</strong> · {result.followUpDays || 15} दिन बाद</p><div className="inline-actions"><button className="button button-light" onClick={() => onSpeak(result.ttsScript)}>{lang === 'mr' ? '🔊 मार्गदर्शन ऐका' : '🔊 सलाह सुनें'}</button><button className="button button-light" onClick={copy}>{copied ? 'कॉपी हुआ' : 'कॉपी पर्ची'}</button><a className="button button-light" href={`https://wa.me/?text=${encodeURIComponent(slip)}`} target="_blank" rel="noreferrer">WhatsApp</a></div><p className="disclaimer">{result.disclaimer}</p></section>;
}
