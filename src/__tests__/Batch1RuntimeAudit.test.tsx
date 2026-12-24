import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PERMANENT_LOOP_ROSTER } from '../../shared/loopRoster';
import {
  CLARA_DEPARTMENT_RESPONSES,
  CLARA_PATROL_LOOP,
  PERMANENT_OFFICE_CHARACTERS,
  TEMPORARY_COLLABORATORS,
} from '../data/officeCharacters';
import { SEED_LOOPS, SEED_TASKS } from '../data/seedData';
import { VirtualOfficeStage } from '../components/VirtualOfficeStage';
import { DEFAULT_WORKFLOW_STATE } from '../services/workflowState';
import {
  disposeObject3DResources,
  type SharedAnimationLibrary,
} from '../three/glbAssetLoader';
import {
  buildRandomOfficeEvent,
  RANDOM_OFFICE_EVENT_IDS,
} from '../three/randomOfficeEvents';
import {
  FLAGSHIP_CHARACTER_CONFIGS,
  GlbSkinnedRigAdapter,
} from '../three/rigAdapter';
import type { OverviewMetricsData } from '../utils/metrics';

function createSkinnedMeshWithSkeleton(isSharedTemplate = false): {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
} {
  const root = new THREE.Group();
  const bone = new THREE.Bone();
  bone.name = 'mixamorigHips';
  root.add(bone);

  const geometry = new THREE.BoxGeometry(0.2, 1.6, 0.2);
  const vertexCount = geometry.attributes.position.count;
  const skinIndices = new Uint16Array(vertexCount * 4);
  const skinWeights = new Float32Array(vertexCount * 4);
  for (let i = 0; i < vertexCount; i += 1) {
    skinWeights[i * 4] = 1;
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const skinnedMesh = new THREE.SkinnedMesh(geometry, material);
  const skeleton = new THREE.Skeleton([bone]);
  skinnedMesh.bind(skeleton);
  if (isSharedTemplate) {
    skinnedMesh.userData.sharedTemplateResource = true;
  }
  root.add(skinnedMesh);

  return { root, skeleton, geometry, material };
}

describe('Batch 1 runtime audit: GPU disposal, strict preferences & 11-character HUD', () => {
  it('disposes THREE.Skeleton on non-shared SkinnedMesh instances and skips shared templates', () => {
    const owned = createSkinnedMeshWithSkeleton(false);
    const ownedSkelDispose = vi.spyOn(owned.skeleton, 'dispose');
    disposeObject3DResources(owned.root);
    expect(ownedSkelDispose).toHaveBeenCalledTimes(1);

    const shared = createSkinnedMeshWithSkeleton(true);
    const sharedSkelDispose = vi.spyOn(shared.skeleton, 'dispose');
    disposeObject3DResources(shared.root);
    expect(sharedSkelDispose).not.toHaveBeenCalled();

    // Clean up shared test allocations
    shared.skeleton.dispose();
    shared.geometry.dispose();
    shared.material.dispose();
  });

  it('GlbSkinnedRigAdapter.dispose() uncaches clips and disposes owned SkinnedMesh skeletons', () => {
    const { root, skeleton } = createSkinnedMeshWithSkeleton(false);
    const skelDisposeSpy = vi.spyOn(skeleton, 'dispose');

    const idleClip = new THREE.AnimationClip('Idle_Loop', 1, [
      new THREE.QuaternionKeyframeTrack('mixamorigHips.quaternion', [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
    ]);
    const animLib: SharedAnimationLibrary = {
      scene: new THREE.Group(),
      clips: [idleClip],
    };

    const adapter = new GlbSkinnedRigAdapter(
      'clara-dispose-audit',
      'permanent',
      FLAGSHIP_CHARACTER_CONFIGS.clara!,
      root,
      animLib,
    );

    // Trigger clip action creation
    adapter.updatePose('idle', 0, 0.1, 0.016, false, false);

    const internal = adapter as unknown as {
      mixer: THREE.AnimationMixer;
      actions: Map<string, THREE.AnimationAction>;
      coffeeMug: THREE.Object3D | null;
    };
    const uncacheClipSpy = vi.spyOn(internal.mixer, 'uncacheClip');
    const uncacheRootSpy = vi.spyOn(internal.mixer, 'uncacheRoot');

    const actionCountBeforeDispose = internal.actions.size;
    expect(actionCountBeforeDispose).toBeGreaterThan(0);
    expect(internal.coffeeMug).toBeNull();

    adapter.dispose();

    expect(uncacheClipSpy).toHaveBeenCalledTimes(actionCountBeforeDispose);
    expect(uncacheRootSpy).toHaveBeenCalledWith(root);
    expect(internal.actions.size).toBe(0);
    expect(skelDisposeSpy).toHaveBeenCalledTimes(1);
  });

  it('never assigns handheld coffee mugs across any RandomOfficeEvent', () => {
    for (let step = 0; step < RANDOM_OFFICE_EVENT_IDS.length; step += 1) {
      const eventId = RANDOM_OFFICE_EVENT_IDS[step];
      const event = buildRandomOfficeEvent(eventId, step, 0, 12_000);
      for (const [id, hasCup] of Object.entries(event.coffeeCupByParticipant)) {
        expect(
          hasCup,
          `Unexpected handheld coffee cup for ${id} during event ${eventId}`,
        ).toBe(false);
      }
    }
  });

  it('enforces strict zero-"保安" display copy for sec (前台) across all 11 character definitions', () => {
    // Verify all 8 permanent loops + 3 temporary collaborators = 11 total roles
    expect(PERMANENT_LOOP_ROSTER).toHaveLength(8);
    expect(Object.keys(PERMANENT_OFFICE_CHARACTERS)).toHaveLength(8);
    expect(TEMPORARY_COLLABORATORS).toHaveLength(3);

    // Role sec (Z5RnqIOqgY4) must display "前台" everywhere
    const secRoster = PERMANENT_LOOP_ROSTER.find((r) => r.loopId === 'Z5RnqIOqgY4');
    expect(secRoster).toBeDefined();
    expect(secRoster?.name).toBe('前台');
    expect(secRoster?.shortName).toBe('前台');
    expect(secRoster?.roleTitle).toContain('前台');

    const secChar = PERMANENT_OFFICE_CHARACTERS['Z5RnqIOqgY4'];
    expect(secChar).toBeDefined();
    expect(secChar.displayName).toBe('前台');
    expect(secChar.roleTitle).toContain('前台');

    // Zero "保安" display strings anywhere in display-facing metadata, patrol scripts, or responses
    for (const loop of PERMANENT_LOOP_ROSTER) {
      expect(loop.name).not.toContain('保安');
      expect(loop.shortName).not.toContain('保安');
      expect(loop.roleTitle).not.toContain('保安');
      expect(loop.department).not.toContain('保安');
    }
    for (const char of Object.values(PERMANENT_OFFICE_CHARACTERS)) {
      expect(char.displayName).not.toContain('保安');
      expect(char.roleTitle).not.toContain('保安');
      expect(char.stationLabel).not.toContain('保安');
      for (const bubble of Object.values(char.stageBubbles)) {
        expect(bubble).not.toContain('保安');
      }
    }
    for (const collab of TEMPORARY_COLLABORATORS) {
      expect(collab.name).not.toContain('保安');
      expect(collab.roleTitle).not.toContain('保安');
      expect(collab.stationLabel).not.toContain('保安');
    }
    for (const stop of CLARA_PATROL_LOOP) {
      expect(stop.bubble).not.toContain('保安');
    }
    for (const resp of Object.values(CLARA_DEPARTMENT_RESPONSES)) {
      expect(resp).not.toContain('保安');
    }
  });

  it('displays all 11 characters with group counts and role/station tooltips in the roster popover and guards stale collaborator focus', () => {
    const metrics: OverviewMetricsData = {
      totalTasks: SEED_TASKS.length,
      completedTasks: 4,
      activeTasks: 6,
      blockedTasks: 0,
      closureRate: '40%',
      activeLoopsCount: SEED_LOOPS.length,
      openPrCount: 1,
      mergedPrCount: 3,
    } as unknown as OverviewMetricsData;

    render(
      <VirtualOfficeStage
        loops={SEED_LOOPS}
        workflow={{
          ...DEFAULT_WORKFLOW_STATE,
          stage: 'intake_translate',
          lifecyclePhase: 'working',
          stageLabel: '需求接收与转译',
          activeDepartment: '总调度中心',
          activeOwners: DEFAULT_WORKFLOW_STATE.activeOwners ?? [],
          activeTaskSummary: DEFAULT_WORKFLOW_STATE.activeTaskSummary ?? '',
          lastSyncedAt: DEFAULT_WORKFLOW_STATE.updatedAt,
          ciStatus: 'passing',
          mode: 'replay',
          stageIndex: 0,
        }}
        metrics={metrics}
        selectedLoopId="Z5RnqIOqgY4"
        selectedCollaboratorId="dev-eng"
        taskCountByLoop={new Map()}
        activePrNumber={null}
        activePrCiLabel="CI 通过"
        activePrCiTone="emerald"
        githubActionsSummary="全部通过"
        isReplaying={false}
        onToggleReplay={vi.fn()}
        onSelectStage={vi.fn()}
        onClearStageOverride={vi.fn()}
        hasManualOverride={false}
        officeModeOverride="auto"
        officeActivityMode="work"
        onSetOfficeModeOverride={vi.fn()}
        onSelectLoop={vi.fn()}
        onSelectCollaborator={vi.fn()}
        onClearSelection={vi.fn()}
      />,
    );

    // Open the 11-character roster popover
    const rosterToggle = screen.getByTestId('office-roster-toggle');
    fireEvent.click(rosterToggle);

    const popover = screen.getByTestId('office-roster-popover');
    expect(popover).toHaveTextContent('成员列表（11）');
    expect(popover).toHaveTextContent('常驻团队 · 8');

    // Every single one of the 11 characters must be present with a roleTitle + stationLabel tooltip
    const rosterItems = popover.querySelectorAll<HTMLButtonElement>('[data-roster-item="true"]');
    expect(rosterItems).toHaveLength(11);
    for (const item of rosterItems) {
      expect(item.title).toMatch(/· .+（.+）/);
    }

    // Role sec (Z5RnqIOqgY4) shows 前台 in the roster and focused drawer (because dev-eng is NOT active in INSIGHTS, stale selectedCollaboratorId falls back to selectedLoopId)
    const secItem = screen.getByTestId('office-roster-item-Z5RnqIOqgY4');
    expect(secItem).toHaveTextContent('前台');
    expect(secItem.title).toContain('前台');
    expect(secItem.title).not.toContain('保安');

    const drawer = screen.getByTestId('office-character-drawer');
    expect(drawer).toHaveTextContent('前台');
    expect(drawer).not.toHaveTextContent('开发者');
  });
});
