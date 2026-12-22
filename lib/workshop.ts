import type { Mode } from './swap/state'
import type { Stage } from '@/types/type'

// Starting selection for the walkthrough. The controls in chat override this per quote.
export const DEFAULT_MODE: Mode = 'autonomous'

// Uncomment exactly one line and save to switch lessons.
// export const stage: Stage = 'credits'
// export const stage: Stage = 'purchase'
export const stage: Stage = 'agent'
