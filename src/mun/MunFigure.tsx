// Mun, the medic cat of the approved demo, drawn in JSX (Trusted Types forbid markup strings).
// Which props show is decided by mun.css from data-state.
import type { MunState } from "./mood";
import "./mun.css";

export function MunFigure({ state, blink }: { state: MunState; blink?: boolean }) {
  return (
    <span className="mun-figure" data-state={state} data-blink={blink || undefined}>
      <svg className="cat" viewBox="0 0 140 172" aria-hidden="true" focusable="false">
        <ellipse cx="70" cy="146" rx="44" ry="4" fill="rgba(0,0,0,.18)"/>
        <g className="rig">
          <path className="tail" d="M98 130C124 132 132 112 125 95C122 87 112 89 115 98C119 110 113 121 94 122Z" fill="#6e7786"/>
          <ellipse cx="70" cy="110" rx="36" ry="32" fill="#6e7786"/>
          <ellipse cx="44" cy="130" rx="14" ry="12" fill="#6e7786"/>
          <ellipse cx="96" cy="130" rx="14" ry="12" fill="#6e7786"/>
          <path d="M45 88Q70 78 95 88Q104 112 98 140H42Q36 112 45 88Z" fill="#fff" stroke="#94a3b8" strokeWidth="1.6"/>
          <path d="M57 84L70 112L83 84Z" fill="#14b8a6"/>
          <path d="M57 84L70 112L60 104L63 99L52 89ZM83 84L70 112L80 104L77 99L88 89Z" fill="#e8eef5" stroke="#94a3b8" strokeWidth="1.2" strokeLinejoin="round"/>
          <path d="M70 112V140" stroke="#94a3b8" strokeWidth="1.4"/>
          <circle cx="76" cy="122" r="2" fill="#94a3b8"/>
          <circle cx="76" cy="132" r="2" fill="#94a3b8"/>
          <path d="M52 90C48 110 52 122 60 122C66 122 68 116 67 110M88 90C92 104 90 112 88 118" stroke="#334155" strokeWidth="3" fill="none" strokeLinecap="round"/>
          <circle cx="88" cy="124" r="6.5" fill="#cbd5e1" stroke="#334155" strokeWidth="2.4"/>
          <g fill="#f3f1ed" stroke="rgba(0,0,0,.16)">
            <ellipse className="paw" cx="55" cy="141" rx="10" ry="6"/>
            <ellipse className="paw paw2" cx="85" cy="141" rx="10" ry="6"/>
          </g>
          <g className="mun-head">
            <path d="M70 28C96 28 108 44 108 62C108 80 92 90 70 90C48 90 32 80 32 62C32 44 44 28 70 28Z" fill="#6e7786"/>
            <g fill="#6e7786" stroke="rgba(0,0,0,.16)" strokeWidth="1.1">
              <path d="M38 45C36 34 43 27.5 53 29C57.5 30 59 33 57 36C51 35 45 38 41.5 47Z"/>
              <path d="M102 45C104 34 97 27.5 87 29C82.5 30 81 33 83 36C89 35 95 38 98.5 47Z"/>
            </g>
            <path d="M66.5 33Q70 29.5 73.5 33L77 52Q80 60 88 64Q96 72 90 80Q80 90 70 90Q60 90 50 80Q44 72 52 64Q60 60 63 52Z" fill="#f3f1ed"/>
            <path d="M58 68Q64 62.5 70 64.5Q76 62.5 82 68Q84 75 78 77.5Q73 73.5 70 73.5Q67 73.5 62 77.5Q56 75 58 68Z" fill="#6e7786"/>
            <path d="M36 42Q70 22 104 42" stroke="#334155" strokeWidth="4.5" fill="none" strokeLinecap="round"/>
            <circle cx="70" cy="32" r="10" fill="#dbeafe" stroke="#334155" strokeWidth="2.4"/>
            <circle cx="70" cy="32" r="3" fill="#334155"/>
            <path d="M63 29Q65 25 69 25" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round"/>
            <g className="eyes">
              <ellipse cx="55" cy="56" rx="8.5" ry="9" fill="#e3a63c"/>
              <ellipse cx="85" cy="56" rx="8.5" ry="9" fill="#e3a63c"/>
              <g className="pupils">
                <ellipse cx="55" cy="56" rx="3.4" ry="6.5" fill="#111"/>
                <ellipse cx="85" cy="56" rx="3.4" ry="6.5" fill="#111"/>
                <circle cx="58" cy="52" r="2.2" fill="#fff"/>
                <circle cx="88" cy="52" r="2.2" fill="#fff"/>
              </g>
            </g>
            <g className="happy" stroke="#2a2030" strokeWidth="2.6" fill="none" strokeLinecap="round">
              <path d="M47 58Q55 49 63 58M77 58Q85 49 93 58"/>
            </g>
            <g className="shut" stroke="#2a2030" strokeWidth="2.6" fill="none" strokeLinecap="round">
              <path d="M47 56Q55 63 63 56M77 56Q85 63 93 56"/>
            </g>
            <path d="M65.5 64H74.5L70 69.5Z" fill="#4b505a"/>
            <ellipse className="open" cx="70" cy="75" rx="4.5" ry="4" fill="#7a2a3a"/>
            <path d="M70 69.5Q66 76 62 73M70 69.5Q74 76 78 73" stroke="#2a2030" strokeWidth="1.8" fill="none" strokeLinecap="round"/>
            <path d="M58 70L28 64M58 73L29 78M82 70L112 64M82 73L111 78" stroke="#94a3b8" strokeWidth="1.2" fill="none" strokeLinecap="round"/>
          </g>
          <g className="scope">
            <path d="M58 112C36 118 20 108 16 92" stroke="#334155" strokeWidth="3" fill="none" strokeLinecap="round"/>
            <circle cx="16" cy="88" r="9" fill="#cbd5e1" stroke="#334155" strokeWidth="2.6"/>
            <circle cx="24" cy="100" r="9" fill="#f3f1ed" stroke="#0003"/>
          </g>
          <g className="chart">
            <rect x="46" y="100" width="48" height="38" rx="4" fill="#b98552" stroke="#7c5530" strokeWidth="1.6"/>
            <rect x="51" y="106" width="38" height="28" fill="#fff"/>
            <rect x="61" y="97" width="18" height="8" rx="2" fill="#94a3b8"/>
            <path d="M55 113H85M55 120H85M55 127H74" stroke="#94a3b8" strokeWidth="2"/>
            <g fill="#f3f1ed" stroke="#0003">
              <circle cx="47" cy="124" r="7"/>
              <circle cx="93" cy="124" r="7"/>
            </g>
          </g>
        </g>
        <g className="p p-temp">
          <path d="M72 74L100 86" stroke="#e2e8f0" strokeWidth="6" strokeLinecap="round"/>
          <path d="M76 76L98 85" stroke="#ef4444" strokeWidth="2" strokeLinecap="round"/>
        </g>
        <g className="p p-pen">
          <path d="M94 122L112 98" stroke="#0369a1" strokeWidth="5" strokeLinecap="round"/>
          <path d="M94 122l-3 5" stroke="#0f172a" strokeWidth="2"/>
        </g>
        <g className="p p-torch">
          <path className="beam" d="M30 108L-30 78V128Z" fill="#fde68a" opacity=".55"/>
          <rect x="28" y="103" width="24" height="10" rx="3" fill="#475569"/>
          <circle cx="50" cy="112" r="8" fill="#f3f1ed" stroke="#0003"/>
        </g>
        <g className="p p-heart">
          <path d="M116 62c-6-12-24-4-14 9l14 13 14-13c10-13-8-21-14-9z" fill="#f43f5e"/>
        </g>
        <g className="p p-wash">
          <g fill="#f3f1ed" stroke="#0003">
            <circle cx="64" cy="116" r="9"/>
            <circle cx="76" cy="116" r="9"/>
          </g>
          <g fill="#e0f2fe" stroke="#38bdf8">
            <circle cx="50" cy="104" r="5"/>
            <circle cx="92" cy="100" r="7"/>
            <circle cx="86" cy="126" r="4"/>
            <circle cx="56" cy="128" r="6"/>
          </g>
        </g>
        <g className="cart">
          <path d="M24 146H116V152H24Z" fill="#cbd5e1" stroke="#475569" strokeWidth="1.6"/>
          <path d="M116 148L130 112H138" stroke="#475569" strokeWidth="3" fill="none" strokeLinecap="round"/>
          <rect x="62" y="146" width="16" height="6" fill="#14b8a6"/>
          <g className="wheel" style={{ transformOrigin: "40px 160px" }}>
            <circle cx="40" cy="160" r="9" fill="#334155"/>
            <path d="M34 160H46M40 154V166" stroke="#e2e8f0" strokeWidth="2"/>
          </g>
          <g className="wheel" style={{ transformOrigin: "100px 160px" }}>
            <circle cx="100" cy="160" r="9" fill="#334155"/>
            <path d="M94 160H106M100 154V166" stroke="#e2e8f0" strokeWidth="2"/>
          </g>
        </g>
      </svg>
    </span>
  );
}
