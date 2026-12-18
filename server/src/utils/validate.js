export function asInt(value, { name = "value", min = undefined, max = undefined, allowNull = false } = {}) {
  if (value === null || value === undefined || value === "") {
    if (allowNull) return null;
    throw badRequest(`${name} is required`);
  }
  const n = Number(value);
  if (!Number.isInteger(n)) throw badRequest(`${name} must be an integer`);
  if (min !== undefined && n < min) throw badRequest(`${name} must be >= ${min}`);
  if (max !== undefined && n > max) throw badRequest(`${name} must be <= ${max}`);
  return n;
}

export function asPositiveInt(value, name = "value") {
  return asInt(value, { name, min: 1 });
}

export function asNonNegativeInt(value, name = "value") {
  return asInt(value, { name, min: 0 });
}

export function asString(value, { name = "value", allowNull = false, max = 500 } = {}) {
  if (value === null || value === undefined) {
    if (allowNull) return null;
    throw badRequest(`${name} is required`);
  }
  const s = String(value).trim();
  if (!s && !allowNull) throw badRequest(`${name} is required`);
  if (s.length > max) throw badRequest(`${name} is too long`);
  return s;
}

export function asOptionalString(value, name = "value", max = 500) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  return asString(value, { name, max });
}

export function asEnum(value, allowed, name = "value") {
  const s = asString(value, { name });
  if (!allowed.includes(s)) throw badRequest(`${name} must be one of: ${allowed.join(", ")}`);
  return s;
}

export function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  err.expose = true;
  return err;
}

export function notFound(message) {
  const err = new Error(message);
  err.status = 404;
  err.expose = true;
  return err;
}

export function conflict(message) {
  const err = new Error(message);
  err.status = 409;
  err.expose = true;
  return err;
}

export function forbidden(message) {
  const err = new Error(message);
  err.status = 403;
  err.expose = true;
  return err;
}
