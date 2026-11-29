export default function TranscriptView({ segments = [], interim = '', onSubmit, onCorrection }) {
  return <section className="panel transcript-panel"><div className="section-heading"><div><p className="eyebrow">लाइव नोट्स</p><h2>बातचीत</h2></div><span className="live-dot">{interim ? 'सुन रहा है' : 'तैयार'}</span></div><div className="transcript-text">{segments.length ? segments.map((s, i) => <p key={i}><span className="transcript-check">✓</span> {s.text}</p>) : <p className="muted">माइक या डेमो केस से बातचीत यहाँ दिखेगी।</p>}{interim && <p className="interim">{interim}…</p>}</div>
    <details className="typed-box"><summary>टाइप करके जोड़ें</summary><form onSubmit={onSubmit}><input name="text" aria-label="ट्रांसक्रिप्ट" placeholder="यहाँ लिखें…"/><button className="button button-primary">जोड़ें</button></form></details>
    {onCorrection && <button className="text-button" onClick={onCorrection}>जानकारी सुधारें</button>}</section>;
}
