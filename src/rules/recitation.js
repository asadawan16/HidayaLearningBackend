/* =============================================================
   RECITE AND CHECK
   What a student recited (words recognised on their own device)
   against the passage's Word rows. Pure: no I/O, so the same
   reading holds wherever it runs. Words are compared by their
   consonant skeleton, since the Uthmani text and the recogniser's
   spelling differ in vowel marks, alifs and Qur\u02BE\u0101nic signs.

   Ported from UnityHifzTracker (Unity-Hifz-Tracker-BE/src/rules/
   recitation.ts). Two deliberate differences: a word is named by
   its `position` in the \u0101yah (the Hidaya portal's key, not Unity's
   `word`), and tajw\u012Bd remarks other than the three that held on
   children (TAJWEED_LEVEL) are dropped instead of kept as shadow.
   ============================================================= */

const RECITATION_MISTAKES = ['wrong', 'makhraj', 'harakah', 'madd', 'skipped', 'order', 'stuck'];

/**
 * Said around a recitation but not part of the passage: the taʿawwudh before it and
 * "ṣadaqa Allāhu al-ʿaẓīm" after. The caller adds the basmalah, from the Word rows.
 */
const FORMULAS = '\u0623\u0639\u0648\u0630 \u0628\u0627\u0644\u0644\u0647 \u0645\u0646 \u0627\u0644\u0634\u064A\u0637\u0627\u0646 \u0627\u0644\u0631\u062C\u064A\u0645 \u0635\u062F\u0642 \u0627\u0644\u0644\u0647 \u0627\u0644\u0639\u0638\u064A\u0645';

/** A pause this long before a word counts as being stuck on it. */
const STUCK_MS = 6000;

const MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF]/g;
const VARIANTS = {
  '\u0671': '\u0627',
  '\u0623': '\u0627',
  '\u0625': '\u0627',
  '\u0622': '\u0627',
  '\u0649': '\u064A',
  '\u06CC': '\u064A',
  // A hamza's seat is spelling, not sound, and the two spellings seat it differently:
  // the Uthmani شَيْـًٔا puts it on a tatweel where the plain شيئا writes ئ. Unity read
  // ئ as ي and ؤ as و, which made every شيئا a wrong word.
  '\u0626': '\u0621',
  '\u0624': '\u0621',
  '\u0629': '\u0647',
  '\u06A9': '\u0643',
};

/** A small yāʾ with a vowel of its own is a yāʾ the mushaf writes small (ءَاتَىٰنِۦَ = ātāniya). */
const SMALL_YA_VOWELLED = /\u06E6(?=[\u064B-\u0652])/g;

/** The consonant skeleton of a word: no vowel marks or Qurʾānic signs, one alif form, then no alifs, hamzas or tatweel. */
function skeleton(word) {
  return word
    .normalize('NFC')
    // Where the two spellings put a different letter for the same sound (checked against
    // the imlāʾī text of every āyah): an alif maqṣūrah under a dagger alif is ā, as the
    // plain spelling writes it (ءَاتَىٰهُ, آتَاهُ); a letter followed by its own small copy
    // is that letter twice (أُحْىِۦ, أُحْيِي; فَأْوُۥٓا۟, فَأْوُوا).
    .replace(/\u0649\u0670/g, '\u0627')
    .replace(SMALL_YA_VOWELLED, '\u064A')
    .replace(/[\u0649\u064A]\u0650\u06E6/g, '\u064A\u064A')
    .replace(/\u0648\u064F\u06E5/g, '\u0648\u0648')
    .replace(MARKS, '')
    .replace(/[\u0671\u0623\u0625\u0622\u0649\u06CC\u0626\u0624\u0629\u06A9]/g, (c) => VARIANTS[c] ?? c)
    .replace(/[\u0627\u0621\u0640\s]/g, '');
}

function distance(a, b) {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** 0..1, how alike two skeletons are. */
function similarity(a, b) {
  if (!a.length && !b.length) return 1;
  return 1 - distance(a, b) / Math.max(a.length, b.length);
}

/** Short words must match exactly; longer ones may differ by a letter or so. */
const same = (a, b) => (Math.min(a.length, b.length) <= 2 ? a === b : similarity(a, b) >= 0.75);

/** A letter written but not said, with its marks (أَفَإِي۟ن, نَبَإِى۟): only some spellings write it. */
const SILENT_LETTER = /[\u0621-\u064A\u0671][\u064B-\u065F\u0670]*[\u06DF\u06E0]/g;
/** The word ends in fatḥah + alif (pause signs and the madd sign aside), and whether a hamza carries the fatḥah. */
const FINAL_A = /([\u0621-\u064A\u0640])[\u0651\u0654]*\u064E[\u0651\u0654]*\u0627[\u0653\u06D6-\u06ED\s]*$/;

/** A word-final bare alif maqṣūrah after a fatḥah or a dagger alif: ā. */
const FINAL_MAQSURA = /[\u064E\u0670][\u0651]*\u0649[\u0653\u06D6-\u06ED\s]*$/;
/** The article's lām when the letter after it is doubled into it: written once in the mushaf. */
const ONE_LAM = /(\u0671\u0644)(?=[\u064B-\u0650]*\u0651)/;

/**
 * A word of the passage as align() compares it: its skeleton, plus the other skeletons the
 * plain spelling may give the same sounds (each checked against the imlāʾī text of every
 * āyah):
 *  - without the letters the word does not say: the plain spelling writes أولئك with its
 *    silent wāw but أفإن without the silent yāʾ;
 *  - a final ā written ى instead of ا (رَءَا, رَأَى; لَدَا, لَدَى), or ا / ىٰ instead of a
 *    bare ى (عَلٰى, عَلَىٰ). Only after a hamza or on a word of two consonants or more —
 *    لَا and لِي must stay apart;
 *  - the article written with one lām where it is doubled (ٱلَّـٰٓـِٔى, اللَّائِي).
 * These only line words up: wordFault still reads every letter of what was heard.
 */
const expectedOf = (text) => {
  const nfc = text.normalize('NFC');
  const s = skeleton(nfc);
  const alts = new Set([skeleton(nfc.replace(SILENT_LETTER, ''))]);
  const fin = FINAL_A.exec(nfc);
  if (fin && (s.length >= 2 || fin[0].includes('\u0654') || fin[1] === '\u0621')) alts.add(`${s}\u064A`);
  if (FINAL_MAQSURA.test(nfc) && s.length >= 3) alts.add(s.slice(0, -1));
  if (ONE_LAM.test(nfc)) alts.add(skeleton(nfc.replace(ONE_LAM, '$1\u0644')));
  alts.delete(s);
  return { s, alts: [...alts] };
};
/** A heard skeleton against an expected word (expectedOf). */
const fits = (exp, h) => same(exp.s, h) || exp.alts.some((a) => same(a, h));

/* -------------------------------------------------------------
   How a word is said: its letters with their \u1E25arak\u0101t
   The skeleton lines the words up; this then checks each word
   heard against its word of the passage letter by letter. The
   recogniser writes full marks (fat\u1E25ah, kasrah, \u1E0Dammah, suk\u016Bn,
   shaddah, tanw\u012Bn), so "min" said for "man" shows as a mark.

   A sound is { c, v, long?, double? }: the consonant, its vowel
   ('' unmarked | a i u | an in un | '0' suk\u016Bn), lengthened by a
   madd letter ('letter') or only a small sign ('sign'), doubled.
   A spelling is 'uthmani' (the Word rows) or 'plain' (the
   recogniser's).
   ------------------------------------------------------------- */

const VOWEL = {
  '\u064E': 'a',
  '\u0650': 'i',
  '\u064F': 'u',
  '\u064B': 'an',
  '\u064D': 'in',
  '\u064C': 'un',
  '\u0652': '0',
  '\u06E1': '0',
};
/** Signs that change no letter or ḥarakah: pause marks, the madd sign, iqlāb's small mīm. */
const IGNORED = /[\u06D6-\u06DC]|[\u06E8-\u06ED]|[\u200C-\u200F\s]|\u06DD|\u06DE|\u0653|\u06E2|\u06E3/g;
const HAMZA_LETTERS = /[\u0621\u0623\u0625\u0624\u0626]/;
const HAMZA_MARKS = /\u0654|\u0655/;
const KASRA_HAMZA = /\u0625|\u0655/;
const SILENT = /[\u06DF\u06E0]/; // small zeros: a letter written but not said
const SMALL_MADD = /\u0670|\u06E5|\u06E6|\u06E7|\u0656/; // dagger alif, small wāw and yāʾ
const LETTER = /[\u0621-\u063A\u0641-\u064A\u0671\u0640\u06CC\u06A9]/;
const PREFIX = /[\u0648\u0641\u0628\u0643\u0644]/; // wa, fa, bi, ka, li
const SHADDA = '\u0651';
const HAMZA = '\u0621';
const ALIF = '\u0627';
const ALIF_MADDA = '\u0622';
const WASLA = '\u0671';
const TATWEEL = '\u0640';
const WAW = '\u0648';
const YA = '\u064A';
const MAQSURA = '\u0649';
const FARSI_YA = '\u06CC';
/** One consonant for letters said alike: yāʾ forms, kāf, and tāʾ marbūṭah as tāʾ. */
const CONSONANT = {
  [FARSI_YA]: YA,
  [MAQSURA]: YA,
  '\u06A9': '\u0643',
  '\u0629': '\u062A',
};

const vowelOf = (marks) => [...marks].map((c) => VOWEL[c]).find(Boolean) ?? '';

/** Letters a madd letter or dagger alif behaves differently on (see the dagger rule in sounds). */
const LONG_SEATS = new Set([ALIF, TATWEEL, WAW, MAQSURA, FARSI_YA]);

/**
 * A word as said: each sounded letter with its ḥarakah, whether written in the Uthmani
 * text or in the recogniser's plain spelling. Hamzat al-waṣl and silent letters drop out,
 * madd letters lengthen the vowel before them, and a bare letter merged into its double
 * (the article's lām in ٱلَّيْل) goes, so both spellings of a word come out the same.
 *
 * `wasl` (plain spelling only): whether a bare alif at the start, or after a one-letter
 * prefix, may be hamzat al-waṣl. wordFault passes it from the passage's own text — which
 * writes a waṣl as ٱ — because the spelling alone cannot tell them apart: وَالْ and
 * فَاتَّقُوا have one, بَاب, وَاقٍ and كَافَّة a madd. Read as waṣl, those three lost their madd and were
 * marked "madd left out" on a perfect recitation.
 */
function sounds(word, spelling = 'uthmani', { wasl: mayWasl = true } = {}) {
  const text = word
    .normalize('NFC')
    .replace(/[\u08F0-\u08F2]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x08f0 + 0x064b))
    // Hafs reads a ṣād written with a small sīn above as sīn (يَبْصُۜطُ, بَصْۜطَةً).
    .replace(/\u0635([\u064B-\u0652\u0670\u06DC]*)/g, (all, m) => (m.includes('\u06DC') ? `\u0633${m}` : all))
    // A small nūn on a tatweel is a nūn the mushaf writes small (نُـۨجِى = nunjī).
    .replace(/\u0640\u06E8/g, '\u0646')
    .replace(SMALL_YA_VOWELLED, '\u064A')
    .replace(IGNORED, '');
  const letters = [];
  for (const ch of text) {
    if (LETTER.test(ch)) letters.push({ l: ch, m: '' });
    else if (letters.length) letters[letters.length - 1].m += ch;
  }
  // In plain spelling hamzat al-waṣl is a bare alif: at the start, or after wa/fa/bi/ka/li
  // when the letter after it has no vowel of its own (وَالْ, فَاتَّقُوا).
  const wasl = (i) => {
    if (spelling !== 'plain' || !mayWasl) return false;
    if (i === 0) return true;
    const next = letters[i + 1];
    return (
      i === 1 &&
      PREFIX.test(letters[0].l) &&
      !!next &&
      (!['a', 'i', 'u'].includes(vowelOf(next.m)) || next.m.includes(SHADDA))
    );
  };
  const out = [];
  const lengthen = (how) => {
    const last = out[out.length - 1];
    if (last && !last.long) last.long = how;
  };
  letters.forEach(({ l, m }, i) => {
    if (SILENT.test(m)) return;
    let v = vowelOf(m);
    const double = m.includes(SHADDA);
    const sign = SMALL_MADD.test(m);
    // A dagger alif with no fatḥah under it still says one (عَلٰى, ٱسْتَسْقٰى). That is
    // the sub-continent way of writing it, and /admin/quran edits put it into the
    // Uthmani text too. Not on a madd letter's seat, where the dagger only lengthens.
    if (!v && m.includes('\u0670') && !LONG_SEATS.has(l)) v = 'a';
    const prev = out[out.length - 1];
    if (l === ALIF_MADDA) {
      // Uthmani: an alif of madd under the madd sign. Plain: a hamzah and a long ā.
      if (spelling === 'uthmani' && prev) lengthen('letter');
      else out.push({ c: HAMZA, v: 'a', long: 'letter' });
      return;
    }
    if (HAMZA_LETTERS.test(l) || HAMZA_MARKS.test(m)) {
      const implied = KASRA_HAMZA.test(l + m) ? 'i' : '';
      out.push({ c: HAMZA, v: v || implied, ...(double && { double }) });
      return;
    }
    if (l === WASLA) return;
    if (l === TATWEEL) {
      // A small yāʾ on a tatweel that carries its own vowel or shaddah is a second yāʾ
      // the mushaf writes small (يُحْـِۧىَ = yuḥyiya, وَلِـِّۧىَ = waliyyiya), not a madd.
      if (/[\u06E6\u06E7]/.test(m) && (v || double)) {
        out.push({ c: YA, v, ...(double && { double }) });
        return;
      }
      if (sign) lengthen('sign');
      return;
    }
    // An alif carrying its own fatḥah, kasrah or ḍammah is a hamza written without its
    // sign: Quran.com's own اَنَّا (80:25), and how IndoPak typing writes أ / إ. Not a
    // tanwīn: كِتَاباً puts the fatḥatān on the alif and that alif is not said.
    if (l === ALIF && (v === 'a' || v === 'i' || v === 'u') && !wasl(i)) {
      out.push({ c: HAMZA, v, ...(double && { double }) });
      return;
    }
    if (l === ALIF) {
      // Madd after a fatḥah; silent after wāw al-jamāʿah, a tanwīn or a kasrah.
      if (!wasl(i) && prev && (prev.v === 'a' || prev.v === '')) lengthen('letter');
      return;
    }
    // A madd letter may carry a sukūn (حُدُوْدَ, فِيْمَا): the sub-continent convention, and
    // again one /admin/quran edits bring into the Uthmani text. After its own vowel it is
    // still a madd; after another (بَيْت) it stays a consonant, below.
    if ((l === WAW || l === YA || l === MAQSURA || l === FARSI_YA) && (!v || v === '0') && !double && prev) {
      if (sign && l !== YA) {
        lengthen('sign'); // ٱلصَّلَوٰةَ, عَلَىٰ: the letter only carries the dagger alif
        return;
      }
      // A bare alif maqṣūrah lengthens whatever vowel is before it (عَلَى); one with a
      // sukūn is a yāʾ, and after a fatḥah that is a līn (شَىْءٍ), not a madd.
      const fits = l === WAW ? 'u' : l === MAQSURA && !v ? prev.v : 'i';
      if (prev.v === fits || (prev.v === '' && !v)) {
        lengthen(sign ? 'sign' : 'letter');
        return;
      }
    }
    out.push({ c: CONSONANT[l] ?? l, v, ...(double && { double }), ...(sign && { long: 'sign' }) });
  });
  // A bare letter merged into the doubled one after it is said once.
  return out.filter((s, k) => !(s.v === '' || s.v === '0') || !(out[k + 1]?.double && out[k + 1].c === s.c));
}

/** The heard vowel against the text's. A vowel the recogniser left unmarked is not judged. */
function sameVowel(x, y, last) {
  if (!y.v || x.v === y.v) return true;
  // The text leaves sukūn unmarked where the letter merges or is hidden (idghām, ikhfāʾ).
  if (x.v === '') return y.v === '0' || (last && !!y.double);
  if (!last) return false;
  // On the last letter: stopping gives sukūn, and a tanwīn may be said or dropped at a stop.
  return y.v === '0' || x.v[0] === y.v[0];
}

/**
 * Words whose plain spelling leaves out an alif that the mushaf marks with a dagger alif
 * (ذَٰلِكَ, هَـٰذَا, أُو۟لَـٰٓئِكَ, إِلَـٰه, ٱلرَّحْمَـٰن, لَـٰكِن): heard short, they are still right.
 */
const SHORT_IN_PLAIN = /\u0630\u0670\u0644\u0643|\u0647\u0670\u0630|\u0647\u0670\u0624|\u0648\u0644\u0670\u0626\u0643|\u0625\u0644\u0670\u0647|\u0631\u062D\u0645\u0670\u0646|\u0644\u0670\u0643\u0646|\u0647\u0670\u0643\u0630/;
const bareOf = (word) => word.normalize('NFC').replace(/[\u064B-\u065F\u06D6-\u06ED\u0640\u0671]/g, '');

const lettersOf = (w) => w.map((s, i) => (i === w.length - 1 && s.c === '\u0647' ? '\u062A' : s.c)).join('');

/** One-letter prefixes a word at the start of a piece can carry over from the word before. */
const CARRIED = new Set(['\u0648', '\u0641', '\u0628', '\u0644', '\u0643']);

/**
 * The first mistake inside a word heard in place of its word of the passage, or null when it
 * was said right: a wrong or missing letter ('makhraj'), a wrong ḥarakah, sukūn, shaddah or
 * tanwīn ('harakah'), or a madd said short ('madd'). A word heard without marks (an engine
 * that leaves them out) is only read for its letters.
 *
 * `edge` is where the heard word sat in the spoken piece it came in: 'start' | 'end' | 'both'.
 * The app cuts a recitation into pieces at short pauses; at a piece's edges a word can lose a
 * sound, or pick one up from its neighbour (ātaynāhumu l-kitāb heard as "wal-kitāb"). There, a
 * letter heard otherwise or cut off is not judged; a letter heard as written still is.
 */
function wordFault(expected, heard, edge) {
  let e = sounds(expected, 'uthmani');
  let h = sounds(heard, 'plain', { wasl: expected.includes(WASLA) });
  const plain = h.every((s) => !s.v && !s.double);
  const atStart = edge === 'start' || edge === 'both';
  const atEnd = edge === 'end' || edge === 'both';
  // Heard apart from the word: the vocative yā and the hā of attention, written joined
  // (يَـٰٓأَيُّهَا), and the article's lām, which in running speech the recogniser can hang on
  // the word before.
  const article = /^\u0671\u0644/.test(expected.normalize('NFC')) && e[0]?.c === '\u0644';
  if (lettersOf(e) !== lettersOf(h) && (e[0]?.long || article) && lettersOf(e.slice(1)) === lettersOf(h)) {
    e = e.slice(1);
  }
  if (atStart && h.length === e.length + 1 && CARRIED.has(h[0].c) && lettersOf(h.slice(1)) === lettersOf(e)) {
    h = h.slice(1);
  }
  // The letters judged for their ḥarakāt: all, less one at a piece's edge heard otherwise.
  let from = 0;
  let to = e.length;
  const le = lettersOf(e);
  const lh = lettersOf(h);
  if (le !== lh) {
    const a = atStart ? 1 : 0;
    const z = atEnd ? 1 : 0;
    // At the end of a piece the last letter may be cut off altogether.
    const cut = atEnd && h.length === e.length - 1 && le.slice(a, -1) === lh.slice(a);
    const edgesOnly = h.length === e.length && le.slice(a, le.length - z) === lh.slice(a, lh.length - z);
    if (!(edge && e.length > 2 && (cut || edgesOnly))) {
      // Without marks the madd letters cannot be told apart: fall back on the skeleton.
      return plain && skeleton(expected) === skeleton(heard) ? null : 'makhraj';
    }
    if (atStart && le[0] !== lh[0]) from = 1;
    if (cut) to = h.length;
    else if (atEnd && le.at(-1) !== lh.at(-1)) to = e.length - 1;
  }
  if (plain) return null;
  for (let k = from; k < to; k++) {
    const x = e[k];
    const y = h[k];
    const last = k === e.length - 1;
    // A shaddah on the first letter comes from the word before (idghām): the text marks it there.
    const doubled = k > 0 && !!x.double !== !!y.double && (!!y.v || !!y.double);
    if ((doubled && !(last && x.v === '')) || !sameVowel(x, y, last)) return 'harakah';
  }
  // A madd said short. Not the last letter, which a stop may shorten.
  const signSure = !SHORT_IN_PLAIN.test(bareOf(expected));
  const short = (x, k) =>
    k >= from &&
    k < Math.min(to, e.length - 1) &&
    !h[k].long &&
    (x.long === 'letter' || (x.long === 'sign' && signSure));
  if (e.some(short)) return 'madd';
  return null;
}

/**
 * Words whose Hafs reading no spelling writes the way the recogniser will: imālah
 * (مَجْر۪ىٰهَا), tas-hīl (ءَا۬عْجَمِىٌّ), and three the plain spelling splits or spells
 * otherwise (فَٱدَّٰرَْٰٔتُمْ, يَبْنَؤُمَّ, وَأَلَّوِ). Said in their place they are right;
 * their letters are not read. The only five words of the Qurʾān that a perfect
 * recitation, written in the imlāʾī spelling, still failed on.
 */
const UNJUDGED = new Set(['11:41/6', '41:44/9', '2:72/4', '20:94/2', '72:16/1']);

const key = (verseKey, position) => `${verseKey}/${position}`;
const FORMULA_WORDS = FORMULAS.split(' ').map(skeleton);

/**
 * Two heard words that together are one word of the passage, where neither alone is: the
 * plain spelling writes apart what the mushaf joins — the vocative (يَـٰٓأَيُّهَا heard
 * as يا أيها, يَـٰٓـَٔادَمُ as يا آدم), and Quran.com's بَعْدَ مَا and إِلْ يَاسِينَ, stored
 * as one word each. Exactly the word, the two are joined even when one alone comes close
 * (بعد alone is three-quarters of بعدما) — the word itself, never one of its alternatives:
 * أَلْقِهَا's final-ى form is أَلْقِهَا + the يا of the next āyah's يَـٰمُوسَىٰ.
 */
const joins = (exp, a, b) =>
  exp.s === a + b || (!fits(exp, b) && !fits(exp, a) && fits(exp, a + b));

/**
 * Line the heard words (skeletons) up against the passage (expectedOf), by edit distance,
 * from the start of the passage. Stopping early is free: words after the last one reached are not skipped.
 * A step is { op: 'match'|'sub', e, h, h0? } | { op: 'del', e } | { op: 'ins', h };
 * h0 marks a match of the two heard words h0 and h to the one word e (`joins`).
 */
function align(exp, heard) {
  const n = exp.length;
  const m = heard.length;
  const cost = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = 1; i <= n; i++) cost[i][0] = i;
  for (let j = 1; j <= m; j++) cost[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const sub = fits(exp[i - 1], heard[j - 1]) ? 0 : 1.2;
      cost[i][j] = Math.min(cost[i - 1][j - 1] + sub, cost[i - 1][j] + 1, cost[i][j - 1] + 1);
      if (j > 1 && joins(exp[i - 1], heard[j - 2], heard[j - 1])) {
        cost[i][j] = Math.min(cost[i][j], cost[i - 1][j - 2]);
      }
    }
  }
  // The student may stop anywhere: end at the cheapest row, preferring the furthest.
  let end = 0;
  for (let i = 0; i <= n; i++) if (cost[i][m] <= cost[end][m]) end = i;

  const steps = [];
  let i = end;
  let j = m;
  while (i > 0 || j > 0) {
    const here = cost[i][j];
    if (i > 0 && j > 0) {
      const matched = fits(exp[i - 1], heard[j - 1]);
      if (here === cost[i - 1][j - 1] + (matched ? 0 : 1.2)) {
        steps.push({ op: matched ? 'match' : 'sub', e: i - 1, h: j - 1 });
        i--;
        j--;
        continue;
      }
      if (j > 1 && here === cost[i - 1][j - 2] && joins(exp[i - 1], heard[j - 2], heard[j - 1])) {
        steps.push({ op: 'match', e: i - 1, h: j - 1, h0: j - 2 });
        i--;
        j -= 2;
        continue;
      }
    }
    if (j > 0 && (i === 0 || here === cost[i][j - 1] + 1)) {
      steps.push({ op: 'ins', h: j - 1 });
      j--;
      continue;
    }
    steps.push({ op: 'del', e: i - 1 });
    i--;
  }
  steps.reverse();
  // Trailing words never reached are not part of the reading.
  let reached = 0;
  for (const s of steps) if (s.op !== 'ins' && s.op !== 'del') reached = s.e + 1;
  for (const s of steps) if (s.op === 'del' && s.e < reached) reached = Math.max(reached, s.e + 1);
  return { steps: steps.filter((s) => s.op !== 'del' || s.e < reached), reached };
}

/**
 * Read a recitation: which words were right, wrong, said with a wrong letter, ḥarakah or
 * madd, skipped, out of order or hesitated on. A phrase said twice is not a mistake, nor
 * is a wrong word put right at once; of a word said twice, the last saying stands.
 *
 * passage   [{ verseKey, position, text }] in reading order (the Uthmani Word rows)
 * heard     [{ text, t, p? }]: t ms from the start; p the spoken piece it came in (words of
 *           one piece share it — without it no edges are known)
 * peeked    [{ verseKey, position }] words the student looked at
 * formulas  more words said outside the passage that are not mistakes: the basmalah
 *
 * → { expected, reached, correct, accuracy (correct ÷ reached, 0..1), selfCorrections,
 *     peeks, extra, mistakes: [{ verseKey, position, type, heard? }] }
 */
function readRecitation(passage, heardWords, peeked = [], formulas = []) {
  const outsideWords = new Set([...FORMULA_WORDS, ...formulas.map(skeleton)]);
  const exp = passage.map((w) => expectedOf(w.text));
  const heard = heardWords.map((w) => ({ ...w, s: skeleton(w.text) })).filter((w) => w.s.length);
  // Each heard word's place in its piece: the first and last may be clipped (wordFault).
  // `from` is not `to` for two heard words read as one (align's h0).
  const edgeOf = (from, to = from) => {
    if (heard[from].p === undefined) return undefined;
    const first = heard[from - 1]?.p !== heard[from].p;
    const last = heard[to + 1]?.p !== heard[to].p;
    return first && last ? 'both' : first ? 'start' : last ? 'end' : undefined;
  };
  // What a step heard: one word, or two read as one.
  const saying = (s) =>
    s.h0 === undefined
      ? { text: heard[s.h].text, t: heard[s.h].t, edge: edgeOf(s.h) }
      : { text: `${heard[s.h0].text} ${heard[s.h].text}`, t: heard[s.h0].t, edge: edgeOf(s.h0, s.h) };
  const { steps, reached } = align(
    exp,
    heard.map((w) => w.s),
  );
  const peekedKeys = new Set(peeked.map((p) => key(p.verseKey, p.position)));
  const place = (e) => ({ verseKey: passage[e].verseKey, position: passage[e].position });

  const mistakes = [];
  let correct = 0;
  let selfCorrections = 0;
  let extra = 0;
  let lastT = null;
  // Words left out; one said later instead is out of order rather than missing.
  const skipped = new Set(steps.flatMap((s) => (s.op === 'del' ? [s.e] : [])));
  // Formulas count as outside the passage only before its first word or after its last.
  const first = steps.findIndex((s) => s.op === 'match' || s.op === 'sub');
  const last = steps.findLastIndex((s) => s.op === 'match' || s.op === 'sub');

  steps.forEach((s, k) => {
    if (s.op === 'match' || s.op === 'sub') {
      const w = saying(s);
      if (lastT !== null && w.t - lastT >= STUCK_MS) mistakes.push({ ...place(s.e), type: 'stuck' });
      lastT = s.h0 === undefined ? w.t : heard[s.h].t;
      const peekedHere = peekedKeys.has(key(passage[s.e].verseKey, passage[s.e].position));
      if (s.op === 'sub') {
        mistakes.push({ ...place(s.e), type: 'wrong', heard: w.text });
        return;
      }
      // The right word, but is it said right: its letters, ḥarakāt and madd.
      const unjudged = UNJUDGED.has(key(passage[s.e].verseKey, passage[s.e].position));
      const fault = unjudged ? null : wordFault(passage[s.e].text, w.text, w.edge);
      if (fault) mistakes.push({ ...place(s.e), type: fault, heard: w.text });
      else if (!peekedHere) correct++;
      return;
    }
    if (s.op === 'del') return;
    // An extra word: a skipped word said late, a repetition, a slip put right, or noise.
    const w = heard[s.h];
    lastT = w.t;
    const late = [...skipped].find((e) => fits(exp[e], w.s));
    if (late !== undefined) {
      skipped.delete(late);
      mistakes.push({ ...place(late), type: 'order' });
      return;
    }
    // The word said wrong, then at once said again right: a slip put right.
    const next = steps[k + 1];
    if (next?.op === 'match' && fits(exp[next.e], w.s)) {
      const text = passage[next.e].text;
      const wrong = wordFault(text, w.text, edgeOf(s.h));
      const again = saying(next);
      if (wrong && !wordFault(text, again.text, again.edge)) selfCorrections++;
      if (wrong) return;
    }
    // A phrase said twice: either copy may be the one lined up, so look both ways.
    const near = steps.slice(Math.max(0, k - 12), k + 13).filter((x) => x.op === 'match');
    const outside = k < first || k > last;
    if (near.some((x) => fits(exp[x.e], w.s)) || (outside && outsideWords.has(w.s))) return;
    if (next && next.op === 'match') {
      selfCorrections++;
      return;
    }
    extra++;
  });
  for (const e of skipped) mistakes.push({ ...place(e), type: 'skipped' });

  const order = new Map(passage.map((w, i) => [key(w.verseKey, w.position), i]));
  mistakes.sort((a, b) => order.get(key(a.verseKey, a.position)) - order.get(key(b.verseKey, b.position)));

  return {
    expected: passage.length,
    reached,
    correct,
    accuracy: reached ? Math.round((correct / reached) * 1000) / 1000 : 0,
    selfCorrections,
    peeks: peekedKeys.size,
    extra,
    mistakes,
  };
}

/* -------------------------------------------------------------
   Tajw\u012Bd, heard on the device by the second model (HisnLabs
   Tajweed v2) and its rule engine: madd lengths, ghunnah,
   qalqalah, and more. The browser reports; this decides what the
   student is shown. Tips are gentle, optional, never counted in
   accuracy, and the teacher can dismiss each one.
   ------------------------------------------------------------- */

/** What the rule engine can remark on (its names, as the browser sends them). */
const TAJWEED_REMARKS = [
  'madd-natural',
  'madd-munfasil',
  'madd-muttasil',
  'madd-lazim',
  'madd-arid',
  'madd-lin',
  'madd-badal',
  'madd-even',
  'madd-added',
  'ghunnah',
  'ikhfa',
  'iqlab',
  'idgham',
  'idgham-ghunnah',
  'qalqalah',
  'shadda',
  'vowel',
  'letter',
  'dropped',
  'added',
];

/**
 * The remarks shown, and how. ONLY these three, from the trial (Unity's
 * RECITATION_MODEL_ALTERNATIVES.md §6.2): ghunnah 1% false alarms, qalqalah 0%,
 * natural madd 8% (2 of 10 on under-13s — watch it in the voice check, and switch it
 * off here if it misfires on children). Every other remark is dropped. This is the one
 * list: turning a rule off is deleting its line.
 */
const TAJWEED_LEVEL = {
  ghunnah: 'tip',
  qalqalah: 'tip',
  'madd-natural': 'tip',
};

const NOT_SAID = new Set(['wrong', 'skipped', 'order']);
const RED = new Set(['makhraj', 'harakah', 'madd']);
/** A letter, ḥarakah or shaddah slip: on a word our reading already marked red it adds nothing. */
const LETTER_SLIPS = new Set(['shadda', 'vowel', 'letter', 'dropped', 'added']);

/**
 * One result from both models. The word reading says which words were said, so a remark on
 * a word not reached, said wrong, skipped or out of order is dropped. A word already red in
 * our reading needs no "listen again", nor a madd tip when our reading found its madd left
 * out. Each word keeps one remark per rule, in reading order.
 *
 * heard  [{ verseKey, position, rule, heard?, want? }] (heard/want: a madd's counts)
 * →      the same, each with its `level`, for the rules TAJWEED_LEVEL shows
 */
function readTajweed(passage, result, heard) {
  const order = new Map(passage.map((w, i) => [key(w.verseKey, w.position), i]));
  const red = new Map();
  const notSaid = new Set();
  for (const m of result.mistakes) {
    const k = key(m.verseKey, m.position);
    if (NOT_SAID.has(m.type)) notSaid.add(k);
    if (RED.has(m.type)) red.set(k, (red.get(k) ?? new Set()).add(m.type));
  }
  const seen = new Set();
  const out = [];
  for (const h of heard) {
    const k = key(h.verseKey, h.position);
    const at = order.get(k);
    const level = TAJWEED_LEVEL[h.rule];
    if (!level || at === undefined || at >= result.reached || notSaid.has(k)) continue;
    if (LETTER_SLIPS.has(h.rule) && red.has(k)) continue;
    if (h.rule.startsWith('madd-') && red.get(k)?.has('madd')) continue;
    if (seen.has(`${k}/${h.rule}`)) continue;
    seen.add(`${k}/${h.rule}`);
    out.push({ ...h, level });
  }
  return out.sort((a, b) => order.get(key(a.verseKey, a.position)) - order.get(key(b.verseKey, b.position)));
}

// The frontend keeps a generated copy of this file (HidayaLearningFrontend
// src/features/recite/rules.js, via scripts/sync-recite-rules.mjs): the screen follows a
// recitation word by word with the same reading the server saves. Change it here, then
// re-run the sync there.
module.exports = {
  RECITATION_MISTAKES,
  STUCK_MS,
  TAJWEED_REMARKS,
  TAJWEED_LEVEL,
  UNJUDGED,
  skeleton,
  similarity,
  expectedOf,
  fits,
  joins,
  key,
  sounds,
  wordFault,
  readRecitation,
  readTajweed,
};
