// Backgammon in the 3D view (web/board3d.js). A location holds many checkers, so this board has its own sync(),
// which reads the data attributes of the DOM board (docs/web-demo.md "Page styles and the 3D board"). It places
// the checkers by the same geometry as the 2D board.
import {
  columnX, isAtBottom, kBarWidth, kBoardHeight, kBoardWidth, kEndFrame, kMaxStack, kSideFrame, kTrayX, slotCentre,
} from "./backgammon-core.js";
import { kHitMs } from "./backgammon.js";
import { easeInOut, glossy, mesh, paintWood, paintedTexture, pickOnPlane, solid } from "./board3d-parts.js";
import * as THREE from "./vendor/three.bundle.min.js";

const kRadius = 0.45, kThickness = 0.26, kBevel = 0.05;
const kRail = 0.3;              // the height of the frame and the bar above the points
const kBase = 0.45;             // the thickness of the box under the points
const kDie = 0.8, kDieGap = 1.1;
const kTrayStep = 0.28;         // closer than in 2D, because a checker on its edge hides what is behind it
const kLift = 0.35;             // how far a selected checker rises
const kLiftMs = 110;
const kRollMs = 480;
const kMaxAnimated = 6;         // a change of more checkers, such as a new game, shows at once
const kFieldWidth = 6, kFieldDepth = kBoardHeight - 2 * kEndFrame;
const kMarkGreen = "#0d8f69", kTrayGreen = "#72e1ba";

const kCheckerColor = { 1: "#f6f2ea", 2: "#26282c" };
const kInkOn = { 1: "#17181b", 2: "#fbf8f2" };    // pips, dots and counts on a white or a black piece
const kGroove = { 1: "#c9bfae", 2: "#63666d" };

// The pips of each face, on a grid from -1 to 1.
const kPips = {
  1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
  5: [[-1, -1], [-1, 1], [1, -1], [1, 1], [0, 0]], 6: [[-1, -1], [-1, 0], [-1, 1], [1, -1], [1, 0], [1, 1]],
};
// The rotation [x, z] that turns a face from the top of the die to where it belongs. Its opposite brings that
// face to the top. Opposite faces add up to seven.
const kFaceTurn = {
  1: [0, 0], 6: [Math.PI, 0], 2: [Math.PI / 2, 0], 5: [-Math.PI / 2, 0], 3: [0, -Math.PI / 2], 4: [0, Math.PI / 2],
};

const worldX = (x) => x - kBoardWidth / 2;
const worldZ = (y) => y - kBoardHeight / 2;

function buildBox() {
  const board = new THREE.Group();
  const walnut = solid("#6f4a2b"), barWood = solid("#80592f");
  // A block between two corners in board units, from `bottom` to `top`.
  const block = (x0, x1, y0, y1, bottom, top, material) => {
    const m = mesh(new THREE.BoxGeometry(x1 - x0, top - bottom, y1 - y0), material);
    m.position.set(worldX((x0 + x1) / 2), (bottom + top) / 2, worldZ((y0 + y1) / 2));
    board.add(m);
  };
  // A painted surface that faces up. `paint` draws in board units from its top left corner.
  const surface = (x, y, w, d, height, paint) => {
    const map = paintedTexture(w, d, paint);
    const m = mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map, roughness: 0.65 }), { cast: false });
    m.rotation.x = -Math.PI / 2;
    m.position.set(worldX(x + w / 2), height, worldZ(y + d / 2));
    board.add(m);
  };

  const far = kEndFrame, near = kBoardHeight - kEndFrame, middle = kBoardHeight / 2;
  const barX = kSideFrame + kFieldWidth, trayEnd = kTrayX + kBarWidth;
  block(0, kBoardWidth, 0, kBoardHeight, -kBase, -0.01, walnut);
  block(0, kSideFrame, far, near, -0.01, kRail, walnut);
  block(trayEnd, kBoardWidth, far, near, -0.01, kRail, walnut);
  block(kTrayX - 0.04, kTrayX + 0.04, far, near, -0.01, kRail, walnut);
  block(kTrayX + 0.04, trayEnd, middle - 0.06, middle + 0.06, -0.01, kRail, walnut);
  block(barX, barX + kBarWidth, far, near, -0.01, kRail, barWood);
  block(barX + kBarWidth / 2 - 0.015, barX + kBarWidth / 2 + 0.015, far, near, kRail, kRail + 0.003, solid("#3f2815"));  // the hinge
  for (const [y0, points] of [[0, [13, 24]], [near, [1, 12]]]) {
    block(0, kBoardWidth, y0, y0 + kEndFrame, -0.01, kRail, walnut);
    surface(0, y0, kBoardWidth, kEndFrame, kRail + 0.004, (ctx) => {
      ctx.fillStyle = "#6f4a2b";
      ctx.fillRect(0, 0, kBoardWidth, kEndFrame);
      ctx.fillStyle = "#ecd3ae";
      ctx.font = '600 0.3px "DM Sans", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (let point = points[0]; point <= points[1]; point++) ctx.fillText(String(point), columnX(point) + 0.5, kEndFrame / 2 + 0.02);
    });
  }

  for (const first of [12, 6]) {  // the left field starts at point 12 and the right one at point 6
    surface(columnX(first), far, kFieldWidth, kFieldDepth, 0, (ctx) => {
      ctx.save();
      ctx.translate(kFieldWidth, 0);
      ctx.rotate(Math.PI / 2);
      paintWood(ctx, kFieldDepth, kFieldWidth, "#dfb780", "#7a4a1a", 1);
      ctx.restore();
      for (let i = 0; i < kFieldWidth; i++) {
        for (const [point, base, tip] of [[first - i, kFieldDepth, kFieldDepth - 5], [25 - first + i, 0, 5]]) {
          ctx.fillStyle = point % 2 ? "#446f6a" : "#b27b49";
          ctx.beginPath();
          ctx.moveTo(i + 0.03, base);
          ctx.lineTo(i + 0.97, base);
          ctx.lineTo(i + 0.5, tip);
          ctx.fill();
        }
      }
    });
  }
  surface(kTrayX, far, kBarWidth, kFieldDepth, 0, (ctx) => {
    ctx.fillStyle = "#4c3120";
    ctx.fillRect(0, 0, kBarWidth, kFieldDepth);
  });
  return board;
}

export function buildBackgammon() {
  // Parts that several pieces share, or that no piece uses for a while. dispose() frees them.
  const shared = [];
  const own = (part) => { shared.push(part); return part; };

  // --- Checkers ---
  const circle = new THREE.Shape();
  circle.absarc(0, 0, kRadius - kBevel, 0, Math.PI * 2);
  const body = own(new THREE.ExtrudeGeometry(circle, {
    depth: kThickness - 2 * kBevel, bevelThickness: kBevel, bevelSize: kBevel, bevelSegments: 3, curveSegments: 40,
  }));
  body.translate(0, 0, kBevel - kThickness / 2);
  body.rotateX(-Math.PI / 2);
  const groove = own(new THREE.TorusGeometry(0.28, 0.02, 8, 48));
  const dot = own(new THREE.CircleGeometry(0.08, 24));
  const plate = own(new THREE.PlaneGeometry(0.6, 0.6));
  const bySide = (make) => ({ 1: own(make(1)), 2: own(make(2)) });
  const checkerMaterial = bySide((side) => glossy(kCheckerColor[side], { roughness: 0.42 }));
  const grooveMaterial = bySide((side) => solid(kGroove[side]));
  const dotMaterial = bySide((side) => solid(kInkOn[side], { transparent: true, opacity: 0.6 }));

  const countMaterials = new Map();  // "side,count" -> the material of a plate with that number
  function countMaterial(side, count) {
    const key = [side, count].join();
    if (!countMaterials.has(key)) {
      const map = own(paintedTexture(0.6, 0.6, (ctx) => {
        ctx.fillStyle = kInkOn[side];
        ctx.font = '700 0.44px "DM Sans", sans-serif';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(count), 0.3, 0.32);
      }));
      countMaterials.set(key, own(new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.6 })));
    }
    return countMaterials.get(key);
  }

  function makeChecker(side) {
    const object = new THREE.Group();
    const ring = mesh(groove, grooveMaterial[side], { cast: false });
    ring.scale.z = 0.4;
    ring.position.y = kThickness / 2;
    const marker = mesh(dot, dotMaterial[side], { cast: false });
    marker.position.y = kThickness / 2 + 0.006;
    const number = mesh(plate, dotMaterial[side], { cast: false });
    number.position.y = kThickness / 2 + 0.01;
    for (const flat of [ring, marker, number]) flat.rotation.x = -Math.PI / 2;
    marker.visible = number.visible = false;
    object.add(mesh(body, checkerMaterial[side]), ring, marker, number);
    // `isTravelling` while it moves from one location to another.
    return { object, side, marker, number, rest: null, tween: null, isTravelling: false };
  }

  // Where a checker rests: on its point or on the bar, in layers of five, or on its edge in a tray.
  function restOf(location, slot, bottomSide, lift = 0) {
    const isTray = location.kind === "tray";
    const { x, y } = slotCentre(location, slot % kMaxStack, bottomSide);
    const inward = isAtBottom(location, bottomSide) ? -1 : 1;
    const trayEdge = inward < 0 ? kBoardHeight - kEndFrame : kEndFrame;
    const floor = location.kind === "bar" ? kRail : 0;
    const height = isTray ? kRadius : floor + (Math.floor(slot / kMaxStack) + 0.5) * kThickness + lift;
    return { at: new THREE.Vector3(worldX(x), height, worldZ(isTray ? trayEdge + inward * (slot + 0.5) * kTrayStep : y)), tilt: isTray ? Math.PI / 2 : 0 };
  }

  function place(checker, { at, tilt }) {
    checker.object.position.copy(at);
    checker.object.rotation.x = tilt;
  }

  function moveTo(checker, rest, view, ms, delay) {
    const from = { at: checker.object.position.clone(), tilt: checker.object.rotation.x };
    const arc = Math.hypot(rest.at.x - from.at.x, rest.at.z - from.at.z) < 0.01 ? 0 : 0.7;
    view.stop(checker.tween);
    checker.tween = view.animate(ms, delay, (t) => {
      const s = easeInOut(t);
      checker.object.position.lerpVectors(from.at, rest.at, s);
      checker.object.position.y += arc * Math.sin(Math.PI * s);
      checker.object.rotation.x = from.tilt + (rest.tilt - from.tilt) * s;
      if (t === 1) checker.isTravelling = false;
    });
  }

  let stacks = [];        // the checkers of each location, from the bottom of the stack to its top
  let shownCell = null;   // the first button of the DOM board that `stacks` belongs to
  let shownBottom = 0;    // the side at the bottom of that board

  // Move the checkers that left a location to the locations that gained one, and redraw the marks.
  function syncCheckers(view, cellEls, locations, held, bottomSide) {
    const isNewBoard = shownCell !== cellEls[0];  // a new game, or the other side at the bottom
    if (isNewBoard) {
      for (const { object, tween } of stacks.flat()) { view.stop(tween); object.removeFromParent(); }
      stacks = locations.map(() => []);
      shownCell = cellEls[0];
      shownBottom = bottomSide;
    }
    const loose = { 1: [], 2: [] };
    held.forEach(({ side, count }, i) => {
      const keep = stacks[i][0]?.side === side ? count : 0;
      while (stacks[i].length > keep) { const checker = stacks[i].pop(); loose[checker.side].push(checker); }
    });
    const arrived = new Set();
    held.forEach(({ side, count }, i) => {
      while (stacks[i].length < count) {
        const checker = loose[side].pop() ?? makeChecker(side);
        checker.object.userData.idx = i;
        view.stage.add(checker.object);
        stacks[i].push(checker);
        arrived.add(checker);
      }
    });
    for (const { object } of [...loose[1], ...loose[2]]) object.removeFromParent();

    const moveMs = Number(view.boardEl.dataset.moveMs);  // 0 when the page shows a turn at once
    const isShownAtOnce = !view.animated || isNewBoard || moveMs === 0 || arrived.size > kMaxAnimated;
    held.forEach(({ count, mark, last }, i) => {
      const { kind } = locations[i];
      stacks[i].forEach((checker, slot) => {
        const isTop = slot === count - 1;
        const rest = restOf(locations[i], slot, bottomSide, isTop && mark === "selected" ? kLift : 0);
        const isMoved = !checker.rest?.at.equals(rest.at) || checker.rest.tilt !== rest.tilt;
        if (isMoved && (isShownAtOnce || !checker.rest)) {
          view.stop(checker.tween);
          checker.isTravelling = false;
          place(checker, rest);
        } else if (isMoved) {
          // A hit checker leaves for the bar when the other one lands.
          const isHit = kind === "bar" && arrived.has(checker);
          checker.isTravelling = arrived.has(checker);
          moveTo(checker, rest, view, !checker.isTravelling ? kLiftMs : isHit ? kHitMs : moveMs, isHit ? moveMs : 0);
        }
        checker.rest = rest;
        checker.marker.visible = kind !== "tray" && count - slot <= last;
        checker.number.visible = kind !== "tray" && isTop && count > kMaxStack;
        if (checker.number.visible) checker.number.material = countMaterial(checker.side, count);
        checker.marker.position.z = checker.number.visible ? -0.33 : 0;
      });
    });
  }

  // --- Marks ---

  const glow = (color, opacity = 1) =>
    solid(color, { emissive: color, emissiveIntensity: 0.3, roughness: 0.45, transparent: opacity < 1, opacity });

  // `view.marks` is empty here, and board3d.js frees what it holds.
  function syncMarks(view, cellEls, locations, held, bottomSide) {
    const turn = Number(view.boardEl.dataset.turn);
    const add = (geometry, material, { x, y, z }, height) => {
      const m = mesh(geometry, material, { cast: false });
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y + height, z);
      m.renderOrder = view.marks.children.length;  // a later mark lies over an earlier one
      view.marks.add(m);
    };
    const ring = (radius, tube) => new THREE.TorusGeometry(radius, tube, 10, 48);
    held.forEach(({ side, count, mark }, i) => {
      const location = locations[i];
      const restAt = (slot) => restOf(location, slot, bottomSide).at;
      if (cellEls[i].querySelector(".bg-vacated")) add(ring(0.38, 0.018), solid("#3a2208", { transparent: true, opacity: 0.45 }), restAt(count), 0.02 - kThickness / 2);
      if (mark === "movable") add(ring(0.47, 0.045), glow(kMarkGreen), restAt(count - 1), 0);
      if (mark === "selected") add(ring(0.49, 0.06), glow(kMarkGreen), restAt(count - 1), kLift);
      if (mark !== "target") return;
      if (location.kind === "tray") {
        const { x } = restAt(0), depth = kFieldDepth / 2 - 0.1;
        const z = (isAtBottom(location, bottomSide) ? 1 : -1) * (kFieldDepth / 4 + 0.03);
        add(new THREE.PlaneGeometry(kBarWidth - 0.1, depth), glow(kTrayGreen, 0.6), { x, y: 0, z }, 0.02);
      } else if (side !== 0 && side !== turn) {
        add(ring(0.5, 0.06), glow(kMarkGreen), restAt(0), 0);  // the checker that the move hits
      } else {
        const at = restAt(count);
        add(ring(0.4, 0.05), glow(kMarkGreen), at, 0.05 - kThickness / 2);
        add(new THREE.CircleGeometry(0.38, 40), glow("#eafff7", 0.5), at, 0.03 - kThickness / 2);
      }
    });
    // The checkers borne off, as a number at the inner end of the tray.
    held.forEach(({ count }, i) => {
      if (locations[i].kind !== "tray" || count === 0) return;
      const { x } = restOf(locations[i], 0, bottomSide).at;
      const material = solid("#ffffff", { map: countMaterial(2, count).map, transparent: true });
      add(new THREE.PlaneGeometry(0.6, 0.6), material, { x, y: 0, z: isAtBottom(locations[i], bottomSide) ? 0.42 : -0.42 }, 0.03);
    });
  }

  // --- Dice ---

  const dieBody = own(new THREE.RoundedBoxGeometry(kDie, kDie, kDie, 4, 0.13));
  const pip = own(new THREE.CircleGeometry(0.075, 20));
  const faded = { transparent: true, opacity: 0.35 };
  const dieMaterials = { false: bySide((s) => glossy(kCheckerColor[s])), true: bySide((s) => glossy(kCheckerColor[s], faded)) };
  const pipMaterials = { false: bySide((s) => solid(kInkOn[s])), true: bySide((s) => solid(kInkOn[s], faded)) };
  const dice = new THREE.Group();
  let shownDice = "";
  let diceTweens = [];

  function makeDie(side, isUsed) {
    const die = new THREE.Group();
    die.add(mesh(dieBody, dieMaterials[isUsed][side], { cast: !isUsed }));
    for (const [face, [x, z]] of Object.entries(kFaceTurn)) {
      const turned = new THREE.Group();
      turned.rotation.set(x, 0, z);
      for (const [u, v] of kPips[face]) {
        const m = mesh(pip, pipMaterials[isUsed][side], { cast: false });
        m.rotation.x = -Math.PI / 2;
        m.position.set(u * 0.2, kDie / 2 + 0.003, v * 0.2);
        turned.add(m);
      }
      die.add(turned);
    }
    return die;
  }

  function syncDice(view) {
    const diceEl = view.boardEl.querySelector(".bg-dice");
    const shown = [...(diceEl?.querySelectorAll(".bg-die") ?? [])].map((el) => ({ ...el.dataset }));
    const isFar = Boolean(diceEl?.classList.contains("bg-far"));
    const key = JSON.stringify([isFar, shown]);
    if (key === shownDice && dice.parent === view.stage) return;
    shownDice = key;
    diceTweens.forEach(view.stop);
    dice.clear();
    view.stage.add(dice);
    const centre = worldX(columnX(isFar ? 12 : 6) + kFieldWidth / 2);
    const isRoll = view.animated && diceEl?.querySelector(".bg-rolled");
    diceTweens = shown.map(({ face, used, side }, i) => {
      const x = centre + (i - (shown.length - 1) / 2) * kDieGap;
      const die = makeDie(Number(side), used);
      const [turnX, turnZ] = kFaceTurn[face];
      die.rotation.set(-turnX, 0, -turnZ);
      const thrown = new THREE.Group().add(die);
      thrown.position.set(x, kDie / 2, 0);
      const yaw = (i % 2 ? -1 : 1) * (0.12 + 0.09 * i);  // dice never land square to the board
      thrown.rotation.y = yaw;
      dice.add(thrown);
      if (!isRoll) return null;
      const from = isFar ? -1 : 1;
      return view.animate(kRollMs, i * 50, (t) => {
        const left = (1 - t) ** 2;
        thrown.position.set(x + from * 2.6 * left, kDie / 2 + 1.1 * Math.abs(Math.sin(Math.PI * 1.5 * (1 - t))) * (1 - t), 1.2 * left);
        thrown.rotation.set(0, yaw + 2 * left, -from * Math.PI * 2 * left);
      });
    });
  }

  let pickLocations = [];  // the locations of the last sync, for a click on the board beside the checkers
  return {
    board: buildBox(),
    piece: (side) => makeChecker(side).object,
    pos: (i) => restOf(pickLocations[i], Math.max(stacks[i].length - 1, 0), shownBottom).at,
    shown: () => stacks.map((stack) => ({ side: stack[0]?.side ?? 0, count: stack.length })),
    // A checker on its way is no target, because a click on it is meant for the point under it.
    pickables: () => stacks.flat().filter((checker) => !checker.isTravelling).map(({ object }) => object),
    pick: pickOnPlane((p) => {
      const x = p.x + kBoardWidth / 2;
      return pickLocations.findIndex((location) => {
        if (isAtBottom(location, shownBottom) !== p.z > 0 || Math.abs(p.z) > kBoardHeight / 2) return false;
        const left = location.kind === "point" ? columnX(location.point) : location.kind === "bar" ? kSideFrame + kFieldWidth : kTrayX;
        return x >= left && x < left + (location.kind === "point" ? 1 : kBarWidth);
      });
    }),
    // `view` has boardEl, stage, marks, animated, animate() and stop().
    sync(view, cellEls) {
      const bottomSide = Number(view.boardEl.dataset.bottomSide);
      const held = cellEls.map(({ dataset }) =>
        ({ side: Number(dataset.side), count: Number(dataset.count), mark: dataset.mark, last: Number(dataset.last) }));
      const locations = cellEls.map(({ dataset }, i) => ({ kind: dataset.kind, point: Number(dataset.point), side: held[i].side }));
      pickLocations = locations;
      syncCheckers(view, cellEls, locations, held, bottomSide);
      syncMarks(view, cellEls, locations, held, bottomSide);
      syncDice(view);
      view.stage.updateMatrixWorld();  // a click can come before the next frame, and picking reads these
    },
    dispose() { for (const part of shared) part.dispose(); },
    floorY: -kBase - 0.01,
    box: [new THREE.Vector3(-kBoardWidth / 2, -kBase, -kBoardHeight / 2), new THREE.Vector3(kBoardWidth / 2, kRail + 0.2, kBoardHeight / 2)],
    view: new THREE.Vector3(0, 1, 0.5),
  };
}
