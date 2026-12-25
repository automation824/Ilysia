/** Looking around inside the house with the pointer — shared by the live 3D room (scene.ts → room3d.setTurn) and
 *  the recorded tour for browsers without WebGL (scene.ts initSequence). */
/** the furthest turn from the pointer alone, in radians: 100° left/right (200° from edge to edge), 10° up/down */
export const LOOK = { yaw: 1.75, pitch: 0.17 };
/** pointer position (−1..1 from the middle) → share of the furthest turn: calm in the middle, so pointing at a photo
 *  or a chair stays easy, and turning faster and faster towards the edges (half way out ≈ 20°, the edge = 100°) */
export const lookCurve = (v: number) => v * (0.2 + 0.8 * v * v);
/** while walking the look narrows to this share and opens again where you stop (the recorded tour's walking frames
 *  reach only ±35° past the view; at the stops it has full 360° panoramas) */
export const LOOK_WALKING = 0.33;
