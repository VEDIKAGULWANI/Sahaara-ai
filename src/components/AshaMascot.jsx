export default function AshaMascot({ compact = false, className = '' }) {
  return <svg className={`asha-mascot ${compact ? 'compact' : ''} ${className}`} viewBox="0 0 260 260" role="img" aria-label="Smiling ASHA health worker illustration">
    <circle cx="130" cy="130" r="119" fill="#C8EAE8"/>
    <circle cx="35" cy="82" r="16" fill="#EAF6F6"/><path d="M35 73v18M26 82h18" stroke="#179396" strokeWidth="4" strokeLinecap="round"/>
    <circle cx="220" cy="113" r="13" fill="#fff"/><path d="M220 106v14M213 113h14" stroke="#F08090" strokeWidth="3.5" strokeLinecap="round"/>
    <circle cx="213" cy="190" r="9" fill="#EAF6F6"/><path d="M213 185v10M208 190h10" stroke="#179396" strokeWidth="2.5" strokeLinecap="round"/>
    <path d="M66 231c5-45 28-68 64-68s59 23 64 68" fill="#179396"/>
    <path d="M106 165l24 24 24-24" fill="#fff"/><path d="M130 189v42" stroke="#D2F0ED" strokeWidth="5"/>
    <path d="M96 164c3 19 12 29 34 29s31-10 34-29" fill="none" stroke="#134E4F" strokeWidth="5"/>
    <circle cx="130" cy="205" r="9" fill="#F08090" stroke="#fff" strokeWidth="4"/>
    <path d="M89 101c0-31 17-52 41-52s41 21 41 52v23c0 28-18 48-41 48s-41-20-41-48z" fill="#F3B887"/>
    <path d="M89 105c-5-37 13-61 42-61 26 0 43 19 41 51-9-2-15-9-19-18-16 16-38 22-64 19z" fill="#273538"/>
    <path d="M95 69c4-22 18-33 38-33 20 0 33 11 36 33z" fill="#fff" stroke="#d4dfdc" strokeWidth="3"/>
    <path d="M123 48h16M131 40v16" stroke="#F08090" strokeWidth="5" strokeLinecap="round"/>
    <path d="M109 113c4-4 9-4 13 0M139 113c4-4 9-4 13 0" fill="none" stroke="#273538" strokeWidth="3.5" strokeLinecap="round"/>
    <circle cx="104" cy="128" r="7" fill="#F08090" opacity=".7"/><circle cx="156" cy="128" r="7" fill="#F08090" opacity=".7"/>
    <path d="M116 136c8 10 20 10 28 0" fill="none" stroke="#8d443c" strokeWidth="3.5" strokeLinecap="round"/>
    <path d="M75 205l17-18 14 11-15 25" fill="#179396"/><path d="M185 205l-17-18-14 11 15 25" fill="#179396"/>
  </svg>;
}
