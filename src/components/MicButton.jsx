export default function MicButton({ listening, disabled, onClick, lang, onLang, mode, onMode }) {
  return <section className="mic-panel">
    <div className="mic-options"><div className="segmented"><button className={lang === 'hi' ? 'selected' : ''} onClick={() => onLang('hi')}>हिंदी</button><button className={lang === 'mr' ? 'selected' : ''} onClick={() => onLang('mr')}>मराठी</button></div>
      <div className="segmented"><button className={mode === 'quick' ? 'selected' : ''} onClick={() => onMode('quick')}>Quick Dictation</button><button className={mode === 'conversation' ? 'selected' : ''} onClick={() => onMode('conversation')}>Guided Conversation</button></div></div>
    <button className={`mic-button ${listening ? 'listening' : ''}`} disabled={disabled} onClick={onClick} aria-label={listening ? 'Stop listening' : 'Start listening'}><span>{listening ? '■' : '🎙'}</span><small>{listening ? 'सुन रहा है…' : 'बोलने के लिए दबाएं'}</small></button>
  </section>;
}
