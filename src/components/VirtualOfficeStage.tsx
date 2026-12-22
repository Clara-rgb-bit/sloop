import {
  Box,
  Cpu,
  GitPullRequest,
  ShieldCheck,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import {
  OFFICE_SCENARIOS,
  PERMANENT_OFFICE_CHARACTERS,
  TEMPORARY_COLLABORATORS,
  type OfficeScenarioId,
  type PermanentOfficeCharacter,
} from '../data/officeCharacters';
import type { LoopAgent } from '../types/stitch';

interface VirtualOfficeStageProps {
  loops: LoopAgent[];
  selectedLoopId: string | 'ALL';
  selectedCollaboratorId: string | null;
  scenario: OfficeScenarioId;
  taskCountByLoop: Map<string, number>;
  activePrNumber: number;
  activePrCiLabel: string;
  activePrCiTone: 'emerald' | 'cyan' | 'amber' | 'red';
  activeSprintTaskId: string;
  githubActionsSummary: string;
  onSelectScenario: (scenario: OfficeScenarioId) => void;
  onSelectLoop: (loopId: string) => void;
  onSelectCollaborator: (collaboratorId: string) => void;
  onInspectPrHandoff?: () => void;
}

interface CharacterStandeeProps {
  loop: LoopAgent;
  character: PermanentOfficeCharacter;
  scenario: OfficeScenarioId;
  isSelected: boolean;
  isSpotlighted: boolean;
  taskCount: number;
  compact?: boolean;
  gateTelemetryLabel?: string;
  onSelect: () => void;
}

function CharacterStandee({
  loop,
  character,
  scenario,
  isSelected,
  isSpotlighted,
  taskCount,
  compact = false,
  gateTelemetryLabel,
  onSelect,
}: CharacterStandeeProps) {
  const statusText = character.scenarioStatus[scenario];

  return (
    <button
      type="button"
      data-testid={`office-character-${loop.id}`}
      className={`office-standee accent-${character.accent}${
        isSelected ? ' is-selected' : ''
      }${isSpotlighted ? ' is-spotlighted' : ''}${
        compact ? ' is-compact' : ''
      }`}
      aria-pressed={isSelected}
      aria-label={`${loop.name} (${loop.id})，${character.stationLabel}，${statusText}，${taskCount} 项任务，点击筛选并查看详情`}
      onClick={onSelect}
    >
      <span className="standee-status-bubble" aria-hidden="true">
        <span className={`node-status-dot accent-${character.accent}`} />
        <span className="standee-status-text">{statusText}</span>
      </span>

      <span className="standee-figure-stage">
        <span className="standee-pedestal-ring" aria-hidden="true" />
        <img
          src={character.avatarSrc}
          alt={`${loop.name} 3D Q版骨架角色`}
          className="standee-avatar-img"
          loading="eager"
          decoding="async"
        />
      </span>

      <span className="standee-nameplate">
        <span className="standee-name-row">
          <span className="standee-name">{character.displayName}</span>
          <span className="standee-task-badge mono-value">{taskCount}</span>
        </span>
        <span className="standee-id mono-value">{loop.id}</span>
      </span>

      {gateTelemetryLabel && (
        <span
          className={`gate-telemetry-pill accent-${character.accent} mono-value`}
          data-testid={`gate-pill-${loop.id}`}
        >
          {gateTelemetryLabel}
        </span>
      )}
    </button>
  );
}

export function VirtualOfficeStage({
  loops,
  selectedLoopId,
  selectedCollaboratorId,
  scenario,
  taskCountByLoop,
  activePrNumber,
  activePrCiLabel,
  activePrCiTone,
  activeSprintTaskId,
  githubActionsSummary,
  onSelectScenario,
  onSelectLoop,
  onSelectCollaborator,
  onInspectPrHandoff,
}: VirtualOfficeStageProps) {
  const activeScenario =
    OFFICE_SCENARIOS.find((item) => item.id === scenario) ??
    OFFICE_SCENARIOS[0];

  const loopById = new Map(loops.map((loop) => [loop.id, loop]));

  const meetingIds = ['nOMWV1Hacco', 'yEfP99g5IZw'];
  const workstationIds = ['bJ12_be9kYk', 'KLtMgzvhtP8'];
  const gateIds = ['Up1trh_F8Hw', '6q03Q_Kh-H4', 'Z5RnqIOqgY4'];

  const renderPermanentStandee = (
    loopId: string,
    compact = false,
    gateTelemetryLabel?: string,
  ) => {
    const loop = loopById.get(loopId);
    const character = PERMANENT_OFFICE_CHARACTERS[loopId];
    if (!loop || !character) return null;

    const isSpotlighted =
      (scenario === 'meeting' && character.zone === 'meeting') ||
      (scenario === 'dispatch' &&
        (loopId === 'nOMWV1Hacco' ||
          loopId === 'bJ12_be9kYk' ||
          loopId === 'KLtMgzvhtP8')) ||
      (scenario === 'pr_handoff' && character.zone === 'workstations') ||
      (scenario === 'gate_guard' && character.zone === 'gates');

    return (
      <CharacterStandee
        key={loop.id}
        loop={loop}
        character={character}
        scenario={scenario}
        isSelected={selectedLoopId === loop.id}
        isSpotlighted={isSpotlighted}
        taskCount={taskCountByLoop.get(loop.id) ?? 0}
        compact={compact}
        gateTelemetryLabel={gateTelemetryLabel}
        onSelect={() => onSelectLoop(loop.id)}
      />
    );
  };

  return (
    <div className="virtual-office-wrapper">
      {/* Scenario Switcher Controls */}
      <div className="office-controls-bar">
        <div
          className="office-scenario-tabs"
          role="tablist"
          aria-label="虚拟办公室关键活动场景切换"
        >
          {OFFICE_SCENARIOS.map((item) => {
            const isActive = item.id === scenario;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`scenario-tab-${item.id}`}
                data-testid={`office-scenario-${item.id}`}
                aria-selected={isActive}
                className={`office-scenario-btn${isActive ? ' is-active' : ''}`}
                onClick={() => onSelectScenario(item.id)}
              >
                <span className="scenario-btn-dot" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="office-scenario-ticker" aria-live="polite">
          <Sparkles size={12} className="text-cyan" aria-hidden="true" />
          <span>{activeScenario.headline}</span>
        </div>
      </div>

      {/* 2.5D Isometric Virtual Office Stage */}
      <div
        className={`virtual-office-stage scenario-${scenario}`}
        data-testid="virtual-office-stage"
        role="region"
        aria-label="实时 2.5D 虚拟办公室主舞台"
      >
        {/* Obsidian Isometric Grid Floor */}
        <svg
          className="office-iso-grid-svg"
          viewBox="0 0 800 460"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <pattern
              id="obsidian-iso-pattern"
              width="64"
              height="36"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 32 0 L 64 18 L 32 36 L 0 18 Z"
                fill="none"
                stroke="rgba(76, 215, 246, 0.11)"
                strokeWidth="0.9"
              />
            </pattern>
            <radialGradient id="office-floor-glow" cx="50%" cy="42%" r="60%">
              <stop offset="0%" stopColor="rgba(6, 182, 212, 0.14)" />
              <stop offset="55%" stopColor="rgba(139, 92, 246, 0.06)" />
              <stop offset="100%" stopColor="rgba(9, 9, 11, 0)" />
            </radialGradient>
          </defs>
          <rect width="800" height="460" fill="url(#obsidian-iso-pattern)" />
          <rect width="800" height="460" fill="url(#office-floor-glow)" />
        </svg>

        {/* Upper Deck: Tactical Meeting Round Table + Dev & QA Workstations */}
        <div className="office-upper-deck">
          {/* Zone 1: Tactical Meeting Round Table */}
          <section
            className={`office-zone office-zone-meeting${
              scenario === 'meeting' ? ' is-focused' : ''
            }`}
            data-testid="office-zone-meeting"
            aria-label="战术会议圆桌区"
          >
            <div className="office-zone-header">
              <span className="office-zone-badge cyan">
                <Users size={11} aria-hidden="true" />
                <span>战术会议圆桌区</span>
              </span>
              <span className="office-zone-meta mono-value">
                {activeSprintTaskId}
              </span>
            </div>

            <div className="meeting-arena">
              <div className="meeting-characters-row">
                {meetingIds.map((id) => renderPermanentStandee(id))}
              </div>

              <div className="holo-round-table" aria-hidden="true">
                <div className="holo-table-ring" />
                <div className="holo-table-core" />
                <div className="holo-table-callout">
                  <span className="holo-callout-dot" />
                  <span>Clara · 产品经理</span>
                  <span className="holo-callout-task mono-value">
                    开会拆解 · {activeSprintTaskId}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Zone 2: Dev & QA Workstations + Holographic PR Handoff */}
          <section
            className={`office-zone office-zone-workstations${
              scenario === 'pr_handoff' || scenario === 'dispatch'
                ? ' is-focused'
                : ''
            }`}
            data-testid="office-zone-workstations"
            aria-label="研发与测试工位区"
          >
            <div className="office-zone-header">
              <span className="office-zone-badge violet">
                <Cpu size={11} aria-hidden="true" />
                <span>研发与测试工位区</span>
              </span>
              <span className="office-zone-meta mono-value">
                PR #{activePrNumber}
              </span>
            </div>

            {/* Glowing PR Handoff Bridge */}
            <div
              className={`pr-handoff-bridge${
                scenario === 'pr_handoff' ? ' is-active-handoff' : ''
              }`}
              data-testid="pr-handoff-bridge"
            >
              <svg
                className="pr-handoff-arc-svg"
                viewBox="0 0 260 54"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient
                    id="pr-energy-arc-grad"
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="0%"
                  >
                    <stop offset="0%" stopColor="#06B6D4" />
                    <stop offset="50%" stopColor="#4CD7F6" />
                    <stop offset="100%" stopColor="#34D399" />
                  </linearGradient>
                </defs>
                <path
                  d="M 18 46 Q 130 -4 242 46"
                  fill="none"
                  stroke="url(#pr-energy-arc-grad)"
                  strokeWidth={scenario === 'pr_handoff' ? 2.6 : 1.5}
                  strokeDasharray="6 5"
                  className="pr-energy-arc-path"
                />
              </svg>

              <button
                type="button"
                className="pr-holo-cube-pill"
                data-testid="pr-handoff-pill"
                onClick={onInspectPrHandoff}
                aria-label={`研发主管向测试主管交接 PR #${activePrNumber}，状态 ${activePrCiLabel}`}
              >
                <span className="pr-holo-cube-icon" aria-hidden="true">
                  <Box size={13} />
                </span>
                <span className="pr-handoff-text">
                  <span className="pr-handoff-route">研发主管 → 测试主管</span>
                  <span className="pr-handoff-badges">
                    <span className="pr-handoff-num mono-value">
                      <GitPullRequest size={10} aria-hidden="true" />
                      PR #{activePrNumber}
                    </span>
                    <span
                      className={`pr-handoff-ci tone-${activePrCiTone} mono-value`}
                    >
                      {activePrCiLabel}
                    </span>
                  </span>
                </span>
              </button>
            </div>

            <div className="workstation-characters-row">
              {workstationIds.map((id) => renderPermanentStandee(id))}
            </div>
          </section>
        </div>

        {/* Dynamic Temporary Collaborators Dispatch Bay */}
        {activeScenario.showCollaborators && (
          <section
            className="office-dispatch-bay"
            data-testid="temporary-collaborators-bay"
            aria-label="临时协作者支援工位"
          >
            <div className="dispatch-bay-header">
              <span className="dispatch-bay-title">
                <Zap size={12} className="text-amber" aria-hidden="true" />
                <span>子任务派发中 · 临时协作者已入场</span>
              </span>
              <span className="dispatch-bay-meta mono-value">
                +3 临时协作者 · 完成后自动离场
              </span>
            </div>

            <div className="dispatch-collaborators-grid">
              {TEMPORARY_COLLABORATORS.map((collab) => {
                const isSelected = selectedCollaboratorId === collab.id;
                return (
                  <button
                    key={collab.id}
                    type="button"
                    data-testid={`temp-collaborator-${collab.id}`}
                    className={`temp-collaborator-card accent-${collab.accent}${
                      isSelected ? ' is-selected' : ''
                    }`}
                    aria-pressed={isSelected}
                    aria-label={`临时协作者 ${collab.name}，由${collab.dispatchedByName}派发，${collab.statusBubble}`}
                    onClick={() => onSelectCollaborator(collab.id)}
                  >
                    <span className="temp-avatar-frame">
                      <img
                        src={collab.avatarSrc}
                        alt={`${collab.name} 3D Q版骨架临时协作者`}
                        className="temp-avatar-img"
                      />
                    </span>
                    <span className="temp-collab-info">
                      <span className="temp-collab-top">
                        <span className="temp-collab-name">{collab.name}</span>
                        <span className="temp-tag-pill">临时支援</span>
                      </span>
                      <span className="temp-collab-status mono-value">
                        {collab.statusBubble}
                      </span>
                      <span className="temp-collab-parent">
                        派发自：{collab.dispatchedByName}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Frosted-Glass Divider + Zone 3: Three Quality Gate Stations */}
        <section
          className={`office-zone office-zone-gates${
            scenario === 'gate_guard' ? ' is-focused' : ''
          }`}
          data-testid="office-zone-gates"
          aria-label="三大专项门禁卡位"
        >
          <div className="office-zone-header">
            <span className="office-zone-badge emerald">
              <ShieldCheck size={11} aria-hidden="true" />
              <span>三大专项门禁卡位</span>
            </span>
            <span
              className="office-zone-meta mono-value"
              data-testid="office-gates-ci-summary"
            >
              {githubActionsSummary}
            </span>
          </div>

          <div className="gates-cubicles-grid">
            {gateIds.map((loopId) => {
              const char = PERMANENT_OFFICE_CHARACTERS[loopId];
              const gateLabel =
                loopId === 'Up1trh_F8Hw'
                  ? 'Web Accessibility · WCAG AA ✓'
                  : loopId === '6q03Q_Kh-H4'
                    ? 'Performance · LCP 0.8s'
                    : 'Security · 0 告警';
              return (
                <div
                  key={loopId}
                  className={`gate-cubicle accent-${char?.accent ?? 'cyan'}`}
                >
                  {renderPermanentStandee(loopId, true, gateLabel)}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
