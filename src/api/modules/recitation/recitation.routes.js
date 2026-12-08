const { Router } = require('express');
const validate = require('../../../middlewares/validate');
const { authenticate } = require('../../../middlewares/auth');
const authorize = require('../../../middlewares/authorize');
const { publicLimiter } = require('../../../middlewares/rateLimit');
const ctrl = require('./recitation.controller');
const v = require('./recitation.validation');

const router = Router();
const tutors = authorize('tutor', 'academy_admin', 'admin', 'superadmin');

// The word-by-word test a tutor marks in a live session, saved with its grade.
// No student name: a live test is the session's, on its date.
router.post('/live/:code/checks', authenticate, tutors, validate(v.saveLive), ctrl.saveLive);
router.get('/live/:code/checks', authenticate, tutors, validate(v.listLive), ctrl.listLive);

// Test links: the tutor makes one for a passage and a student; the student recites on it.
router.post('/links', authenticate, tutors, validate(v.createLink), ctrl.createLink);
router.get('/links', authenticate, tutors, ctrl.listLinks);
router.post('/links/:id/revoke', authenticate, tutors, validate(v.linkId), ctrl.revokeLink);

// Public: the student's page reads its link, and sends what the device heard (never audio).
router.get('/t/:token', publicLimiter, validate(v.token), ctrl.resolveLink);
router.post('/t/:token/checks', publicLimiter, validate(v.submitLink), ctrl.submitLink);

// Results (live tests and link tests alike) and the confirm-grade screen.
router.get('/checks', authenticate, tutors, validate(v.listChecks), ctrl.listChecks);
router.get('/checks/:id', authenticate, tutors, validate(v.checkId), ctrl.getCheck);
router.patch('/checks/:id/review', authenticate, tutors, validate(v.review), ctrl.reviewCheck);

module.exports = router;
