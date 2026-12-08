const { Schema, model } = require('mongoose');

// A recitation test sent to a student as a link (/recite/t/:token), modelled on
// RewardGrant: there are no student accounts, so the unguessable token IS the
// student's way in. The student recites on their own device; the device hears the
// words (and the tajwīd tips) and sends what it heard; the server reads it against
// its own Word rows and saves a RecitationCheck (source 'link') for the tutor to grade.
//
// `studentName` is for the tutor's list; the public link shows its first word only.
// `externalRef` is a slot for a later Hidaya-portal link (a roll number) and is never
// shown publicly. NO AUDIO, here or anywhere.

const passageSchema = new Schema(
  {
    surah: { type: Number, required: true },
    ayahFrom: { type: Number, required: true },
    surahTo: { type: Number, required: true },
    ayahTo: { type: Number, required: true },
  },
  { _id: false },
);

const recitationLinkSchema = new Schema(
  {
    token: { type: String, required: true, unique: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    academy: { type: Schema.Types.ObjectId, ref: 'Academy', index: true },
    studentName: { type: String, trim: true },
    externalRef: { type: String, trim: true },

    passage: { type: passageSchema, required: true },
    // follow: the text is on screen; hidden: from memory (the text appears only as it is said).
    mode: { type: String, enum: ['follow', 'hidden'], default: 'follow' },
    tajweed: { type: Boolean, default: true },

    attemptsAllowed: { type: Number, default: 1, min: 1, max: 10 },
    attemptsUsed: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, required: true },
    revokedAt: Date,
  },
  { timestamps: true },
);

/** open · used (every attempt spent) · expired · revoked — what the student's page shows. */
recitationLinkSchema.methods.state = function state(now = new Date()) {
  if (this.revokedAt) return 'revoked';
  if (this.expiresAt <= now) return 'expired';
  if (this.attemptsUsed >= this.attemptsAllowed) return 'used';
  return 'open';
};

module.exports = model('RecitationLink', recitationLinkSchema);
