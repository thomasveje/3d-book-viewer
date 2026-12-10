// The 3D view: three.js scene, camera and orbit controls. Built from the pure geometry in geometry.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CURL, gutterShade, LEAF_SEGMENTS, leafBase, leafCurve, presets, restBinding, sidePoint, size, turnBinding } from './geometry.js';

const FOV = 30; // degrees, vertical; narrow enough that the book isn't distorted
const PAPER = 0xf7f5f0;
export const STRIPE_MM = 8; // thickness covered by one repeat of the edge texture: 16 lines, 0.5 mm apart

// Repeat an edge texture (rotated or not) so its stripes run across a block this thick. three.js rotates
// a texture before it repeats it, so the repeat that counts is along the texture's v either way.
export const fitStripes = (tex, thickness) => tex.repeat.set(1, thickness / STRIPE_MM);

// The cut edges of the block: lines parallel to the pages, 0.5 mm apart rather than one per 0.1 mm sheet
// (those would blur to flat colour at normal distance). A fixed pattern, not random, so screenshots are stable.
function edgeTexture() {
  const shades = [247, 238, 244, 233, 246, 240, 236, 245, 241, 234, 247, 239, 243, 235, 246, 237];
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = shades.length;
  const ctx = canvas.getContext('2d');
  shades.forEach((s, i) => {
    ctx.fillStyle = `rgb(${s},${s - 2},${s - 6})`;
    ctx.fillRect(0, i, 1, 1);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); // throws without WebGL2
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8a8d91);
  // Even all round, so head and tail look like the other faces. With the 1.7 camera light below, a face seen
  // square on shows the paper at its own colour: change the two together.
  scene.add(new THREE.AmbientLight(0xffffff, 1.53));
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 20000);
  // The light moves with the camera, from slightly above left, so the face you look at square on shows
  // the paper and the page at their own colour, and faces seen at an angle shade off.
  const light = new THREE.DirectionalLight(0xffffff, 1.7);
  light.position.set(-0.3, 0.5, 1);
  light.target.position.set(0, 0, -1);
  camera.add(light, light.target);
  scene.add(camera);
  const controls = new OrbitControls(camera, canvas);
  controls.addEventListener('change', render);

  // The book as two stacks of leaves (PLAN.md section 5), each one box.
  // Faces in BoxGeometry order: +x, −x, +y head, −y tail, +z the page facing up, −z the page facing the table.
  // The x faces map u to z and the y faces map v to z, so their stripes run in different texture directions.
  // Page textures need no flipping: on the +z face u runs left to right, so a left-hand page's outer edge is
  // at the left; on the −z face u runs right to left as seen from below, so a page's spine edge is where its
  // spine is.
  const edge = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  // A page texture is multiplied by the paper colour, as ink sits on the paper.
  const page = () => new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.9 });
  const GUTTER_SEGMENTS = 128; // across the page: vertices about 1 mm apart, for the gutter's shape and shading
  // A stack whose spine is at local x = `spine` (+0.5 for the left stack, −0.5 for the right).
  function stack(spine) {
    const across = edgeTexture(); // lines vary along v
    const along = edgeTexture();
    along.rotation = Math.PI / 2; // lines vary along u
    const xEdge = edge(along);
    const yEdge = edge(across);
    const top = page();
    top.vertexColors = true; // the gutter shading; only the page facing up uses it
    const bottom = page();
    const geometry = new THREE.BoxGeometry(1, 1, 1, GUTTER_SEGMENTS);
    const position = geometry.attributes.position;
    const colors = new THREE.Float32BufferAttribute(new Float32Array(position.count * 3).fill(1), 3);
    geometry.setAttribute('color', colors);
    const mesh = new THREE.Mesh(geometry, [xEdge, xEdge, yEdge, yEdge, top, bottom]);
    mesh.visible = false;
    scene.add(mesh);
    const flat = position.array.slice(); // the unit box
    const out = spine < 0 ? 1 : -1; // which way x runs away from the spine
    let shaped = null; // what the shape was worked out for
    let shaded = null; // and the shading: not every frame of a turn, as it doesn't change with the gutter
    // Lay the unit box out as the stack box `b` bent at the spine as `side` of binding `g` gives it
    // (geometry.js sidePoint), in millimetres, and darken its top page toward the spine on an open book.
    // The box fills the side from the bottom up; the rest, if any, is the turning leaf.
    function shape(b, g, side, open) {
      const [width, height, thick] = size(b);
      const key = `${width} ${height} ${thick} ${g} ${side.h} ${open}`;
      if (key === shaped) return;
      shaped = key;
      for (let i = 0; i < position.count; i++) {
        const u = (flat[3 * i + 2] + 0.5) * (thick / side.h);
        const [x, z] = sidePoint(g, side, Math.abs(flat[3 * i] - spine) * width, u);
        position.setXYZ(i, out * x, flat[3 * i + 1] * height, z);
      }
      position.needsUpdate = true;
      geometry.computeVertexNormals();
      geometry.computeBoundingSphere();
      if (`${width} ${open}` === shaded) return;
      shaded = `${width} ${open}`;
      const { start, count } = geometry.groups[4]; // 4: the +z face, the page facing up, as in pick
      for (let j = start; j < start + count; j++) {
        const i = geometry.index.getX(j);
        const f = open ? gutterShade(Math.abs(flat[3 * i] - spine) * width) : 1;
        colors.setXYZ(i, f, f, f);
      }
      colors.needsUpdate = true;
    }
    return {
      mesh,
      top,
      bottom,
      // Show the stack as this box (geometry.js stacks), bent at the spine as `side` of binding `g` gives
      // it, or hide it for null. `open`: the book lies open, so the page on top darkens toward the gutter.
      set(b, g, side, open) {
        mesh.visible = !!b;
        if (!b) return;
        fitStripes(along, size(b)[2]);
        fitStripes(across, size(b)[2]);
        shape(b, g, side, open);
      },
    };
  }
  const left = stack(0.5);
  const right = stack(-0.5);
  let framed = { left: null, right: null }; // the stacks the views frame
  let shown = { b: null, open: false }; // the stacks setBook shows
  const thick = (s) => (s ? size(s)[2] : 0);
  let pending = null; // the binding the stacks are still to be bent to (bend)
  // Bend the stacks shown at the spine as binding `b` gives it (geometry.js restBinding or turnBinding), once,
  // before they are next drawn or picked: as a turn starts or ends, setBook and setLeaf both ask for it.
  function bend(b) {
    pending = b;
    render();
  }
  function bent() {
    if (!pending) return;
    left.set(shown.b?.left ?? null, pending.g, pending.left, shown.open);
    right.set(shown.b?.right ?? null, pending.g, pending.right, shown.open);
    pending = null;
  }

  // The leaf being turned: a strip of LEAF_SEGMENTS bent along geometry.js leafCurve, front page on its
  // upper side (as it lies on the right), back page on its lower side. Both sides share the positions; the
  // back's u is mirrored so the back page reads the right way round once the leaf lies on the left.
  const strip = (mirror) => {
    const g = new THREE.BufferGeometry();
    const uv = [];
    for (let i = 0; i <= LEAF_SEGMENTS; i++) {
      const u = i / LEAF_SEGMENTS;
      uv.push(mirror ? 1 - u : u, 0, mirror ? 1 - u : u, 1); // tail, head
    }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const index = [];
    for (let i = 0; i < LEAF_SEGMENTS; i++) {
      const [a, b, c, d] = [2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 3];
      index.push(a, c, b, b, c, d); // counter-clockwise seen from +z while the leaf lies on the right
    }
    g.setIndex(index);
    return g;
  };
  const leafPositions = new THREE.Float32BufferAttribute(new Float32Array((LEAF_SEGMENTS + 1) * 2 * 3), 3);
  const leafNormals = new THREE.Float32BufferAttribute(new Float32Array((LEAF_SEGMENTS + 1) * 2 * 3), 3); // same shape both sides
  const leafColors = new THREE.Float32BufferAttribute(new Float32Array((LEAF_SEGMENTS + 1) * 2 * 3), 3); // the gutter shading
  const leafFront = page();
  const leafBack = page();
  leafBack.side = THREE.BackSide;
  const leafMeshes = [[strip(false), leafFront], [strip(true), leafBack]].map(([g, m]) => {
    m.vertexColors = true;
    g.setAttribute('position', leafPositions);
    g.setAttribute('normal', leafNormals);
    g.setAttribute('color', leafColors);
    const mesh = new THREE.Mesh(g, m);
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  });

  const raycaster = new THREE.Raycaster();

  // Draw once the calls that change the scene in this task are done (still before the browser paints), so a
  // frame that moves the stacks, the leaf and the pages draws once, not once per call.
  let queued = false;
  function render() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      bent();
      renderer.render(scene, camera);
      // For tests: the work per frame and the memory don't grow with the number of pages.
      canvas.dataset.calls = renderer.info.render.calls;
      canvas.dataset.textures = renderer.info.memory.textures;
    });
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setPixelRatio(window.devicePixelRatio); // here, not once: browser zoom changes it
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    render();
  }
  new ResizeObserver(resize).observe(canvas);

  return {
    // Show the book as geometry.js stacks gives it ({ left, right } boxes, null where a side is empty), or nothing
    // for null; the views frame `f`, the same unless given. `open`: the pages on top run down into a gutter.
    // The camera stays where it is.
    setBook(b, f = b, open = false) {
      shown = { b, open };
      bend(restBinding(b ?? {}));
      framed = f ?? { left: null, right: null };
      render();
    },
    // A texture for a rendered page (a canvas cropped to the trim), for setPages. Whoever makes it disposes it.
    texture(canvas) {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    },
    // Show the leaf being turned, `t` from 0 (lying on the right) to 1 (lying on the left), `sheet` mm thick,
    // between the stacks setBook shows, both bent at the spine as geometry.js turnBinding gives it (the
    // stacks setBook bent are bent again, every frame), or hide it for null. `back` for a turn back to the right, which
    // curls the other way so the fore-edge leads. Trim size in mm. `shade`: how much of the gutter shading the
    // leaf takes (geometry.js leafShade).
    setLeaf(leaf) {
      for (const m of leafMeshes) m.visible = !!leaf;
      if (leaf) {
        const { t, trim, sheet, back, shade } = leaf;
        const bound = turnBinding(thick(shown.b?.left), thick(shown.b?.right), sheet, t, trim.width);
        bend(bound);
        const points = leafCurve(t, trim.width, back ? -CURL : CURL);
        points.forEach(([x, z], i) => {
          const s = (i * trim.width) / LEAF_SEGMENTS; // the points are evenly spaced from the hinge
          const zi = leafBase(bound, s, t) + z;
          leafPositions.setXYZ(2 * i, x, -trim.height / 2, zi);
          leafPositions.setXYZ(2 * i + 1, x, trim.height / 2, zi);
          const f = 1 - shade * (1 - gutterShade(s));
          leafColors.setXYZ(2 * i, f, f, f);
          leafColors.setXYZ(2 * i + 1, f, f, f);
        });
        leafPositions.needsUpdate = true;
        leafColors.needsUpdate = true;
        leafMeshes[0].geometry.computeVertexNormals(); // into leafNormals, which the back shares
        for (const m of leafMeshes) m.geometry.computeBoundingSphere();
      }
      render();
    },
    // Put page textures on the faces: { leftTop, leftBottom, rightTop, rightBottom, leafFront, leafBack };
    // null or undefined leaves bare paper.
    setPages(pages) {
      const faces = [[left.top, pages.leftTop], [left.bottom, pages.leftBottom], [right.top, pages.rightTop], [right.bottom, pages.rightBottom],
        [leafFront, pages.leafFront], [leafBack, pages.leafBack]];
      for (const [material, map] of faces) {
        if (material.map === (map ?? null)) continue;
        material.map = map ?? null;
        material.needsUpdate = true;
      }
      render();
    },
    // Which page is under the point (client coordinates): 'left' or 'right' for the page facing up on
    // that stack, null for anything else (edges, undersides, the background).
    pick(x, y) {
      const r = canvas.getBoundingClientRect();
      bent();
      raycaster.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2), camera);
      const meshes = [left.mesh, right.mesh].filter((m) => m.visible);
      const hit = raycaster.intersectObjects(meshes)[0];
      if (!hit || hit.face.materialIndex !== 4) return null; // 4: the +z face, the page facing up
      return hit.object === left.mesh ? 'left' : 'right';
    },
    // Look at the book from a preset: 'front', 'spine', 'back' or 'open' (geometry.js presets).
    view(name) {
      const p = presets(framed, FOV, camera.aspect)[name];
      camera.position.set(...p.position);
      camera.up.set(...p.up);
      controls.target.set(...p.target);
      controls.update();
      render();
      canvas.dataset.view = name; // for tests: the view is drawn before the browser next paints
    },
  };
}
