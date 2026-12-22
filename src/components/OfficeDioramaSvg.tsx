import type { WorkflowStageId } from '../types/workflow';

interface OfficeDioramaSvgProps {
  stage: WorkflowStageId;
}

/**
 * High-craft 2.5D isometric dark tech-studio diorama matching the reference architecture:
 * - Warm wood slats & amber cove lighting (#d49b54 / #f5c16c)
 * - Crisp cyan/teal LED neon trim (#22d3ee / #38bdf8)
 * - Matte dark slate wood-plank floor & lush indoor greenery
 * - 8 cohesive architectural zones (zero card-in-card boxes)
 */
export function OfficeDioramaSvg({ stage }: OfficeDioramaSvgProps) {
  const isGateAudit = stage === 'gate_audit';
  const isConferenceActive =
    stage === 'intake_translate' ||
    stage === 'pm_analysis' ||
    stage === 'deploy_release';
  const isServerActive = stage === 'dev_dispatch' || stage === 'deploy_release';

  return (
    <svg
      className="office-room-architecture-svg"
      viewBox="0 0 1000 520"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        {/* Floor & Wall Materials */}
        <linearGradient id="studio-floor-base" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1b212d" />
          <stop offset="45%" stopColor="#151b26" />
          <stop offset="100%" stopColor="#0f141d" />
        </linearGradient>

        <linearGradient id="back-wall-dark" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#1c222e" />
          <stop offset="100%" stopColor="#121720" />
        </linearGradient>

        <linearGradient id="wood-slat-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#9c6639" />
          <stop offset="50%" stopColor="#754926" />
          <stop offset="100%" stopColor="#4c2e17" />
        </linearGradient>

        <linearGradient id="wood-table-top" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#c7925b" />
          <stop offset="55%" stopColor="#9f6e3f" />
          <stop offset="100%" stopColor="#774e29" />
        </linearGradient>

        <linearGradient id="desk-dark-top" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#2c3545" />
          <stop offset="55%" stopColor="#1f2735" />
          <stop offset="100%" stopColor="#151b26" />
        </linearGradient>

        <linearGradient id="desk-dark-front" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#262f3e" />
          <stop offset="100%" stopColor="#10151f" />
        </linearGradient>

        <linearGradient id="glass-pane-fill" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="rgba(56, 189, 248, 0.14)" />
          <stop offset="35%" stopColor="rgba(15, 23, 36, 0.22)" />
          <stop offset="68%" stopColor="rgba(34, 211, 238, 0.08)" />
          <stop offset="100%" stopColor="rgba(15, 23, 36, 0.3)" />
        </linearGradient>

        <linearGradient id="screen-bg-teal" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0a1f2d" />
          <stop offset="60%" stopColor="#081624" />
          <stop offset="100%" stopColor="#06101a" />
        </linearGradient>

        <linearGradient id="sofa-slate" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#465f73" />
          <stop offset="60%" stopColor="#314557" />
          <stop offset="100%" stopColor="#21303e" />
        </linearGradient>

        <linearGradient id="amber-cove-glow" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="rgba(245, 193, 108, 0.42)" />
          <stop offset="100%" stopColor="rgba(212, 155, 84, 0)" />
        </linearGradient>

        <radialGradient id="warm-lamp-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(245, 193, 108, 0.48)" />
          <stop offset="55%" stopColor="rgba(212, 155, 84, 0.14)" />
          <stop offset="100%" stopColor="rgba(212, 155, 84, 0)" />
        </radialGradient>

        <radialGradient id="cyan-floor-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="rgba(34, 211, 238, 0.34)" />
          <stop offset="65%" stopColor="rgba(56, 189, 248, 0.08)" />
          <stop offset="100%" stopColor="rgba(34, 211, 238, 0)" />
        </radialGradient>

        <radialGradient id="foliage-grad" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#4c8c4a" />
          <stop offset="55%" stopColor="#2d6134" />
          <stop offset="100%" stopColor="#18381e" />
        </radialGradient>

        {/* Isometric dark wood/slate floor plank pattern */}
        <pattern
          id="iso-slate-planks"
          width="84"
          height="42"
          patternUnits="userSpaceOnUse"
        >
          <path
            d="M 0 21 L 42 0 L 84 21 L 42 42 Z"
            fill="none"
            stroke="rgba(148, 163, 184, 0.055)"
            strokeWidth="0.9"
          />
          <line
            x1="0"
            y1="21"
            x2="84"
            y2="21"
            stroke="rgba(255, 255, 255, 0.018)"
            strokeWidth="0.6"
          />
        </pattern>

        {/* Warm wood vertical slat pattern */}
        <pattern
          id="wood-slats-pattern"
          width="7"
          height="40"
          patternUnits="userSpaceOnUse"
        >
          <rect x="0" y="0" width="4.4" height="40" fill="url(#wood-slat-grad)" />
          <rect x="4.4" y="0" width="2.6" height="40" fill="#1b1410" />
        </pattern>

        {/* Glow filter for neon cyan LED trims */}
        <filter id="cyan-neon-filter" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.6" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <filter id="amber-neon-filter" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.4" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* ===== BASE STUDIO FLOOR & ISOMETRIC ARCHITECTURAL SHELL ===== */}
      <rect width="1000" height="520" fill="#090c12" />

      {/* Main isometric studio floor polygon */}
      <polygon
        points="0,285 360,92 1000,248 1000,404 688,520 302,520 0,368"
        fill="url(#studio-floor-base)"
      />
      <polygon
        points="0,285 360,92 1000,248 1000,404 688,520 302,520 0,368"
        fill="url(#iso-slate-planks)"
      />

      {/* Recessed matte floor plinth perimeter rim */}
      <polyline
        points="0,365 305,517 690,517 1000,400"
        fill="none"
        stroke="#273244"
        strokeWidth="4"
      />
      <polyline
        points="0,371 305,520 690,520 1000,406"
        fill="none"
        stroke="#0b0f17"
        strokeWidth="3"
      />

      {/* Back-left architectural wall (Lounge + Product Command Wall + Shelves) */}
      <polygon
        points="0,78 360,0 360,185 0,290"
        fill="url(#back-wall-dark)"
      />
      {/* Back-right architectural wall (behind conference & server room) */}
      <polygon
        points="360,0 1000,112 1000,295 360,185"
        fill="#141923"
      />

      {/* Subtle central open walkway sheen */}
      <polygon
        points="240,260 440,210 770,350 560,445"
        fill="rgba(56, 189, 248, 0.032)"
      />

      {/* ===== ZONE 1: TOP-LEFT PRODUCT COMMAND WALL & WOOD SLATS ===== */}
      <g
        className="diorama-zone-command-wall"
        data-testid="office-furniture-hub-desk"
      >
        {/* Warm wood-slatted wall backing */}
        <polygon
          points="0,95 332,6 332,175 0,275"
          fill="url(#wood-slats-pattern)"
          opacity="0.92"
        />
        {/* Warm amber top cove light beam */}
        <line
          x1="4"
          y1="88"
          x2="338"
          y2="4"
          stroke="#f5c16c"
          strokeWidth="3.2"
          filter="url(#amber-neon-filter)"
        />
        <polygon
          points="4,88 338,4 338,34 4,118"
          fill="url(#amber-cove-glow)"
        />

        {/* Large Isometric Product Telemetry Wall Screen */}
        <g data-testid="office-zone-command-wall">
          {/* Outer dark frame */}
          <polygon
            points="72,82 296,24 296,154 72,222"
            fill="#071019"
            stroke="#334155"
            strokeWidth="2.5"
          />
          {/* Inner glowing teal display */}
          <polygon
            points="78,86 290,31 290,149 78,215"
            fill="url(#screen-bg-teal)"
            stroke="rgba(56, 189, 248, 0.5)"
            strokeWidth="1"
          />
          {/* Screen UI Panel 1: Top-left Area/Line Chart */}
          <polygon
            points="92,94 176,72 176,122 92,146"
            fill="rgba(14, 116, 144, 0.22)"
            stroke="rgba(34, 211, 238, 0.35)"
            strokeWidth="0.9"
          />
          <polyline
            points="96,136 112,120 126,125 142,104 156,110 172,86"
            fill="none"
            stroke="#22d3ee"
            strokeWidth="2.2"
            className="diorama-chart-line"
          />
          <polyline
            points="96,140 114,129 130,131 146,118 160,119 172,102"
            fill="none"
            stroke="#38bdf8"
            strokeWidth="1.3"
            opacity="0.7"
          />

          {/* Screen UI Panel 2: World Map & Active Nodes */}
          <polygon
            points="182,70 248,52 248,104 182,122"
            fill="rgba(14, 116, 144, 0.18)"
            stroke="rgba(34, 211, 238, 0.3)"
            strokeWidth="0.9"
          />
          <path
            d="M 192 92 Q 204 82 214 88 T 236 78 Q 241 85 232 94 T 206 102 Z"
            fill="rgba(56, 189, 248, 0.35)"
          />
          <circle cx="198" cy="91" r="2.2" fill="#f5c16c" className="diorama-node-pulse" />
          <circle cx="218" cy="85" r="2.4" fill="#22d3ee" className="diorama-node-pulse" />
          <circle cx="233" cy="80" r="2.2" fill="#34d399" className="diorama-node-pulse" />

          {/* Screen UI Panel 3: Donut KPI Ring */}
          <polygon
            points="253,50 286,42 286,100 253,109"
            fill="rgba(14, 116, 144, 0.2)"
            stroke="rgba(34, 211, 238, 0.3)"
            strokeWidth="0.9"
          />
          <ellipse
            cx="270"
            cy="79"
            rx="10"
            ry="12"
            fill="none"
            stroke="#22d3ee"
            strokeWidth="3.5"
            strokeDasharray="44 18"
          />
          <ellipse
            cx="270"
            cy="79"
            rx="10"
            ry="12"
            fill="none"
            stroke="#f5c16c"
            strokeWidth="3.5"
            strokeDasharray="16 46"
            strokeDashoffset="-44"
          />

          {/* Screen UI Panel 4: Bottom-left Bar Chart */}
          <polygon
            points="92,152 176,128 176,180 92,205"
            fill="rgba(14, 116, 144, 0.2)"
            stroke="rgba(34, 211, 238, 0.3)"
            strokeWidth="0.9"
          />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const bx = 99 + i * 9.5;
            const baseY = 197 - i * 2.6;
            const h = 14 + ((i * 11) % 22);
            return (
              <rect
                key={i}
                x={bx}
                y={baseY - h}
                width="5.5"
                height={h}
                rx="1"
                fill={i % 3 === 0 ? '#34d399' : '#22d3ee'}
                className="diorama-bar-pulse"
                style={{ animationDelay: `${i * 0.22}s` }}
              />
            );
          })}

          {/* Screen UI Panel 5: Bottom-right Sparklines */}
          <polygon
            points="182,126 286,104 286,146 182,176"
            fill="rgba(14, 116, 144, 0.16)"
            stroke="rgba(34, 211, 238, 0.28)"
            strokeWidth="0.9"
          />
          <polyline
            points="190,162 210,148 230,152 252,132 278,124"
            fill="none"
            stroke="#34d399"
            strokeWidth="2"
          />
        </g>

        {/* Warm Wooden Riser Bench below Command Wall + Cyan LED Base Strip */}
        <polygon
          points="72,226 306,156 322,165 88,236"
          fill="url(#wood-table-top)"
          stroke="#d49b54"
          strokeWidth="0.8"
        />
        <polygon
          points="88,236 322,165 322,186 88,258"
          fill="#1b2230"
          stroke="#2d384b"
          strokeWidth="0.8"
        />
        {/* Amber under-ledge glow */}
        <line
          x1="88"
          y1="237"
          x2="320"
          y2="167"
          stroke="#f5c16c"
          strokeWidth="2"
          filter="url(#amber-neon-filter)"
        />
        {/* Crisp Cyan LED floor neon trim */}
        <line
          x1="88"
          y1="257"
          x2="322"
          y2="185"
          stroke="#22d3ee"
          strokeWidth="2.8"
          filter="url(#cyan-neon-filter)"
        />

        {/* Floating wooden shelves & secondary nook desk (between Command Wall & Glass Room) */}
        <g className="diorama-back-nook">
          <polygon points="340,66 414,48 418,54 344,72" fill="#8f5d34" />
          <polygon points="340,94 414,76 418,82 344,100" fill="#8f5d34" />
          {/* Books & trailing greenery on shelves */}
          <rect x="352" y="54" width="12" height="10" rx="1" fill="#d49b54" />
          <rect x="366" y="51" width="10" height="12" rx="1" fill="#38bdf8" opacity="0.7" />
          <circle cx="332" cy="56" r="11" fill="url(#foliage-grad)" />
          <circle cx="404" cy="42" r="12" fill="url(#foliage-grad)" />
          {/* Small nook desk & laptop */}
          <polygon points="346,148 414,126 432,138 364,162" fill="#2a3342" stroke="#3b475c" strokeWidth="0.9" />
          <polygon points="364,162 432,138 432,170 364,194" fill="#171d28" />
          <polygon points="374,132 396,125 398,140 376,147" fill="#0b1826" stroke="#38bdf8" strokeWidth="1.1" />
        </g>
      </g>

      {/* ===== ZONE 2: FAR-LEFT LOUNGE & IDEA CORNER ===== */}
      <g
        className="diorama-zone-lounge"
        data-testid="office-furniture-qa-collab-desk"
      >
        <g data-testid="office-zone-lounge">
          {/* Sticky-note whiteboard on far-left wall */}
          <polygon
            points="4,154 60,136 60,214 4,234"
            fill="#dbe3ec"
            stroke="#64748b"
            strokeWidth="1.5"
          />
          {/* Colorful sticky notes & diagram lines */}
          <rect x="12" y="172" width="10" height="9" fill="#fbbf24" transform="skewY(-16)" />
          <rect x="26" y="166" width="10" height="9" fill="#38bdf8" transform="skewY(-16)" />
          <rect x="40" y="160" width="10" height="9" fill="#34d399" transform="skewY(-16)" />
          <rect x="18" y="190" width="10" height="9" fill="#f472b6" transform="skewY(-16)" />
          <path d="M 14 210 Q 32 195 50 185" fill="none" stroke="#475569" strokeWidth="1.2" />

          {/* Arched floor lamp casting warm amber glow */}
          <ellipse cx="66" cy="245" rx="34" ry="26" fill="url(#warm-lamp-glow)" />
          <path d="M 12 296 Q 38 188 74 202" fill="none" stroke="#94a3b8" strokeWidth="1.8" />
          <ellipse cx="76" cy="204" rx="10" ry="6" fill="#334155" stroke="#f5c16c" strokeWidth="1.2" />

          {/* Lounge rug */}
          <ellipse cx="48" cy="316" rx="58" ry="28" fill="rgba(51, 65, 85, 0.35)" />

          {/* Curved slate-blue sofa */}
          <path
            d="M 4 272 Q 36 250 84 264 Q 96 286 78 304 Q 44 316 24 334 Q 4 332 4 308 Z"
            fill="url(#sofa-slate)"
            stroke="#5a768e"
            strokeWidth="1.2"
          />
          {/* Sofa backrest & warm accent pillow */}
          <path
            d="M 4 262 Q 36 240 82 254 L 84 268 Q 36 254 4 276 Z"
            fill="#283949"
          />
          <polygon points="10,276 24,270 28,284 14,290" fill="#d49b54" />

          {/* Two round coffee tables */}
          <ellipse cx="92" cy="304" rx="19" ry="9" fill="#2c3544" stroke="#64748b" strokeWidth="0.9" />
          <line x1="92" y1="313" x2="92" y2="326" stroke="#475569" strokeWidth="2.2" />
          <ellipse cx="58" cy="336" rx="14" ry="7" fill="#2c3544" stroke="#64748b" strokeWidth="0.9" />
          <line x1="58" y1="343" x2="58" y2="354" stroke="#475569" strokeWidth="2" />

          {/* Lush potted tree divider in white rectangular planter */}
          <polygon points="78,358 148,326 168,338 98,370" fill="#cbd5e1" />
          <polygon points="78,358 98,370 98,392 78,380" fill="#94a3b8" />
          <polygon points="98,370 168,338 168,360 98,392" fill="#64748b" />
          {/* Foliage canopy */}
          <line x1="126" y1="344" x2="126" y2="278" stroke="#5c4028" strokeWidth="4" />
          <circle cx="122" cy="252" r="26" fill="url(#foliage-grad)" />
          <circle cx="144" cy="264" r="21" fill="url(#foliage-grad)" />
          <circle cx="102" cy="266" r="19" fill="url(#foliage-grad)" />
          <circle cx="128" cy="236" r="18" fill="#3f7d41" opacity="0.88" />
          {/* Planter base bushes */}
          <circle cx="96" cy="350" r="12" fill="#2f6935" />
          <circle cx="114" cy="342" r="13" fill="#3c7c41" />
          <circle cx="144" cy="332" r="11" fill="#2d6134" />
        </g>
      </g>

      {/* ===== ZONE 3: LEFT-CENTER ENGINEERING & QA WORKSTATION ISLAND ===== */}
      <g className="diorama-workstation-island">
        {/* Dark slate area rug under workstation island */}
        <polygon
          points="86,396 248,312 486,436 346,512"
          fill="rgba(38, 52, 68, 0.55)"
          stroke="rgba(148, 163, 184, 0.14)"
          strokeWidth="1"
        />

        {/* Engineering Side (Front-Left Dual-Monitor Desks) */}
        <g data-testid="office-furniture-dev-desk">
          {/* Desk Cluster Base Shadow */}
          <polygon
            points="146,374 268,316 446,406 332,474"
            fill="rgba(0, 0, 0, 0.48)"
          />
          {/* Left-front desk block */}
          <polygon
            points="158,348 256,302 356,352 258,400"
            fill="url(#desk-dark-top)"
            stroke="#3b475c"
            strokeWidth="1.2"
          />
          <polygon
            points="158,348 258,400 258,446 158,392"
            fill="url(#desk-dark-front)"
            stroke="#263142"
            strokeWidth="0.9"
          />
          {/* Dual monitors (Dev Engineer seat) */}
          <polygon
            points="196,294 236,314 236,342 196,322"
            fill="#091524"
            stroke="#38bdf8"
            strokeWidth="1.4"
          />
          <line x1="202" y1="305" x2="226" y2="317" stroke="#38bdf8" strokeWidth="1.8" />
          <line x1="202" y1="312" x2="230" y2="326" stroke="#a78bfa" strokeWidth="1.6" />
          <line x1="202" y1="319" x2="220" y2="328" stroke="#34d399" strokeWidth="1.6" />

          <polygon
            points="240,316 278,335 278,363 240,344"
            fill="#091524"
            stroke="#22d3ee"
            strokeWidth="1.4"
          />
          <line x1="246" y1="327" x2="270" y2="339" stroke="#22d3ee" strokeWidth="1.8" />
          <line x1="246" y1="335" x2="268" y2="346" stroke="#f5c16c" strokeWidth="1.5" />

          {/* Front-right desk block */}
          <polygon
            points="260,400 358,352 458,402 360,452"
            fill="url(#desk-dark-top)"
            stroke="#3b475c"
            strokeWidth="1.2"
          />
          <polygon
            points="260,400 360,452 360,498 260,446"
            fill="url(#desk-dark-front)"
            stroke="#263142"
            strokeWidth="0.9"
          />
          <polygon
            points="360,452 458,402 458,448 360,498"
            fill="#111722"
            stroke="#263142"
            strokeWidth="0.9"
          />
          {/* Dual monitors (Front-Right seat) */}
          <polygon
            points="296,342 336,362 336,390 296,370"
            fill="#091524"
            stroke="#22d3ee"
            strokeWidth="1.4"
          />
          <line x1="302" y1="354" x2="328" y2="367" stroke="#38bdf8" strokeWidth="1.8" />
          <line x1="302" y1="362" x2="322" y2="372" stroke="#34d399" strokeWidth="1.6" />

          <polygon
            points="340,364 380,384 380,412 340,392"
            fill="#091524"
            stroke="#34d399"
            strokeWidth="1.4"
          />
          <rect x="346" y="374" width="14" height="8" fill="rgba(52, 211, 153, 0.4)" transform="skewY(26)" />
          {/* Keyboard & warm desk lamp */}
          <polygon points="300,396 332,412 322,418 290,402" fill="#0d131d" stroke="#475569" strokeWidth="0.8" />
          <circle cx="286" cy="368" r="14" fill="url(#warm-lamp-glow)" />
        </g>

        {/* QA Side of Workstation Island (Back-facing monitors + Ergonomic Chairs) */}
        <g data-testid="office-furniture-qa-desk">
          {/* Back-facing monitor backs */}
          <polygon
            points="232,276 286,304 286,332 232,304"
            fill="#141a24"
            stroke="#334155"
            strokeWidth="1.1"
          />
          <polygon
            points="322,322 384,352 384,380 322,350"
            fill="#141a24"
            stroke="#334155"
            strokeWidth="1.1"
          />
          {/* Ergonomic mesh swivel chairs (4 seats) */}
          <g className="diorama-chair" opacity="0.95">
            {/* Front-left chair */}
            <ellipse cx="184" cy="408" rx="18" ry="8" fill="rgba(0,0,0,0.45)" />
            <ellipse cx="184" cy="388" rx="16" ry="7" fill="#1e2736" stroke="#3b475c" strokeWidth="1" />
            <path d="M 168 386 Q 162 356 176 348 L 194 358 Q 190 382 184 388 Z" fill="#18202c" stroke="#475569" strokeWidth="1" />
            {/* Front-right empty chair */}
            <ellipse cx="282" cy="462" rx="18" ry="8" fill="rgba(0,0,0,0.45)" />
            <ellipse cx="282" cy="442" rx="16" ry="7" fill="#1e2736" stroke="#3b475c" strokeWidth="1" />
            <path d="M 268 440 Q 262 408 276 398 L 296 408 Q 290 434 282 442 Z" fill="#18202c" stroke="#475569" strokeWidth="1" />
            {/* Back-right chair (QA Eng) */}
            <ellipse cx="408" cy="346" rx="16" ry="7" fill="#1e2736" stroke="#3b475c" strokeWidth="1" />
            <path d="M 402 344 Q 410 314 422 318 L 424 344 Z" fill="#18202c" stroke="#475569" strokeWidth="1" />
          </g>
        </g>
      </g>

      {/* ===== ZONE 4: CENTER GLASS-WALLED CONFERENCE ROOM (SYNC HUB) ===== */}
      <g
        className="diorama-glass-conference"
        data-testid="office-furniture-conference"
      >
        <g data-testid="office-zone-glass-conference">
          {/* Interior floor carpet */}
          <polygon
            points="432,276 588,200 710,264 618,370"
            fill="#18202e"
            stroke="rgba(56, 189, 248, 0.25)"
            strokeWidth="1"
          />

          {/* Interior wall-mounted telemetry screen on back-left wall */}
          <polygon
            points="490,136 558,108 558,160 490,190"
            fill="url(#screen-bg-teal)"
            stroke="#38bdf8"
            strokeWidth="1.2"
          />
          <polyline
            points="496,174 510,156 524,160 538,136 552,140"
            fill="none"
            stroke="#22d3ee"
            strokeWidth="1.8"
          />
          <polyline
            points="496,180 514,168 530,166 552,150"
            fill="none"
            stroke="#34d399"
            strokeWidth="1.3"
          />

          {/* Potted plant inside conference room */}
          <ellipse cx="604" cy="198" rx="10" ry="5" fill="#94a3b8" />
          <circle cx="604" cy="176" r="16" fill="url(#foliage-grad)" />

          {/* Back executive chairs */}
          {[
            { cx: 530, cy: 224 },
            { cx: 562, cy: 210 },
            { cx: 594, cy: 198 },
          ].map((c, idx) => (
            <g key={idx}>
              <ellipse cx={c.cx} cy={c.cy} rx="12" ry="6" fill="#232c3b" stroke="#475569" strokeWidth="0.9" />
              <rect x={c.cx - 10} y={c.cy - 18} width="20" height="16" rx="4" fill="#2d3748" stroke="#475569" strokeWidth="0.9" />
            </g>
          ))}

          {/* Oval Warm-Wood Conference Table */}
          <ellipse cx="595" cy="252" rx="82" ry="30" fill="rgba(0, 0, 0, 0.45)" transform="rotate(-14 595 252)" />
          <ellipse cx="595" cy="240" rx="80" ry="28" fill="#6b4523" transform="rotate(-14 595 240)" />
          <ellipse
            cx="595"
            cy="235"
            rx="80"
            ry="27"
            fill="url(#wood-table-top)"
            stroke={isConferenceActive ? '#38bdf8' : '#d49b54'}
            strokeWidth={isConferenceActive ? '1.8' : '1.1'}
            transform="rotate(-14 595 235)"
          />
          {/* Table props: open laptop, notebooks, centerpiece greenery */}
          <polygon points="544,240 564,234 570,244 550,250" fill="#1e293b" stroke="#38bdf8" strokeWidth="0.9" />
          <polygon points="548,228 566,222 564,234 546,240" fill="#0f172a" stroke="#38bdf8" strokeWidth="0.9" />
          <ellipse cx="596" cy="228" rx="14" ry="7" fill="#3a7a3e" />
          <ellipse cx="604" cy="225" rx="9" ry="5" fill="#529e56" />
          <polygon points="628,224 646,218 652,226 634,232" fill="#1e293b" stroke="#64748b" strokeWidth="0.8" />

          {/* Front executive chairs */}
          {[
            { cx: 568, cy: 274 },
            { cx: 610, cy: 266 },
            { cx: 646, cy: 252 },
          ].map((c, idx) => (
            <g key={idx}>
              <ellipse cx={c.cx} cy={c.cy + 10} rx="12" ry="5" fill="rgba(0,0,0,0.45)" />
              <ellipse cx={c.cx} cy={c.cy} rx="12" ry="6" fill="#232c3b" stroke="#475569" strokeWidth="0.9" />
              <rect x={c.cx - 10} y={c.cy - 4} width="20" height="14" rx="4" fill="#2d3748" stroke="#475569" strokeWidth="0.9" />
            </g>
          ))}

          {/* Hanging warm amber linear pendant light */}
          <line x1="572" y1="142" x2="626" y2="118" stroke="#f5c16c" strokeWidth="3.5" filter="url(#amber-neon-filter)" />
          <line x1="582" y1="95" x2="582" y2="138" stroke="#475569" strokeWidth="1" />
          <line x1="616" y1="84" x2="616" y2="122" stroke="#475569" strokeWidth="1" />

          {/* Transparent Front-Left Glass Wall */}
          <polygon
            points="426,74 620,144 620,378 426,282"
            fill="url(#glass-pane-fill)"
            stroke="#1e293b"
            strokeWidth="3.5"
          />
          {/* Black steel vertical mullions */}
          <line x1="484" y1="95" x2="484" y2="311" stroke="#18202c" strokeWidth="3.5" />
          <line x1="552" y1="120" x2="552" y2="345" stroke="#18202c" strokeWidth="3.5" />

          {/* Transparent Front-Right Glass Wall */}
          <polygon
            points="620,144 684,118 684,342 620,378"
            fill="url(#glass-pane-fill)"
            stroke="#1e293b"
            strokeWidth="3.5"
          />

          {/* Cyan LED neon accent edges on Glass Conference Cube */}
          <line
            x1="426"
            y1="74"
            x2="426"
            y2="282"
            stroke="#22d3ee"
            strokeWidth="2.4"
            filter="url(#cyan-neon-filter)"
          />
          <line
            x1="426"
            y1="282"
            x2="620"
            y2="378"
            stroke="#22d3ee"
            strokeWidth="2.6"
            filter="url(#cyan-neon-filter)"
          />

          {/* Black Steel Roof Frame + Warm Wood Ceiling Louver Slats */}
          <polygon
            points="426,74 612,12 818,68 620,144"
            fill="rgba(12, 17, 26, 0.45)"
            stroke="#1e293b"
            strokeWidth="4.5"
          />
          {/* Slatted warm-wood ceiling louver planks */}
          {[0, 1, 2, 3, 4, 5, 6].map((i) => {
            const x1 = 486 + i * 24;
            const y1 = 68 - i * 5.2;
            const x2 = 594 + i * 24;
            const y2 = 104 - i * 5.2;
            return (
              <line
                key={i}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#8d5c34"
                strokeWidth="7"
                strokeLinecap="butt"
                opacity="0.88"
              />
            );
          })}
          {/* Subtle warm amber rim on ceiling */}
          <line
            x1="432"
            y1="72"
            x2="620"
            y2="140"
            stroke="#d49b54"
            strokeWidth="1.4"
            opacity="0.7"
          />

          {/* Potted greenery outside conference room left & right */}
          <g className="diorama-plants">
            <rect x="406" y="254" width="18" height="22" rx="4" fill="#cbd5e1" />
            <circle cx="415" cy="232" r="18" fill="url(#foliage-grad)" />
            <circle cx="404" cy="218" r="13" fill="#3f7d41" />

            <rect x="656" y="362" width="18" height="24" rx="4" fill="#334155" />
            <circle cx="665" cy="336" r="18" fill="url(#foliage-grad)" />
            <circle cx="658" cy="316" r="14" fill="#448947" />
          </g>
        </g>
      </g>

      {/* ===== ZONE 5: FRONT-CENTER ACCESSIBILITY WORKSTATION (♿) ===== */}
      <g
        className="diorama-zone-a11y"
        data-testid="office-furniture-gate-a11y"
      >
        {/* Floor shadow */}
        <polygon points="518,456 616,412 706,460 612,512" fill="rgba(0,0,0,0.52)" />
        {/* Dark isometric desk */}
        <polygon
          points="526,438 614,398 702,444 614,486"
          fill="url(#desk-dark-top)"
          stroke={isGateAudit ? '#34d399' : '#3b475c'}
          strokeWidth={isGateAudit ? '1.8' : '1.2'}
        />
        <polygon
          points="526,438 614,486 614,518 526,470"
          fill="url(#desk-dark-front)"
        />
        <polygon
          points="614,486 702,444 702,478 614,518"
          fill="#10151f"
        />

        {/* Wide Glowing Accessibility Monitor (♿) */}
        <polygon
          points="584,380 656,414 656,458 584,424"
          fill="#071828"
          stroke="#38bdf8"
          strokeWidth="1.8"
        />
        {/* Left tile with iconic Accessibility ♿ symbol */}
        <polygon
          points="590,388 618,401 618,434 590,421"
          fill="rgba(56, 189, 248, 0.34)"
          stroke="#7dd3fc"
          strokeWidth="0.9"
        />
        <circle cx="604" cy="404" r="3" fill="#f8fafc" />
        <path
          d="M 604 408 L 604 416 L 611 419 M 601 413 A 5.5 5.5 0 1 0 608 421"
          fill="none"
          stroke="#f8fafc"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        {/* Right audit tiles */}
        <polygon points="622,404 650,417 650,432 622,419" fill="rgba(52, 211, 153, 0.3)" />
        <polygon points="622,423 650,436 650,450 622,437" fill="rgba(34, 211, 238, 0.24)" />

        {/* Keyboard & mouse */}
        <polygon points="576,450 612,468 602,474 566,456" fill="#0d131d" stroke="#475569" strokeWidth="0.8" />
        {/* Chair behind Accessibility Specialist */}
        <ellipse cx="546" cy="494" rx="18" ry="8" fill="#18202c" stroke="#475569" strokeWidth="1" />
        {/* Potted floor plant to the right */}
        <circle cx="702" cy="466" r="16" fill="url(#foliage-grad)" />
        <circle cx="712" cy="452" r="12" fill="#468b48" />
      </g>

      {/* ===== ZONE 6: RIGHT-CENTER PERFORMANCE ANALYTICS STATION ===== */}
      <g
        className="diorama-zone-perf"
        data-testid="office-furniture-gate-perf"
      >
        {/* Right exterior charcoal partition wall of conference cube */}
        <polygon
          points="684,118 790,74 790,342 684,394"
          fill="#1b2330"
          stroke="#2b3648"
          strokeWidth="1.4"
        />
        {/* Warm picture-light bar above screen */}
        <line
          x1="712"
          y1="184"
          x2="770"
          y2="156"
          stroke="#f5c16c"
          strokeWidth="2.8"
          filter="url(#amber-neon-filter)"
        />
        {/* Wall-mounted glowing Performance Telemetry Screen */}
        <polygon
          points="696,214 782,172 782,286 696,332"
          fill="url(#screen-bg-teal)"
          stroke={isGateAudit ? '#22d3ee' : '#38bdf8'}
          strokeWidth={isGateAudit ? '2' : '1.4'}
        />
        {/* Area charts */}
        <polyline
          points="702,262 714,242 724,248 738,224 748,228"
          fill="none"
          stroke="#22d3ee"
          strokeWidth="1.8"
          className="diorama-chart-line"
        />
        <polyline
          points="754,234 764,218 776,204"
          fill="none"
          stroke="#34d399"
          strokeWidth="1.8"
        />
        {/* Circular KPI gauges */}
        <circle cx="712" cy="302" r="8" fill="none" stroke="#22d3ee" strokeWidth="2.4" strokeDasharray="34 14" />
        <circle cx="732" cy="292" r="8" fill="none" stroke="#34d399" strokeWidth="2.4" strokeDasharray="38 10" />
        <circle cx="752" cy="282" r="8" fill="none" stroke="#f5c16c" strokeWidth="2.4" strokeDasharray="30 18" />
        {/* Bar chart */}
        {[0, 1, 2, 3].map((i) => (
          <rect
            key={i}
            x={756 + i * 5.5}
            y={266 - i * 4}
            width="3.5"
            height={14 + i * 3}
            fill="#38bdf8"
            className="diorama-bar-pulse"
            style={{ animationDelay: `${i * 0.28}s` }}
          />
        ))}

        {/* Dark wood-top console desk below Performance screen */}
        <polygon
          points="688,354 794,302 818,314 714,370"
          fill="#6e533c"
          stroke="#967252"
          strokeWidth="1"
        />
        <polygon
          points="688,354 714,370 714,424 688,408"
          fill="#1b222e"
        />
        <polygon
          points="714,370 818,314 818,366 714,424"
          fill="#131924"
        />
        {/* Open laptop on console desk */}
        <polygon points="736,336 758,324 768,332 746,344" fill="#1e293b" stroke="#38bdf8" strokeWidth="0.9" />
        <polygon points="734,322 754,312 758,324 738,334" fill="#091524" stroke="#38bdf8" strokeWidth="0.9" />
      </g>

      {/* ===== ZONE 7: FAR-RIGHT SERVER ROOM / DEVOPS RACK BAY ===== */}
      <g
        className="diorama-zone-server-bay"
        data-testid="office-furniture-ops-desk"
      >
        <g data-testid="office-zone-server-bay">
          {/* Open cyan-lit server alcove */}
          <polygon
            points="790,94 912,136 912,356 790,310"
            fill="#0c121b"
            stroke="#1e293b"
            strokeWidth="1.5"
          />
          {/* Overhead cyan strip light */}
          <line
            x1="802"
            y1="100"
            x2="906"
            y2="136"
            stroke="#22d3ee"
            strokeWidth="2.6"
            filter="url(#cyan-neon-filter)"
          />
          <ellipse cx="852" cy="316" rx="54" ry="18" fill="url(#cyan-floor-glow)" opacity={isServerActive ? 0.95 : 0.6} />

          {/* 3 Tall Server Racks with Blinking Green/Cyan Status LEDs */}
          {[0, 1, 2].map((rackIdx) => {
            const rx = 796 + rackIdx * 36;
            const ry = 114 + rackIdx * 12;
            return (
              <g key={rackIdx}>
                <polygon
                  points={`${rx},${ry} ${rx + 30},${ry + 10} ${rx + 30},${ry + 172} ${rx},${ry + 162}`}
                  fill="#0b1018"
                  stroke="#283548"
                  strokeWidth="1.2"
                />
                {/* Server blade rows + blinking LEDs */}
                {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((row) => {
                  const ly = ry + 14 + row * 14.5;
                  return (
                    <g key={row}>
                      <line
                        x1={rx + 4}
                        y1={ly}
                        x2={rx + 26}
                        y2={ly + 7.5}
                        stroke="#1e293b"
                        strokeWidth="2.4"
                      />
                      <circle
                        cx={rx + 8}
                        cy={ly + 1}
                        r="1.4"
                        fill={row % 2 === 0 ? '#34d399' : '#22d3ee'}
                        className="server-led-blink"
                        style={{
                          animationDelay: `${(rackIdx * 0.4 + row * 0.19).toFixed(2)}s`,
                        }}
                      />
                      <circle
                        cx={rx + 14}
                        cy={ly + 3}
                        r="1.3"
                        fill={row % 3 === 0 ? '#f5c16c' : '#34d399'}
                        className="server-led-blink"
                        style={{
                          animationDelay: `${(rackIdx * 0.6 + row * 0.27).toFixed(2)}s`,
                        }}
                      />
                      <circle
                        cx={rx + 21}
                        cy={ly + 5.5}
                        r="1.3"
                        fill="#22d3ee"
                        className="server-led-blink"
                        style={{
                          animationDelay: `${(rackIdx * 0.2 + row * 0.31).toFixed(2)}s`,
                        }}
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}
        </g>
      </g>

      {/* ===== ZONE 8: FAR-RIGHT ENTRANCE / SECURITY CHECKPOINT ===== */}
      <g
        className="diorama-zone-security"
        data-testid="office-furniture-gate-sec"
      >
        <g data-testid="office-zone-security-entrance">
          {/* Rightmost outer wall */}
          <polygon
            points="904,132 1000,92 1000,322 904,372"
            fill="#1a2230"
            stroke="#2a3548"
            strokeWidth="1.4"
          />
          {/* Framed glass entrance doorway */}
          <polygon
            points="916,184 972,158 972,334 916,364"
            fill="rgba(15, 23, 36, 0.58)"
            stroke="#334155"
            strokeWidth="2.4"
          />
          <line x1="944" y1="171" x2="944" y2="349" stroke="#283548" strokeWidth="2" />

          {/* Bright vertical cyan LED doorway strip */}
          <line
            x1="905"
            y1="142"
            x2="905"
            y2="370"
            stroke="#22d3ee"
            strokeWidth="2.8"
            filter="url(#cyan-neon-filter)"
          />

          {/* Warm amber wall sconce */}
          <ellipse cx="984" cy="202" rx="22" ry="26" fill="url(#warm-lamp-glow)" />
          <rect x="980" y="192" width="7" height="16" rx="2" fill="#f5c16c" />

          {/* Dark entrance floor mat */}
          <polygon
            points="910,372 968,342 998,358 946,392"
            fill="#232c3b"
            stroke="#3b475c"
            strokeWidth="1"
          />

          {/* Entrance potted plant */}
          <circle cx="992" cy="306" r="15" fill="url(#foliage-grad)" />
        </g>
      </g>
    </svg>
  );
}
