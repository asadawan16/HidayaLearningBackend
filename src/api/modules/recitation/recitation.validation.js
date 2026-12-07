const { z } = require('zod');
const { GRADES, MISTAKES } = require('../../../models/RecitationCheck');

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

module.exports = { saveLive, listLive };
