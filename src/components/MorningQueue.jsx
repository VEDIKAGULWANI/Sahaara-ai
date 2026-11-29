export default function MorningQueue({ patients = [], onStart, onDemo, t, lang = 'en' }) {
  const monthLabel = lang === 'hi' ? 'महीना' : lang === 'mr' ? 'महिना' : 'Month';
  const cta = lang === 'mr' ? 'सुरू करा' : lang === 'hi' ? 'शुरू करें' : 'Start';
  return <section className="panel queue-panel"><div className="section-heading"><div><p className="eyebrow">{t?.fieldMode || 'Field mode'}</p><h2>{t?.morning || 'Today’s care list'}</h2></div><span className="count-pill">{patients.length} {t?.mothers || 'mothers'}</span></div>
    <div className="queue-list">{patients.map((patient) => <button className="queue-card queue-card-button" key={patient.id} onClick={() => onStart(patient)}><div className="queue-card-top"><span className={`status-dot risk-dot-${patient.lastRiskLevel || 'LOW'}`}/><div className="queue-copy"><strong>{patient.patientName} · {monthLabel} {patient.gestationMonth ?? '—'}</strong><p>{patient.village} · {patient.priorityNote || patient.dueLabel}</p></div><span className="queue-chevron">›</span></div></button>)}</div>
    {onDemo && <button className="button button-quiet full queue-demo" onClick={onDemo}>{t?.demo || 'Try a sample visit'}</button>}</section>;
}
