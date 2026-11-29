import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { VISIT_ACTIONS, VISIT_MODES, VISIT_STATES, createInitialState, loadVisitLog, seedVisitLogIfNeeded, clearVisitLog, visitReducer } from './state/visitMachine.js';
import useSpeech from './hooks/useSpeech.js';
import { DEFAULT_ASHA_PROFILE, MORNING_QUEUE_PATIENTS, SEED_VISITS, VOICE_SAMPLES, buildMorningQueue } from './data/sampleData.js';
import { CONSENT_REFUSAL_SCRIPTS, STEP_PROMPTS, REASK_SCRIPTS } from './clinical/scripts.js';
import MorningQueue from './components/MorningQueue.jsx';
import MicButton from './components/MicButton.jsx';
import PromptCard from './components/PromptCard.jsx';
import TranscriptView from './components/TranscriptView.jsx';
import PatientCard from './components/PatientCard.jsx';
import RiskResult from './components/RiskResult.jsx';
import VisitLog from './components/VisitLog.jsx';
import SettingsSheet from './components/SettingsSheet.jsx';

const initialProfile = () => { try { return { ...DEFAULT_ASHA_PROFILE, ...JSON.parse(localStorage.getItem('sahara.profile.v1') || '{}') }; } catch { return DEFAULT_ASHA_PROFILE; } };

export default function App() {
  const [state, dispatch] = useReducer(visitReducer, undefined, () => createInitialState());
  const [tab, setTab] = useState('visit'); const [log, setLog] = useState(() => { seedVisitLogIfNeeded(SEED_VISITS); return loadVisitLog(); });
  const [settingsOpen, setSettingsOpen] = useState(false); const [profile, setProfile] = useState(initialProfile); const [provider, setProvider] = useState('webSpeech'); const [toast, setToast] = useState('');
  const machineListening = state.phase === VISIT_STATES.VISIT_LISTENING || state.phase === VISIT_STATES.AWAITING_MISSING_VITAL;
  const handleSegment = useCallback((segment) => { if (state.phase === VISIT_STATES.CONSENT) { dispatch({ type: VISIT_ACTIONS.CONSENT_ACCEPT, payload: { text: segment.text } }); return; } if (state.phase === VISIT_STATES.AWAITING_CONFIRM_NUMBER) { dispatch({ type: VISIT_ACTIONS.REJECT_NUMBER, payload: { text: segment.text, confidence: segment.confidence } }); return; } if (state.phase === VISIT_STATES.CONFIRMING) { dispatch({ type: VISIT_ACTIONS.REJECT_CONFIRM, payload: { text: segment.text, confidence: segment.confidence } }); return; } if (state.phase === VISIT_STATES.VISIT_LISTENING) dispatch({ type: VISIT_ACTIONS.ADD_SEGMENT, payload: segment }); else if (state.phase === VISIT_STATES.AWAITING_MISSING_VITAL) dispatch({ type: VISIT_ACTIONS.SUBMIT_REASK_ANSWER, payload: segment }); }, [state.phase]);
  const speech = useSpeech({ initialLang: state.lang, provider, onSegment: handleSegment, onError: (e) => setToast(e?.message || e?.code || 'वॉइस त्रुटि') });
  useEffect(() => { speech.setLang(state.lang); }, [state.lang]);
  useEffect(() => { if (machineListening && !speech.isListening && !speech.isSpeaking && speech.capabilities.sttSupported) speech.startListening({ lang: state.lang, continuous: true }); if (!machineListening && speech.isListening) speech.stopListening(); }, [machineListening, state.phase]);
  useEffect(() => { if (state.phase === VISIT_STATES.CONSENT && state.consentScript) speech.speak(state.consentScript); }, [state.phase, state.consentScript]);
  useEffect(() => { if (state.phase === VISIT_STATES.AWAITING_CONFIRM_NUMBER && state.lowConfirmPending) speech.speak(state.lowConfirmPending.prompt); }, [state.phase]);
  useEffect(() => { if (state.phase === VISIT_STATES.AWAITING_MISSING_VITAL && state.pendingReask) speech.speak(state.pendingReask.prompt); }, [state.phase]);
  useEffect(() => { if (state.phase === VISIT_STATES.CONFIRMING && state.summaryText) speech.speak(state.summaryText); }, [state.phase, state.summaryText]);
  useEffect(() => { if (state.phase === VISIT_STATES.TRIAGED) { speech.speak(state.triageResult?.ttsScript); dispatch({ type: VISIT_ACTIONS.SAVE_VISIT }); setLog(loadVisitLog()); } }, [state.phase]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 4000); return () => clearTimeout(t); } }, [toast]);

  const queue = useMemo(() => buildMorningQueue(log), [log]);
  const startVisit = (patient = null) => { speech.stopListening(); speech.resetTranscript(); dispatch({ type: VISIT_ACTIONS.START_VISIT, payload: { prefillPatient: patient, lang: state.lang, mode: state.mode } }); setTab('visit'); };
  const streamDemo = async (sample) => { speech.stopListening(); speech.resetTranscript(); dispatch({ type: VISIT_ACTIONS.START_VISIT, payload: { lang: sample.lang, mode: state.mode } }); dispatch({ type: VISIT_ACTIONS.CONSENT_ACCEPT }); await new Promise((resolve) => setTimeout(resolve, 120)); await speech.streamSampleSegments(sample.segments, { intervalMs: 180 }); dispatch({ type: VISIT_ACTIONS.END_VISIT }); };
  const toggleMic = () => { if (speech.isListening) { speech.stopListening(); if (state.phase === VISIT_STATES.CONSENT) return; if (state.phase === VISIT_STATES.VISIT_LISTENING) dispatch({ type: VISIT_ACTIONS.END_VISIT }); } else if (state.phase === VISIT_STATES.CONSENT) speech.startListening({ continuous: false, lang: state.lang }); else if (machineListening) speech.startListening({ lang: state.lang, continuous: true }); else if (state.phase === VISIT_STATES.IDLE) startVisit(); };
  const updateField = (field, value) => dispatch({ type: VISIT_ACTIONS.EDIT_FIELD, payload: { field, value } });
  const submitTyped = (event) => { event.preventDefault(); const form = event.currentTarget; const value = new FormData(form).get('text'); if (!value) return; if (state.phase === VISIT_STATES.AWAITING_MISSING_VITAL) dispatch({ type: VISIT_ACTIONS.SUBMIT_REASK_ANSWER, payload: { text: value } }); else if (state.phase === VISIT_STATES.AWAITING_CONFIRM_NUMBER) dispatch({ type: VISIT_ACTIONS.REJECT_NUMBER, payload: { text: value } }); else if (state.phase === VISIT_STATES.CONFIRMING) dispatch({ type: VISIT_ACTIONS.REJECT_CONFIRM, payload: { text: value } }); else dispatch({ type: VISIT_ACTIONS.SUBMIT_TYPED, payload: { text: value } }); form.reset(); };
  const demoTest = () => streamDemo(VOICE_SAMPLES[0]);
  const guidePrompt = state.phase === VISIT_STATES.AWAITING_MISSING_VITAL ? state.pendingReask?.prompt : state.mode === VISIT_MODES.CONVERSATION && state.phase === VISIT_STATES.VISIT_LISTENING ? STEP_PROMPTS.symptoms[state.lang] : null;

  return <main className="app-shell"><header className="topbar"><a className="brand" href="#visit" onClick={() => setTab('visit')}><span className="brand-mark">स</span><span><strong>Sahaara AI</strong><small>ASHA ANC सहायक</small></span></a><button className="profile-button" onClick={() => setSettingsOpen(true)} aria-label="सेटिंग्स">⚙</button></header>
    <div className="context-strip"><span>☀ फील्ड मोड</span><span>◉ {state.phase === VISIT_STATES.VISIT_LISTENING ? 'रिकॉर्डिंग' : 'तैयार'}</span><span>ऑफ़लाइन सुरक्षित</span></div>
    <nav className="tabbar" aria-label="मुख्य नेविगेशन">{[['visit','विज़िट'],['queue','कतार'],['log','लॉग'],['settings','सेटिंग']].map(([id,label]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => id === 'settings' ? setSettingsOpen(true) : setTab(id)}>{label}</button>)}</nav>
    {speech.capabilities.bannerMessage && <div className="notice warning">{speech.capabilities.bannerMessage}</div>}{speech.error && <div className="notice warning">{speech.error.message || speech.error.code}</div>}{state.errorMessage === 'consent_refused' && <div className="notice warning">{CONSENT_REFUSAL_SCRIPTS[state.lang]} रिकॉर्डिंग बंद है; आप कार्ड में जानकारी भर सकती हैं। <button onClick={() => startVisit()}>मैन्युअल विज़िट</button></div>}{toast && <div className="toast">{toast}</div>}
    {tab === 'visit' && <><section className="welcome"><p className="eyebrow">आज की देखभाल, एक बातचीत में</p><h1>{state.phase === VISIT_STATES.IDLE ? 'नई ANC विज़िट शुरू करें' : state.phase === VISIT_STATES.CONSENT ? 'पहले सहमति लें' : 'मातृ स्वास्थ्य विज़िट'}</h1><p>बात करें, जानकारी जाँचें और अगला सही कदम जानें।</p></section>
      {state.phase === VISIT_STATES.IDLE && <MorningQueue patients={queue.slice(0,3)} onStart={startVisit} onDemo={() => streamDemo(VOICE_SAMPLES[1])}/>}
      {state.phase !== VISIT_STATES.IDLE && <><div className="visit-controls"><button className="button button-primary" onClick={() => state.phase === VISIT_STATES.CONSENT ? dispatch({ type: VISIT_ACTIONS.CONSENT_ACCEPT }) : state.phase === VISIT_STATES.VISIT_LISTENING ? dispatch({ type: VISIT_ACTIONS.END_VISIT }) : null}>{state.phase === VISIT_STATES.CONSENT ? '✓ सहमति मिली' : state.phase === VISIT_STATES.VISIT_LISTENING ? 'विज़िट समाप्त करें' : state.phase.replaceAll('_',' ')}</button>{state.phase === VISIT_STATES.CONSENT && <button className="button button-quiet" onClick={() => dispatch({ type: VISIT_ACTIONS.CONSENT_REFUSE })}>सहमति नहीं</button>}</div>
        <MicButton listening={speech.isListening} disabled={!speech.capabilities.sttSupported && state.phase !== VISIT_STATES.VISIT_LISTENING} onClick={toggleMic} lang={state.lang} onLang={(lang) => { dispatch({ type: VISIT_ACTIONS.SET_LANG, payload: { lang } }); speech.setLang(lang); }} mode={state.mode} onMode={(mode) => dispatch({ type: VISIT_ACTIONS.SWITCH_MODE, payload: { mode } })}/>
        {guidePrompt && <PromptCard prompt={guidePrompt} step={state.pendingReask ? 2 : 1} onSpeak={() => speech.speak(guidePrompt)} onBack={() => dispatch({ type: VISIT_ACTIONS.RETRY })} onSkip={() => state.pendingReask ? dispatch({ type: VISIT_ACTIONS.SKIP_REASK }) : null} lang={state.lang}/>}
        {state.phase === VISIT_STATES.AWAITING_CONFIRM_NUMBER && <div className="notice warning">{state.lowConfirmPending?.prompt}<div className="inline-actions"><button className="button button-primary" onClick={() => dispatch({ type: VISIT_ACTIONS.CONFIRM_NUMBER })}>हाँ, सही है</button><button className="button button-quiet" onClick={() => dispatch({ type: VISIT_ACTIONS.REJECT_NUMBER, payload: {} })}>सुधारें</button></div></div>}
        {state.phase === VISIT_STATES.CONFIRMING && <div className="notice info">जानकारी सही है? सहेजने से पहले जाँचें।<div className="inline-actions"><button className="button button-primary" onClick={() => dispatch({ type: VISIT_ACTIONS.CONFIRM_SAVE })}>✓ सही · जोखिम जाँचें</button><button className="button button-quiet" onClick={() => dispatch({ type: VISIT_ACTIONS.RESET })}>फिर से शुरू</button></div></div>}
        <TranscriptView segments={state.segments} interim={speech.interimTranscript} onSubmit={submitTyped}/><PatientCard visit={state.visit} editable={state.phase === VISIT_STATES.CONFIRMING || state.phase === VISIT_STATES.MANUAL_ENTRY} onEdit={updateField} editedFields={state.editedFields}/>
        {state.phase === VISIT_STATES.MANUAL_ENTRY && <div className="notice warning">कृपया छूटा हुआ मान कार्ड में भरें, फिर विज़िट समाप्त करें। <button className="button button-primary" onClick={() => dispatch({ type: VISIT_ACTIONS._PROCESS })}>जारी रखें</button></div>}
        {state.phase === VISIT_STATES.TRIAGED || state.phase === VISIT_STATES.SAVED ? <RiskResult result={state.triageResult} visit={state.savedEntry || state.visit} lang={state.lang} onSpeak={(text) => speech.speak(text)}/> : null}
        <div className="demo-area"><p className="eyebrow">माइक के बिना अभ्यास</p><div className="demo-pills">{VOICE_SAMPLES.map((sample) => <button key={sample.id} className="demo-pill" onClick={() => streamDemo(sample)}>{sample.title.replace(/^\d\. /,'')}</button>)}</div></div></>}
    </>}
    {tab === 'queue' && <MorningQueue patients={queue} onStart={startVisit} onDemo={() => streamDemo(VOICE_SAMPLES[0])}/>}
    {tab === 'log' && <VisitLog visits={log} onClear={() => { if (window.confirm('सभी विज़िट लॉग हटाएँ?')) { clearVisitLog(); setLog([]); } }}/>}
    <footer className="app-footer">यह सहायता स्क्रीनिंग के लिए है, निदान नहीं। गंभीर संकेत पर ANM / MO से संपर्क करें।</footer>
    <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} provider={provider} setProvider={setProvider} onTest={demoTest} profile={profile} onSaveProfile={(value) => { setProfile(value); localStorage.setItem('sahara.profile.v1', JSON.stringify(value)); }}/>
  </main>;
}
