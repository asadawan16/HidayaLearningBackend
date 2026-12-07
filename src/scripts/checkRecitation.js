// READ-ONLY self-check of the recitation rules against the Qur'an as stored.
//
// Every āyah is "recited" perfectly — its words in the plain (imlāʾī) spelling with full
// marks, which is how the recogniser writes them — one spoken piece per āyah, and must
// come back 100%: every word correct, no mistakes. A failure is a place where the rules
// and the stored spelling disagree: an orthography the rules do not know yet, or a bad
// admin edit (the Uthmani field holding the IndoPak spelling, or another word). Writes
// nothing. Re-run after editing words in /admin/quran.
//
// The imlāʾī text is generated, not committed (see src/scripts/recitation/imlaey.py):
//   <python with quran-transcript> src/scripts/recitation/imlaey.py   → .cache/imlaey.json
//   npm run check:recitation            all 114 surahs
//   npm run check:recitation -- 2 18    just these
//
// As of 7 Dec 2026, after src/scripts/restoreWords.js put back three words an admin edit
// had broken: all 6,236 āyāt perfect, 0 faults.
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { env } = require('../config/env');
const { readRecitation } = require('../rules/recitation');

const IMLAEY = path.join(__dirname, '..', '..', '.cache', 'imlaey.json');

async function run() {
  if (!fs.existsSync(IMLAEY)) {
    throw new Error(`${IMLAEY} is missing — generate it with src/scripts/recitation/imlaey.py`);
  }
  const plain = JSON.parse(fs.readFileSync(IMLAEY, 'utf8'));
  if (!env.MONGODB_URI) throw new Error('MONGODB_URI is not set');
  console.log('MongoDB host:', new URL(env.MONGODB_URI.replace(/^mongodb(\+srv)?:/, 'http:')).host, '(read only)');
  // autoIndex off and no models: nothing on this connection can write.
  await mongoose.connect(env.MONGODB_URI, { autoIndex: false, serverSelectionTimeoutMS: 10_000 });
  const words = mongoose.connection.db.collection('words');

  const only = process.argv.slice(2).map(Number).filter(Boolean);
  const surahs = only.length ? only : Array.from({ length: 114 }, (_, i) => i + 1);
  let ayat = 0;
  let total = 0;
  const failed = [];
  const byType = {};
  for (const surah of surahs) {
    const rows = await words
      .find({ surah }, { projection: { _id: 0, ayah: 1, position: 1, textUthmani: 1 } })
      .sort({ ayah: 1, position: 1 })
      .toArray();
    const byAyah = new Map();
    for (const r of rows) {
      if (!byAyah.has(r.ayah)) byAyah.set(r.ayah, []);
      byAyah.get(r.ayah).push(r);
    }
    for (const [ayah, ws] of byAyah) {
      const verseKey = `${surah}:${ayah}`;
      const passage = ws.map((w) => ({ verseKey, position: w.position, text: w.textUthmani }));
      const heard = (plain[verseKey] || []).map((text, i) => ({ text, t: i * 400, p: 1 }));
      const r = readRecitation(passage, heard);
      ayat += 1;
      total += passage.length;
      for (const m of r.mistakes) {
        byType[m.type] = (byType[m.type] || 0) + 1;
        const w = passage.find((p) => p.position === m.position);
        failed.push(`${m.verseKey}:${m.position}  ${m.type.padEnd(8)} ${w?.text ?? ''}  ← heard ${m.heard ?? '—'}`);
      }
      if (!r.mistakes.length && r.correct !== r.expected) {
        failed.push(`${verseKey}  correct ${r.correct}/${r.expected} with no mistake`);
      }
    }
    process.stdout.write(`\rsurah ${surah}  ayat ${ayat}  words ${total}  faults ${failed.length}   `);
  }
  console.log(`\n\n${ayat} ayat, ${total} words, ${failed.length} faults`, byType);
  for (const f of failed.slice(0, 200)) console.log(f);
  if (failed.length > 200) console.log(`… and ${failed.length - 200} more`);
  await mongoose.disconnect();
  process.exit(failed.length ? 1 : 0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
