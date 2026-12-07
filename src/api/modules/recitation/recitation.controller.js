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

module.exports = { saveLive, listLive };
