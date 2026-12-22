import '@testing-library/jest-dom/vitest';
import { HumanCharacter3D } from '../components/HumanCharacter3D';
import { registerSyncOffice2DFallback } from '../components/Office2DFallbackLoader';
import { OfficeDioramaSvg } from '../components/OfficeDioramaSvg';

registerSyncOffice2DFallback({
  OfficeDioramaSvg,
  HumanCharacter3D,
});
