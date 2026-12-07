// node --test   (no test runner dependency: node:test + assert)
//
// Ported from UnityHifzTracker's tests/unit/recitation.test.ts. A made-up Arabic passage set
// in the Uthmani style (full marks, wasla, tatweel and dagger alif), and the same words as a
// recogniser spells them. Tests never carry Qurʾānic text.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  readRecitation,
  readTajweed,
  similarity,
  skeleton,
  sounds,
  STUCK_MS,
  wordFault,
} = require('../src/rules/recitation');

const STYLED = [
  ['1:1', 'ذَهَبَ ٱلطَّالِبُ إِلَى ٱلْمَدْرَسَةِ'],
  ['1:2', 'وَقَرَأَ ٱلْكِتَـٰبَ مَعَ ٱلْمُعَلِّمِ'],
  ['1:3', 'ثُمَّ رَجَعَ'],
  ['1:4', 'إِلَى ٱلْبَيْتِ مَسْرُورًا'],
];
const passage = STYLED.flatMap(([verseKey, text]) =>
  text.split(' ').map((w, i) => ({ verseKey, position: i + 1, text: w })),
);
const PLAIN = 'ذهب الطالب إلى المدرسة وقرأ الكتاب مع المعلم ثم رجع إلى البيت مسرورا'.split(' ');
const said = (words, gap = 400) => words.map((text, i) => ({ text, t: i * gap }));

/** vitest's toMatchObject, for the flat fields these tests check */
const matches = (actual, expected) => {
  for (const [k, v] of Object.entries(expected)) assert.deepEqual(actual[k], v, k);
};

describe('reading the words', () => {
  it('compares the Uthmani style and plain spelling by their skeleton', () => {
    assert.equal(skeleton('ٱلْكِتَـٰبَ'), skeleton('الكتاب'));
    assert.equal(skeleton('إِلَى'), skeleton('الي'));
    assert.equal(skeleton('وَقَرَأَ'), skeleton('وقرا'));
    assert.ok(similarity(skeleton('ٱلْمَدْرَسَةِ'), skeleton('المكتبة')) < 0.75);
  });
});

describe('recite and check', () => {
  it('scores a clean recitation as every word correct', () => {
    const r = readRecitation(passage, said(PLAIN));
    matches(r, { expected: 13, reached: 13, correct: 13, accuracy: 1, mistakes: [] });
  });

  it('marks a wrong word with what was heard, and a skipped word', () => {
    const words = [...PLAIN];
    words[3] = 'المكتبة'; // 1:1 word 4
    words.splice(7, 1); // 1:2 word 4 left out
    const r = readRecitation(passage, said(words));
    assert.deepEqual(r.mistakes, [
      { verseKey: '1:1', position: 4, type: 'wrong', heard: 'المكتبة' },
      { verseKey: '1:2', position: 4, type: 'skipped' },
    ]);
    matches(r, { reached: 13, correct: 11 });
  });

  it('does not count a repeated phrase or a slip put right at once', () => {
    const words = [...PLAIN.slice(0, 6), 'وقرأ', 'الكتاب', ...PLAIN.slice(6)];
    words.splice(2, 0, 'السوق'); // a slip, then the right word
    const r = readRecitation(passage, said(words));
    assert.deepEqual(r.mistakes, []);
    matches(r, { correct: 13, selfCorrections: 1 });
  });

  it('ignores the taʿawwudh before the passage, and the formulas the caller names', () => {
    const words = ['أعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم', 'هذه', 'الكلمة', ...PLAIN];
    const r = readRecitation(passage, said(words), [], ['هَـٰذِهِ', 'ٱلْكَلِمَةُ']);
    matches(r, { correct: 13, extra: 0, selfCorrections: 0, mistakes: [] });
  });

  it('stopping early is not skipping: accuracy is over the words reached', () => {
    const r = readRecitation(passage, said(PLAIN.slice(0, 8)));
    matches(r, { expected: 13, reached: 8, correct: 8, accuracy: 1, mistakes: [] });
  });

  it('marks a long pause as stuck, and a peeked word as not recited unaided', () => {
    const words = said(PLAIN);
    for (const w of words.slice(5)) w.t += STUCK_MS;
    const r = readRecitation(passage, words, [{ verseKey: '1:2', position: 2 }]);
    assert.deepEqual(r.mistakes, [{ verseKey: '1:2', position: 2, type: 'stuck' }]);
    matches(r, { correct: 12, peeks: 1 });
  });

  it('marks two words said the other way round as out of order', () => {
    const words = [...PLAIN];
    [words[6], words[7]] = [words[7], words[6]];
    const r = readRecitation(passage, said(words));
    assert.ok(r.mistakes.some((m) => m.type === 'order'));
    assert.equal(r.mistakes.some((m) => m.type === 'skipped'), false);
  });

  it('reads nothing heard as nothing reached', () => {
    matches(readRecitation(passage, []), { reached: 0, correct: 0, accuracy: 0 });
  });
});

// The passage as the recogniser writes it: plain spelling, full marks.
const MARKED =
  'ذَهَبَ الطَّالِبُ إِلَى الْمَدْرَسَةِ وَقَرَأَ الْكِتَابَ مَعَ الْمُعَلِّمِ ثُمَّ رَجَعَ إِلَى الْبَيْتِ مَسْرُورًا'.split(' ');

describe('the letters and ḥarakāt of each word', () => {
  it('reads both spellings of a word as said alike', () => {
    assert.deepEqual(
      sounds('ٱلْكِتَـٰبَ').map((s) => s.c + s.v),
      sounds('الْكِتَابَ', 'plain').map((s) => s.c + s.v),
    );
    assert.equal(wordFault('ٱلطَّالِبُ', 'الطَّالِبُ'), null);
    assert.equal(wordFault('مَسْرُورًا', 'مَسْرُورًا'), null);
    // Hamzat al-waṣl after wa, and the madd sign against the plain آ.
    assert.equal(wordFault('وَٱلطَّالِبُ', 'وَالطَّالِبُ'), null);
    assert.equal(wordFault('ءَامَنَ', 'آمَنَ'), null);
    assert.equal(wordFault('جَآءَ', 'جَاءَ'), null);
  });

  it('finds a wrong ḥarakah, sukūn, shaddah or tanwīn', () => {
    assert.equal(wordFault('ذَهَبَ', 'ذَهِبَ'), 'harakah'); // fatḥah said as kasrah
    assert.equal(wordFault('مَعَ', 'مُعَ'), 'harakah');
    assert.equal(wordFault('ٱلْمَدْرَسَةِ', 'الْمَدَرَسَةِ'), 'harakah'); // sukūn said as fatḥah
    assert.equal(wordFault('ٱلْمُعَلِّمِ', 'الْمُعَلِمِ'), 'harakah'); // shaddah dropped
    assert.equal(wordFault('رَجَعَ', 'رَجَّعَ'), 'harakah'); // shaddah added
    assert.equal(wordFault('ٱلطَّالِبُ', 'الطَّالِبَ'), 'harakah'); // the ending changed
  });

  it('lets a stop end a word on sukūn, or tanwīn al-fatḥ on a fatḥah', () => {
    assert.equal(wordFault('ٱلطَّالِبُ', 'الطَّالِبْ'), null);
    assert.equal(wordFault('مَسْرُورًا', 'مَسْرُورَا'), null);
  });

  it('finds a wrong letter and a madd left out', () => {
    assert.equal(wordFault('ٱلطَّالِبُ', 'التَّالِبُ'), 'makhraj');
    assert.equal(wordFault('ذَهَبَ', 'زَهَبَ'), 'makhraj');
    assert.equal(wordFault('ٱلطَّالِبُ', 'الطَّلِبُ'), 'madd');
    assert.equal(wordFault('ٱلْكِتَـٰبَ', 'الْكِتَبَ'), 'madd'); // a dagger alif's madd said short
  });

  it('knows the words whose plain spelling leaves out the dagger alif', () => {
    assert.equal(wordFault('هَـٰذَا', 'هَذَا'), null);
    assert.equal(wordFault('ذَٰلِكَ', 'ذَلِكَ'), null);
    assert.equal(wordFault('لَـٰكِنْ', 'لَكِنْ'), null);
  });

  it('reads a word heard without marks for its letters only', () => {
    assert.equal(wordFault('ذَهَبَ', 'ذهب'), null);
    assert.equal(wordFault('ذَهَبَ', 'زهب'), 'makhraj');
  });
});

describe('recite and check, word by word', () => {
  it('scores a clean recitation with full marks as every word correct', () => {
    matches(readRecitation(passage, said(MARKED)), { correct: 13, mistakes: [] });
  });

  it('marks a word said with a wrong ḥarakah or letter, and what was heard', () => {
    const words = [...MARKED];
    words[0] = 'ذَهِبَ';
    words[6] = 'مُعَ';
    words[1] = 'التَّالِبُ';
    const r = readRecitation(passage, said(words));
    assert.deepEqual(r.mistakes, [
      { verseKey: '1:1', position: 1, type: 'harakah', heard: 'ذَهِبَ' },
      { verseKey: '1:1', position: 2, type: 'makhraj', heard: 'التَّالِبُ' },
      { verseKey: '1:2', position: 3, type: 'harakah', heard: 'مُعَ' },
    ]);
    matches(r, { reached: 13, correct: 10 });
  });

  it('keeps the last saying of a word said twice', () => {
    const fixed = ['ذَهِبَ', ...MARKED]; // wrong, then put right
    matches(readRecitation(passage, said(fixed)), { mistakes: [], selfCorrections: 1 });
    const twice = ['ذَهِبَ', 'ذُهِبَ', ...MARKED.slice(1)]; // wrong, then wrong again
    matches(readRecitation(passage, said(twice)), {
      mistakes: [{ verseKey: '1:1', position: 1, type: 'harakah', heard: 'ذُهِبَ' }],
      selfCorrections: 0,
    });
    const spoilt = [MARKED[0], 'ذَهِبَ', ...MARKED.slice(1)]; // right, then wrong
    assert.deepEqual(readRecitation(passage, said(spoilt)).mistakes, [
      { verseKey: '1:1', position: 1, type: 'harakah', heard: 'ذَهِبَ' },
    ]);
  });
});

describe('at the edges of a spoken piece', () => {
  it('lets the last letter be cut off, or heard otherwise, at the end of a piece', () => {
    assert.equal(wordFault('ٱلْمَدْرَسَةِ', 'الْمَدْرَسَ', 'end'), null);
    assert.equal(wordFault('ٱلْمَدْرَسَةِ', 'الْمَدْرَسَ'), 'makhraj');
    assert.equal(wordFault('رَجَعَ', 'رَجَأَ', 'end'), null);
    assert.equal(wordFault('رَجَعَ', 'رَجَأَ', 'start'), 'makhraj');
  });

  it('lets a word at the start carry a prefix over, or begin with a letter heard otherwise', () => {
    assert.equal(wordFault('ٱلْكِتَـٰبَ', 'وَالْكِتَابَ', 'start'), null);
    assert.equal(wordFault('ٱلْكِتَـٰبَ', 'وَالْكِتَابَ', 'end'), 'makhraj');
    assert.equal(wordFault('ذَهَبَ', 'زَهَبَ', 'start'), null);
    assert.equal(wordFault('ذَهَبَ', 'زَهَبَ'), 'makhraj');
  });

  it('still judges the letters heard as written, and a wrong letter inside the word', () => {
    assert.equal(wordFault('رَجَعَ', 'رِجَأَ', 'end'), 'harakah');
    assert.equal(wordFault('ذَهَبَ', 'زَهِبَ', 'start'), 'harakah');
    assert.equal(wordFault('ٱلطَّالِبُ', 'التَّالِبُ', 'both'), 'makhraj');
  });

  it('knows the edges from the piece each word came in', () => {
    const words = [...MARKED];
    words[3] = 'الْمَدْرَسَ'; // the last word of the first piece, its last letter cut off
    const inPieces = words.map((text, i) => ({ text, t: i * 400, p: i < 4 ? 1 : 2 }));
    assert.deepEqual(readRecitation(passage, inPieces).mistakes, []);
    // Without pieces, or inside one, the same word is a wrong letter.
    const mistake = [{ verseKey: '1:1', position: 4, type: 'makhraj', heard: 'الْمَدْرَسَ' }];
    assert.deepEqual(readRecitation(passage, said(words)).mistakes, mistake);
    const inside = words.map((text, i) => ({ text, t: i * 400, p: i < 6 ? 1 : 2 }));
    assert.deepEqual(readRecitation(passage, inside).mistakes, mistake);
  });
});

describe('one result from both models', () => {
  const read = (words) => readRecitation(passage, said(words));

  it('keeps the three tip rules on words said, one per rule, in reading order', () => {
    const notes = readTajweed(passage, read(MARKED), [
      { verseKey: '1:2', position: 1, rule: 'ghunnah' },
      { verseKey: '1:1', position: 2, rule: 'madd-natural', heard: 0, want: 2 },
      { verseKey: '1:1', position: 2, rule: 'madd-natural', heard: 1, want: 2 },
      { verseKey: '1:3', position: 2, rule: 'qalqalah' },
    ]);
    assert.deepEqual(notes, [
      { verseKey: '1:1', position: 2, rule: 'madd-natural', heard: 0, want: 2, level: 'tip' },
      { verseKey: '1:2', position: 1, rule: 'ghunnah', level: 'tip' },
      { verseKey: '1:3', position: 2, rule: 'qalqalah', level: 'tip' },
    ]);
  });

  it('drops every rule that is not one of the three (Unity kept them as shadow)', () => {
    const notes = readTajweed(passage, read(MARKED), [
      { verseKey: '1:1', position: 3, rule: 'vowel' },
      { verseKey: '1:3', position: 1, rule: 'iqlab' },
      { verseKey: '1:2', position: 2, rule: 'madd-munfasil', heard: 2, want: 4 },
      { verseKey: '1:2', position: 3, rule: 'ikhfa' },
      { verseKey: '1:2', position: 4, rule: 'not-a-rule' },
    ]);
    assert.deepEqual(notes, []);
  });

  it('lets the word reading decide which words were said, and our red stand alone', () => {
    const words = [...MARKED];
    words[0] = 'ذَهِبَ'; // 1:1 word 1 red: a wrong ḥarakah
    words[3] = 'المكتبة'; // 1:1 word 4 a wrong word
    const result = readRecitation(passage, said(words.slice(0, 8))); // stopped after 1:2 word 4
    const notes = readTajweed(passage, result, [
      { verseKey: '1:1', position: 1, rule: 'ghunnah' }, // a tip is still worth saying
      { verseKey: '1:1', position: 4, rule: 'qalqalah' }, // the word was not said
      { verseKey: '1:4', position: 1, rule: 'qalqalah' }, // not reached
    ]);
    assert.deepEqual(notes, [{ verseKey: '1:1', position: 1, rule: 'ghunnah', level: 'tip' }]);
  });

  it('drops a madd tip on a word whose madd our reading already found short', () => {
    const words = [...MARKED];
    words[1] = 'الطَّلِبُ'; // 1:1 word 2: madd said short
    const notes = readTajweed(passage, read(words), [
      { verseKey: '1:1', position: 2, rule: 'madd-natural', heard: 0, want: 2 },
      { verseKey: '1:1', position: 2, rule: 'ghunnah' },
    ]);
    assert.deepEqual(notes, [{ verseKey: '1:1', position: 2, rule: 'ghunnah', level: 'tip' }]);
  });
});

// Found by reading every āyah as stored against its imlāʾī spelling (npm run check:recitation):
// places where the Uthmani text and the plain spelling write the same sounds differently.
describe('the spellings the two texts disagree on', () => {
  const one = (text) => [{ verseKey: '1:1', position: 1, text }];
  const right = (expected, heard) => readRecitation(one(expected), said(heard)).mistakes;

  it('takes a bare alif after a one-letter prefix for a madd unless the text has a waṣl there', () => {
    assert.equal(wordFault('بَابٌ', 'بَابٌ'), null);
    assert.equal(wordFault('كَافَّةً', 'كَافَّةً'), null);
    assert.equal(wordFault('وَاقٍ', 'وَاقٍ'), null);
    assert.equal(wordFault('وَٱلْبَابُ', 'وَالْبَابُ'), null); // a real waṣl still drops out
  });

  it('seats a hamza either way', () => {
    assert.equal(skeleton('شَيْـًٔا'), skeleton('شَيْئًا'));
    assert.deepEqual(right('شَيْـًٔا', ['شَيْئًا']), []);
  });

  it('reads a dagger alif with no fatḥah, and a sukūn on a madd letter, the sub-continent way', () => {
    assert.equal(wordFault('عَلٰى', 'عَلَى'), null);
    assert.equal(wordFault('حُدُوْدَ', 'حُدُودَ'), null);
    assert.equal(wordFault('فِيْمَا', 'فِيمَا'), null);
    assert.equal(wordFault('شَىْءٍ', 'شَيْءٍ'), null); // after a fatḥah it is still a līn
  });

  it('reads the small letters the mushaf writes for a sounded one', () => {
    assert.equal(wordFault('يُحْـِۧىَ', 'يُحْيِيَ'), null); // a small yāʾ with its own kasrah
    assert.equal(wordFault('نُـۨجِى', 'نُنجِي'), null); // a small nūn
    assert.equal(wordFault('بَصْۜطٌ', 'بَسْطٌ'), null); // ṣād under a small sīn is read sīn
    assert.equal(wordFault('بَصْطٌ', 'بَسْطٌ'), 'makhraj'); // without it, not
  });

  it('lines up a final ā written ى against ا, but keeps لَا and لِي apart', () => {
    assert.deepEqual(right('رَءَا', ['رَأَى']), []);
    assert.deepEqual(right('لَدَا', ['لَدَى']), []);
    assert.deepEqual(right('عَلٰى', ['عَلَىٰ']), []);
    const two = [
      { verseKey: '1:1', position: 1, text: 'لَا' },
      { verseKey: '1:1', position: 2, text: 'بَأْسَ' },
    ];
    assert.deepEqual(readRecitation(two, said(['لِي', 'بَأْسَ'])).mistakes, [
      { verseKey: '1:1', position: 1, type: 'wrong', heard: 'لِي' },
    ]);
  });

  it('hears two words as the one word the mushaf joins', () => {
    assert.deepEqual(right('بَعْدَ مَا', ['بَعْدَ', 'مَا']), []);
    assert.deepEqual(right('يَـٰٓأَخِى', ['يَا', 'أَخِي']), []);
    // ...but a word does not swallow the next one's vocative
    const two = [
      { verseKey: '1:1', position: 1, text: 'أَلْقِهَا' },
      { verseKey: '1:2', position: 1, text: 'يَـٰزَيْدُ' },
    ];
    const r = readRecitation(two, said(['أَلْقِهَا', 'يَا', 'زَيْدُ']));
    matches(r, { correct: 2, mistakes: [] });
  });
});

describe('an alif with its own vowel', () => {
  it('is a hamza written without its sign, but a tanwīn on an alif is not', () => {
    assert.equal(wordFault('اَنَّا', 'أَنَّا'), null);
    assert.equal(wordFault('فَاِخْوَانُكُمْ', 'فَإِخْوَانُكُمْ'), null);
    assert.equal(wordFault('كِتَابًا', 'كِتَاباً'), null);
  });
});
