import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PerformanceRadarCard } from '../components/PerformanceRadarCard';
import type { OverviewMetricsData } from '../utils/metrics';

function buildMetrics(sparklinePoints: number[]): OverviewMetricsData {
  return {
    totalLoops: 8,
    activeLoops: 8,
    inProgressTasks: 2,
    totalTasks: 12,
    doneTasks: 10,
    codingTasksCount: 2,
    openPrCount: 1,
    prMergeRate: 100,
    mergedPrCount: 12,
    totalPrCount: 12,
    ciPassRate: 100,
    passingCiCount: 7,
    totalCiPipelines: 7,
    efficiencyIndex: 94.0,
    sprintProgress: 83,
    closureRate: '83%',
    avgHealthScore: 2,
    healthStatusLabel: '健康',
    healthTone: 'healthy',
    isLiveMetrics: true,
    sparklinePoints,
    autonomyDistribution: {
      CREATE_SUGGESTIONS: 2,
      CREATE_ASSETS: 4,
      SUBMIT_ASSETS: 2,
    },
  };
}

describe('PerformanceRadarCard sparkline rendering', () => {
  it('uses userSpaceOnUse stroke gradient, non-scaling-stroke, and a CSS endpoint dot for flat series', () => {
    const { container } = render(
      <PerformanceRadarCard metrics={buildMetrics([94, 94, 94, 94, 94, 94, 94])} />,
    );

    const gradient = container.querySelector('linearGradient#spark-stroke');
    expect(gradient).not.toBeNull();
    expect(gradient?.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
    expect(gradient?.getAttribute('x1')).toBe('0');
    expect(gradient?.getAttribute('y1')).toBe('0');
    expect(gradient?.getAttribute('x2')).toBe('220');
    expect(gradient?.getAttribute('y2')).toBe('0');

    const glowPath = container.querySelector('.sparkline-glow-path');
    expect(glowPath).not.toBeNull();
    expect(glowPath?.getAttribute('vector-effect')).toBe('non-scaling-stroke');

    // Stretched SVG <circle> markers are removed
    expect(container.querySelectorAll('.sparkline-svg circle')).toHaveLength(0);

    // Endpoint dot is CSS-positioned inside .sparkline-stage
    const stage = container.querySelector('.sparkline-stage');
    expect(stage).not.toBeNull();
    const dot = stage?.querySelector('.sparkline-endpoint-dot') as HTMLElement | null;
    expect(dot).not.toBeNull();
    expect(dot?.getAttribute('aria-hidden')).toBe('true');

    // For val = 94: lastX = 216, lastY = 72 - 0.94 * 60 = 15.6
    expect(parseFloat(dot!.style.left)).toBeCloseTo((216 / 220) * 100, 3);
    expect(parseFloat(dot!.style.top)).toBeCloseTo((15.6 / 82) * 100, 3);
  });

  it('positions the CSS endpoint dot accurately for varying series including clamped bounds', () => {
    const { container } = render(
      <PerformanceRadarCard metrics={buildMetrics([10, 45, 80, 100])} />,
    );
    const dot = container.querySelector('.sparkline-endpoint-dot') as HTMLElement | null;
    expect(dot).not.toBeNull();
    // For val = 100: lastX = 216, lastY = 12
    expect(parseFloat(dot!.style.left)).toBeCloseTo((216 / 220) * 100, 3);
    expect(parseFloat(dot!.style.top)).toBeCloseTo((12 / 82) * 100, 3);
  });

  it('handles single-point series using the fallback geometry', () => {
    const { container } = render(
      <PerformanceRadarCard metrics={buildMetrics([75])} />,
    );
    const dot = container.querySelector('.sparkline-endpoint-dot') as HTMLElement | null;
    expect(dot).not.toBeNull();
    // Single point [75] falls back to [50, 75] -> lastX = 216, lastY = 72 - 0.75 * 60 = 27
    expect(parseFloat(dot!.style.left)).toBeCloseTo((216 / 220) * 100, 3);
    expect(parseFloat(dot!.style.top)).toBeCloseTo((27 / 82) * 100, 3);
  });

  it('handles empty series cleanly without NaN coordinates', () => {
    const { container } = render(
      <PerformanceRadarCard metrics={buildMetrics([])} />,
    );
    const dot = container.querySelector('.sparkline-endpoint-dot') as HTMLElement | null;
    expect(dot).not.toBeNull();
    // Empty [] falls back to [50, 50] -> lastX = 216, lastY = 72 - 0.5 * 60 = 42
    expect(parseFloat(dot!.style.left)).toBeCloseTo((216 / 220) * 100, 3);
    expect(parseFloat(dot!.style.top)).toBeCloseTo((42 / 82) * 100, 3);
  });
});
