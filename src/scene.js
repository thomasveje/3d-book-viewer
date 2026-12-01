// The 3D view: three.js scene, camera and orbit controls. Built from the pure geometry in geometry.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { center, presets, size } from './geometry.js';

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

  // Faces in BoxGeometry order: +x fore-edge, −x spine, +y head, −y tail, +z page 1, −z last page.
  // The x faces map u to z and the y faces map v to z, so their stripes run in different texture directions.
  const across = edgeTexture(); // lines vary along v
  const along = edgeTexture();
  along.rotation = Math.PI / 2; // lines vary along u
  const edge = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  // A page texture is multiplied by the paper colour, as ink sits on the paper.
  const page = () => new THREE.MeshStandardMaterial({ color: PAPER, roughness: 0.9 });
  const front = page();
  const back = page();
  const xEdge = edge(along);
  const yEdge = edge(across);
  const block = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [xEdge, xEdge, yEdge, yEdge, front, back]);
  block.visible = false;
  scene.add(block);
  let box = null;

  function render() {
    renderer.render(scene, camera);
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
    // Show the block for this box (geometry.js blockBox), or nothing for null; the camera stays where it is.
    setBlock(b) {
      box = b;
      block.visible = !!b;
      if (!b) return render();
      const s = size(b);
      block.scale.set(...s);
      block.position.set(...center(b));
      fitStripes(along, s[2]);
      fitStripes(across, s[2]);
      render();
    },
    // A texture for a rendered page (a canvas cropped to the trim), for setPages. Whoever makes it disposes it.
    texture(canvas) {
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    },
    // Put page textures on the front and back faces; null or undefined leaves bare paper.
    // On the back (−z) face u runs toward the spine, so the last page reads the right way round from behind.
    setPages(pages) {
      for (const [material, map] of [[front, pages.front], [back, pages.back]]) {
        if (material.map === (map ?? null)) continue;
        material.map = map ?? null;
        material.needsUpdate = true;
      }
      render();
    },
    // Look square at 'front', 'spine' or 'back' (geometry.js presets).
    view(name) {
      const p = presets(box, FOV, camera.aspect)[name];
      camera.position.set(...p.position);
      camera.up.set(...p.up);
      controls.target.set(...p.target);
      controls.update();
      render();
      canvas.dataset.view = name; // for tests: the view has been drawn
    },
  };
}
