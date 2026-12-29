// Pure, DOM-free helpers for the web-play demo controller (docs/PLAN-webui-demo-fbf243.md §5/§6.1).
//
// Everything here is side-effect-free and independent of `window`/`document`, so it is unit-testable in
// bare Node (web/demo-core.test.mjs) — mirroring the engine-select.js / engine-select.test.mjs split.
// The DOM/browser controller lives in web/demo.js and imports these.

// §6.1 — the ONE forward-compat seam this plan owns. `multiCore` is passed in (the demo derives it from
// the companion speedup plan's cross-origin-isolation signal, web/demo.js `deriveMultiCore`), so this
// helper stays pure and testable with multiCore true/false. A game opts into the threaded sim budget
// PURELY by the manifest declaring a numeric `simsThreaded`; the manifest omits it for models that gain
// nothing from more sims (TTT), which then use `sims` everywhere.
export function simCount(game, multiCore) {
  if (game && multiCore === true && Number.isFinite(game.simsThreaded)) return game.simsThreaded;
  return game ? game.sims : undefined;
}

// The strength levels the visitor picks from, by player type (docs/web-demo.md "Levels"). At Strong a model
// searches with the game's full budget (`budget`, from simCount) and the heuristic looks `heuristicPly`
// ahead. The levels below it come from the manifest, where a model runs a short search or plays from its
// policy head at a temperature, and the heuristic looks less far ahead or plays a share of random moves.
// `heuristic` is null for a game without one.
export function levelSettings(game, budget) {
  const model = (level) => ({ policyTemperature: level?.policyTemperature ?? null, sims: level?.sims ?? budget });
  const heuristic = (level) => ({ ply: level.ply, randomShare: level.randomShare ?? 0 });
  const { easy, medium } = game.modelLevels, h = game.heuristicLevels;
  return {
    model: { easy: model(easy), medium: model(medium), strong: model(null) },
    heuristic: h ? { easy: heuristic(h.easy), medium: heuristic(h.medium), strong: heuristic({ ply: game.heuristicPly }) } : null,
  };
}

// The warning for a page that searches less than the game's full budget because its engine runs on one
// core, or "" when the page plays at full strength. `simCount` picks the budgets it compares.
export function reducedStrengthText(game, multiCore) {
  const sims = simCount(game, multiCore), full = simCount(game, true);
  if (!(sims < full)) return "";
  const count = (n) => n.toLocaleString("en-GB");
  return `Reduced strength: this page is running on one processor core, so the net searches ${count(sims)} positions a move`
       + ` instead of ${count(full)}. It plays below its best and its moves take longer.`
       + " If this is a private window, a normal one may run the full search.";
}

// Last path segment of a manifest `model` path ("models/ttt.sav.zst" -> "ttt.sav.zst"). Used as the
// File name handed to loadSaveFile() (its zstd magic-byte path keys off the bytes, not the name, but a
// real basename keeps the game-info "saved from" line and any error message legible).
export function modelBasename(modelPath) {
  const parts = String(modelPath == null ? "" : modelPath).split("/");
  return parts[parts.length - 1] || "";
}

const kMatchupTypes = new Set(["human", "model", "heuristic"]);
const kManifestLevels = ["easy", "medium"]; // Strong is the game's own `sims`/`simsThreaded`/`heuristicPly`

// Validate the demo manifest (§5) and return its games sorted by `order`. Throws an Error naming EVERY
// problem (not just the first) so a malformed/short manifest surfaces a clear message instead of the
// controller silently rendering an empty tab strip. Only the fields the controller actually consumes
// are required; `source` (the audit trail) is not read by the UI, so it is not validated here.
export function validateManifest(manifest) {
  const errs = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("manifest is not a JSON object");
  }
  if (manifest.schemaVersion !== 1) {
    errs.push(`unsupported schemaVersion ${JSON.stringify(manifest.schemaVersion)} (expected 1)`);
  }
  const games = manifest.games;
  if (!Array.isArray(games) || games.length === 0) {
    // Nothing further to validate without a games array.
    errs.push("`games` must be a non-empty array");
    throw new Error("invalid demo manifest: " + errs.join("; "));
  }

  const seenIds = new Set();
  const seenOrders = new Set();
  const isPosInt = (v) => Number.isInteger(v) && v > 0;
  const isPositive = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  const winLengthGames = new Set(["ttt", "connect4", "gomoku"]); // games that USE win-length (§5)

  games.forEach((g, i) => {
    const where = `game[${i}]${g && typeof g.id === "string" ? ` (id=${g.id})` : ""}`;
    if (!g || typeof g !== "object") { errs.push(`${where}: not an object`); return; }
    if (typeof g.id !== "string" || g.id === "") errs.push(`${where}: missing string \`id\``);
    else if (seenIds.has(g.id)) errs.push(`${where}: duplicate \`id\` ${JSON.stringify(g.id)}`);
    else seenIds.add(g.id);
    if (typeof g.label !== "string" || g.label === "") errs.push(`${where}: missing string \`label\``);
    // `order` must be a positive integer with no duplicates — matches build-demo-bundle.sh --check
    // (is_int(order) && order>=1 + duplicate-order rejection), so a hand-edited manifest that skipped
    // --check can't get a fractional/duplicate order (ambiguous tab ordering) past this runtime gate.
    if (!(Number.isInteger(g.order) && g.order >= 1)) errs.push(`${where}: \`order\` must be a positive integer`);
    else if (seenOrders.has(g.order)) errs.push(`${where}: duplicate \`order\` ${g.order}`);
    else seenOrders.add(g.order);
    if (!Number.isInteger(g.gameType)) errs.push(`${where}: missing integer \`gameType\``);
    if (!isPosInt(g.boardWidth)) errs.push(`${where}: \`boardWidth\` must be a positive integer`);
    if (!isPosInt(g.boardHeight)) errs.push(`${where}: \`boardHeight\` must be a positive integer`);
    // winLength: required (present as a number) for the games that use it; 0/absent is fine otherwise.
    if (typeof g.id === "string" && winLengthGames.has(g.id)) {
      if (!isPosInt(g.winLength)) errs.push(`${where}: \`winLength\` must be a positive integer for ${g.id}`);
    } else if (g.winLength != null && !(Number.isInteger(g.winLength) && g.winLength >= 0)) {
      errs.push(`${where}: \`winLength\`, when present, must be a non-negative integer`);
    }
    if (typeof g.model !== "string" || g.model === "") errs.push(`${where}: missing string \`model\``);
    if (!(Number.isFinite(g.sims) && g.sims >= 0)) errs.push(`${where}: \`sims\` must be a non-negative number`);
    if (g.simsThreaded != null && !(Number.isFinite(g.simsThreaded) && g.simsThreaded >= 0)) {
      errs.push(`${where}: \`simsThreaded\`, when present, must be a non-negative number`);
    }
    if (g.heuristicPly != null && !isPosInt(g.heuristicPly)) {
      errs.push(`${where}: \`heuristicPly\`, when present, must be a positive integer`);
    }
    // fpuReduction: optional first-play urgency for the tab's net search (app.js setSearchOptions).
    if (g.fpuReduction != null && !(typeof g.fpuReduction === "number" && Number.isFinite(g.fpuReduction) && g.fpuReduction >= 0)) {
      errs.push(`${where}: \`fpuReduction\`, when present, must be a number >= 0`);
    }
    // openingVisitShare: optional, makes the net's first moves differ between games (docs/web-demo.md "Levels").
    if (g.openingVisitShare != null && !(isPositive(g.openingVisitShare) && g.openingVisitShare <= 1)) {
      errs.push(`${where}: \`openingVisitShare\`, when present, must be a number > 0 and at most 1`);
    }
    // modelLevels / heuristicLevels: the settings of the levels below Strong (levelSettings). Every game has
    // the first, and exactly the games with a `heuristicPly` have the second.
    for (const name of kManifestLevels) {
      const { sims, policyTemperature: temperature } = g.modelLevels?.[name] ?? {};
      if ((sims == null) === (temperature == null)) {
        errs.push(`${where}: \`modelLevels.${name}\` must have \`sims\` or \`policyTemperature\`, and not both`);
      }
      if (sims != null && !isPosInt(sims)) errs.push(`${where}: \`modelLevels.${name}.sims\` must be a positive integer`);
      // The engine takes the temperature as a float, so it must stay finite and > 0 as one.
      if (temperature != null && !(isPositive(temperature) && isPositive(Math.fround(temperature)))) {
        errs.push(`${where}: \`modelLevels.${name}.policyTemperature\` must be a number > 0 that a float can hold`);
      }
      if (g.heuristicPly == null) continue;
      const h = g.heuristicLevels?.[name];
      if (!isPosInt(h?.ply)) errs.push(`${where}: \`heuristicLevels.${name}.ply\` must be a positive integer`);
      if (h?.randomShare != null && !(isPositive(h.randomShare) && h.randomShare < 1)) {
        errs.push(`${where}: \`heuristicLevels.${name}.randomShare\`, when present, must be a number between 0 and 1`);
      }
    }
    if (g.heuristicPly == null && g.heuristicLevels != null) {
      errs.push(`${where}: \`heuristicLevels\` needs a \`heuristicPly\``);
    }
    const m = g.defaultMatchup;
    if (!m || typeof m !== "object") errs.push(`${where}: missing \`defaultMatchup\` object`);
    else {
      if (!kMatchupTypes.has(m.p1)) errs.push(`${where}: \`defaultMatchup.p1\` must be human|model|heuristic`);
      if (!kMatchupTypes.has(m.p2)) errs.push(`${where}: \`defaultMatchup.p2\` must be human|model|heuristic`);
    }
    if (g.blurb != null && typeof g.blurb !== "string") errs.push(`${where}: \`blurb\`, when present, must be a string`);
    // notice: optional one-line copy the controller shows under the blurb for this game only (for example a
    // slow-device warning). Empty is rejected, because it would render a blank line (mirrors --check).
    if (g.notice != null && !(typeof g.notice === "string" && g.notice.trim() !== "")) {
      errs.push(`${where}: \`notice\`, when present, must be a non-empty string`);
    }
  });

  if (errs.length) throw new Error("invalid demo manifest: " + errs.join("; "));

  // Stable sort by `order` (Array.prototype.sort is stable in modern engines; tie-break by input index
  // is implicit). Return a copy so callers can't mutate the manifest's array.
  return games.slice().sort((a, b) => a.order - b.order);
}
