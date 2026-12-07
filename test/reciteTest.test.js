// The live word-by-word test's reducer (realtime/reciteTest.js). The frontend folds
// the same operations with an identical copy; these are the cases both must agree on.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { foldRecite, reciteMarks } = require('../src/realtime/reciteTest');

const passage = { surah: 67, ayahFrom: 1, surahTo: 67, ayahTo: 5 };
const run = (...ops) => ops.reduce(foldRecite, null);
const start = { op: 'start', id: 't1', passage, at: 1 };

describe('the live recitation test', () => {
  it('starts, marks, and reads the last mark of each word', () => {
    const s = run(
      start,
      { op: 'mark', id: 't1', k: '67:1/2', type: 'wrong' },
      { op: 'mark', id: 't1', k: '67:1/3', type: 'stuck' },
      { op: 'mark', id: 't1', k: '67:1/2', type: 'harakah' },
    );
    assert.equal(s.phase, 'marking');
    assert.deepEqual([...reciteMarks(s).marks], [['67:1/2', 'harakah'], ['67:1/3', 'stuck']]);
  });

  it('clears a word, and undoes exactly the last tap', () => {
    const s = run(
      start,
      { op: 'mark', id: 't1', k: '67:1/2', type: 'wrong' },
      { op: 'mark', id: 't1', k: '67:1/2', type: null },
      { op: 'mark', id: 't1', k: '67:2/1', type: 'skipped' },
      { op: 'undo', id: 't1' },
    );
    assert.equal(reciteMarks(s).marks.size, 0);
  });

  it('keeps one "stopped here" word', () => {
    const s = run(
      start,
      { op: 'mark', id: 't1', k: '67:2/1', type: 'stop' },
      { op: 'mark', id: 't1', k: '67:3/4', type: 'stop' },
    );
    const { marks, stop } = reciteMarks(s);
    assert.equal(stop, '67:3/4');
    assert.deepEqual([...marks], [['67:3/4', 'stop']]);
  });

  it('ignores operations for another test, and bad ones', () => {
    const s = run(
      start,
      { op: 'mark', id: 'old', k: '67:1/1', type: 'wrong' },
      { op: 'mark', id: 't1', k: 'not a key', type: 'wrong' },
      { op: 'mark', id: 't1', k: '67:1/1', type: 'shouted' },
    );
    assert.equal(s.log.length, 0);
    assert.equal(run({ op: 'start', id: 't2', passage: { surah: 'x' } }), null);
  });

  it('goes to grading and back, and ends', () => {
    let s = run(start, { op: 'finish', id: 't1' });
    assert.equal(s.phase, 'grading');
    s = foldRecite(s, { op: 'resume', id: 't1' });
    assert.equal(s.phase, 'marking');
    assert.equal(foldRecite(s, { op: 'end', id: 't1' }), null);
  });
});
