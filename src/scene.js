// The 3D view: three.js scene, camera and orbit controls. Built from the pure geometry in geometry.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gutterShade, LEAF_SEGMENTS, leafBase, leafCurve, presets, restBinding, sidePoint, size, spinePath, thickness, turnBinding } from './geometry.js';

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

  // The book as two sides (PLAN.md section 5), each drawn as its layers: the leaves as one box, and on a book
  // with a cover the cover cards below and above them, each a box of its own.
  // Faces in BoxGeometry order: +x, −x, +y head, −y tail, +z the page facing up, −z the page facing the table.
  // The x faces map u to z and the y faces map v to z, so their stripes run in different texture directions.
  // Page textures need no flipping: on the +z face u runs left to right, so a left-hand page's outer edge is
  // at the left; on the −z face u runs right to left as seen from below, so a page's spine edge is where its
  // spine is.
  const edge = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  // A page texture is multiplied by the paper colour, as ink sits on the paper.
  const page = () => new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.9 });
  const GUTTER_SEGMENTS = 128; // across the page: vertices about 1 mm apart, for the gutter's shape and shading
  // A layer of a side whose spine is at local x = `spine` (+0.5 for the left side, −0.5 for the right): the
  // leaves, with striped edges, or a cover `card`, whose edges are plain card. Its face at the spine is hidden
  // under the cover's spine panel when the book has a cover.
  // `turned`: a card whose head and tail show their panels the other way round (the front board once it lies on
  // the left, the back board while it lies on the right): those faces map u and v the same way on both sides.
  function stack(spine, card = false, turned = false) {
    const across = card ? null : edgeTexture(); // lines vary along v
    const along = card ? null : edgeTexture();
    if (along) along.rotation = Math.PI / 2; // lines vary along u
    const xEdge = card ? page() : edge(along); // the fore-edge
    const spineEdge = card ? page() : edge(along);
    const yEdge = card ? page() : edge(across); // the head; a card's tail has its own, for a hardcover's wrap
    const tailEdge = card ? page() : yEdge;
    const top = page();
    top.vertexColors = true; // the gutter shading; only the page facing up uses it
    const bottom = page();
    const geometry = new THREE.BoxGeometry(1, 1, 1, GUTTER_SEGMENTS);
    const position = geometry.attributes.position;
    const colors = new THREE.Float32BufferAttribute(new Float32Array(position.count * 3).fill(1), 3);
    geometry.setAttribute('color', colors);
    if (turned) {
      const uv = geometry.attributes.uv;
      const ends = new Set();
      for (const { start, count } of geometry.groups.slice(2, 4)) for (let j = start; j < start + count; j++) ends.add(geometry.index.getX(j));
      for (const i of ends) uv.setXY(i, 1 - uv.getX(i), 1 - uv.getY(i));
    }
    const mesh = new THREE.Mesh(geometry, spine > 0 ? [spineEdge, xEdge, yEdge, tailEdge, top, bottom] : [xEdge, spineEdge, yEdge, tailEdge, top, bottom]);
    mesh.visible = false;
    scene.add(mesh);
    const flat = position.array.slice(); // the unit box
    const out = spine < 0 ? 1 : -1; // which way x runs away from the spine
    let shaped = null; // what the shape was worked out for
    let shaded = null; // and the shading: not every frame of a turn, as it doesn't change with the gutter
    // Lay the unit box out as layer [z0, z1] of the side box `b` bent at the spine as `side` of binding `g`
    // gives it (geometry.js sidePoint), in millimetres, and darken its top page toward the spine on an open
    // book. What the side's layers leave of side.h, if anything, is the turning leaf. `extent`: a hardcover's
    // board, { from, to } mm from the spine and `height`, which the box covers in place of the side box's.
    function shape(b, [z0, z1], g, side, open, extent) {
      const [width, height] = extent ? [extent.to - extent.from, extent.height] : size(b);
      const from = extent?.from ?? 0;
      const key = `${width} ${height} ${from} ${z0} ${z1} ${g} ${side.h} ${open}`;
      if (key === shaped) return;
      shaped = key;
      for (let i = 0; i < position.count; i++) {
        const u = (z0 + (flat[3 * i + 2] + 0.5) * (z1 - z0)) / side.h;
        const [x, z] = sidePoint(g, side, from + Math.abs(flat[3 * i] - spine) * width, u);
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
      edges: { fore: xEdge, head: yEdge, tail: tailEdge },
      // Show layer [z0, z1] (geometry.js sides) of the side box `b` (geometry.js stacks), bent at the spine as
      // `side` of binding `g` gives it, or hide it when either is null. `open`: the book lies open, so the
      // page on top darkens toward the gutter. `covered`: the cover's spine panel hides the face at the spine.
      // `extent`: a hardcover's board (shape).
      set(b, layer, g, side, open, covered, extent) {
        mesh.visible = !!(b && layer);
        if (!mesh.visible) return;
        spineEdge.visible = !covered;
        if (along) {
          fitStripes(along, layer[1] - layer[0]);
          fitStripes(across, layer[1] - layer[0]);
        }
        shape(b, layer, g, side, open, extent);
      },
    };
  }
  const left = stack(0.5);
  const right = stack(-0.5);
  // The cover cards: the front cover under the left side once turned and on top of the right one while the
  // book is closed, the back cover under the right side and on top of the left one once closed back up.
  const cards = { leftFront: stack(0.5, true, true), leftBack: stack(0.5, true), rightBack: stack(-0.5, true, true), rightFront: stack(-0.5, true) };
  const sideOf = new Map([[left.mesh, 'left'], [right.mesh, 'right'], [cards.leftFront.mesh, 'left'], [cards.leftBack.mesh, 'left'],
    [cards.rightBack.mesh, 'right'], [cards.rightFront.mesh, 'right']]);

  // The cover's spine panel: a strip along geometry.js spinePath, the front cover's edge first, with a
  // hardcover's hinges on either end: from the front board's edge, sunk into the joint, to the spine, and from
  // the spine to the back board. A paperback's hinges have no length.
  const SPINE_POINTS = 7;
  const spineGeometry = new THREE.BufferGeometry();
  const spinePositions = new THREE.Float32BufferAttribute(new Float32Array(SPINE_POINTS * 2 * 3), 3);
  const spineUv = new THREE.Float32BufferAttribute(new Float32Array(SPINE_POINTS * 2 * 2), 2);
  spineGeometry.setAttribute('position', spinePositions);
  spineGeometry.setAttribute('uv', spineUv);
  const spineIndex = [];
  for (let i = 0; i < SPINE_POINTS - 1; i++) spineIndex.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
  spineGeometry.setIndex(spineIndex);
  const spineMaterial = page();
  spineMaterial.side = THREE.DoubleSide; // the inside is glued to the block, never seen
  const spinePanel = new THREE.Mesh(spineGeometry, spineMaterial);
  spinePanel.visible = false;
  scene.add(spinePanel);
  let trim = { width: 0, height: 0 }; // of the book shown
  let hard = null; // a hardcover's { board, square, hinge, allowance }, mm, or null for a paperback
  // The board `name` ('front' or 'back') of the book shown as `layers` (geometry.js sides): its side and layer,
  // or null while it turns (on neither side).
  const boardOf = (layers, name) =>
    layers.left[name] ? ['left', layers.left[name]] : layers.right[name] ? ['right', layers.right[name]] : null;
  // Where a hardcover's board lies: { from, to } mm from the spine across, and its height (shape's extent).
  const boardExtent = () => hard && { from: hard.hinge, to: trim.width + hard.square, height: trim.height + 2 * hard.square };
  function shapeSpine(b, layers) {
    const path = spinePath(b);
    // A hinge from the spine's end `p` to the joint's edge of the board `name`, on its outer face, sunk half
    // the board's thickness toward the block halfway: [x, z] points from the board to the spine.
    const hinge = (name, p) => {
      const found = hard && boardOf(layers, name);
      if (!found) return [p, p]; // shortcut: a turning board's hinge has no length; turning boards draws it
      const [side, [z0, z1]] = found;
      const outer = z0 === 0 ? 0 : z1; // a board at the bottom of its side faces the table, one on top faces up
      const [x, z] = sidePoint(b.g, b[side], hard.hinge, outer / b[side].h);
      const q = [side === 'left' ? -x : x, z];
      const sink = (outer ? -1 : 1) * hard.board / 2;
      return [q, [(q[0] + p[0]) / 2, (q[1] + p[1]) / 2 + sink]];
    };
    const [front, frontSunk] = hinge('front', path[0]);
    const [back, backSunk] = hinge('back', path[2]);
    const points = [front, frontSunk, ...path, backSunk, back];
    // Texture u across the region [back hinge, front hinge] of the outside spread: the spine at true size along
    // its own length, whatever the hinges' shape, and each hinge its g mm and half the printer's allowance,
    // the case's slack at the joints.
    const g = hard ? hard.hinge + hard.allowance / 2 : 0;
    const spineLength = Math.hypot(path[1][0] - path[0][0], path[1][1] - path[0][1]);
    const s = spineLength + Math.hypot(path[2][0] - path[1][0], path[2][1] - path[1][1]) || 1;
    const total = s + 2 * g;
    const mm = [s + 2 * g, s + 1.5 * g, s + g, g + s - spineLength, g, g / 2, 0];
    points.forEach(([x, z], i) => {
      const height = trim.height + 2 * (hard?.square ?? 0);
      spinePositions.setXYZ(2 * i, x, -height / 2, z);
      spinePositions.setXYZ(2 * i + 1, x, height / 2, z);
      const u = mm[i] / total; // the region runs from the back cover's side (u 0) to the front's
      spineUv.setXY(2 * i, u, 0);
      spineUv.setXY(2 * i + 1, u, 1);
    });
    spinePositions.needsUpdate = spineUv.needsUpdate = true;
    spineGeometry.computeVertexNormals();
    spineGeometry.computeBoundingSphere();
  }

  // The cover's artwork: one texture per cover page, shown on each panel through its own offset and repeat
  // (a texture of the same image, uploaded once). Region names as in cover.js coverRegions.
  const panels = {}; // region name → texture
  let coverMaps = null; // { outside, inside } of the cover shown
  function setPanels(cover) {
    if (coverMaps?.outside !== cover?.outside || coverMaps?.inside !== cover?.inside) {
      for (const t of Object.values(panels)) t.dispose();
      for (const k of Object.keys(panels)) delete panels[k];
      coverMaps = cover && { outside: cover.outside, inside: cover.inside };
      if (cover) {
        for (const name of ['back', 'spine', 'front', ...BOARD_EDGES]) if (cover.outside) panels[name] = cover.outside.clone();
        for (const name of ['insideFront', 'insideBack']) if (cover.inside) panels[name] = cover.inside.clone();
      }
    }
    hard = cover?.case ?? null;
    if (!cover) return;
    for (const [name, t] of Object.entries(panels)) {
      if (!cover.uv[name]) continue; // a paperback's board edges
      const { x, y } = cover.uv[name];
      t.offset.set(x[0], y[0]);
      t.repeat.set(x[1] - x[0], y[1] - y[0]);
    }
  }
  // Each card's faces: up (+z) and down (−z), lying where it lies. A board's edges: the wrap round it.
  const BOARD_EDGES = ['frontFore', 'frontHead', 'frontTail', 'backFore', 'backHead', 'backTail'];
  const CARD_FACES = { leftFront: ['insideFront', 'front'], leftBack: ['back', 'insideBack'], rightBack: ['insideBack', 'back'], rightFront: ['front', 'insideFront'] };
  function showPanels() {
    for (const [card, [up, down]] of Object.entries(CARD_FACES)) {
      setMap(cards[card].top, panels[up]);
      setMap(cards[card].bottom, panels[down]);
      const board = card.endsWith('Front') ? 'front' : 'back';
      for (const edge of ['fore', 'head', 'tail']) setMap(cards[card].edges[edge], hard ? panels[board + edge[0].toUpperCase() + edge.slice(1)] : null);
    }
    setMap(spineMaterial, panels.spine);
  }
  function setMap(material, map) {
    if (material.map === (map ?? null)) return;
    material.map = map ?? null;
    material.needsUpdate = true;
  }
  let framed = { left: null, right: null }; // the stacks the views frame
  let shown = { b: null, open: false, layers: null }; // the stacks setBook shows, and their layers
  let pending = null; // the binding the stacks are still to be bent to (bend)
  // Bend the stacks shown at the spine as binding `b` gives it (geometry.js restBinding or turnBinding), once,
  // before they are next drawn or picked: as a turn starts or ends, setBook and setLeaf both ask for it.
  function bend(b) {
    pending = b;
    render();
  }
  function bent() {
    if (!pending) return;
    const { b, open, layers } = shown;
    const covered = !!coverMaps;
    const set = (stack, side, layer, extent) => stack.set(b?.[side] ?? null, layer, pending.g, pending[side], open, covered, extent);
    set(left, 'left', layers?.left.leaves ?? null);
    set(right, 'right', layers?.right.leaves ?? null);
    const board = boardExtent();
    set(cards.leftFront, 'left', covered && layers?.left.front, board);
    set(cards.leftBack, 'left', covered && layers?.left.back, board);
    set(cards.rightBack, 'right', covered && layers?.right.back, board);
    set(cards.rightFront, 'right', covered && layers?.right.front, board);
    spinePanel.visible = covered && !!b;
    if (spinePanel.visible) shapeSpine(pending, layers);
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
    // for null, drawn as its `layers` (geometry.js sides); the views frame `f`. `open`: the pages on top run
    // down into a gutter. `trim`: the page size. The camera stays where it is.
    setBook(b, f, open, layers, pageSize) {
      shown = { b, open, layers };
      trim = pageSize ?? { width: 0, height: 0 };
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
    // Wrap the cover around the book, or take it off for null: { outside, inside } textures of its pages
    // (inside null without a second page; made by texture()) and `uv`, each panel's rectangle on its page's
    // texture ({ x: [u0, u1], y: [v0, v1] }, region names as in cover.js coverRegions; 'spine' with its hinges).
    // `case`: a hardcover's { board, square, hinge, allowance } in mm, drawn as boards round the block; null for a
    // paperback. Called again whenever the rectangles change.
    setCover(cover) {
      setPanels(cover);
      showPanels();
      bend(restBinding(shown.b ?? {})); // the spine panel and the layers' spine faces
      render();
    },
    // The texture of a cover face ('front', 'insideFront', 'insideBack', 'back') for setPages, or undefined
    // while it isn't rendered.
    coverFace: (name) => panels[name],
    // Show the leaf being turned, `t` from 0 (lying on the right) to 1 (lying on the left), `sheet` mm thick,
    // between the stacks setBook shows, both bent at the spine as geometry.js turnBinding gives it (the
    // stacks setBook bent are bent again, every frame), or hide it for null. `back` for a turn back to the right, which
    // curls the other way so the fore-edge leads. Trim size in mm. `shade`: how much of the gutter shading the
    // leaf takes (geometry.js leafShade). `curl`: as geometry.js leafCurve takes it, the paper's or the card's.
    setLeaf(leaf) {
      for (const m of leafMeshes) m.visible = !!leaf;
      if (leaf) {
        const { t, trim, sheet, back, shade, curl } = leaf;
        const bound = turnBinding(thickness(shown.b?.left), thickness(shown.b?.right), sheet, t, trim.width);
        bend(bound);
        const points = leafCurve(t, trim.width, back ? -curl : curl);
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
      const meshes = [...sideOf.keys()].filter((m) => m.visible);
      const hit = raycaster.intersectObjects(meshes)[0];
      if (!hit || hit.face.materialIndex !== 4) return null; // 4: the +z face, the page facing up
      return sideOf.get(hit.object);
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
