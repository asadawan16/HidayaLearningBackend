const { Schema, model } = require('mongoose');

// One recitation, checked and graded. Two ways in, one shape:
//   source 'live'  the tutor marked it word by word in a live session (no student
//                  name: keyed by the session and the date)
//   source 'link'  the student recited on a test link (RecitationLink) and the device
//                  heard it; the server re-read what it heard against its own Word rows
//
// Every word is named { verseKey, position } — the Hidaya portal's key — and the
// grade is the portal's class-quality scale, so the portal can read these later
// without a translation table.
//
// NO AUDIO FIELDS, EVER. What is kept is what was marked (and, for a link test,
// the words heard and the tips): never a recording, never a link to one.

const GRADES = ['not_good', 'normal', 'good', 'excellent', 'superb'];
const MISTAKES = ['wrong', 'makhraj', 'harakah', 'madd', 'skipped', 'order', 'stuck'];

const passageSchema = new Schema(
  {
    surah: { type: Number, required: true },
    ayahFrom: { type: Number, required: true },
    // A para page can run on into the next surah.
    surahTo: { type: Number, required: true },
    ayahTo: { type: Number, required: true },
  },
  { _id: false },
);

const recitationCheckSchema = new Schema(
  {
    // Chosen by the client and unique, so a save retried after a timeout (the API
    // sleeps on Render's free tier) finds the first one instead of making a second.
    clientId: { type: String, required: true, unique: true },
    source: { type: String, enum: ['live', 'link'], required: true },
    session: { type: Schema.Types.ObjectId, ref: 'Session', index: true },
    link: { type: Schema.Types.ObjectId, ref: 'RecitationLink', index: true },
    sessionCode: { type: String, index: true },
    academy: { type: Schema.Types.ObjectId, ref: 'Academy', index: true },
    by: { type: Schema.Types.ObjectId, ref: 'User', index: true },

    passage: { type: passageSchema, required: true },
    mode: { type: String, enum: ['follow', 'hidden'], default: 'follow' },
    startedAt: Date,
    seconds: Number,

    // The words of the passage (from the server's own Word rows), how far the
    // student got, and how many of those were right.
    expected: Number,
    reached: Number,
    correct: Number,
    accuracy: Number, // correct ÷ reached, 0..1
    mistakes: [
      {
        _id: false,
        verseKey: { type: String, required: true },
        position: { type: Number, required: true },
        type: { type: String, enum: MISTAKES, required: true },
        heard: String, // a link test: what the device heard instead
      },
    ],

    // Link tests only (the device's reading): unused by a live test.
    heard: [String],
    selfCorrections: Number,
    peeks: Number,
    tips: [
      {
        _id: false,
        verseKey: String,
        position: Number,
        rule: String,
        heard: Number,
        want: Number,
        dismissed: { type: Boolean, default: false },
      },
    ],
    engine: { model: String, device: String, dtype: String, msPerSecond: Number, tajweed: Boolean },

    review: {
      grade: { type: String, enum: GRADES },
      note: String,
      by: { type: Schema.Types.ObjectId, ref: 'User' },
      at: Date,
    },
    status: { type: String, enum: ['submitted', 'reviewed'], default: 'submitted', index: true },
  },
  { timestamps: true },
);

module.exports = model('RecitationCheck', recitationCheckSchema);
module.exports.GRADES = GRADES;
module.exports.MISTAKES = MISTAKES;
