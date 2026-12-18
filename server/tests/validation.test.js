import test from "node:test";
import assert from "node:assert/strict";
import { asPositiveInt, asEnum, badRequest } from "../src/utils/validate.js";

test("asPositiveInt accepts positive integers", () => {
  assert.equal(asPositiveInt(5, "qty"), 5);
  assert.equal(asPositiveInt("12", "qty"), 12);
});

test("asPositiveInt rejects invalid values", () => {
  assert.throws(() => asPositiveInt(0, "qty"), /must be >= 1/);
  assert.throws(() => asPositiveInt(-1, "qty"), /must be >= 1/);
  assert.throws(() => asPositiveInt(1.2, "qty"), /must be an integer/);
  assert.throws(() => asPositiveInt("abc", "qty"), /must be an integer/);
});

test("asEnum validates allowed values", () => {
  assert.equal(asEnum("approved", ["recommended", "approved"], "status"), "approved");
  assert.throws(() => asEnum("nope", ["recommended", "approved"], "status"), /must be one of/);
});

test("badRequest marks status and expose", () => {
  const err = badRequest("bad");
  assert.equal(err.status, 400);
  assert.equal(err.expose, true);
});
