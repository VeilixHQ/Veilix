import type { colorCorrection } from '@remotion/effects/color-correction'

export const GRADE: Parameters<typeof colorCorrection>[0] = {
  exposure: 0.06,
  temperature: -0.1,
  tint: -0.02,
  shadows: 0.16,
  highlights: -0.08,
  blacks: 0.04,
  contrast: 0.94,
  saturation: 0.84,
  vibrance: 0.04,
}
