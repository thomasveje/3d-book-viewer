import { expect, it } from 'vitest';
import { Texture, Vector3 } from 'three';
import { fitStripes, STRIPE_MM } from '../../src/scene.js';

// The edge texture's stripes vary along its v. On the spine and fore-edge (rotated a quarter turn in
// scene.js) the thickness runs along the face's u, on head and tail along its v. Either way one
// millimetre of thickness must cross 1 / STRIPE_MM repeats of the stripes.
it.each([
  ['spine and fore-edge', Math.PI / 2, [1, 0]],
  ['head and tail', 0, [0, 1]],
])('fits the edge stripes to the thickness on the %s', (_, rotation, [du, dv]) => {
  const tex = new Texture();
  tex.rotation = rotation;
  fitStripes(tex, 7.02);
  tex.updateMatrix();
  const step = new Vector3(du, dv, 0).applyMatrix3(tex.matrix); // z = 0: a direction, the offset left out
  expect(Math.abs(step.y)).toBeCloseTo(7.02 / STRIPE_MM);
});
