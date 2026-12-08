const { z } = require('zod');
const { GRADES, MISTAKES } = require('../../../models/RecitationCheck');
const { TAJWEED_REMARKS } = require('../../../rules/recitation');

const verseKey = z.string().regex(/^\d{1,3}:\d{1,3}$/);
const passage = z
  .object({
    surah: z.coerce.number().int().min(1).max(114),
    ayahFrom: z.coerce.number().int().min(1).max(286),
    surahTo: z.coerce.number().int().min(1).max(114).optional(),
    ayahTo: z.coerce.number().int().min(1).max(286),
  })
  .transform((p) => ({ ...p, surahTo: p.surahTo ?? p.surah }))
  .refine((p) => p.surahTo > p.surah || (p.surahTo === p.surah && p.ayahTo >= p.ayahFrom), {
    message: 'The passage ends before it starts',
  })
  // A page of Para 30 can hold four short surahs; twelve is a generous ceiling.
  .refine((p) => p.surahTo - p.surah <= 12, { message: 'A passage spans at most thirteen surahs' });

const code = z.object({ code: z.string().min(4).max(16) });

// The tutor's word-by-word test from a live session, with its grade.
const saveLive = {
  params: code,
  body: z.object({
    clientId: z.string().min(8).max(64),
    passage,
    startedAt: z.coerce.date().optional(),
    seconds: z.coerce.number().int().min(0).max(6 * 3600).optional(),
    // "Stopped here": the last word the student reached, when it was not the end.
    stop: z.object({ verseKey, position: z.coerce.number().int().min(1).max(200) }).nullable().optional(),
    mistakes: z
      .array(z.object({ verseKey, position: z.coerce.number().int().min(1).max(200), type: z.enum(MISTAKES) }))
      .max(2000),
    review: z.object({ grade: z.enum(GRADES), note: z.string().trim().max(1000).optional() }),
  }),
};

const listLive = { params: code };

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const position = z.coerce.number().int().min(1).max(200);

// A tutor makes a test link: the passage, who it is for, how many tries, how long it lasts.
const createLink = {
  body: z.object({
    passage,
    studentName: z.string().trim().max(60).optional(),
    externalRef: z.string().trim().max(60).optional(),
    mode: z.enum(['follow', 'hidden']).default('follow'),
    tajweed: z.boolean().default(true),
    attemptsAllowed: z.coerce.number().int().min(1).max(10).default(1),
    days: z.coerce.number().int().min(1).max(60).default(7),
  }),
};

const linkId = { params: z.object({ id: objectId }) };
const token = { params: z.object({ token: z.string().min(16).max(64) }) };

// The tutor's results: one link's checks, or the live tests, or everything in reach.
const listChecks = {
  query: z.object({
    link: objectId.optional(),
    source: z.enum(['live', 'link']).optional(),
    status: z.enum(['submitted', 'reviewed']).optional(),
  }),
};

const checkId = { params: z.object({ id: objectId }) };

// The confirm-grade screen: the grade, a note, and the tips the tutor dismissed.
const review = {
  params: z.object({ id: objectId }),
  body: z.object({
    grade: z.enum(GRADES),
    note: z.string().trim().max(1000).optional(),
    dismissed: z
      .array(z.object({ verseKey, position, rule: z.enum(TAJWEED_REMARKS) }))
      .max(2000)
      .default([]),
  }),
};

// What the student's device heard on a test link. Never audio: words, times, tips.
const submitLink = {
  params: z.object({ token: z.string().min(16).max(64) }),
  body: z.object({
    clientId: z.string().min(8).max(64),
    startedAt: z.coerce.date().optional(),
    seconds: z.coerce.number().int().min(0).max(4 * 3600).optional(),
    heard: z
      .array(
        z.object({
          text: z.string().max(80),
          t: z.coerce.number().min(0).max(4 * 3600 * 1000),
          p: z.coerce.number().int().min(0).max(100000).optional(),
        }),
      )
      .max(5000),
    peeked: z.array(z.object({ verseKey, position })).max(2000).default([]),
    tips: z
      .array(
        z.object({
          verseKey,
          position,
          rule: z.enum(TAJWEED_REMARKS),
          heard: z.coerce.number().int().min(0).max(12).optional(),
          want: z.coerce.number().int().min(0).max(12).optional(),
        }),
      )
      .max(5000)
      .default([]),
    engine: z
      .object({
        model: z.string().max(80).optional(),
        device: z.string().max(40).optional(),
        dtype: z.string().max(40).optional(),
        msPerSecond: z.coerce.number().min(0).max(1e6).optional(),
        tajweed: z.boolean().optional(),
      })
      .optional(),
  }),
};

module.exports = { saveLive, listLive, createLink, linkId, token, listChecks, checkId, review, submitLink };
