const ApiError = require('../../../utils/ApiError');
const { Session, Word, RecitationCheck } = require('../../../models');

// Recitation checks. Today: the tutor's word-by-word test from a live session.
// (The device-heard test links come next and land in the same model.)
//
// The server is the authority on the numbers: it reads the passage from its own
// Word rows, so how many words there were, how far the student got and how many
// were right are counted here, never taken from the client. The client only says
// which words the tutor marked, and how.

const STAFF = ['admin', 'superadmin'];

/** The passage's words, in reading order, from the Word rows. */
async function passageWords(p) {
  const filter =
    p.surah === p.surahTo
      ? { surah: p.surah, ayah: { $gte: p.ayahFrom, $lte: p.ayahTo } }
      : {
          $or: [
            { surah: p.surah, ayah: { $gte: p.ayahFrom } },
            { surah: { $gt: p.surah, $lt: p.surahTo } },
            { surah: p.surahTo, ayah: { $lte: p.ayahTo } },
          ],
        };
  return Word.find(filter).select('surah ayah position -_id').sort({ surah: 1, ayah: 1, position: 1 }).lean();
}

/** The session, if this user may record tests for it: its tutor, or an admin. */
async function sessionFor(user, code) {
  const s = await Session.findOne({ code: String(code).toUpperCase() }).lean();
  if (!s) throw ApiError.notFound('Session not found');
  const host = String(s.host) === String(user._id);
  const academyAdmin = user.role === 'academy_admin' && s.academy && String(s.academy) === String(user.academy);
  if (!host && !academyAdmin && !STAFF.includes(user.role)) throw ApiError.forbidden('Not your session');
  return s;
}

const keyOf = (verseKey, position) => `${verseKey}/${position}`;

async function saveLive(user, code, body) {
  const session = await sessionFor(user, code);

  // A retry of a save that already landed: hand back the first one.
  const already = await RecitationCheck.findOne({ clientId: body.clientId }).lean();
  if (already) {
    if (String(already.session) !== String(session._id)) throw ApiError.conflict('That id belongs to another test');
    return already;
  }

  const words = await passageWords(body.passage);
  if (!words.length) throw ApiError.badRequest('That passage has no words on this server');
  const order = new Map(words.map((w, i) => [keyOf(`${w.surah}:${w.ayah}`, w.position), i]));

  // How far the student got: the "stopped here" word, else the whole passage.
  let reached = words.length;
  if (body.stop) {
    const at = order.get(keyOf(body.stop.verseKey, body.stop.position));
    if (at === undefined) throw ApiError.badRequest('The "stopped here" word is not in the passage');
    reached = at + 1;
  }

  // One mistake per word (the client sends one; a duplicate keeps the last), only
  // words of the passage, only words the student reached, in reading order.
  const byWord = new Map();
  for (const m of body.mistakes) {
    const at = order.get(keyOf(m.verseKey, m.position));
    if (at === undefined) throw ApiError.badRequest(`${m.verseKey}:${m.position} is not in the passage`);
    if (at < reached) byWord.set(at, m);
  }
  const mistakes = [...byWord.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
  const correct = reached - mistakes.length;

  try {
    const check = await RecitationCheck.create({
      clientId: body.clientId,
      source: 'live',
      session: session._id,
      sessionCode: session.code,
      academy: session.academy || user.academy || undefined,
      by: user._id,
      passage: body.passage,
      startedAt: body.startedAt,
      seconds: body.seconds,
      expected: words.length,
      reached,
      correct,
      accuracy: reached ? Math.round((correct / reached) * 1000) / 1000 : 0,
      mistakes,
      review: { grade: body.review.grade, note: body.review.note || undefined, by: user._id, at: new Date() },
      status: 'reviewed',
    });
    return check.toObject();
  } catch (e) {
    // Two copies of the same save arriving at once: the unique clientId lets one in.
    if (e?.code === 11000) return RecitationCheck.findOne({ clientId: body.clientId }).lean();
    throw e;
  }
}

async function listLive(user, code) {
  const session = await sessionFor(user, code);
  return RecitationCheck.find({ session: session._id }).sort({ createdAt: -1 }).limit(100).lean();
}

/** What a client is shown of a check: no internal ids beyond its own. */
const view = (c) => ({
  id: String(c._id),
  source: c.source,
  sessionCode: c.sessionCode,
  passage: c.passage,
  startedAt: c.startedAt,
  seconds: c.seconds,
  expected: c.expected,
  reached: c.reached,
  correct: c.correct,
  accuracy: c.accuracy,
  mistakes: c.mistakes,
  grade: c.review?.grade || null,
  note: c.review?.note || '',
  at: c.createdAt,
});

module.exports = { saveLive, listLive, view };
