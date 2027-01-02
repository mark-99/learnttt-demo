// The parts of backgammon that need no page (docs/PLAN-backgammon-programme.md §4.4): the frames, the request
// and reply lines of the engine, notation, points and dice. web/backgammon.js has the board and the turn flow.
//
// A position is an array of 26 cells in the frame of one side, as the engine counts them
// (games/backgammon/backgammon_rules.h). Cells 1 to 24 are that side's points, 25 is its bar and 0 is the
// opponent's bar. Its own checkers are positive and the opponent's negative. Each side bears off past its
// point 1. The page keeps a position in the frame of side 1 and turns it round for side 2.

export const kCells = 26;
export const kBar = 25;
export const kOpponentBar = 0;
export const kHomePoints = 6;
export const kCheckersPerSide = 15;
const kDieFaces = 6;
// The points of the start position and the checkers on them, the same for each side in its own frame.
const kStart = [[24, 2], [13, 5], [8, 3], [6, 5]];

export const otherSide = (side) => 3 - side;

// The same position in the frame of the other side.
export function mirror(cells) {
  return cells.map((_, i) => 0 - cells[kCells - 1 - i]);
}

// A position in the frame of side 1, turned into the frame of `side`, and the other way round.
export const frameOf = (side, cells) => (side === 1 ? cells.slice() : mirror(cells));

export function startCells() {
  const own = new Array(kCells).fill(0);
  for (const [point, count] of kStart) own[point] = count;
  const theirs = mirror(own);
  return own.map((n, i) => n + theirs[i]);
}

// The checkers the owner of the frame has borne off.
export function borneOff(cells) {
  return kCheckersPerSide - cells.reduce((sum, n) => sum + Math.max(n, 0), 0);
}

// The distance each side still has to move its checkers, as players count it (the bar counts as 25).
export function pipCount(cells) {
  return cells.reduce((sum, n, i) => sum + Math.max(n, 0) * i, 0);
}

// The points the owner of the frame has won, or 0 while it has checkers left: 1, 2 for a gammon (the
// opponent has borne off none) and 3 for a backgammon (and has a checker on the bar or in the winner's home).
export function pointsWon(cells) {
  if (borneOff(cells) < kCheckersPerSide) return 0;
  if (borneOff(mirror(cells)) > 0) return 1;
  return cells.slice(0, kHomePoints + 1).some((n) => n < 0) ? 3 : 2;
}

// The points that the owner of the frame gives up when it concedes: a gammon while it has borne off none.
export const concessionPoints = (cells) => (borneOff(cells) > 0 ? 1 : 2);

export const winName = (points) => ["", "a single game", "a gammon", "a backgammon"][points];

// --- Board geometry ---

// The board in units of one point's width, with the origin at its top left corner. style.css draws the same
// numbers, and the 2D and the 3D board place their checkers by them.
export const kBoardWidth = 15, kBoardHeight = 12.4;
export const kSideFrame = 0.25, kEndFrame = 0.45, kBarWidth = 1.25, kTrayX = 13.5;
export const kTrayStep = 0.33;
export const kMaxStack = 5;  // the checkers that lie side by side on a point
const kCheckerStep = 0.95;

// A location is { kind, point, side }. A "point" has a `point`, as the side at the bottom counts it, and a half of
// the "bar" and a "tray" have the `side` that owns them.
export const isAtBottom = ({ kind, point, side }, bottomSide) =>
  (kind === "point" ? point <= 12 : (side === bottomSide) === (kind === "tray"));

// The left edge of a point's column.
export function columnX(point) {
  const column = point <= 12 ? 12 - point : point - 13;
  return kSideFrame + column + (column >= 6 ? kBarWidth : 0);
}

// The centre of a checker in a location, where `slot` counts from the edge of the board.
export function slotCentre(location, slot, bottomSide) {
  const { kind, point } = location;
  const x = kind === "bar" ? 6 + kSideFrame + kBarWidth / 2 : kind === "tray" ? kTrayX + kBarWidth / 2 : columnX(point) + 0.5;
  const fromEdge = kEndFrame + (slot + 0.5) * (kind === "tray" ? kTrayStep : kCheckerStep);
  return { x, y: isAtBottom(location, bottomSide) ? kBoardHeight - fromEdge : fromEdge };
}

// --- Engine lines (games/backgammon/backgammon_serve.h) ---

// `verb` is "plays" or "steps" for a list, or "" for the engine's own play of the turn. `cells` are in the
// mover's frame, and `played` are the actions of the turn so far, which only "steps" takes.
export function requestLine(verb, cells, dice, played = []) {
  return [verb, ...cells, ...dice, ...played].filter((v) => v !== "").join(" ");
}

function parsePlay(line) {
  const match = /^actions((?: \d+)*) final((?: -?\d+)+)$/.exec(line);
  const numbers = (text) => text.split(" ").filter(Boolean).map(Number);
  const play = match && { actions: numbers(match[1]), final: numbers(match[2]) };
  if (!play || play.final.length !== kCells) throw new Error(`unexpected reply from the engine: ${line}`);
  return play;
}

const firstLine = (reply) => reply.split("\n", 1)[0];

// The reply to a request without a verb: the actions of the turn and the position after it.
export function parseTurn(reply) {
  if (reply.startsWith("error")) throw new Error(`the engine refused the position: ${firstLine(reply)}`);
  return parsePlay(firstLine(reply));
}

// The reply to a "plays" or "steps" request: a list in the same form.
export function parseList(reply) {
  const [head, ...lines] = reply.split("\n");
  const match = /^(?:plays|steps) (\d+)$/.exec(head);
  if (!match || Number(match[1]) !== lines.length) throw new Error(`unexpected reply from the engine: ${head}`);
  return lines.map(parsePlay);
}

// --- Checker moves ---

// One checker move of the engine's numbering: `plane * 26 + source`, where plane 0 moves the higher die. `to`
// is 0 for a checker that is borne off. `cells` are in the mover's frame, before the move.
export function decodeAction(action, dice, cells) {
  const die = action < kCells ? Math.max(...dice) : Math.min(...dice);
  const from = action % kCells;
  const to = Math.max(from - die, 0);
  return { action, die, from, to, hit: to > 0 && cells[to] === -1 };
}

// The position after a move that decodeAction returned.
export function applyMove(cells, { from, to, hit }) {
  const after = cells.slice();
  after[from]--;
  if (hit) { after[to] = 0; after[kOpponentBar]--; }
  if (to > 0) after[to]++;
  return after;
}

// The checker moves of a turn with the position after each one: [{ ...move, after }].
export function decodeTurn(actions, dice, cells) {
  return actions.map((action) => {
    const move = decodeAction(action, dice, cells);
    cells = applyMove(cells, move);
    return { ...move, after: cells };
  });
}

// The dice of a turn, in the order they show, with whether each one has been used. Doubles give four.
export function diceState(dice, moves) {
  if (!dice) return [];
  const used = moves.map((m) => m.die);
  const faces = dice[0] === dice[1] ? [...dice, ...dice] : dice;
  return faces.map((face) => {
    const i = used.indexOf(face);
    if (i >= 0) used.splice(i, 1);
    return { face, used: i >= 0 };
  });
}

// Where the checker on `from` can go with the dice that are left: a map from the destination to the moves
// that take it there. `stepsAfter(actions)` gives the engine's next checker moves after the actions played so
// far plus `actions`. One checker may use several dice. Of several ways to the same point the map has the one
// with the fewest dice, then the one that hits fewer checkers on the way, so a click hits on a point that
// wasn't clicked only when it must (to hit there on purpose, a player clicks that point first). Then it has the
// one with the lower die, which leaves the higher one for a later checker.
export function destinations(from, dice, cells, stepsAfter) {
  const found = new Map();
  const isBetter = (a, b) => {
    const costs = (moves) => [moves.length, moves.slice(0, -1).filter((m) => m.hit).length,
                              moves.reduce((sum, m) => sum + m.die, 0)];
    const [x, y] = [costs(a), costs(b)], i = x.findIndex((cost, k) => cost !== y[k]);
    return i >= 0 && x[i] < y[i];
  };
  const walk = (point, position, path) => {
    for (const { actions: [action] } of stepsAfter(path.map((m) => m.action))) {
      const move = decodeAction(action, dice, position);
      if (move.from !== point) continue;
      const moves = [...path, move];
      const known = found.get(move.to);
      if (!known || isBetter(moves, known)) found.set(move.to, moves);
      if (move.to > 0) walk(move.to, applyMove(position, move), moves);
    }
  };
  walk(from, cells, []);
  return found;
}

// --- Notation ---

const pointName = (cell) => (cell === kBar ? "bar" : cell === 0 ? "off" : String(cell));

// A turn in standard notation, for example "31: 8/5 6/5", with `*` for a hit, `bar` and `off`. A checker that
// moves several times is written once, with a point between only where it hit. "can't move" is a turn without a
// legal play.
export function turnText(dice, moves) {
  const chains = [];
  for (const { from, to, hit } of moves) {
    const chain = chains.find((c) => c.at(-1).cell === from);
    if (chain) {
      if (!chain.at(-1).hit && chain.length > 1) chain.pop();
      chain.push({ cell: to, hit });
    } else {
      chains.push([{ cell: from, hit: false }, { cell: to, hit }]);
    }
  }
  chains.sort((a, b) => b[0].cell - a[0].cell || b.at(-1).cell - a.at(-1).cell);
  const counts = new Map();
  for (const chain of chains) {
    const text = chain.map(({ cell, hit }) => pointName(cell) + (hit ? "*" : "")).join("/");
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  const plays = [...counts].map(([text, n]) => (n > 1 ? `${text}(${n})` : text));
  const roll = [...dice].sort((a, b) => b - a).join("");
  return `${roll}: ${plays.length ? plays.join(" ") : "can't move"}`;
}

// A position in text for the transcript, in the frame of side 1. `names` are the names of sides 1 and 2.
export function positionText(cells, names) {
  return [1, 2].map((side) => {
    const own = frameOf(side, cells);
    const points = [];
    for (let i = kBar; i > 0; i--) if (own[i] > 0) points.push(`${pointName(i)}:${own[i]}`);
    if (borneOff(own) > 0) points.push(`off:${borneOff(own)}`);
    return `${names[side - 1]}, pip count ${pipCount(own)}: ${points.join(" ")}`;
  }).join("\n");
}

// --- Dice ---

// A fair die from `randomByte`, which returns 0 to 255. The bytes at the end that would favour the low faces
// are drawn again.
export function rollDie(randomByte) {
  const limit = 256 - (256 % kDieFaces);
  let byte = randomByte();
  while (byte >= limit) byte = randomByte();
  return (byte % kDieFaces) + 1;
}

// The opening roll: one die for each side, rolled again while they are equal. The higher die starts.
export function rollOpening(roll) {
  let dice;
  do { dice = [roll(), roll()]; } while (dice[0] === dice[1]);
  return { dice, side: dice[0] > dice[1] ? 1 : 2 };
}
