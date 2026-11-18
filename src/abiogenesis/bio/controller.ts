// Sense -> act controller (WP-41).
//
// A tiny fixed-topology recurrent network whose weights live in a "controller"
// gene. Nothing about behaviour is scripted: chemotaxis, fleeing, hunting and
// depth-keeping can only appear if mutations to these weights pay off.
//
// Topology: INPUTS -> HIDDEN (tanh, each hidden unit also feeds back its own
// previous value) -> OUTPUTS (tanh). Weight layout in the gene:
//   [ W1: HIDDEN x (INPUTS + 1 bias) | R: HIDDEN self-recurrent | W2: OUTPUTS x (HIDDEN + 1 bias) ]
// Evaluated every CONTROLLER_PERIOD ticks per cell; state persists in the cell
// (hidden activations then outputs) so saves resume exactly.

export const CONTROLLER_INPUTS = 14;
export const CONTROLLER_HIDDEN = 6;
export const CONTROLLER_OUTPUTS = 5;
export const CONTROLLER_PERIOD = 4;
export const CONTROLLER_WEIGHT_COUNT =
  CONTROLLER_HIDDEN * (CONTROLLER_INPUTS + 1) + CONTROLLER_HIDDEN + CONTROLLER_OUTPUTS * (CONTROLLER_HIDDEN + 1);
export const CONTROLLER_STATE_SIZE = CONTROLLER_HIDDEN + CONTROLLER_OUTPUTS;

/** Input slots (all roughly in -1..1). */
export const SENSE = {
  foodGradient: 0, // food ahead minus behind along the body axis
  foodLocal: 1, // food density around the cell
  light: 2, // brightness at this depth
  threat: 3, // bigger predators nearby
  prey: 4, // smaller cells nearby
  energy: 5, // own energy fraction
  contact: 6, // touching another cell
  depth: 7, // 0 at the top, 1 at the floor
  flowUp: 8, // local upward flow
  memory: 9, // own previous thrust output
  reductantGradient: 10, // WP-30 field gradients (0 until fields are wired)
  oxidantGradient: 11,
  carbonGradient: 12,
  temperature: 13
} as const;

/** Output slots (tanh, -1..1). */
export const ACT = {
  thrust: 0, // gates flagella force
  turn: 1, // steering torque
  buoyancy: 2, // rise or sink
  adhere: 3, // stick to surfaces / kin (WP-45)
  engulf: 4 // predators: attempt an attack only when > 0
} as const;

export function createControllerState(): number[] {
  return new Array<number>(CONTROLLER_STATE_SIZE).fill(0);
}

/** Small random sparse weights: a weak, barely-wired controller (for de novo genes). */
export function createDeNovoControllerWeights(rng: () => number): number[] {
  const weights = new Array<number>(CONTROLLER_WEIGHT_COUNT).fill(0);
  const wired = 4 + Math.floor(rng() * 6);
  for (let index = 0; index < wired; index += 1) {
    weights[Math.floor(rng() * CONTROLLER_WEIGHT_COUNT)] = (rng() - 0.5) * 1.2;
  }
  return weights;
}

/**
 * One network step. Reads `inputs`, updates `state` in place (hidden values,
 * then outputs). Missing or short weight arrays are treated as zeros.
 */
export function evaluateController(weights: readonly number[], inputs: Float64Array, state: number[]): void {
  const hiddenWeightsEnd = CONTROLLER_HIDDEN * (CONTROLLER_INPUTS + 1);
  const recurrentEnd = hiddenWeightsEnd + CONTROLLER_HIDDEN;
  for (let h = 0; h < CONTROLLER_HIDDEN; h += 1) {
    const row = h * (CONTROLLER_INPUTS + 1);
    let sum = weights[row + CONTROLLER_INPUTS] ?? 0;
    for (let i = 0; i < CONTROLLER_INPUTS; i += 1) sum += (weights[row + i] ?? 0) * inputs[i];
    sum += (weights[hiddenWeightsEnd + h] ?? 0) * (state[h] ?? 0);
    state[h] = Math.tanh(sum);
  }
  for (let o = 0; o < CONTROLLER_OUTPUTS; o += 1) {
    const row = recurrentEnd + o * (CONTROLLER_HIDDEN + 1);
    let sum = weights[row + CONTROLLER_HIDDEN] ?? 0;
    for (let h = 0; h < CONTROLLER_HIDDEN; h += 1) sum += (weights[row + h] ?? 0) * state[h];
    state[CONTROLLER_HIDDEN + o] = Math.tanh(sum);
  }
}

export function controllerOutput(state: readonly number[] | undefined, slot: number): number {
  return state ? state[CONTROLLER_HIDDEN + slot] ?? 0 : 0;
}
