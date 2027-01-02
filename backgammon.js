// The backgammon board, the entry of a move and the flow of a turn (docs/PLAN-backgammon-programme.md §4).
// web/app.js keeps what the games share and calls this module where backgammon differs, and
// web/backgammon-core.js has the logic that needs no page. The engine owns the rules: it lists the checker
// moves that a person may make, so this file never decides what is legal.
//
// The board is made of buttons, one for each point, half of the bar and tray. The 3D view reads their data
// attributes (docs/web-demo.md "Page styles and the 3D board").
import {
  columnX, isAtBottom, kBar, kBoardWidth, kCells, kMaxStack, borneOff, decodeTurn, destinations, diceState, frameOf,
  otherSide, parseList, parseTurn, pointsWon, requestLine, rollDie, rollOpening, slotCentre as centreOf, startCells,
  turnText,
} from "./backgammon-core.js";

const kMoveMs = 200;
export const kHitMs = 160;
const kMinMoveMs = 30;       // a shorter animation isn't worth drawing
const kDiceShownMs = 700;    // against a person the computer's roll stays for this long before it moves
const kPassShownMs = 1000;   // and a roll that can't be played for this long

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `state` shares app.js's `turn`, `history` and `board` (a position in the frame of side 1). `host` has:
//   isHuman(side), sideName(side), turnText(side), takesInput()
//   generation()         a number that changes when a new game, an undo or a setting replaces the turn in play
//   rules(line)          the engine's reply to a "steps" request
//   askForTurn(line, config)  a promise of the engine's play, or null when something cancelled it
//   holdMove(ms, from)   waits for the Delay slider, counted from the last shown move or from the time `from`,
//                        and resolves to the milliseconds of one checker move, which are `ms` against a person
//   setStatus(text), note(text), personActed(), changed(), next(), finish(points)
export function createBackgammon({ boardEl, turnButton, state, host }) {
  let rolls = [];        // the roll of each turn of the game, kept when a turn is taken back
  let played = [];       // the actions of a person's turn so far
  let movable = new Set();   // the cells a person may move a checker from
  let selected = null;       // the cell of the selected checker
  let targets = new Map();   // where it can go (backgammon-core.js destinations)
  let phase = null;      // what the page waits for from a person: "start", "roll", "move", "confirm" or null
  let bottomSide = 1;
  let locations = [];    // { kind, point, side, el }: a point has a `point`, a bar half and a tray a `side`
  let diceEl = null;
  let showing = 0;       // counts the drawings, so an animation notices that another one replaced it

  const randomDie = () => rollDie(() => crypto.getRandomValues(new Uint8Array(1))[0]);
  const hasPerson = () => host.isHuman(1) || host.isHuman(2);
  const dice = () => rolls[state.history.length]?.dice ?? null;
  // The position at the start of the turn and the one after the moves so far, in the mover's frame.
  const turnStart = () => frameOf(state.turn, state.board);
  const turnMoves = () => decodeTurn(played, dice(), turnStart());
  const position = () => turnMoves().at(-1)?.after ?? turnStart();
  const stepsAfter = (actions) =>
    parseList(host.rules(requestLine("steps", turnStart(), dice(), [...played, ...actions])));

  // --- The board ---

  const isBottom = (location) => isAtBottom(location, bottomSide);
  const slotCentre = (location, slot) => centreOf(location, slot, bottomSide);
  // The cell of a location in the frame of the side to move, or null for the other side's bar and tray.
  function moverCell({ kind, point, side }) {
    if (kind === "point") return state.turn === bottomSide ? point : kBar - point;
    return side !== state.turn ? null : kind === "bar" ? kBar : 0;
  }

  // The location of a cell in the frame of `side`.
  const locationOf = (side, cell) => locations.find((l) => l.kind === "point"
    ? cell >= 1 && cell < kBar && l.point === (side === bottomSide ? cell : kBar - cell)
    : l.side === side && cell === (l.kind === "bar" ? kBar : 0));

  function element(className, parent, tag = "span") {
    const el = document.createElement(tag);
    el.className = className;
    parent.append(el);
    return el;
  }

  // A person plays from the bottom right home board. With two people or none, side 1 does.
  const sideAtBottom = () => (host.isHuman(2) && !host.isHuman(1) ? 2 : 1);

  function build() {
    bottomSide = sideAtBottom();
    boardEl.replaceChildren();
    for (const name of ["left", "right"]) element(`bg-surface bg-${name}`, boardEl);
    // The order of a turn, so the Tab key goes on from a checker to the points it can reach.
    const order = [{ kind: "bar", side: bottomSide }];
    for (let point = kCells - 2; point >= 1; point--) order.push({ kind: "point", point });
    order.push({ kind: "tray", side: bottomSide });
    for (const kind of ["bar", "tray"]) order.push({ kind, side: otherSide(bottomSide) });
    locations = order.map((location) => {
      const el = element(`cell bg-${location.kind} ${isBottom(location) ? "bg-bottom" : "bg-top"}`, boardEl, "button");
      el.type = "button";
      el.dataset.kind = location.kind;
      if (location.kind === "point") {
        el.dataset.point = String(location.point);
        el.style.left = `${(columnX(location.point) / kBoardWidth) * 100}%`;
      }
      return { ...location, el };
    });
    diceEl = element("bg-dice", boardEl);
    diceEl.setAttribute("role", "img");
    boardEl.dataset.bottomSide = String(bottomSide);
  }

  // The cells of a location's owner in a position of side 1's frame: { side, count }.
  function contents({ kind, point, side }, cells) {
    if (kind === "tray") return { side, count: borneOff(frameOf(side, cells)) };
    if (kind === "bar") return { side, count: Math.max(frameOf(side, cells)[kBar], 0) };
    const n = frameOf(bottomSide, cells)[point];
    return { side: n === 0 ? 0 : n > 0 ? bottomSide : otherSide(bottomSide), count: Math.abs(n) };
  }

  function label(location, { side, count }, mark) {
    const place = location.kind === "point" ? `Point ${location.point}`
      : `${host.sideName(location.side)} ${location.kind === "bar" ? "on the bar" : "borne off"}`;
    const what = count === 0 ? "empty" : `${count}${location.kind === "point" ? ` ${host.sideName(side)}` : ""}`;
    const hint = { movable: "can move", selected: "selected", target: "the selected checker can move here" }[mark];
    return `${place}: ${what}${hint ? `, ${hint}` : ""}`;
  }

  // How many checkers arrived at each location and left it in the last turn. A point that a checker only passed
  // through has neither.
  function lastTurnMarks() {
    const last = state.history.at(-1);
    const net = new Map();
    if (!last || played.length) return net;
    const add = (cell, n) => {
      const location = locationOf(last.piece, cell);
      net.set(location, (net.get(location) ?? 0) + n);
    };
    for (const { from, to } of last.moves) {
      add(from, -1);
      add(to, 1);
    }
    return net;
  }

  // Draw a position of side 1's frame. `used` are the moves of this turn that it shows, and `marked` adds the
  // marks for a person's move and for the last turn.
  function draw(cells, used, marked) {
    const last = marked ? lastTurnMarks() : new Map();
    for (const location of locations) {
      const { el, kind } = location;
      const held = contents(location, cells);
      const cell = moverCell(location);
      const isPersonsMove = marked && phase === "move" && cell !== null;
      const mark = !isPersonsMove ? "" : targets.has(cell) ? "target" : cell === selected ? "selected"
        : selected === null && movable.has(cell) ? "movable" : "";
      const arrived = Math.max(last.get(location) ?? 0, 0);
      const isVacated = kind === "point" && last.get(location) < 0;
      // A checker of the other side that the selected one would hit is outlined where it stands.
      const landing = held.side === state.turn ? held.count : 0;
      const key = [held.side, held.count, mark, mark && landing, arrived, isVacated].join();
      if (el.dataset.key === key) continue;
      Object.assign(el.dataset, { key, side: held.side, count: held.count, mark, last: arrived });
      el.tabIndex = mark ? 0 : -1;
      el.setAttribute("aria-disabled", String(!mark));
      el.setAttribute("aria-label", label(location, held, mark));
      el.replaceChildren();

      const shown = kind === "tray" ? held.count : Math.min(held.count, kMaxStack);
      for (let slot = 0; slot < shown; slot++) {
        const checker = element("bg-checker", el);
        checker.dataset.side = String(held.side);
        checker.style.setProperty("--slot", String(slot));
        checker.classList.toggle("bg-moved", kind !== "tray" && shown - slot <= arrived);
        checker.classList.toggle("bg-first", slot === shown - 1);
        if (kind !== "tray" && slot === kMaxStack - 1 && held.count > kMaxStack) checker.textContent = String(held.count);
      }
      if (kind === "tray" && held.count > 0) element("bg-tray-count", el).textContent = String(held.count);
      const addAt = (className, slot) =>
        element(className, el).style.setProperty("--slot", String(Math.min(slot, kMaxStack - 1)));
      if (isVacated) addAt("bg-vacated", held.count);
      if (mark === "target" && kind === "point") addAt(held.count && !landing ? "bg-target bg-hit" : "bg-target", landing);
    }
    drawDice(used);
    Object.assign(boardEl.dataset, { phase: phase ?? "", turn: String(state.turn) });
  }

  // The dice of this turn, or the last turn's until this side has rolled. They lie in the half to the right of
  // the bar for the side at the bottom, and to the left for the other one.
  function drawDice(used) {
    const index = dice() ? state.history.length : state.history.length - 1;
    const roll = rolls[index];
    const isCurrent = index === state.history.length;
    const shown = roll ? diceState(roll.dice, isCurrent ? used : []).map((d) => ({ ...d, used: d.used || !isCurrent })) : [];
    const side = isCurrent ? state.turn : state.history.at(-1)?.piece;
    const key = [index, side, ...shown.map((d) => d.face + (d.used ? "-" : ""))].join();
    if (diceEl.dataset.key === key) return;
    const isNewRoll = isCurrent && diceEl.dataset.index !== String(index);
    Object.assign(diceEl.dataset, { key, index, side: String(side ?? 0) });
    diceEl.classList.toggle("bg-far", side !== bottomSide);
    const left = shown.filter((d) => !d.used).map((d) => d.face);
    diceEl.setAttribute("aria-label", left.length ? `Dice to play: ${left.join(" and ")}` : "No dice to play");
    diceEl.replaceChildren();
    shown.forEach((d, i) => {
      const die = element("bg-die", diceEl);
      // In the opening roll each side throws one die.
      Object.assign(die.dataset, { face: d.face, used: String(d.used), side: index === 0 ? i + 1 : side });
      die.classList.toggle("bg-rolled", isNewRoll);
    });
  }

  function render() {
    showing++;
    for (const el of boardEl.querySelectorAll(".bg-moving")) el.classList.remove("bg-moving");
    draw(frameOf(state.turn, position()), dice() ? turnMoves() : [], true);
    const isButtonLive = phase === "start" || phase === "roll" || phase === "confirm";
    turnButton.textContent = phase === "confirm" || phase === "move" ? "Confirm move" : "Roll dice";
    turnButton.disabled = !isButtonLive;
    turnButton.hidden = !hasPerson();
  }

  // --- Animation ---

  const isStill = () => document.hidden || document.documentElement.dataset.motion === "off";

  // Slide the top checker of a location from where it was, and hold it there for `delay` first.
  function slide(location, from, ms, delay = 0) {
    const checker = location.el.querySelector(".bg-first");
    if (!checker?.animate) return;
    const unit = boardEl.clientWidth / kBoardWidth;
    const to = slotCentre(location, Number(checker.style.getPropertyValue("--slot")));
    location.el.classList.add("bg-moving");
    checker.animate([{ translate: `${(from.x - to.x) * unit}px ${(from.y - to.y) * unit}px` }, { translate: "0 0" }],
                    { duration: ms, delay, easing: "ease-in-out", fill: "backwards" });
  }

  // Draw the moves of `side` one after the other, from `before` in its frame. `first` are its moves of this turn
  // that the board shows already. Resolves to false when another drawing took over.
  async function showMoves(side, before, moves, first, ms) {
    const isShown = !isStill() && ms >= kMinMoveMs;
    boardEl.dataset.moveMs = String(isShown ? ms : 0);
    if (!isShown) return true;
    const mine = ++showing;
    for (let i = 0; i < moves.length; i++) {
      const { from, to, hit, after } = moves[i];
      const start = slotCentre(locationOf(side, from), Math.min(before[from], kMaxStack) - 1);
      for (const { el } of locations) el.classList.remove("bg-moving");
      draw(frameOf(side, after), [...first, ...moves.slice(0, i + 1)], false);
      slide(locationOf(side, to), start, ms);
      if (hit) slide(locationOf(otherSide(side), kBar), slotCentre(locationOf(side, to), 0), kHitMs, ms);
      await wait(ms + (hit ? kHitMs : 0));
      if (mine !== showing) return false;
      before = after;
    }
    return true;
  }

  // --- A person's turn ---

  function prompt() {
    clearSelection();
    if (!dice()) {
      phase = "roll";
      host.setStatus(`${host.turnText(state.turn)}: roll the dice`);
      render();
      return;
    }
    const steps = stepsAfter([]);
    movable = new Set(steps.map(({ actions: [action] }) => action % kCells));
    const roll = dice().join("-");
    if (steps.length) {
      phase = "move";
      // A checker on the bar has to enter before any other may move.
      if (movable.has(kBar)) select(kBar);
      host.setStatus(`${host.turnText(state.turn)}: play ${roll}`);
    } else if (played.length) {
      phase = "confirm";
      host.setStatus(`${host.turnText(state.turn)}: confirm the move`);
    } else {
      phase = null;
      host.setStatus(`${host.turnText(state.turn)}: no move with ${roll}, so the turn passes`);
      const generation = host.generation();
      setTimeout(() => { if (generation === host.generation()) endTurn([]); }, kPassShownMs);
    }
    render();
  }

  function clearSelection() {
    selected = null;
    targets = new Map();
  }

  function select(cell) {
    selected = cell;
    targets = destinations(cell, dice(), position(), stepsAfter);
  }

  function roll() {
    if (!rolls.length) rollForStart();
    else rolls[state.history.length] ??= { dice: [randomDie(), randomDie()] };
  }

  function rollForStart() {
    const opening = rollOpening(randomDie);
    rolls[0] = opening;
    state.turn = opening.side;
    const [first, second] = [opening.side, otherSide(opening.side)];
    host.note(`${host.sideName(first)} rolled ${opening.dice[first - 1]} and ${host.sideName(second)} ` +
              `${opening.dice[second - 1]}, so ${host.sideName(first)} starts`);
  }

  function endTurn(moves, thinkMs) {
    const side = state.turn;
    const after = moves.at(-1)?.after ?? turnStart();
    state.history.push({ piece: side, pass: moves.length === 0, text: turnText(dice(), moves), moves, before: state.board, thinkMs });
    state.board = frameOf(side, after);
    played = [];
    phase = null;
    clearSelection();
    const points = pointsWon(after);
    if (!points) state.turn = otherSide(side);
    render();
    host.changed();
    if (points) host.finish(points);
    else host.next();
  }

  function onButton(event) {
    if (!phase || phase === "move") return;
    host.personActed();
    const isKeyboard = event.detail === 0;
    if (phase === "confirm") {
      endTurn(turnMoves());
    } else {
      roll();
      host.next();
    }
    // The button is disabled now, so a person who uses the keyboard goes on at the board.
    if (isKeyboard) boardEl.querySelector('.cell[tabindex="0"]')?.focus();
  }

  // The location that a click is for. A point is narrow on a phone, so a tap beside the only point that a
  // person can use there counts as a tap on that point.
  function clickedLocation(event) {
    const i = locations.findIndex((l) => l.el === event.target.closest(".cell"));
    if (i < 0 || locations[i].kind !== "point" || event.pointerType !== "touch" ||
        locations[i].el.dataset.mark || movable.has(moverCell(locations[i])))
      return locations[i];
    const near = [i - 1, i + 1].map((k) => locations[k])
      .filter((l) => l?.kind === "point" && isBottom(l) === isBottom(locations[i]) && l.el.dataset.mark);
    return near.length === 1 ? near[0] : locations[i];
  }

  function onBoardClick(event) {
    if (phase !== "move" || !host.takesInput()) return;
    host.personActed();
    const location = clickedLocation(event);
    const cell = location ? moverCell(location) : null;
    if (cell !== null && targets.has(cell)) {
      const before = position(), first = turnMoves(), side = state.turn;
      const moves = targets.get(cell);
      played.push(...moves.map((m) => m.action));
      prompt();
      host.changed();
      if (event.detail === 0 && phase === "confirm") turnButton.focus();
      const all = turnMoves().slice(first.length);
      showMoves(side, before, all, first, kMoveMs).then((isDone) => { if (isDone) render(); });
      return;
    }
    if (movable.has(kBar)) return;  // the checker on the bar stays selected
    if (cell !== null && cell !== selected && movable.has(cell)) select(cell);
    else clearSelection();
    render();
  }

  turnButton.addEventListener("click", onButton);

  function suspend() {
    phase = null;
    // While another game's save loads, the board and the move history are the other game's.
    if (boardEl.contains(locations[0]?.el ?? null)) render();
  }

  // --- A computer's turn ---

  // The engine's play from a position in the mover's frame: the moves and the time it took, or null when
  // something cancelled the request.
  async function askEngine(start, roll, config) {
    const startedAt = performance.now();
    const reply = await host.askForTurn(requestLine("", start, roll), config);
    if (reply === null) return null;
    const { actions, final } = parseTurn(reply);
    const moves = decodeTurn(actions, roll, start);
    if ((moves.at(-1)?.after ?? start).join() !== final.join())
      throw new Error("the engine's moves don't lead to its final position");
    return { moves, thinkMs: performance.now() - startedAt };
  }

  return {
    // A new game: build the board and set up the checkers.
    reset() {
      rolls = [];
      played = [];
      phase = null;
      clearSelection();
      state.board = startCells();
      build();
      render();
    },

    // Go on with the game at the side to move. Returns true when it waits for a person, and false when a
    // computer moves next.
    resume() {
      if (sideAtBottom() !== bottomSide) build();
      if (!rolls.length) {
        if (hasPerson()) {
          phase = "start";
          host.setStatus("Roll the dice to see who starts");
          render();
          return true;
        }
        rollForStart();
      }
      if (host.isHuman(state.turn)) {
        prompt();
        return true;
      }
      // A person may have left a turn unfinished before the computer took this side over.
      const isUnfinished = played.length > 0;
      played = [];
      phase = null;
      clearSelection();
      render();
      if (isUnfinished) host.changed();
      return false;
    },

    // Stop waiting for a person, for example when the engine has lost its save.
    suspend,

    // Take back the moves of an unfinished turn and stop waiting for the person, who concedes. The roll stays.
    dropTurn() {
      played = [];
      clearSelection();
      suspend();
    },

    click: onBoardClick,

    // Roll for the computer, ask the engine for its play and show it. `isStale()` turns true when the game moved
    // on without this turn.
    async playTurn(config, isStale) {
      roll();
      render();
      const side = state.turn, start = turnStart();
      const shownAt = performance.now();
      const play = await askEngine(start, dice(), config);
      if (!play || isStale()) return;
      const isPass = play.moves.length === 0;
      if (isPass) host.setStatus(`${host.sideName(side)} has no move with ${dice().join("-")}, so the turn passes`);
      if (hasPerson()) {
        const left = shownAt + (isPass ? kPassShownMs : kDiceShownMs) - performance.now();
        if (left > 0) await wait(left);
      }
      const moveMs = await host.holdMove(kMoveMs, isPass ? shownAt : undefined);
      if (isStale()) return;
      await showMoves(side, start, play.moves, [], moveMs);
      if (isStale()) return;
      endTurn(play.moves, play.thinkMs);
    },

    // Play a game without showing it. `configOf(side)` gives the settings of each side. Resolves to the winner,
    // the turns and the final position, or null when something cancelled it.
    async playHidden(configOf) {
      const opening = rollOpening(randomDie);
      let { dice: rolled, side } = opening;
      let cells = startCells();
      for (const moves = []; ; side = otherSide(side)) {
        const start = frameOf(side, cells);
        const play = await askEngine(start, rolled, configOf(side));
        if (!play) return null;
        const after = play.moves.at(-1)?.after ?? start;
        moves.push({ piece: side, pass: play.moves.length === 0, text: turnText(rolled, play.moves), thinkMs: play.thinkMs });
        cells = frameOf(side, after);
        if (pointsWon(after)) return { winner: side, moves, finalBoard: cells };
        rolled = [randomDie(), randomDie()];
      }
    },

    // Undo takes back one checker move of an unfinished turn. Otherwise it goes back to the start of the
    // person's last turn that had a move, or of the last turn in a game without a person. Every turn keeps its
    // roll, so undo never gives new dice.
    canUndo: () => played.length > 0 || turnToUndo() >= 0,
    undo() {
      boardEl.dataset.moveMs = String(kMoveMs);
      if (played.length) { played.pop(); return; }
      const i = turnToUndo();
      if (i < 0) return;
      const { piece, before } = state.history[i];
      state.history.length = i;
      state.board = before;
      state.turn = piece;
    },
  };

  function turnToUndo() {
    return state.history.findLastIndex((t) => !t.pass && (!hasPerson() || host.isHuman(t.piece)));
  }
}
