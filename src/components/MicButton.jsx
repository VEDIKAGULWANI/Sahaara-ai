import { languageOptions } from '../i18n/uiStrings.js';
export default function MicButton({ listening, disabled, onClick, lang, onLang, mode, onMode, t }) {
  return <section className="mic-panel"><div className="mic-options"><div className="segmented language-segment" aria-label={t.lang}>{languageOptions.map((item) => <button key={item.code} className={lang === item.code ? 'selected' : ''} aria-pressed={lang === item.code} onClick={() => onLang(item.code)}>{item.label}</button>)}</div>
      <div className="segmented"><button className={mode === 'quick' ? 'selected' : ''} onClick={() => onMode('quick')}>{t.modeQuick}</button><button className={mode === 'conversation' ? 'selected' : ''} onClick={() => onMode('conversation')}>{t.modeGuided}</button></div></div>
    <button className={`mic-button ${listening ? 'listening' : ''}`} disabled={disabled} onClick={onClick} aria-label={listening ? t.micStop : t.micStart}><span>{listening ? '■' : '🎙'}</span><small>{listening ? t.micStop : t.micStart}</small></button>
  </section>;
}
