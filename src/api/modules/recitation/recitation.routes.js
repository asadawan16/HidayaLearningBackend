const { Router } = require('express');
const validate = require('../../../middlewares/validate');
const { authenticate } = require('../../../middlewares/auth');
const authorize = require('../../../middlewares/authorize');
const ctrl = require('./recitation.controller');
const v = require('./recitation.validation');

const router = Router();
const tutors = authorize('tutor', 'academy_admin', 'admin', 'superadmin');

// The word-by-word test a tutor marks in a live session, saved with its grade.
// No student name: a live test is the session's, on its date.
router.post('/live/:code/checks', authenticate, tutors, validate(v.saveLive), ctrl.saveLive);
router.get('/live/:code/checks', authenticate, tutors, validate(v.listLive), ctrl.listLive);

module.exports = router;
