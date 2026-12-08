const asyncHandler = require('../../../utils/asyncHandler');
const service = require('./recitation.service');

const saveLive = asyncHandler(async (req, res) => {
  const check = await service.saveLive(req.user, req.params.code, req.body);
  res.status(201).json({ success: true, data: service.view(check) });
});

const listLive = asyncHandler(async (req, res) => {
  const checks = await service.listLive(req.user, req.params.code);
  res.json({ success: true, data: checks.map(service.view) });
});

const createLink = asyncHandler(async (req, res) => {
  const link = await service.createLink(req.user, req.body);
  res.status(201).json({ success: true, data: service.linkView(link) });
});

const listLinks = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.listLinks(req.user) });
});

const revokeLink = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.revokeLink(req.user, req.params.id) });
});

const resolveLink = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await service.resolveLink(req.params.token) });
});

const submitLink = asyncHandler(async (req, res) => {
  const saved = await service.submitLink(req.params.token, req.body);
  res.status(201).json({ success: true, data: service.studentView(saved) });
});

const listChecks = asyncHandler(async (req, res) => {
  const checks = await service.listChecks(req.user, req.query);
  res.json({ success: true, data: checks.map(service.view) });
});

const getCheck = asyncHandler(async (req, res) => {
  res.json({ success: true, data: service.view(await service.getCheck(req.user, req.params.id)) });
});

const reviewCheck = asyncHandler(async (req, res) => {
  res.json({ success: true, data: service.view(await service.reviewCheck(req.user, req.params.id, req.body)) });
});

module.exports = {
  saveLive,
  listLive,
  createLink,
  listLinks,
  revokeLink,
  resolveLink,
  submitLink,
  listChecks,
  getCheck,
  reviewCheck,
};
