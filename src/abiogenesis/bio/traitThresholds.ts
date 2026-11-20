// Trait thresholds shared by the sim and the renderer (kept dependency-free so
// the renderer bundle does not pull in the genome code).

/**
 * Surface stickiness at which a cell can hold on to rock. Gaining an adhesion
 * gene is the jump (a holdfast appears, weak but working); point mutations then
 * tune how hard it grips, which decides how fast a current it can live in.
 */
export const HOLDFAST_GRIP = 0.3;

/**
 * Digging ability at which a cell can enter soft sediment. Like the holdfast,
 * the gene appearing is the jump (a shallow burrower); point mutations then
 * deepen how far it can dig, which decides which predators can follow it and
 * how much of the porewater chemistry it reaches.
 */
export const BURROW_MIN = 0.2;
