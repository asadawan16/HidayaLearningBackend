const crypto = require('crypto');
const ApiError = require('../../../utils/ApiError');
const { Session, Word, RecitationCheck, RecitationLink } = require('../../../models');
const { readRecitation, readTajweed } = require('../../../rules/recitation');

// Recitation checks, two ways in, one model:
//   live  the tutor's word-by-word test from a live session (marked by hand)
//   link  a test link: the student recites on their own device, which hears the
//         words and the tajwīd tips and sends what it heard (never audio)
//
// The server is the authority on the numbers: it reads the passage from its own
// Word rows, so how many words there were, how far the student got and how many
// were right are counted here, never taken from the client. The client only says
// which words the tutor marked, and how.

const STAFF = ['admin', 'superadmin'];

/** The passage's words, in reading order, from the Word rows (with their Uthmani text when asked). */
async function passageWords(p, { text = false } = {}) {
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
  return Word.find(filter)
    .select(`surah ayah position${text ? ' textUthmani' : ''} -_id`)
    .sort({ surah: 1, ayah: 1, position: 1 })
    .lean();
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

/* ------------------------------------------------------------------
   Test links
   ------------------------------------------------------------------ */

const genToken = () => crypto.randomBytes(18).toString('base64url');

/** Whose links / checks a user may see: their own; an academy admin, the academy's; staff, all. */
function linkScope(user) {
  if (STAFF.includes(user.role)) return {};
  if (user.role === 'academy_admin' && user.academy) return { academy: user.academy };
  return { createdBy: user._id };
}
function checkScope(user) {
  if (STAFF.includes(user.role)) return {};
  if (user.role === 'academy_admin' && user.academy) return { academy: user.academy };
  return { by: user._id };
}

async function createLink(user, body) {
  const words = await passageWords(body.passage);
  if (!words.length) throw ApiError.badRequest('That passage has no words on this server');
  return RecitationLink.create({
    token: genToken(),
    createdBy: user._id,
    academy: user.academy || undefined,
    studentName: body.studentName || undefined,
    externalRef: body.externalRef || undefined,
    passage: body.passage,
    mode: body.mode,
    tajweed: body.tajweed,
    attemptsAllowed: body.attemptsAllowed,
    expiresAt: new Date(Date.now() + body.days * 24 * 3600 * 1000),
  });
}

/** The user's links, newest first, each with how many tests came back and how many wait for a grade. */
async function listLinks(user) {
  const links = await RecitationLink.find(linkScope(user)).sort({ createdAt: -1 }).limit(200);
  const counts = await RecitationCheck.aggregate([
    { $match: { link: { $in: links.map((l) => l._id) } } },
    {
      $group: {
        _id: '$link',
        checks: { $sum: 1 },
        toGrade: { $sum: { $cond: [{ $eq: ['$status', 'submitted'] }, 1, 0] } },
      },
    },
  ]);
  const byLink = new Map(counts.map((c) => [String(c._id), c]));
  return links.map((l) => linkView(l, byLink.get(String(l._id))));
}

async function revokeLink(user, id) {
  const link = await RecitationLink.findOne({ _id: id, ...linkScope(user) });
  if (!link) throw ApiError.notFound('Link not found');
  if (!link.revokedAt) {
    link.revokedAt = new Date();
    await link.save();
  }
  return linkView(link);
}

const linkView = (l, counts) => ({
  id: String(l._id),
  token: l.token,
  studentName: l.studentName || '',
  externalRef: l.externalRef || '',
  passage: l.passage,
  mode: l.mode,
  tajweed: l.tajweed,
  attemptsAllowed: l.attemptsAllowed,
  attemptsUsed: l.attemptsUsed,
  expiresAt: l.expiresAt,
  revokedAt: l.revokedAt || null,
  state: l.state(),
  createdAt: l.createdAt,
  checks: counts?.checks ?? 0,
  toGrade: counts?.toGrade ?? 0,
});

/** Public: what the student's page needs. Their first name only; never the roll number. */
async function resolveLink(token) {
  const l = await RecitationLink.findOne({ token });
  if (!l) throw ApiError.notFound('This test link does not exist');
  return {
    state: l.state(),
    passage: l.passage,
    name: (l.studentName || '').split(' ')[0] || null,
    mode: l.mode,
    tajweed: l.tajweed,
    attemptsLeft: Math.max(0, l.attemptsAllowed - l.attemptsUsed),
    expiresAt: l.expiresAt,
  };
}

const CLOSED = {
  revoked: 'Your teacher has closed this test.',
  expired: 'This test link has expired.',
  used: 'This test has already been taken.',
};

/**
 * Public: the student's device sends what it heard. One attempt is claimed atomically (two
 * submits at once cannot both get the last one); a retried save (same clientId) gets the first
 * one back without spending another. The server reads the words against ITS OWN Word rows —
 * the device's own reading was for its screen.
 */
async function submitLink(token, body) {
  const link = await RecitationLink.findOne({ token });
  if (!link) throw ApiError.notFound('This test link does not exist');

  const already = await RecitationCheck.findOne({ clientId: body.clientId }).lean();
  if (already) {
    if (String(already.link) !== String(link._id)) throw ApiError.conflict('That id belongs to another test');
    return { check: already, link };
  }

  const claimed = await RecitationLink.findOneAndUpdate(
    {
      _id: link._id,
      revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() },
      $expr: { $lt: ['$attemptsUsed', '$attemptsAllowed'] },
    },
    { $inc: { attemptsUsed: 1 } },
    { new: true },
  );
  if (!claimed) throw ApiError.conflict(CLOSED[link.state()] || 'This test cannot be taken now.');
  const refund = () =>
    RecitationLink.updateOne({ _id: link._id, attemptsUsed: { $gt: 0 } }, { $inc: { attemptsUsed: -1 } });

  try {
    const words = await passageWords(link.passage, { text: true });
    const passage = words.map((w) => ({ verseKey: `${w.surah}:${w.ayah}`, position: w.position, text: w.textUthmani }));
    const result = readRecitation(passage, body.heard, body.peeked);
    const tips = link.tajweed ? readTajweed(passage, result, body.tips) : [];
    const check = await RecitationCheck.create({
      clientId: body.clientId,
      source: 'link',
      link: link._id,
      academy: link.academy,
      by: link.createdBy,
      passage: link.passage,
      mode: link.mode,
      startedAt: body.startedAt,
      seconds: body.seconds,
      expected: result.expected,
      reached: result.reached,
      correct: result.correct,
      accuracy: result.accuracy,
      selfCorrections: result.selfCorrections,
      peeks: result.peeks,
      mistakes: result.mistakes,
      heard: body.heard.map((h) => h.text),
      tips: tips.map(({ verseKey, position, rule, heard, want }) => ({ verseKey, position, rule, heard, want })),
      engine: body.engine,
      status: 'submitted',
    });
    return { check: check.toObject(), link: claimed };
  } catch (e) {
    await refund();
    // Two copies of the same save at once: one got in; hand that one back.
    if (e?.code === 11000) {
      const first = await RecitationCheck.findOne({ clientId: body.clientId }).lean();
      if (first && String(first.link) === String(link._id)) return { check: first, link };
    }
    throw e;
  }
}

/** What the student sees after submitting: the reading, never a grade (none is given yet). */
const studentView = ({ check: c, link }) => ({
  expected: c.expected,
  reached: c.reached,
  correct: c.correct,
  accuracy: c.accuracy,
  mistakes: c.mistakes.map(({ verseKey, position, type }) => ({ verseKey, position, type })),
  tips: c.tips.map(({ verseKey, position, rule, heard, want }) => ({ verseKey, position, rule, heard, want })),
  attemptsLeft: Math.max(0, link.attemptsAllowed - link.attemptsUsed),
});

/* ------------------------------------------------------------------
   Results and the confirm-grade screen
   ------------------------------------------------------------------ */

async function listChecks(user, q) {
  const filter = { ...checkScope(user) };
  if (q.link) filter.link = q.link;
  if (q.source) filter.source = q.source;
  if (q.status) filter.status = q.status;
  return RecitationCheck.find(filter)
    .sort({ createdAt: -1 })
    .limit(200)
    .populate('link', 'studentName externalRef')
    .lean();
}

async function getCheck(user, id) {
  const c = await RecitationCheck.findOne({ _id: id, ...checkScope(user) })
    .populate('link', 'studentName externalRef')
    .lean();
  if (!c) throw ApiError.notFound('Result not found');
  return c;
}

/** The tutor confirms a grade; the tips they dismissed are kept and marked, never deleted. */
async function reviewCheck(user, id, body) {
  const c = await RecitationCheck.findOne({ _id: id, ...checkScope(user) });
  if (!c) throw ApiError.notFound('Result not found');
  const gone = new Set(body.dismissed.map((t) => `${t.verseKey}/${t.position}/${t.rule}`));
  for (const t of c.tips) t.dismissed = gone.has(`${t.verseKey}/${t.position}/${t.rule}`);
  c.review = { grade: body.grade, note: body.note || undefined, by: user._id, at: new Date() };
  c.status = 'reviewed';
  await c.save();
  return RecitationCheck.findById(c._id).populate('link', 'studentName externalRef').lean();
}

/** What a client is shown of a check: no internal ids beyond its own (and its link's). */
const view = (c) => ({
  id: String(c._id),
  source: c.source,
  sessionCode: c.sessionCode,
  link: c.link?._id ? String(c.link._id) : c.link ? String(c.link) : null,
  studentName: c.link?.studentName || '',
  externalRef: c.link?.externalRef || '',
  status: c.status,
  mode: c.mode,
  passage: c.passage,
  startedAt: c.startedAt,
  seconds: c.seconds,
  expected: c.expected,
  reached: c.reached,
  correct: c.correct,
  accuracy: c.accuracy,
  mistakes: c.mistakes,
  selfCorrections: c.selfCorrections ?? null,
  peeks: c.peeks ?? null,
  heard: c.heard || [],
  tips: (c.tips || []).map(({ verseKey, position, rule, heard, want, dismissed }) => ({
    verseKey,
    position,
    rule,
    heard,
    want,
    dismissed: !!dismissed,
  })),
  engine: c.engine || null,
  grade: c.review?.grade || null,
  note: c.review?.note || '',
  at: c.createdAt,
});

module.exports = {
  saveLive,
  listLive,
  createLink,
  listLinks,
  revokeLink,
  resolveLink,
  submitLink,
  studentView,
  listChecks,
  getCheck,
  reviewCheck,
  linkView,
  view,
};
