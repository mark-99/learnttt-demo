// Runs CNN model moves for the single-thread engine off the page's main thread, so a long search (a
// 13x13 Gomoku move at 3,200 sims takes about half a minute on one thread) doesn't freeze the page.
// The worker hosts its own copy of the single-thread engine (learnttt.js) and loads its own copy of
// the page's CNN save. The page (web/app.js requestWorkerModelMove) posts the save once per worker,
// tagged with the page's save generation, and every search names the generation it expects.
//
// Messages are handled one at a time in arrival order, so a search posted after a load runs on that
// save.
//
// Request:  { type: "load", gen, save: Blob }  (no reply; a failure is reported by the next search)
//           { type: "backgammon", id, gen, line, sims }
//           (one request line of games/backgammon/backgammon_serve.h, answered with a search)
//           { type: "search", id, gen, board: Int32Array, turn, sims, fpu, openingShare }
//           (fpu is the first-play urgency, null for the historical rule q = 0, and openingShare is the
//           opening visit share, null for none)
// Response: { id, line } to a backgammon request, { id, move, fpu } to a search (fpu = the value applied, -1
//           when clear), or { id, error }
"use strict";

importScripts("learnttt.js", "worker-common.js");

const kTag = "model";
const getModule = createEngineLoader(kTag);
const copyBoard = createBoardBuffer(kTag);
let loadedGen = -1;
let loadError = "";
let queue = Promise.resolve();

function lastError(M) {
  try { return M.ccall("wasm_get_last_error", "string", [], []); } catch (e) { return ""; }
}

async function load(req) {
  loadedGen = -1;
  loadError = "";
  try {
    const M = await getModule();
    const bytes = new Uint8Array(await req.save.arrayBuffer());
    const ptr = mallocOrThrow(M, bytes.length, kTag);
    let res;
    try {
      M.HEAPU8.set(bytes, ptr);
      res = M._wasm_load_save(ptr, bytes.length);
    } finally {
      M._free(ptr);
    }
    if (res !== 0) throw new Error(lastError(M) || `wasm_load_save returned ${res}`);
    if (M._wasm_is_cnn() !== 1) throw new Error("the save is not a CNN save");
    loadedGen = req.gen;
  } catch (err) {
    loadError = String(err?.message ?? err);
  }
}

// Run `job(module, req)` on the save the request names, and post what it returns with the request's id.
async function answer(req, job) {
  try {
    if (req.gen !== loadedGen)
      throw new Error(loadError ? `save not loaded: ${loadError}` : `save generation ${req.gen} not loaded`);
    self.postMessage({ id: req.id, ...job(await getModule(), req) });
  } catch (err) {
    self.postMessage({ id: req.id, error: String(err?.message ?? err) });
  }
}

const jobs = {
  search(M, req) {
    M._wasm_set_fpu_reduction(req.fpu ?? -1);
    M._wasm_set_opening_visit_share?.(req.openingShare ?? -1);
    return { move: M._wasm_select_move(copyBoard(M, req.board), req.turn, req.sims), fpu: M._wasm_get_fpu_reduction() };
  },
  backgammon(M, req) {
    return { line: M.ccall("wasm_backgammon_request", "string", ["string", "number", "number"], [req.line, req.sims, 0]) };
  },
};

self.onmessage = (e) => {
  const req = e.data;
  queue = queue.then(() => (req.type === "load" ? load(req) : answer(req, jobs[req.type])));
};
