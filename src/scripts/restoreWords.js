// Put four Qur'an words back as Quran.com has them: the Uthmani text, and for
// 27:7 word 6 its transliteration too (typed in along with the wrong word).
//
// Found by `npm run check:recitation` on 7 Dec 2026: edits made through
// /admin/quran left the Uthmani text of these words wrong — 27:7 word 6 had become
// a different word (مُّبِيْنٍ for ءَانَسْتُ), and two others had lost their hamza
// to the IndoPak spelling typed into the Uthmani field. Their IndoPak text is
// right and is not touched; nor is anything else on the row. 80:25 word 1 turned
// out to be Quran.com's own spelling (اَنَّا) and is left as it is.
//
//   node src/scripts/restoreWords.js            dry run: prints the host, then before → after
//   node src/scripts/restoreWords.js --apply    writes them
//
// --apply first saves every value it is about to replace to
// .cache/restoreWords-<time>.json, so the change can be undone by hand.
//
// The deployed API caches content for an hour (CONTENT_CACHE_TTL_MS) and browsers
// for a day (api/contentCache.js), so a correction can take that long to show
// everywhere; a server restart clears the first.
const fs = require('fs');
const path = require('path');
const https = require('https');
const mongoose = require('mongoose');
const { env } = require('../config/env');

// [surah, ayah, position, fields to restore]
const WORDS = [
  [27, 7, 6, ['textUthmani', 'transliteration']],
  [27, 7, 8, ['textUthmani']],
  [2, 220, 13, ['textUthmani']],
  [80, 25, 1, ['textUthmani']],
];
const APPLY = process.argv.includes('--apply');
const API = 'https://api.quran.com/api/v4';

// api.quran.com is lossy from some networks (see importQuran.js): retry with backoff.
function getJSON(url, attempt = 1) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { timeout: 45000, headers: { Accept: 'application/json' } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode !== 200) return reject(new Error(`GET ${url} → ${res.statusCode}`));
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('timeout', function onTimeout() {
        this.destroy(new Error(`GET ${url} → timeout`));
      })
      .on('error', reject);
  }).catch(async (err) => {
    if (attempt >= 5) throw err;
    await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
    return getJSON(url, attempt + 1);
  });
}

async function run() {
  if (!env.MONGODB_URI) throw new Error('MONGODB_URI is not set');
  const host = new URL(env.MONGODB_URI.replace(/^mongodb(\+srv)?:/, 'http:')).host;
  console.log(`MongoDB host: ${host}`);
  console.log(APPLY ? 'Mode: APPLY — the fields below will be written.\n' : 'Mode: dry run — nothing is written. Pass --apply to write.\n');

  await mongoose.connect(env.MONGODB_URI, { autoIndex: false, serverSelectionTimeoutMS: 10_000 });
  const words = mongoose.connection.db.collection('words');

  const changes = [];
  for (const [surah, ayah, position, fields] of WORDS) {
    const data = await getJSON(`${API}/verses/by_key/${surah}:${ayah}?words=true&word_fields=text_uthmani,transliteration`);
    const source = (data.verse?.words || []).find((w) => w.char_type_name === 'word' && w.position === position);
    const row = await words.findOne({ surah, ayah, position });
    const where = `${surah}:${ayah} word ${position}`;
    if (!source?.text_uthmani || !row) {
      console.log(`${where}: SKIPPED — ${!row ? 'no Word row' : 'Quran.com gave no text'}`);
      continue;
    }
    const want = { textUthmani: source.text_uthmani, transliteration: source.transliteration?.text };
    const set = {};
    const before = {};
    console.log(where);
    for (const f of fields) {
      const same = row[f] === want[f];
      console.log(`  ${f.padEnd(15)} before: ${row[f]}`);
      console.log(`  ${''.padEnd(15)} after:  ${want[f]}${same ? '   (already right — no change)' : ''}`);
      if (!same && want[f]) {
        set[f] = want[f];
        before[f] = row[f];
      }
    }
    if (Object.keys(set).length) changes.push({ surah, ayah, position, set, before });
  }
  const fieldCount = changes.reduce((n, c) => n + Object.keys(c.set).length, 0);

  if (!APPLY) {
    console.log(`\n${fieldCount} field(s) on ${changes.length} word(s) would change. Dry run: nothing written.`);
  } else if (changes.length) {
    const backup = path.join(__dirname, '..', '..', '.cache', `restoreWords-${Date.now()}.json`);
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.writeFileSync(backup, JSON.stringify({ host, at: new Date().toISOString(), changes }, null, 1));
    console.log(`\nBefore-values saved to ${backup}`);
    for (const c of changes) {
      const r = await words.updateOne(
        { surah: c.surah, ayah: c.ayah, position: c.position },
        { $set: { ...c.set, updatedAt: new Date() } },
      );
      console.log(`${c.surah}:${c.ayah} word ${c.position}: matched ${r.matchedCount}, modified ${r.modifiedCount}`);
    }
    console.log(`\n${fieldCount} field(s) on ${changes.length} word(s) written.`);
  } else {
    console.log('\nNothing to change.');
  }
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error(err.message || err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
