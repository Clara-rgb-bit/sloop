export type HumanRoleKey =
  | 'clara'
  | 'pm'
  | 'dev-lead'
  | 'dev-eng'
  | 'qa-lead'
  | 'qa-eng'
  | 'artist'
  | 'a11y'
  | 'perf'
  | 'ops'
  | 'sec';

export type HumanPosture = 'standing' | 'walking' | 'seated' | 'gesturing';

interface HumanCharacter3DProps {
  role: HumanRoleKey;
  posture?: HumanPosture;
  className?: string;
}

interface RoleAppearance {
  skinLight: string;
  skinMid: string;
  skinShadow: string;
  hairLight: string;
  hairMid: string;
  hairDark: string;
  hairStyle:
    | 'wavy-long'
    | 'short-parted'
    | 'short-hoodie'
    | 'ponytail'
    | 'curly'
    | 'bob'
    | 'cap'
    | 'hardhat';
  topLight: string;
  topMid: string;
  topDark: string;
  innerShirt?: string;
  bottomLight: string;
  bottomDark: string;
  shoeColor: string;
  shoeSole: string;
  isSkirt?: boolean;
  isHoodie?: boolean;
  hasBlazer?: boolean;
  hasVest?: boolean;
  hasGlasses?: boolean;
  hasHeadphones?: boolean;
  hasScarf?: boolean;
  prop?: 'tablet' | 'clipboard' | 'magnifier' | 'badge' | 'none';
}

const ROLE_APPEARANCES: Record<HumanRoleKey, RoleAppearance> = {
  clara: {
    skinLight: '#f8dac4',
    skinMid: '#eabca0',
    skinShadow: '#be8b6d',
    hairLight: '#9c6844',
    hairMid: '#683f24',
    hairDark: '#3b2111',
    hairStyle: 'wavy-long',
    topLight: '#ffffff',
    topMid: '#e2e8f0',
    topDark: '#94a3b8',
    bottomLight: '#283c59',
    bottomDark: '#131f33',
    shoeColor: '#1a202c',
    shoeSole: '#0f172a',
    isSkirt: true,
    prop: 'tablet',
  },
  pm: {
    skinLight: '#f5d5be',
    skinMid: '#e4b89a',
    skinShadow: '#b88a6d',
    hairLight: '#3c4352',
    hairMid: '#212631',
    hairDark: '#10131a',
    hairStyle: 'short-parted',
    topLight: '#31496b',
    topMid: '#1f324d',
    topDark: '#121d2e',
    innerShirt: '#f8fafc',
    bottomLight: '#273040',
    bottomDark: '#131821',
    shoeColor: '#f1f5f9',
    shoeSole: '#cbd5e1',
    hasBlazer: true,
    prop: 'tablet',
  },
  'dev-lead': {
    skinLight: '#f0ccb2',
    skinMid: '#ddb090',
    skinShadow: '#b18365',
    hairLight: '#383e4a',
    hairMid: '#1c2029',
    hairDark: '#0e1117',
    hairStyle: 'short-hoodie',
    topLight: '#334663',
    topMid: '#1f2d42',
    topDark: '#111926',
    innerShirt: '#334155',
    bottomLight: '#242b38',
    bottomDark: '#11161f',
    shoeColor: '#334155',
    shoeSole: '#1e293b',
    isHoodie: true,
    hasGlasses: true,
    hasHeadphones: true,
    prop: 'none',
  },
  'dev-eng': {
    skinLight: '#f6d6c0',
    skinMid: '#e5b99d',
    skinShadow: '#b98b6f',
    hairLight: '#6b4935',
    hairMid: '#412b1e',
    hairDark: '#23160f',
    hairStyle: 'ponytail',
    topLight: '#a6b0bf',
    topMid: '#7d8796',
    topDark: '#4f5763',
    bottomLight: '#2b3445',
    bottomDark: '#151b26',
    shoeColor: '#e2e8f0',
    shoeSole: '#94a3b8',
    isHoodie: true,
    prop: 'none',
  },
  'qa-lead': {
    skinLight: '#f3d1b7',
    skinMid: '#e1b495',
    skinShadow: '#b58668',
    hairLight: '#3d4250',
    hairMid: '#222630',
    hairDark: '#11141c',
    hairStyle: 'hardhat',
    topLight: '#354863',
    topMid: '#213045',
    topDark: '#121b29',
    innerShirt: '#f8fafc',
    bottomLight: '#262d38',
    bottomDark: '#12161f',
    shoeColor: '#3f4857',
    shoeSole: '#1e242e',
    hasVest: true,
    prop: 'clipboard',
  },
  'qa-eng': {
    skinLight: '#efc9ae',
    skinMid: '#dcad8e',
    skinShadow: '#b08264',
    hairLight: '#3f3a36',
    hairMid: '#211e1c',
    hairDark: '#100f0e',
    hairStyle: 'short-parted',
    topLight: '#4c525c',
    topMid: '#333840',
    topDark: '#1d2026',
    bottomLight: '#252b36',
    bottomDark: '#12161d',
    shoeColor: '#334155',
    shoeSole: '#1e293b',
    hasGlasses: true,
    prop: 'magnifier',
  },
  artist: {
    skinLight: '#fce0cc',
    skinMid: '#efc2a6',
    skinShadow: '#c59072',
    hairLight: '#c07a52',
    hairMid: '#8a4f32',
    hairDark: '#4f2818',
    hairStyle: 'wavy-long',
    topLight: '#f472b6',
    topMid: '#db2777',
    topDark: '#9d174d',
    innerShirt: '#fff7ed',
    bottomLight: '#312e46',
    bottomDark: '#1b1829',
    shoeColor: '#271e30',
    shoeSole: '#f8fafc',
    isSkirt: true,
    hasBlazer: true,
    prop: 'tablet',
  },
  a11y: {
    skinLight: '#f0cab0',
    skinMid: '#ddae8f',
    skinShadow: '#b08163',
    hairLight: '#524339',
    hairMid: '#2e251f',
    hairDark: '#181310',
    hairStyle: 'curly',
    topLight: '#1d7d82',
    topMid: '#12565c',
    topDark: '#0a3338',
    bottomLight: '#283142',
    bottomDark: '#131924',
    shoeColor: '#3b475c',
    shoeSole: '#1e293b',
    hasGlasses: true,
    hasScarf: true,
    prop: 'none',
  },
  perf: {
    skinLight: '#f6d6c0',
    skinMid: '#e6ba9e',
    skinShadow: '#ba8d70',
    hairLight: '#404554',
    hairMid: '#20232b',
    hairDark: '#0f1117',
    hairStyle: 'bob',
    topLight: '#343d4d',
    topMid: '#202733',
    topDark: '#11161f',
    innerShirt: '#e2e8f0',
    bottomLight: '#949eab',
    bottomDark: '#5f6975',
    shoeColor: '#f1f5f9',
    shoeSole: '#cbd5e1',
    hasBlazer: true,
    prop: 'none',
  },
  ops: {
    skinLight: '#edc6aa',
    skinMid: '#d9aa8b',
    skinShadow: '#ad7f61',
    hairLight: '#3c404a',
    hairMid: '#202329',
    hairDark: '#101217',
    hairStyle: 'short-hoodie',
    topLight: '#4a525c',
    topMid: '#31373e',
    topDark: '#1c2026',
    bottomLight: '#383f38',
    bottomDark: '#1d211d',
    shoeColor: '#252a33',
    shoeSole: '#12151a',
    isHoodie: true,
    hasHeadphones: true,
    prop: 'none',
  },
  sec: {
    skinLight: '#eec7ac',
    skinMid: '#daab8c',
    skinShadow: '#ae8062',
    hairLight: '#353c4a',
    hairMid: '#1b2029',
    hairDark: '#0e1117',
    hairStyle: 'cap',
    topLight: '#283d5c',
    topMid: '#192940',
    topDark: '#0e1826',
    bottomLight: '#1e2c42',
    bottomDark: '#0e1624',
    shoeColor: '#161b24',
    shoeSole: '#0a0d12',
    prop: 'badge',
  },
};

/**
 * Semi-realistic 3D-shaded normal human figurine:
 * Sculpted anatomical limbs, tailored clothing depth, multi-stop 3D spherical/cylindrical
 * lighting gradients, rim highlights, and articulated walking/seated/gesturing animations.
 */
export function HumanCharacter3D({
  role,
  posture = 'standing',
  className = '',
}: HumanCharacter3DProps) {
  const a = ROLE_APPEARANCES[role];
  const uid = `h3d-${role}`;
  const isWalking = posture === 'walking';
  const isSeated = posture === 'seated';
  const isGesturing = posture === 'gesturing';

  return (
    <svg
      viewBox="0 0 84 136"
      className={`human-3d-svg posture-${posture} role-${role}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${uid}-skin`} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor={a.skinLight} />
          <stop offset="55%" stopColor={a.skinMid} />
          <stop offset="100%" stopColor={a.skinShadow} />
        </radialGradient>

        <linearGradient id={`${uid}-hair`} x1="18%" y1="0%" x2="88%" y2="100%">
          <stop offset="0%" stopColor={a.hairLight} />
          <stop offset="48%" stopColor={a.hairMid} />
          <stop offset="100%" stopColor={a.hairDark} />
        </linearGradient>

        <linearGradient id={`${uid}-top`} x1="12%" y1="0%" x2="92%" y2="100%">
          <stop offset="0%" stopColor={a.topLight} />
          <stop offset="52%" stopColor={a.topMid} />
          <stop offset="100%" stopColor={a.topDark} />
        </linearGradient>

        <linearGradient id={`${uid}-bottom`} x1="15%" y1="0%" x2="90%" y2="100%">
          <stop offset="0%" stopColor={a.bottomLight} />
          <stop offset="100%" stopColor={a.bottomDark} />
        </linearGradient>

        <radialGradient id={`${uid}-shadow`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(0, 0, 0, 0.72)" />
          <stop offset="62%" stopColor="rgba(0, 0, 0, 0.28)" />
          <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
        </radialGradient>
      </defs>

      {/* Soft ground contact shadow */}
      <ellipse
        cx="42"
        cy={isSeated ? 122 : 128}
        rx={isSeated ? 21 : 19}
        ry="5.5"
        fill={`url(#${uid}-shadow)`}
        className="human-3d-contact-shadow"
      />

      <g
        className={`human-3d-body${isWalking ? ' is-walking' : ''}${isSeated ? ' is-seated' : ''}`}
        transform={isSeated ? 'translate(0, 7)' : undefined}
      >
        {/* ===== SCULPTED LEGS & SHOES ===== */}
        {isSeated ? (
          <g className="human-3d-legs-seated">
            <path
              d="M 33 78 L 46 78 C 52 80 57 86 58 92 L 50 95 L 33 88 Z"
              fill={`url(#${uid}-bottom)`}
            />
            <path
              d="M 50 90 L 58 92 L 55 114 L 48 114 Z"
              fill={a.bottomDark}
            />
            <path
              d="M 39 87 L 48 90 L 45 115 L 38 115 Z"
              fill={`url(#${uid}-bottom)`}
            />
            <path d="M 48 113 L 61 115 L 60 119 L 47 119 Z" fill={a.shoeColor} />
            <path d="M 38 114 L 51 116 L 50 120 L 37 120 Z" fill={a.shoeColor} />
          </g>
        ) : (
          <g className="human-3d-legs-standing">
            {/* Back / Left Leg */}
            <g className="human-leg human-leg-left">
              {a.isSkirt ? (
                <>
                  <path
                    d="M 35 80 L 41 80 L 39 102 L 38 120 L 33 120 L 34 102 Z"
                    fill="#1f2735"
                  />
                  <path
                    d="M 32 119 L 43 121 L 43 125 L 31 125 Z"
                    fill={a.shoeColor}
                  />
                </>
              ) : (
                <>
                  <path
                    d="M 32 76 L 41 76 L 40 100 L 39 120 L 32 120 L 31 100 Z"
                    fill={`url(#${uid}-bottom)`}
                  />
                  <path
                    d="M 31 119 L 43 120 C 44 122 44 124 42 125 L 30 125 Z"
                    fill={a.shoeColor}
                  />
                  <rect x="30" y="124" width="13" height="1.8" rx="0.9" fill={a.shoeSole} />
                </>
              )}
            </g>

            {/* Front / Right Leg */}
            <g className="human-leg human-leg-right">
              {a.isSkirt ? (
                <>
                  <path
                    d="M 43 80 L 49 80 L 50 102 L 51 120 L 46 120 L 44 102 Z"
                    fill="#2a3447"
                  />
                  <path
                    d="M 45 119 L 56 121 L 56 125 L 44 125 Z"
                    fill={a.shoeColor}
                  />
                </>
              ) : (
                <>
                  <path
                    d="M 43 76 L 52 76 L 52 100 L 51 120 L 44 120 L 43 100 Z"
                    fill={`url(#${uid}-bottom)`}
                  />
                  <path
                    d="M 43 119 L 56 120 C 57 122 57 124 55 125 L 43 125 Z"
                    fill={a.shoeColor}
                  />
                  <rect x="43" y="124" width="13" height="1.8" rx="0.9" fill={a.shoeSole} />
                </>
              )}
            </g>
          </g>
        )}

        {/* ===== SCULPTED BACK ARM ===== */}
        <g className="human-arm human-arm-back">
          {isSeated ? (
            <path
              d="M 33 44 L 46 55 L 57 60 L 55 66 L 42 61 L 29 50 Z"
              fill={a.topDark}
            />
          ) : (
            <path
              d="M 31 42 C 25 46 23 56 24 67 L 25 76 L 31 76 L 31 66 L 33 50 Z"
              fill={a.topDark}
            />
          )}
          <ellipse
            cx={isSeated ? 58 : 28}
            cy={isSeated ? 64 : 78}
            rx="3.2"
            ry="3.6"
            fill={`url(#${uid}-skin)`}
          />
        </g>

        {/* ===== SCULPTED TORSO & TAILORED CLOTHING ===== */}
        <g className="human-3d-torso">
          {/* Neck with collarbone shadow */}
          <path d="M 38 32 L 46 32 L 47 41 L 37 41 Z" fill={a.skinShadow} />

          {role === 'clara' ? (
            <>
              {/* Tailored white blouse with soft darts */}
              <path
                d="M 31 41 C 33 38 51 38 53 41 L 51 64 L 33 64 Z"
                fill={`url(#${uid}-top)`}
                stroke="rgba(255,255,255,0.3)"
                strokeWidth="0.6"
              />
              <polygon points="38,39 42,48 46,39" fill={`url(#${uid}-skin)`} />
              <line x1="42" y1="48" x2="42" y2="63" stroke="rgba(148,163,184,0.45)" strokeWidth="0.8" />
              {/* Fitted navy pencil skirt */}
              <path
                d="M 33 63 L 51 63 L 52 88 L 32 88 Z"
                fill={`url(#${uid}-bottom)`}
                stroke="rgba(56,189,248,0.18)"
                strokeWidth="0.6"
              />
              {/* Thin belt */}
              <rect x="33" y="62" width="18" height="2.4" rx="1" fill="#0f172a" />
            </>
          ) : (
            <>
              {/* Sculpted shoulders & torso */}
              <path
                d="M 28 43 C 31 38 53 38 56 43 L 53 78 L 31 78 Z"
                fill={`url(#${uid}-top)`}
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="0.6"
              />
              {/* Blazer lapels + white tee */}
              {a.hasBlazer && (
                <>
                  <polygon
                    points="38,40 46,40 45,74 39,74"
                    fill={a.innerShirt ?? '#f8fafc'}
                  />
                  <polygon points="34,40 39,40 39,58 35,52" fill={a.topLight} opacity="0.85" />
                  <polygon points="50,40 45,40 45,58 49,52" fill={a.topDark} opacity="0.85" />
                </>
              )}
              {/* Inspector vest over white polo */}
              {a.hasVest && (
                <>
                  <polygon points="37,40 47,40 45,49 39,49" fill={a.innerShirt ?? '#f8fafc'} />
                  <rect x="33" y="60" width="6" height="6" rx="1" fill="rgba(255,255,255,0.08)" />
                  <rect x="45" y="60" width="6" height="6" rx="1" fill="rgba(255,255,255,0.08)" />
                </>
              )}
              {/* Hoodie hood collar & drawstrings */}
              {a.isHoodie && (
                <>
                  <path
                    d="M 35 40 Q 42 46 49 40"
                    fill="none"
                    stroke={a.topLight}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <line x1="39.5" y1="44" x2="39" y2="54" stroke="rgba(226,232,240,0.45)" strokeWidth="0.9" />
                  <line x1="44.5" y1="44" x2="45" y2="54" stroke="rgba(226,232,240,0.45)" strokeWidth="0.9" />
                </>
              )}
              {/* Security uniform belt, badge & epaulettes */}
              {role === 'sec' && (
                <>
                  <rect x="31" y="70" width="22" height="4" fill="#0b0f17" />
                  <rect x="40" y="70.5" width="4" height="3" fill="#cbd5e1" />
                  <circle cx="47.5" cy="50" r="2.3" fill="#f5c16c" stroke="#b45309" strokeWidth="0.6" />
                  <line x1="29" y1="41" x2="35" y2="40" stroke="#94a3b8" strokeWidth="1.4" />
                  <line x1="49" y1="40" x2="55" y2="41" stroke="#94a3b8" strokeWidth="1.4" />
                </>
              )}
              {/* Accessibility Specialist teal knit scarf */}
              {a.hasScarf && (
                <g>
                  <path
                    d="M 32 40 Q 42 48 52 40 L 50 48 Q 42 54 34 48 Z"
                    fill="#22b8cf"
                    stroke="#0e7490"
                    strokeWidth="0.8"
                  />
                  <path d="M 34 46 L 32 60 L 38 61 L 39 48 Z" fill="#1598ad" />
                </g>
              )}
            </>
          )}
        </g>

        {/* ===== SCULPTED FRONT ARM & ROLE PROPS ===== */}
        <g
          className={`human-arm human-arm-front${isGesturing ? ' is-gesturing' : ''}${isSeated ? ' is-typing' : ''}`}
        >
          {isGesturing ? (
            <>
              <path
                d="M 52 42 L 62 36 L 69 27 L 64 23 L 57 31 L 49 38 Z"
                fill={`url(#${uid}-top)`}
              />
              <ellipse cx="68" cy="24" rx="3.2" ry="3.4" fill={`url(#${uid}-skin)`} />
            </>
          ) : isSeated ? (
            <>
              <path
                d="M 52 44 L 58 56 L 67 61 L 64 66 L 53 61 L 47 49 Z"
                fill={`url(#${uid}-top)`}
              />
              <ellipse cx="67" cy="64" rx="3.2" ry="3.4" fill={`url(#${uid}-skin)`} />
            </>
          ) : a.prop === 'tablet' || a.prop === 'clipboard' ? (
            <>
              <path
                d="M 53 42 C 58 47 59 56 56 62 L 46 65 L 45 59 L 52 57 L 50 47 Z"
                fill={`url(#${uid}-top)`}
              />
              <ellipse cx="45" cy="62" rx="3.2" ry="3.4" fill={`url(#${uid}-skin)`} />
            </>
          ) : (
            <>
              <path
                d="M 53 42 C 58 47 59 57 58 68 L 57 77 L 51 77 L 52 67 L 50 50 Z"
                fill={`url(#${uid}-top)`}
              />
              <ellipse cx="54" cy="79" rx="3.2" ry="3.6" fill={`url(#${uid}-skin)`} />
            </>
          )}

          {/* Props */}
          {a.prop === 'tablet' && !isSeated && (
            <g transform="translate(36, 56) rotate(-10)">
              <rect
                x="0"
                y="0"
                width="17"
                height="12.5"
                rx="2"
                fill="#162030"
                stroke="#38bdf8"
                strokeWidth="1"
              />
              <line x1="3" y1="4.2" x2="13" y2="4.2" stroke="#67e8f9" strokeWidth="1.2" />
              <line x1="3" y1="8.2" x2="10.5" y2="8.2" stroke="#34d399" strokeWidth="1.1" />
            </g>
          )}

          {a.prop === 'clipboard' && (
            <g transform="translate(43, 54) rotate(8)">
              <rect
                x="0"
                y="0"
                width="14.5"
                height="18.5"
                rx="2"
                fill="#f8fafc"
                stroke="#64748b"
                strokeWidth="1.2"
              />
              <rect x="4" y="-2" width="6.5" height="3" rx="1" fill="#475569" />
              <line x1="3" y1="5.5" x2="11.5" y2="5.5" stroke="#10b981" strokeWidth="1.5" />
              <line x1="3" y1="9.5" x2="11.5" y2="9.5" stroke="#f59e0b" strokeWidth="1.5" />
              <line x1="3" y1="13.5" x2="9.5" y2="13.5" stroke="#ef4444" strokeWidth="1.5" />
            </g>
          )}

          {a.prop === 'magnifier' && (
            <g transform={isSeated ? 'translate(58, 46)' : 'translate(50, 56)'}>
              <line x1="0" y1="10" x2="5" y2="5" stroke="#475569" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx="9.5" cy="1" r="6" fill="rgba(56, 189, 248, 0.28)" stroke="#cbd5e1" strokeWidth="1.7" />
            </g>
          )}
        </g>

        {/* ===== 3D SCULPTED HEAD, HAIR & FACIAL DETAILS ===== */}
        <g className="human-3d-head">
          {/* Back hair volumes */}
          {a.hairStyle === 'wavy-long' && (
            <path
              d="M 29 19 C 25 29 25 42 30 50 C 34 52 50 52 54 49 C 59 41 59 29 55 19 Z"
              fill={`url(#${uid}-hair)`}
            />
          )}
          {a.hairStyle === 'bob' && (
            <path
              d="M 30 19 C 28 28 29 36 32 40 L 52 40 C 55 36 56 28 54 19 Z"
              fill={`url(#${uid}-hair)`}
            />
          )}
          {a.hairStyle === 'ponytail' && (
            <path
              d="M 30 24 C 23 28 22 39 26 45 L 32 40 Z"
              fill={`url(#${uid}-hair)`}
            />
          )}

          {/* Ears */}
          <ellipse cx="32" cy="23.5" rx="2" ry="3" fill={a.skinShadow} />
          <ellipse cx="52" cy="23.5" rx="2" ry="3" fill={a.skinShadow} />

          {/* Sculpted face with jawline */}
          <path
            d="M 32.5 21 C 32.5 13 51.5 13 51.5 21 C 51.5 29 47.5 34.5 42 34.8 C 36.5 34.5 32.5 29 32.5 21 Z"
            fill={`url(#${uid}-skin)`}
          />

          {/* Subtle eyebrows, eyes with specular catchlight, nose & mouth */}
          <path d="M 36.5 20.4 Q 38.5 19.6 40.2 20.3" fill="none" stroke={a.hairDark} strokeWidth="0.85" strokeLinecap="round" />
          <path d="M 43.8 20.3 Q 45.5 19.6 47.5 20.4" fill="none" stroke={a.hairDark} strokeWidth="0.85" strokeLinecap="round" />
          <circle cx="38.4" cy="22.8" r="1.2" fill="#1a202c" />
          <circle cx="45.6" cy="22.8" r="1.2" fill="#1a202c" />
          <circle cx="38" cy="22.4" r="0.38" fill="#ffffff" />
          <circle cx="45.2" cy="22.4" r="0.38" fill="#ffffff" />
          <path d="M 42 23.8 L 41.4 26.2 L 42.6 26.5" fill="none" stroke={a.skinShadow} strokeWidth="0.7" strokeLinecap="round" />
          <path d="M 39.8 29.2 Q 42 30.4 44.2 29.2" fill="none" stroke="#9e6d57" strokeWidth="0.9" strokeLinecap="round" />

          {/* Glasses */}
          {a.hasGlasses && (
            <g stroke="#1e293b" strokeWidth="1.2" fill="rgba(226, 232, 240, 0.16)">
              <rect x="34.8" y="20.4" width="6.2" height="4.4" rx="1.4" />
              <rect x="43" y="20.4" width="6.2" height="4.4" rx="1.4" />
              <line x1="41" y1="22.4" x2="43" y2="22.4" />
            </g>
          )}

          {/* Hair Top / Headgear */}
          {a.hairStyle === 'hardhat' ? (
            <g>
              <path
                d="M 30 19.5 C 30 8.5 54 8.5 54 19.5 Z"
                fill="#facc15"
                stroke="#ca8a04"
                strokeWidth="1"
              />
              <path d="M 36 11 Q 42 9.5 48 11" fill="none" stroke="#fef08a" strokeWidth="1.5" strokeLinecap="round" />
              <rect x="28" y="18" width="29" height="3.2" rx="1.5" fill="#eab308" />
            </g>
          ) : a.hairStyle === 'cap' ? (
            <g>
              <path
                d="M 31 19.5 C 31 9.5 53 9.5 53 19.5 Z"
                fill="#18273d"
                stroke="#334155"
                strokeWidth="0.9"
              />
              <path d="M 30 18.5 L 56 18.5 L 54 21.5 L 30 20.5 Z" fill="#0f172a" />
              <circle cx="42" cy="14.5" r="1.6" fill="#f5c16c" />
            </g>
          ) : a.hairStyle === 'curly' ? (
            <g fill={`url(#${uid}-hair)`}>
              <circle cx="35" cy="13.5" r="5" />
              <circle cx="42" cy="11.5" r="5.6" />
              <circle cx="49" cy="13.5" r="5" />
              <circle cx="32" cy="18.5" r="3.8" />
              <circle cx="52" cy="18.5" r="3.8" />
            </g>
          ) : (
            <path
              d="M 31 20.5 C 31 8.5 53 8.5 53 20.5 C 48 15 37 14.5 31 20.5 Z"
              fill={`url(#${uid}-hair)`}
            />
          )}

          {/* Over-ear headphones / headset */}
          {a.hasHeadphones && (
            <g>
              <path
                d="M 31 21.5 C 31 9 53 9 53 21.5"
                fill="none"
                stroke="#334155"
                strokeWidth="2.3"
              />
              <rect x="29" y="19" width="3.8" height="7" rx="1.8" fill="#1e293b" stroke="#38bdf8" strokeWidth="0.7" />
              <rect x="51.2" y="19" width="3.8" height="7" rx="1.8" fill="#1e293b" stroke="#38bdf8" strokeWidth="0.7" />
            </g>
          )}
        </g>
      </g>
    </svg>
  );
}
