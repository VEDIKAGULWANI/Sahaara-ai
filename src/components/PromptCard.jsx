export default function PromptCard({ prompt, step = 1, total = 4, onSpeak, onBack, onSkip, lang = 'hi' }) {
  if (!prompt) return null;
  return <section className="prompt-card"><div className="prompt-top"><span className="eyebrow">चरण {step} / {total}</span><button className="icon-button" aria-label="प्रश्न सुनें" onClick={onSpeak}>🔊</button></div><h2>{prompt}</h2><div className="progress-track"><i style={{ width: `${Math.min(100, step / total * 100)}%` }} /></div><div className="inline-actions"><button className="button button-quiet" onClick={onBack}>← {lang === 'mr' ? 'मागे' : 'वापस'}</button><button className="button button-quiet" onClick={onSkip}>{lang === 'mr' ? 'वगळा' : 'छोड़ें'} →</button></div></section>;
}
