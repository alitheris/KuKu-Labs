// server/utils/guards.js
const { COOKIE, userForToken } = require("./sessions");
const { planInfo, hasEngineAccess, isAdminEmail } = require("./config");

async function attachUser(req, res, next) {
  try {
    const token = req.cookies && req.cookies[COOKIE];
    req.sessionToken = token || null;
    req.user = (await userForToken(token)) || null;
    next();
  } catch (err) {
    next(err);
  }
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Please sign in." });
  next();
}

function requireActivePlan(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Please sign in." });
  if (!planInfo(req.user).active) return res.status(403).json({ error: "Your plan isn't active." });
  next();
}

function requireEngineAccess(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Please sign in." });
  if (!hasEngineAccess(req.user)) return res.status(403).json({ error: "Your plan isn't active." });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: "Please sign in." });
  if (!isAdminEmail(req.user.email)) return res.status(403).json({ error: "Admins only." });
  next();
}

module.exports = { attachUser, requireAuth, requireActivePlan, requireEngineAccess, requireAdmin };
