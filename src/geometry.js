// The book block in 3D: pure functions, millimetres, coordinates as in PLAN.md section 5.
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

// The open book with `k` of `leaves` turned to the left, each leaf `sheet` mm thick. Each side is one box,
// null when it has no leaves; both lie on the table and meet at the spine (the zero-width gutter).
export function stacks(trim, leaves, sheet, k) {
  const side = (x0, x1, n) =>
    n > 0 ? { min: [x0, -trim.height / 2, 0], max: [x1, trim.height / 2, n * sheet] } : null;
  return { left: side(-trim.width, 0, k), right: side(0, trim.width, leaves - k) };
}

export const LEAF_SEGMENTS = 40;
export const CURL = 0.6; // radians the fore-edge runs ahead of the hinge mid-turn

// Cross-section of a leaf `width` mm wide turning over the spine: t = 0 lies flat on the right, t = 1 flat
// on the left. Points [x, z] from the hinge to the fore-edge, relative to the hinge. The base angle goes
// 0 → π and each segment is turned a little further than the one before, most mid-turn, so the paper bends
// and the fore-edge leads. No segment passes π, so the leaf never dips below its hinge. A turn back to the
// right runs t from 1 to 0 with `-curl`, so the fore-edge leads that way too.
export function leafCurve(t, width, curl = CURL, segments = LEAF_SEGMENTS) {
  const base = Math.PI * t;
  const bend = curl * Math.sin(Math.PI * t);
  const step = width / segments;
  const points = [[0, 0]];
  for (let i = 0; i < segments; i++) {
    const a = Math.min(Math.PI, base + (bend * (i + 0.5)) / segments);
    const [x, z] = points[i];
    points.push([x + step * Math.cos(a), z + step * Math.sin(a)]);
  }
  return points;
}

// Height of the turning leaf's hinge, going from the top of the stack it leaves (`from`, without the leaf)
// to the top of the one it joins (`to`), lifted mid-turn by half the difference so the leaf never cuts
// into the higher stack.
export const hingeHeight = (t, from, to) =>
  from + (to - from) * t + (Math.abs(to - from) / 2) * Math.sin(Math.PI * t);
