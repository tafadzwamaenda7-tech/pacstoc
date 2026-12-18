import db from "../db/database.js";

export function listUsers() {
  return db.prepare(`
    SELECT id, name, role, initials
    FROM users
    WHERE active = 1
    ORDER BY CASE role WHEN 'manager' THEN 0 WHEN 'controller' THEN 1 ELSE 2 END, name
  `).all();
}

export function getUserById(id) {
  if (!id) return null;
  return db.prepare("SELECT id, name, role, initials, active FROM users WHERE id = ?").get(Number(id)) || null;
}

export function authenticateUser(userId, pin) {
  const row = db.prepare("SELECT id, name, role, initials, active, pin FROM users WHERE id = ?").get(Number(userId));
  if (!row || !row.active) return null;
  if (String(pin ?? "") !== String(row.pin)) return null;
  const { pin: _pin, ...safe } = row;
  return safe;
}

export function getDefaultManager() {
  return db.prepare("SELECT id, name, role, initials, active FROM users WHERE role = 'manager' AND active = 1 ORDER BY id LIMIT 1").get() || null;
}

export function resolveActor(req) {
  const headerId = req.headers["x-user-id"];
  let user = null;
  if (headerId !== undefined && headerId !== null && String(headerId).trim() !== "") {
    user = getUserById(headerId);
    if (!user || !user.active) user = null;
  }
  if (!user) user = getDefaultManager();
  return user;
}

export function attachActor(req, _res, next) {
  req.actor = resolveActor(req);
  next();
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const actor = req.actor || resolveActor(req);
    req.actor = actor;
    if (!actor) return res.status(403).json({ error: "No active user available for this request." });
    if (!allowedRoles.includes(actor.role)) {
      return res.status(403).json({ error: "You do not have permission to perform this action." });
    }
    next();
  };
}
