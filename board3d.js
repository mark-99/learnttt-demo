// The optional 3D board. It draws whatever the DOM board (#board, built by app.js) shows: a MutationObserver
// reads the .p1/.p2/.legal/.last/.win/.landing classes (backgammon: data attributes), and a click on the canvas becomes a click on the
// matching cell. The game rules stay in app.js, and this file never changes the game state.
//
// Frames are drawn on demand only, because the engine's search may be using every core.
import { buildBackgammon } from "./board3d-backgammon.js";
import {
  easeInOut, glossy, mesh, paintDot, paintWood, paintedSlab, pickOnPlane, solid, strokeLines,
} from "./board3d-parts.js";
import * as THREE from "./vendor/three.bundle.min.js";

const kLineColor = "#2a1a08";
const kGold = "#ffb81c";
const kMaxPixelRatio = 2;
const kDragThresholdPx = 6;
const kDropMs = 420;
const kFlipMs = 460;
const kFlipStaggerMs = 45;
const kHopMs = 420;                    // the winning pieces hop one after the other, once the last one has landed
const kHopDelayMs = 480;
const kHopStaggerMs = 70;
const kDimmed = 0.42;                  // how much colour the other pieces keep when a game is won
const kFloorShadow = 0.3;
const kFloorShadowBehindHoles = 0.15;  // on a light page, a darker shadow looks like grey discs in the holes of Connect 4
const kHexRadius = 1 / Math.sqrt(3);  // cells are one unit wide

const isMotionOff = () => document.documentElement.dataset.motion === "off";  // set by app.js initMotion

const easeInQuad = (t) => t * t;

// A fall under gravity with one small bounce: returns the height left, from 1 to 0.
function fallHeight(t) {
  const kImpact = 0.72, kBounce = 0.07;
  if (t < kImpact) return 1 - easeInQuad(t / kImpact);
  const u = (t - kImpact) / (1 - kImpact);
  return 4 * kBounce * u * (1 - u);
}

// --- The games with one piece on a cell ---
// Each builder returns the fields below. buildBackgammon returns some of them, and a sync() that places its own
// pieces, pickables() (the objects of those pieces), shown() (how many there are on each cell) and dispose().
//   board          the static scenery
//   pos(idx)       the resting position of a piece
//   pick           a function (raycaster) => idx or -1
//   piece(side)    a new piece
//   markHeight     how far above pos() (or in front of it, on an upright board) the last-move marker sits (a number, or a function of the side)
//   win            {radius, height} of the ring round a winning piece, when the default doesn't fit
//   winPlate       the geometry of a gold plate under a winning piece, in place of the ring
//   dropFrom       the height a new piece falls from (a function of idx)
//   box            [min, max] corners the camera must keep in view
//   corners        the points the camera must keep in view, for a board that leaves much of its box empty
//   view           the default camera direction

function gridGame(cols, rows) {
  const x = (idx) => (idx % cols) - (cols - 1) / 2;
  const z = (idx) => Math.floor(idx / cols) - (rows - 1) / 2;
  return {
    pos: (idx) => new THREE.Vector3(x(idx), 0, z(idx)),
    pick: pickOnPlane((p) => {
      const col = Math.round(p.x + (cols - 1) / 2), row = Math.round(p.z + (rows - 1) / 2);
      return col >= 0 && col < cols && row >= 0 && row < rows ? row * cols + col : -1;
    }),
    box: [new THREE.Vector3(-cols / 2 - 0.4, -0.3, -rows / 2 - 0.4), new THREE.Vector3(cols / 2 + 0.4, 0.3, rows / 2 + 0.4)],
    view: new THREE.Vector3(0, 1, 0.6),
    dropFrom: () => 1.6,
  };
}

function buildTicTacToe({ cols, rows, colors }) {
  const kThickness = 0.3, kInk = "#7b5a35";
  const bar = new THREE.BoxGeometry(1.02, 0.15, 0.2);
  const ring = new THREE.TorusGeometry(0.29, 0.095, 20, 48);
  const materials = { 1: glossy(colors[1]), 2: glossy(colors[2]) };
  return {
    ...gridGame(cols, rows),
    board: paintedSlab(cols + 0.5, rows + 0.5, kThickness, "#b98a55", (ctx) => {
      const w = cols + 0.3, h = rows + 0.3;
      paintWood(ctx, w, h, "#dcb27c", "#7d4f1f");
      const lines = [];
      for (let i = 1; i < cols; i++) lines.push([0.15 + i, 0.25, 0.15 + i, h - 0.25]);
      for (let i = 1; i < rows; i++) lines.push([0.25, 0.15 + i, w - 0.25, 0.15 + i]);
      ctx.lineCap = "round";
      strokeLines(ctx, lines, kInk, 0.06);
    }),
    piece(side) {
      const group = new THREE.Group();
      if (side === 1) {
        for (const angle of [Math.PI / 4, -Math.PI / 4]) {
          const m = mesh(bar, materials[1]);
          m.scale.x = 0.86;
          m.position.y = 0.08;
          m.rotation.y = angle;
          group.add(m);
        }
      } else {
        const m = mesh(ring, materials[2]);
        m.rotation.x = Math.PI / 2;
        m.position.y = 0.09;
        group.add(m);
      }
      return group;
    },
    markHeight: (side) => (side === 1 ? 0.165 : 0.01),  // an O has a hole, so its mark lies on the board
  };
}

function buildGomoku({ cols, rows, stars }) {
  const stone = new THREE.SphereGeometry(0.46, 40, 24);
  const materials = { 1: glossy("#1b1c1f", { roughness: 0.38 }), 2: glossy("#f4f1ea", { roughness: 0.38 }) };
  return {
    ...gridGame(cols, rows),
    board: paintedSlab(cols + 0.6, rows + 0.6, 0.7, "#a9763c", (ctx) => {
      const w = cols + 0.4, h = rows + 0.4, o = 0.7;  // o: the first line's distance from the edge
      // The grain runs away from the player, as on the 2D board.
      ctx.save();
      ctx.translate(w, 0);
      ctx.rotate(Math.PI / 2);
      paintWood(ctx, h, w, "#d6a763", "#7a4a1a", 1);
      ctx.restore();
      const lines = [];
      for (let i = 0; i < cols; i++) lines.push([o + i, o, o + i, o + rows - 1]);
      for (let i = 0; i < rows; i++) lines.push([o, o + i, o + cols - 1, o + i]);
      strokeLines(ctx, lines, kLineColor, 0.03);
      for (const idx of stars) paintDot(ctx, o + (idx % cols), o + Math.floor(idx / cols), 0.1, kLineColor);
    }),
    piece(side) {
      const m = mesh(stone, materials[side]);
      m.scale.y = 0.42;
      m.position.y = 0.19;
      return new THREE.Group().add(m);
    },
    markHeight: 0.4,
    winPlate: () => new THREE.CylinderGeometry(0.62, 0.62, 0.03, 40),  // the plates overlap into one gold band
  };
}

function buildOthello({ cols, rows }) {
  const kDiscHalf = 0.055;
  const half = new THREE.CylinderGeometry(0.42, 0.42, kDiscHalf * 2, 48);
  const black = glossy("#17181b", { roughness: 0.45 }), white = glossy("#f6f3ec", { roughness: 0.4 });
  return {
    ...gridGame(cols, rows),
    twoSided: true,
    board: paintedSlab(cols + 0.8, rows + 0.8, 0.4, "#6f4a2b", (ctx) => {
      const w = cols + 0.6, h = rows + 0.6, o = 0.3;
      ctx.fillStyle = "#6f4a2b";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#2c7a55";
      ctx.fillRect(o, o, cols, rows);
      const lines = [];
      for (let i = 0; i <= cols; i++) lines.push([o + i, o, o + i, o + rows]);
      for (let i = 0; i <= rows; i++) lines.push([o, o + i, o + cols, o + i]);
      strokeLines(ctx, lines, "#0f3324", 0.03);
      for (const c of [2, cols - 2]) for (const r of [2, rows - 2]) paintDot(ctx, o + c, o + r, 0.07, "#0f3324");
    }),
    // Black on top, so a white disc is the same piece turned over.
    piece() {
      const disc = new THREE.Group();
      const top = mesh(half, black), bottom = mesh(half, white);
      top.position.y = kDiscHalf;
      bottom.position.y = -kDiscHalf;
      disc.add(top, bottom);
      disc.position.y = kDiscHalf * 2 + 0.01;
      return new THREE.Group().add(disc);
    },
    markHeight: 0.24,
  };
}

function buildConnect4({ cols, rows, colors }) {
  const kPlate = 0.09, kSlot = 0.24, kHole = 0.4, kEdge = 0.2, kStand = 0.55;
  const face = glossy("#1f62a8", { roughness: 0.4 });
  const board = new THREE.Group();

  // Two plates with holes. The discs fall in the slot between them.
  const shape = new THREE.Shape();
  const w = cols / 2 + kEdge, h = rows / 2;
  shape.moveTo(-w, -h - kEdge).lineTo(w, -h - kEdge).lineTo(w, h + kEdge / 2).lineTo(-w, h + kEdge / 2);
  const pos = (idx) => new THREE.Vector3((idx % cols) - (cols - 1) / 2, (rows - 1) / 2 - Math.floor(idx / cols), 0);
  for (let idx = 0; idx < cols * rows; idx++) {
    const { x, y } = pos(idx);
    shape.holes.push(new THREE.Path().absarc(x, y, kHole, 0, Math.PI * 2, true));
  }
  const plate = new THREE.ExtrudeGeometry(shape, {
    depth: kPlate, curveSegments: 24, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2,
  });
  for (const z of [kSlot / 2, -kSlot / 2 - kPlate]) {
    const m = mesh(plate, face);
    m.position.z = z;
    board.add(m);
  }
  const depth = kSlot + kPlate * 2;
  for (const side of [-1, 1]) {
    const wall = mesh(new THREE.BoxGeometry(0.1, rows + kEdge * 1.5, depth), face);
    wall.position.set(side * (w - 0.05), -kEdge / 4, 0);
    const foot = mesh(new THREE.RoundedBoxGeometry(0.34, 0.3, 2.2, 3, 0.1), face);
    foot.position.set(side * (w - 0.05), -h - kStand + 0.15, 0);
    const leg = mesh(new THREE.BoxGeometry(0.24, kStand, depth), face);
    leg.position.set(side * (w - 0.12), -h - kStand / 2, 0);
    board.add(wall, foot, leg);
  }
  const floor = mesh(new THREE.BoxGeometry(cols + kEdge, 0.1, kSlot), face);
  floor.position.y = -h - 0.06;
  board.add(floor);

  const disc = new THREE.CylinderGeometry(0.46, 0.46, 0.17, 56);
  const rim = new THREE.TorusGeometry(0.29, 0.022, 10, 56);
  const materials = { 1: glossy(colors[1]), 2: glossy(colors[2]) };
  return {
    board, pos,
    pick: ({ ray }) => {
      if (Math.abs(ray.direction.z) < 1e-6) return -1;
      const p = ray.origin.clone().addScaledVector(ray.direction, -ray.origin.z / ray.direction.z);
      const col = Math.round(p.x + (cols - 1) / 2);
      const row = Math.min(rows - 1, Math.max(0, Math.round((rows - 1) / 2 - p.y)));
      return col >= 0 && col < cols && Math.abs(p.y) < h + 1 ? row * cols + col : -1;
    },
    piece(side) {
      const group = new THREE.Group();
      const body = mesh(disc, materials[side]);
      body.rotation.x = Math.PI / 2;
      group.add(body);
      for (const z of [-0.085, 0.085]) {
        const ring = mesh(rim, materials[side], { cast: false });
        ring.position.z = z;
        group.add(ring);
      }
      return group;
    },
    upright: true,
    floorY: -h - kStand,
    markHeight: 0.11,
    win: { height: kSlot / 2 + kPlate + 0.02, radius: 0.43 },  // round the hole, on the front plate
    dropFrom: (idx) => Math.floor(idx / cols) + 1.1,
    box: [new THREE.Vector3(-w - 0.1, -h - kStand, -1.1), new THREE.Vector3(w + 0.1, h + 0.9, 1.1)],
    view: new THREE.Vector3(0.28, 0.24, 1),
  };
}

function buildHex({ cols, rows, colors }) {
  const kStep = kHexRadius * 1.5, kTileHeight = 0.22, kEdgeDrop = 0.13, kBandHeight = 0.2;
  const spanX = cols + (rows - 1) / 2, spanZ = (rows - 1) * kStep;
  const x = (row, col) => col + (rows - 1 - row) / 2 - (spanX - 1) / 2;
  const z = (row) => row * kStep - spanZ / 2;
  const pos = (idx) => new THREE.Vector3(x(Math.floor(idx / cols), idx % cols), 0, z(Math.floor(idx / cols)));

  const board = new THREE.Group();
  const tile = new THREE.CylinderGeometry(kHexRadius * 0.93, kHexRadius * 0.97, kTileHeight, 6);
  const tileMaterial = solid("#f1e6d2");
  const goal = { 1: glossy(colors[1]), 2: glossy(colors[2]) };
  for (let idx = 0; idx < cols * rows; idx++) {
    const m = mesh(tile, tileMaterial);
    m.position.copy(pos(idx)).setY(-kTileHeight / 2);
    board.add(m);
  }

  // A band along each side, which the outer tiles overlap: Red joins the far and near rows, Blue the left and
  // right. The corners are [row, column] positions, which may be fractions or lie outside the cells.
  const addBand = (side, corners) => {
    const shape = new THREE.Shape();
    corners.forEach(([row, col], i) => shape[i ? "lineTo" : "moveTo"](x(row, col), -z(row)));
    const m = mesh(new THREE.ExtrudeGeometry(shape, { depth: kBandHeight, bevelEnabled: false }), solid(colors[side], { roughness: 0.85 }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = -kEdgeDrop - kBandHeight;
    board.add(m);
  };
  const kOut = 1.05, low = -kOut, lastRow = rows - 1, lastCol = cols - 1, highRow = lastRow + kOut, highCol = lastCol + kOut;
  addBand(1, [[low, low], [low, highCol], [0, lastCol], [0, 0]]);
  addBand(1, [[highRow, low], [highRow, highCol], [lastRow, lastCol], [lastRow, 0]]);
  addBand(2, [[low, low], [highRow, low], [lastRow, 0], [0, 0]]);
  addBand(2, [[low, highCol], [highRow, highCol], [lastRow, lastCol], [0, lastCol]]);

  // A dark bed keeps the bands from showing in the gaps between the other tiles. It has no side walls, because
  // the camera would see them edge-on and they would show through the tiles as dotted lines.
  const bed = mesh(new THREE.PlaneGeometry(1, 1), solid("#5d6c66"));
  [[0, 0], [0, lastCol], [lastRow, 0], [lastRow, lastCol]].forEach(([row, col], i) =>
    bed.geometry.attributes.position.setXY(i, x(row, col), -z(row)));
  bed.rotation.x = -Math.PI / 2;
  bed.position.y = -kEdgeDrop + 0.01;
  board.add(bed);

  const stone = new THREE.CylinderGeometry(kHexRadius * 0.74, kHexRadius * 0.82, 0.24, 6);
  const cap = new THREE.CylinderGeometry(kHexRadius * 0.4, kHexRadius * 0.4, 0.02, 6);
  const capMaterial = glossy("#8fbcf2");
  const outline = [[low, low], [low, highCol], [highRow, highCol], [highRow, low]];
  return {
    board, pos,
    pick: pickOnPlane((p) => {
      // The nearest cell centre is the hexagon that contains the point.
      let best = -1, bestDistance = kHexRadius ** 2;
      for (let idx = 0; idx < cols * rows; idx++) {
        const d = pos(idx).distanceToSquared(p);
        if (d < bestDistance) { best = idx; bestDistance = d; }
      }
      return best;
    }),
    // Blue carries a pale cap, so the sides differ by more than colour (as in the 2D board).
    piece(side) {
      const m = mesh(stone, goal[side]);
      m.position.y = 0.12;
      const group = new THREE.Group().add(m);
      if (side === 2) {
        const c = mesh(cap, capMaterial, { cast: false });
        c.position.y = 0.25;
        group.add(c);
      }
      return group;
    },
    floorY: -kTileHeight - kEdgeDrop - 0.01,
    markHeight: 0.27,
    winPlate: () => new THREE.CylinderGeometry(kHexRadius, kHexRadius, 0.1, 6),
    dropFrom: () => 1.4,
    box: [new THREE.Vector3(x(highRow, low), -0.3, z(low)), new THREE.Vector3(x(low, highCol), 0.3, z(highRow))],
    corners: outline.flatMap(([row, col]) => [-0.3, 0.3].map((y) => new THREE.Vector3(x(row, col), y, z(row)))),
    view: new THREE.Vector3(0, 1, 0.78),
  };
}

const kBuilders = { ttt: buildTicTacToe, c4: buildConnect4, oth: buildOthello, hex: buildHex, gomoku: buildGomoku, bg: buildBackgammon };

// --- The view ---

// Throws when the browser gives no WebGL context. `onHover(cell | null)` reports the cell under the pointer,
// and `onLost()` reports a lost context, after which the view is dead.
export function createBoard3d({ boardEl, container, onHover, onLost }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.95;
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "3D board. Drag to turn it, click to play.");
  container.replaceChildren(canvas);

  const scene = new THREE.Scene();
  const environment = new THREE.PMREMGenerator(renderer);
  scene.environment = environment.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.38;
  environment.dispose();
  scene.add(new THREE.HemisphereLight("#ffffff", "#8fa8a6", 0.85));
  const sun = new THREE.DirectionalLight("#fff4e2", 1.35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 7;
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 200);
  const controls = new THREE.OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.minPolarAngle = 0.05;
  // OrbitControls sets "none", which would stop a phone from scrolling or zooming the page over the board.
  canvas.style.touchAction = "pan-y pinch-zoom";
  // A turned board can be wider than the default view, so the distance follows the angle.
  let fitting = false;
  controls.addEventListener("change", () => { if (!fitting) refitCamera(); });

  let active = false;
  let game = null;                         // the builder's result for the current board
  let stage = null;                        // the group that holds everything belonging to that board
  let pieces = new Map();                  // idx -> { object, side }
  let marks = null;
  let lastMark = null;                     // the dot on the last piece, which moves with it
  let floorShadow = null;                  // the material of the shadow under the board
  let hovered = -1;
  let isWon = false;
  let dimMaterials = new Map();            // a shared piece material -> its darker copy
  let tweens = [];
  let frame = 0;

  // --- Drawing ---
  function requestFrame() {
    if (active && !frame) frame = requestAnimationFrame(drawFrame);
  }

  function drawFrame(now) {
    frame = 0;
    tweens = tweens.filter((tween) => {
      const t = Math.min(1, Math.max(0, (now - tween.start) / tween.duration));
      tween.update(t);
      return t < 1;
    });
    renderer.render(scene, camera);
    if (tweens.length) requestFrame();
  }

  function stop(tween) { tweens = tweens.filter((t) => t !== tween); }

  function animate(duration, delay, update) {
    if (isMotionOff()) { update(1); return null; }
    update(0);
    const tween = { start: performance.now() + delay, duration, update };
    tweens.push(tween);
    return tween;
  }

  // Move the camera along its current direction until the whole board just fits, centred in the frame.
  function fitCamera(direction) {
    const [min, max] = game.box;
    const centre = min.clone().add(max).multiplyScalar(0.5);
    const target = centre.clone();
    const corners = game.corners ?? [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) =>
      [min.z, max.z].map((z) => new THREE.Vector3(x, y, z))));
    const project = () => corners.map((c) => c.clone().project(camera));
    const fits = (distance) => {
      camera.position.copy(target).addScaledVector(direction, distance);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      const kLimit = 0.94;
      return project().every((p) => Math.abs(p.x) < kLimit && Math.abs(p.y) < kLimit && p.z < 1);
    };
    // Perspective puts the projected centre of the board off the middle of the frame. Each pass aims at the
    // middle of the projected outline and then finds the distance again.
    for (let pass = 0; pass < 4; pass++) {
      let near = 1, far = 120;
      for (let i = 0; i < 20; i++) {
        const middle = (near + far) / 2;
        if (fits(middle)) far = middle; else near = middle;
      }
      fits(far);
      const seen = project();
      const offset = (axis) => (Math.min(...seen.map((p) => p[axis])) + Math.max(...seen.map((p) => p[axis]))) / 2;
      const halfHeight = far * Math.tan((camera.fov * Math.PI) / 360);
      const right = new THREE.Vector3(), up = new THREE.Vector3();
      camera.matrixWorld.extractBasis(right, up, new THREE.Vector3());
      const shift = right.multiplyScalar(offset("x") * halfHeight * camera.aspect).add(up.multiplyScalar(offset("y") * halfHeight));
      target.add(shift);
      camera.position.add(shift);
    }
    controls.target.copy(target);
    fitting = true;
    controls.update();
    fitting = false;
    requestFrame();
  }

  function refitCamera() {
    if (game) fitCamera(camera.position.clone().sub(controls.target).normalize());
  }

  function resize() {
    const { clientWidth, clientHeight } = container;
    if (!clientWidth || !clientHeight) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, kMaxPixelRatio));
    renderer.setSize(clientWidth, clientHeight, false);
    camera.aspect = clientWidth / clientHeight;
    camera.updateProjectionMatrix();
    refitCamera();
  }

  // --- The scene for one board ---
  function disposeStage() {
    for (const material of dimMaterials.values()) material.dispose();
    dimMaterials = new Map();
    isWon = false;
    // One piece of each side reaches the shared parts even when no such piece is on the board now.
    if (stage) stage.add(game.piece(1), game.piece(2));
    stage?.traverse((o) => {
      o.geometry?.dispose();
      o.material?.map?.dispose();
      o.material?.dispose();
    });
    game?.dispose?.();
    if (stage) scene.remove(stage);
    tweens = [];
    pieces = new Map();
  }

  function setFloorShadow() {
    const isLight = document.documentElement.dataset.theme === "light";
    floorShadow.opacity = game.upright && isLight ? kFloorShadowBehindHoles : kFloorShadow;
  }

  function rebuild() {
    disposeStage();
    const { game: name, cols, rows } = boardEl.dataset;
    const build = kBuilders[name];
    if (!build) { game = null; stage = null; return; }
    const style = getComputedStyle(document.body);
    const cellEls = cells();
    game = build({
      cols: Number(cols), rows: Number(rows),
      colors: { 1: style.getPropertyValue("--side1").trim(), 2: style.getPropertyValue("--side2").trim() },
      stars: cellEls.flatMap((cell, idx) => (cell.classList.contains("star") ? [idx] : [])),
    });
    stage = new THREE.Group();
    marks = new THREE.Group();
    stage.add(game.board, marks);

    const [min, max] = game.box;
    const floor = mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial(), { cast: false });
    floorShadow = floor.material;
    setFloorShadow();
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = game.floorY ?? min.y - 0.4;
    stage.add(floor);
    scene.add(stage);

    const reach = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) * 0.75;
    sun.position.set(-reach * (game.upright ? 0.25 : 0.7), reach * 1.6, reach * (game.upright ? 1.1 : 0.5));
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: reach * 5 });
    sun.shadow.camera.updateProjectionMatrix();
    controls.maxPolarAngle = game.upright ? 1.55 : 1.25;
    fitCamera(game.view.clone().normalize());
    sync(false);
  }

  // --- State from the DOM board ---
  function cells() { return [...boardEl.querySelectorAll(".cell")]; }
  function sideOf(cell) { return cell.classList.contains("p1") ? 1 : cell.classList.contains("p2") ? 2 : 0; }

  // An Othello disc shows Black with no rotation and White after half a turn.
  function turnDisc(piece, side) { piece.object.children[0].rotation.x = side === 2 ? Math.PI : 0; }

  function addPiece(idx, side, animated) {
    const object = game.piece(side);
    const rest = game.pos(idx);
    object.position.copy(rest);
    object.userData.idx = idx;
    stage.add(object);
    const piece = { object, side };
    if (game.twoSided) turnDisc(piece, side);
    pieces.set(idx, piece);
    if (!animated) return;
    const height = game.dropFrom(idx);
    piece.tween = animate(kDropMs * Math.sqrt(Math.max(height, 1.6) / 2.5), 0, (t) => { object.position.y = rest.y + height * fallHeight(t); });
  }

  function flipPiece(piece, side, delay) {
    const disc = piece.object.children[0];
    const from = piece.side === 2 ? Math.PI : 0;
    piece.side = side;
    // A quick next move can turn the disc back before its last flip has finished or even started.
    stop(piece.tween);
    piece.tween = animate(kFlipMs, delay, (t) => {
      disc.rotation.x = from + Math.PI * easeInOut(t);
      piece.object.position.y = 0.75 * Math.sin(Math.PI * t);
      if (t === 1) turnDisc(piece, side);
    });
  }

  // Lay a flat mark on the cell, or on `piece`, facing up, or facing the player on an upright board.
  function addMark(idx, geometry, material, height, piece = null) {
    const mark = mesh(geometry, material, { cast: false });
    if (!piece) mark.position.copy(game.pos(idx));
    if (game.upright) mark.position.z += height;
    else { mark.rotation.x = -Math.PI / 2; mark.position.y += height; }
    (piece ? piece.object : marks).add(mark);
    return mark;
  }

  function addRing(idx, radius, tube, color, height) {
    addMark(idx, new THREE.TorusGeometry(radius, tube, 12, 48),
      solid(color, { emissive: color, emissiveIntensity: 0.25, roughness: 0.4 }), height);
  }

  function dimmed(material) {
    if (!dimMaterials.has(material)) {
      const copy = material.clone();
      copy.color.multiplyScalar(kDimmed);
      dimMaterials.set(material, copy);
    }
    return dimMaterials.get(material);
  }

  // Mark the winning pieces in gold and darken the others. An empty list restores the usual look.
  function showWin(winners, lastPos, animated) {
    for (const idx of winners) {
      if (game.winPlate) {
        // A dark rim keeps the gold apart from pale wood.
        const plate = mesh(game.winPlate(), solid(kGold, { emissive: kGold, emissiveIntensity: 0.3, toneMapped: false }), { cast: false });
        const rim = mesh(game.winPlate(), solid("#33200a"), { cast: false });
        rim.scale.set(1.1, 0.7, 1.1);
        for (const part of [plate, rim]) { part.position.copy(game.pos(idx)); marks.add(part); }
      } else {
        addRing(idx, game.win?.radius ?? 0.49, 0.04, kGold, game.win?.height ?? 0.04);
      }
    }
    if ((winners.length > 0) === isWon) return;
    isWon = !isWon;
    for (const [idx, piece] of pieces) {
      const dim = isWon && !winners.includes(idx);
      piece.object.traverse((o) => {
        if (!o.isMesh) return;
        o.userData.material ??= o.material;
        o.material = dim ? dimmed(o.userData.material) : o.userData.material;
      });
    }
    if (!isWon || !animated || game.upright) return;
    const byDistance = winners.map((idx) => ({ idx, distance: lastPos ? game.pos(idx).distanceTo(lastPos) : 0 }))
      .sort((a, b) => a.distance - b.distance);
    byDistance.forEach(({ idx }, i) => {
      const { object } = pieces.get(idx);
      const restY = game.pos(idx).y;
      // Nothing moves before the hop starts, because the last piece may still be falling.
      animate(kHopMs, kHopDelayMs + i * kHopStaggerMs, (t) => { if (t > 0) object.position.y = restY + 0.55 * Math.sin(Math.PI * t); });
    });
  }

  function addGhost(idx, side) {
    const ghost = game.piece(side);
    ghost.position.copy(game.pos(idx));
    if (game.twoSided) turnDisc({ object: ghost }, side);
    ghost.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();
      o.material.transparent = true;
      o.material.opacity = 0.45;
      o.castShadow = false;
      o.userData.ghost = true;
    });
    marks.add(ghost);
  }

  function clearMarks() {
    lastMark?.removeFromParent();
    lastMark?.geometry.dispose();
    lastMark?.material.dispose();
    lastMark = null;
    marks.traverse((o) => {
      if (!o.isMesh) return;
      o.material.dispose();
      if (!o.userData.ghost) o.geometry.dispose();  // a ghost shares its geometry with the pieces
    });
    marks.clear();
  }

  function sync(animated = true) {
    if (!game) return;
    const cellEls = cells();
    if (game.sync) {
      clearMarks();
      game.sync({ boardEl, stage, marks, animated, animate, stop }, cellEls);
      canvas.style.cursor = cellEls[hovered]?.dataset.mark ? "pointer" : "grab";
      requestFrame();
      return;
    }
    const lastIdx = cellEls.findIndex((c) => c.classList.contains("last"));
    const preview = Number(boardEl.dataset.preview);
    const lastPos = lastIdx >= 0 ? game.pos(lastIdx) : null;
    const winners = [];
    clearMarks();

    cellEls.forEach((cell, idx) => {
      const side = sideOf(cell);
      const piece = pieces.get(idx);
      if (piece && !side) {
        stage.remove(piece.object);
        pieces.delete(idx);
      } else if (!piece && side) {
        addPiece(idx, side, animated && cell.classList.contains("placed"));
      } else if (piece && piece.side !== side) {
        if (game.twoSided) flipPiece(piece, side, lastPos ? kFlipStaggerMs * game.pos(idx).distanceTo(lastPos) : 0);
        else { stage.remove(piece.object); addPiece(idx, side, false); }
      }
      if (cell.classList.contains("win")) winners.push(idx);
      if (cell.classList.contains("legal") && preview) addRing(idx, 0.13, 0.025, "#0f3324", 0.02);
    });
    showWin(winners, lastPos, animated);
    if (lastIdx >= 0) {
      const tone = getComputedStyle(cellEls[lastIdx]).getPropertyValue("--last-mark").trim();
      const height = typeof game.markHeight === "function" ? game.markHeight(sideOf(cellEls[lastIdx])) : game.markHeight;
      lastMark = addMark(lastIdx, new THREE.CircleGeometry(0.075, 32), solid(tone, { transparent: true, opacity: 0.55 }), height, pieces.get(lastIdx));
    }

    const ghostIdx = game.upright ? cellEls.findIndex((c) => c.classList.contains("landing")) : hovered;
    if (preview && ghostIdx >= 0 && isPlayable(cellEls[ghostIdx])) addGhost(ghostIdx, preview);
    canvas.style.cursor = preview && hovered >= 0 && isPlayable(cellEls[hovered]) ? "pointer" : "grab";
    requestFrame();
  }

  function isPlayable(cell) {
    if (!cell) return false;
    if (game.upright) return true;  // app.js drops the disc in the clicked column
    return !sideOf(cell) && (boardEl.dataset.game !== "oth" || cell.classList.contains("legal"));
  }

  // One task's changes arrive as one callback. New cells mean a new board, but a new game of the same kind
  // keeps the camera where the player put it.
  let builtFor = "";
  const observer = new MutationObserver((records) => {
    if (!records.some((r) => r.type === "childList" && r.target === boardEl)) { sync(); return; }
    const key = [boardEl.dataset.game, boardEl.dataset.cols, boardEl.dataset.rows].join();
    if (key !== builtFor) { builtFor = key; rebuild(); } else sync();
  });

  // --- Pointer input ---
  const raycaster = new THREE.Raycaster();
  function pickCell(event) {
    if (!game) return -1;
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2), camera);
    // A piece stands above the board plane, so a ray that hits it can reach the plane in the next cell.
    const objects = game.pickables?.() ?? [...pieces.values()].map((piece) => piece.object);
    const [hit] = game.upright ? [] : raycaster.intersectObjects(objects);
    if (!hit) return game.pick(raycaster);
    let object = hit.object;
    while (object.userData.idx === undefined) object = object.parent;
    return object.userData.idx;
  }

  function setHovered(idx) {
    if (idx === hovered) return;
    hovered = idx;
    onHover(cells()[idx] ?? null);
    sync();
  }

  // A press is a click until the pointer leaves the threshold or a second finger goes down.
  let pressed = null;
  const isNearPress = (e) => pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < kDragThresholdPx;
  canvas.addEventListener("pointerdown", (e) => { pressed = e.isPrimary ? { x: e.clientX, y: e.clientY } : null; });
  canvas.addEventListener("pointermove", (e) => {
    if (!isNearPress(e)) pressed = null;
    if (e.pointerType !== "touch" && e.buttons === 0) setHovered(pickCell(e));
  });
  canvas.addEventListener("pointerleave", () => setHovered(-1));
  canvas.addEventListener("pointerup", (e) => {
    const isClick = isNearPress(e);
    pressed = null;
    if (!isClick || e.button !== 0) return;
    // `detail` marks a click of a pointer, because a click from the keyboard moves the focus in backgammon.
    cells()[pickCell(e)]?.dispatchEvent(
      new PointerEvent("click", { bubbles: true, cancelable: true, detail: 1, pointerType: e.pointerType }));
  });
  window.addEventListener("themechange", () => { if (game) { setFloorShadow(); requestFrame(); } });
  canvas.addEventListener("webglcontextlost", (e) => { setActive(false); controls.dispose(); onLost(); });

  const resizeObserver = new ResizeObserver(resize);

  function setActive(on) {
    if (on === active) return;
    active = on;
    if (!on) {
      observer.disconnect();
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      return;
    }
    resize();
    builtFor = [boardEl.dataset.game, boardEl.dataset.cols, boardEl.dataset.rows].join();
    rebuild();
    observer.observe(boardEl, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "data-preview"] });
    resizeObserver.observe(container);
  }

  return {
    setActive,
    // For the browser tests: where a cell's piece is on the page, and what the backgammon board shows.
    cellPoint(idx) {
      const p = game.pos(idx).clone().project(camera), rect = canvas.getBoundingClientRect();
      return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
    },
    shown: () => game.shown(),
  };
}
