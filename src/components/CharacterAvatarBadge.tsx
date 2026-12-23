import type { HumanRoleKey } from './HumanCharacter3D';

export type AvatarAccent = 'cyan' | 'violet' | 'emerald' | 'amber';

export interface CharacterAvatarBadgeProps {
  roleKey: HumanRoleKey;
  accent: AvatarAccent;
  label: string;
  className?: string;
}

interface RoleBadgePalette {
  rim: string;
  glow: string;
  bgTop: string;
  bgBottom: string;
  hair: string;
  skin: string;
  outfit: string;
  detail: string;
  monogram: string;
  hasGlasses?: boolean;
  hasHeadset?: boolean;
  hasHardhat?: boolean;
  hasShield?: boolean;
  longHair?: boolean;
}

const ACCENT_RIMS: Record<AvatarAccent, { rim: string; glow: string }> = {
  cyan: { rim: '#38bdf8', glow: 'rgba(56, 189, 248, 0.35)' },
  violet: { rim: '#a78bfa', glow: 'rgba(167, 139, 250, 0.35)' },
  emerald: { rim: '#34d399', glow: 'rgba(52, 211, 153, 0.35)' },
  amber: { rim: '#fbbf24', glow: 'rgba(251, 191, 36, 0.35)' },
};

const ROLE_PALETTES: Record<HumanRoleKey, Omit<RoleBadgePalette, 'rim' | 'glow'>> = {
  clara: {
    bgTop: '#0f2738',
    bgBottom: '#08131f',
    hair: '#7c4d2f',
    skin: '#f4ceb2',
    outfit: '#e2e8f0',
    detail: '#38bdf8',
    monogram: 'CL',
    longHair: true,
  },
  pm: {
    bgTop: '#1f1938',
    bgBottom: '#0d0c1d',
    hair: '#252b38',
    skin: '#eec4a8',
    outfit: '#31496b',
    detail: '#a78bfa',
    monogram: 'PM',
  },
  'dev-lead': {
    bgTop: '#0e2436',
    bgBottom: '#07111d',
    hair: '#1e2430',
    skin: '#e7bc9e',
    outfit: '#263a54',
    detail: '#22d3ee',
    monogram: 'DL',
    hasGlasses: true,
    hasHeadset: true,
  },
  'dev-eng': {
    bgTop: '#0f2334',
    bgBottom: '#08121e',
    hair: '#4a3122',
    skin: '#efc7ab',
    outfit: '#1d4d6b',
    detail: '#38bdf8',
    monogram: 'DE',
    hasHeadset: true,
  },
  'qa-lead': {
    bgTop: '#0c2924',
    bgBottom: '#071513',
    hair: '#3b251c',
    skin: '#f0c8ad',
    outfit: '#1d5e52',
    detail: '#34d399',
    monogram: 'QL',
    hasGlasses: true,
  },
  'qa-eng': {
    bgTop: '#0d2621',
    bgBottom: '#071412',
    hair: '#2d2420',
    skin: '#ecc2a6',
    outfit: '#1b5349',
    detail: '#10b981',
    monogram: 'QE',
    longHair: true,
  },
  ops: {
    bgTop: '#2b200e',
    bgBottom: '#151008',
    hair: '#292524',
    skin: '#e8bc9f',
    outfit: '#b45309',
    detail: '#fbbf24',
    monogram: 'OP',
    hasHardhat: true,
  },
  artist: {
    bgTop: '#31152c',
    bgBottom: '#170a18',
    hair: '#9a5838',
    skin: '#f6d2ba',
    outfit: '#db2777',
    detail: '#f472b6',
    monogram: 'AR',
    longHair: true,
  },
  a11y: {
    bgTop: '#0d2825',
    bgBottom: '#071413',
    hair: '#4b3428',
    skin: '#f2ccb2',
    outfit: '#166558',
    detail: '#34d399',
    monogram: 'A11Y',
    hasGlasses: true,
    longHair: true,
  },
  perf: {
    bgTop: '#0d2434',
    bgBottom: '#07121b',
    hair: '#1f2937',
    skin: '#ebc1a4',
    outfit: '#1e4b6e',
    detail: '#38bdf8',
    monogram: 'PF',
  },
  sec: {
    bgTop: '#1e1635',
    bgBottom: '#0d0a1a',
    hair: '#18181b',
    skin: '#e5baa0',
    outfit: '#312e81',
    detail: '#c084fc',
    monogram: 'SC',
    hasShield: true,
  },
};

/**
 * Lightweight inline SVG 3D-styled character emblem replacing the legacy 366KB 2D PNG portraits.
 * Renders a crisp obsidian coin with role-colored metallic rim, 3D specular highlight,
 * and stylized bust silhouette matching each character's 3D rig identity.
 */
export function CharacterAvatarBadge({
  roleKey,
  accent,
  label,
  className,
}: CharacterAvatarBadgeProps) {
  const rimColors = ACCENT_RIMS[accent];
  const palette = ROLE_PALETTES[roleKey];
  const gradBgId = `avatar-bg-${roleKey}-${accent}`;
  const gradShineId = `avatar-shine-${roleKey}-${accent}`;

  return (
    <svg
      role="img"
      aria-label={label}
      data-testid={`avatar-badge-${roleKey}`}
      data-role-key={roleKey}
      viewBox="0 0 40 40"
      className={className}
      focusable="false"
    >
      <defs>
        <linearGradient id={gradBgId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={palette.bgTop} />
          <stop offset="100%" stopColor={palette.bgBottom} />
        </linearGradient>
        <radialGradient id={gradShineId} cx="32%" cy="22%" r="65%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.26" />
          <stop offset="55%" stopColor={rimColors.rim} stopOpacity="0.08" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Obsidian 3D badge disc + role rim */}
      <circle
        cx="20"
        cy="20"
        r="18.5"
        fill={`url(#${gradBgId})`}
        stroke={rimColors.rim}
        strokeWidth="1.6"
      />
      <circle cx="20" cy="20" r="17.5" fill={`url(#${gradShineId})`} />

      {/* Subtle top-right role status beacon */}
      <circle cx="31.5" cy="9.5" r="2.2" fill={palette.detail} opacity="0.92" />

      {/* Stylized 3D character bust */}
      {palette.longHair && (
        <path
          d="M12.5 19.5 C12.5 11.5 27.5 11.5 27.5 19.5 L28.5 27.5 C25 29 15 29 11.5 27.5 Z"
          fill={palette.hair}
        />
      )}

      {/* Shoulders / outfit */}
      <path
        d="M9.2 33.8 C10.8 27.2 15.2 25.4 20 25.4 C24.8 25.4 29.2 27.2 30.8 33.8 C27.8 36.4 24.1 37.8 20 37.8 C15.9 37.8 12.2 36.4 9.2 33.8 Z"
        fill={palette.outfit}
      />
      {/* Collar / accent lapel */}
      <path
        d="M16.5 25.8 L20 30.2 L23.5 25.8"
        fill="none"
        stroke={palette.detail}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Neck & head */}
      <rect x="17.8" y="21.8" width="4.4" height="4.2" rx="1.6" fill={palette.skin} />
      <circle cx="20" cy="17.4" r="6.2" fill={palette.skin} />

      {/* Hair cap or Ops safety helmet */}
      {palette.hasHardhat ? (
        <path
          d="M13.2 15.6 C13.5 10.6 26.5 10.6 26.8 15.6 L28.2 16.4 L11.8 16.4 Z"
          fill="#f59e0b"
        />
      ) : (
        <path
          d="M13.8 16.8 C14 10.6 26 10.6 26.2 16.8 C24.2 14.3 15.8 14.3 13.8 16.8 Z"
          fill={palette.hair}
        />
      )}

      {/* Headset arc for dev roles */}
      {palette.hasHeadset && (
        <path
          d="M13.2 17.5 C13.2 11.5 26.8 11.5 26.8 17.5"
          fill="none"
          stroke={palette.detail}
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      )}

      {/* Glasses for lead/audit roles */}
      {palette.hasGlasses && (
        <g stroke="#e2e8f0" strokeWidth="1" fill="rgba(15,23,42,0.45)">
          <rect x="15.3" y="16.2" width="3.8" height="2.6" rx="0.9" />
          <rect x="20.9" y="16.2" width="3.8" height="2.6" rx="0.9" />
          <line x1="19.1" y1="17.4" x2="20.9" y2="17.4" />
        </g>
      )}

      {/* Security emblem badge */}
      {palette.hasShield && (
        <path
          d="M27.2 26.5 L30.8 27.8 L30.3 31.2 L27.2 32.8 L24.1 31.2 L23.6 27.8 Z"
          fill={palette.detail}
          opacity="0.9"
        />
      )}
    </svg>
  );
}
