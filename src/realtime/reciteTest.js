// The word-by-word recitation test a tutor runs in a live session: its state,
// and the one reducer every operation goes through.
//
// The room keeps the test (roomManager) so a student who joins, or comes back,
// lands on the marks already made; the client folds the very same operations
// (frontend src/features/live/reciteTest.js — keep the two identical), which is
// what makes a replay land on exactly what the tutor is looking at. The same
// contract as foldInk for the board and the highlights.
//
// State: null, or
//   { id, passage: { surah, ayahFrom, surahTo, ayahTo }, label, at, phase: 'marking'|'grading',
//     log: [[key, type|null], …] }
// label is how the passage reads to the student ("Al-Mulk 1–10").
// key is "verseKey/position"; type is a mistake type, 'stop' ("stopped here"), or
// null (cleared). The marks are the log read through, last word wins — a log rather
// than a map so that undo is exact.
//
// Ops: { op:'start', id, passage, label, at } · { op:'mark', id, k, type } · { op:'undo', id }
//      · { op:'finish', id } · { op:'resume', id } · { op:'end', id }

const MAX_LOG = 1000;
const TYPES = new Set(['wrong', 'skipped', 'stuck', 'harakah', 'makhraj', 'stop', null]);
const KEY = /^\d{1,3}:\d{1,3}\/\d{1,3}$/;

function foldRecite(state, op) {
  if (!op || typeof op.op !== 'string') return state;
  if (op.op === 'start') {
    const p = op.passage;
    if (!op.id || !p || ![p.surah, p.ayahFrom, p.surahTo, p.ayahTo].every(Number.isInteger)) return state;
    const label = typeof op.label === 'string' ? op.label.slice(0, 80) : '';
    return { id: String(op.id), passage: p, label, at: op.at || null, phase: 'marking', log: [] };
  }
  // Everything else is about the test that is running, and only that one.
  if (!state || op.id !== state.id) return state;
  if (op.op === 'mark') {
    if (!KEY.test(op.k || '') || !TYPES.has(op.type ?? null)) return state;
    const log = state.log.concat([[op.k, op.type ?? null]]);
    return { ...state, log: log.length > MAX_LOG ? log.slice(log.length - MAX_LOG) : log };
  }
  if (op.op === 'undo') return { ...state, log: state.log.slice(0, -1) };
  if (op.op === 'finish') return { ...state, phase: 'grading' };
  if (op.op === 'resume') return { ...state, phase: 'marking' };
  if (op.op === 'end') return null;
  return state;
}

/** The marks now: Map(key → type), and the "stopped here" word (one at most). */
function reciteMarks(state) {
  const marks = new Map();
  let stop = null;
  for (const [k, type] of state?.log || []) {
    if (type === 'stop') {
      if (stop && stop !== k) marks.delete(stop);
      stop = k;
      marks.set(k, 'stop');
    } else if (type === null) {
      marks.delete(k);
      if (stop === k) stop = null;
    } else {
      if (stop === k) stop = null;
      marks.set(k, type);
    }
  }
  return { marks, stop };
}

module.exports = { foldRecite, reciteMarks };
