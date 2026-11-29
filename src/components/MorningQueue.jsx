const labels = { CRITICAL: 'गंभीर', HIGH: 'उच्च जोखिम', MODERATE: 'मध्यम', LOW: 'नियमित' };
export default function MorningQueue({ patients = [], onStart, onDemo }) {
  return <section className="panel"><div className="section-heading"><div><p className="eyebrow">आज की प्राथमिकता</p><h2>सुबह की ANC सूची</h2></div><span className="count-pill">{patients.length} माताएँ</span></div>
    <div className="queue-list">{patients.map((p) => <article className="queue-card" key={p.id}><div className="queue-main"><div><strong>{p.patientName}</strong><p>{p.village} · {p.gestationMonth ? `${p.gestationMonth}वां महीना` : 'महीना —'}</p><small>{p.priorityNote || p.dueLabel}</small></div><span className={`risk-badge risk-${p.lastRiskLevel || 'LOW'}`}>{labels[p.lastRiskLevel] || 'नियमित'}</span></div><button className="button button-primary full" onClick={() => onStart(p)}>＋ शुरू करें</button></article>)}</div>
    {onDemo && <button className="button button-quiet full" onClick={onDemo}>डेमो केस चलाएं</button>}</section>;
}
