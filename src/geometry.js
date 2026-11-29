// The closed book block in 3D: pure functions, millimetres, coordinates as in PLAN.md section 5.
// The book lies on the table (z up), spine along the y axis at x = 0, head toward +y.
// Closed with the front up: page 1 faces +z, the last page faces −z.

// The block as a box: x 0 → trim width (spine → fore-edge), y centred, z 0 → thickness.
export function blockBox(trim, thickness) {
  return {
    min: [0, -trim.height / 2, 0],
    max: [trim.width, trim.height / 2, thickness],
  };
}

export const center = (box) => box.min.map((v, i) => (v + box.max[i]) / 2);
export const size = (box) => box.max.map((v, i) => v - box.min[i]);

// Camera distance from a face's centre so a w × h face fits a perspective view
// with vertical field of view `fov` (degrees) and the given aspect (width / height), with some margin.
export function fitDistance(w, h, fov, aspect, margin = 1.15) {
  const half = Math.tan((fov * Math.PI) / 360);
  return (margin * Math.max(h, w / aspect)) / (2 * half);
}

// Camera views looking square at the front, the spine and the back, the head always up (+y).
// Each gives the camera position, the point it looks at and its up vector.
// Seen like a book in the hand: front with the spine left; spine with the front cover right;
// back with the spine right.
export function presets(box, fov, aspect) {
  const c = center(box);
  const s = size(box);
  const [w, h, t] = s;
  const up = [0, 1, 0];
  const at = (axis, sign, faceW) => {
    const p = [...c];
    p[axis] += sign * (s[axis] / 2 + fitDistance(faceW, h, fov, aspect));
    return { position: p, target: c, up };
  };
  return {
    front: at(2, +1, w),
    spine: at(0, -1, t),
    back: at(2, -1, w),
  };
}
