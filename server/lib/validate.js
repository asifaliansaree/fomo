'use strict';
// Centralised validation. Every route validates its input here before touching data.

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PK = /^(?:\+92|0)3\d{2}[\s-]?\d{7}$/;

class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/** Collects field errors, then throws one 422 with all of them. */
class Checker {
  constructor(body) {
    this.body = body && typeof body === 'object' ? body : {};
    this.errors = {};
  }
  str(key, { min = 0, max = 500, required = true, label = key } = {}) {
    const v = this.body[key];
    const s = typeof v === 'string' ? v.trim() : '';
    if (!s) { if (required) this.errors[key] = `Enter ${label}.`; return s; }
    if (s.length < min) this.errors[key] = `${cap(label)} needs at least ${min} characters.`;
    else if (s.length > max) this.errors[key] = `${cap(label)} can be at most ${max} characters.`;
    return s;
  }
  email(key) {
    const s = this.str(key, { max: 200, label: 'an email' });
    if (s && !EMAIL.test(s)) this.errors[key] = 'Enter an email like name@example.com.';
    return s.toLowerCase();
  }
  phone(key) {
    const s = this.str(key, { max: 20, label: 'a mobile number' });
    if (s && !PHONE_PK.test(s)) this.errors[key] = 'Use a Pakistani mobile number, e.g. 0312 3456789.';
    return s.replace(/[\s-]/g, '');
  }
  /** One box that takes an email or a Pakistani mobile number. Returns { email } or { phone }. */
  contact(key) {
    const s = this.str(key, { max: 200, label: 'your email or mobile number' });
    const c = readContact(s);
    if (s && !c) this.errors[key] = 'Enter an email like name@example.com, or a mobile number like 0312 3456789.';
    return c || {};
  }
  int(key, { min = -Infinity, max = Infinity, label = key } = {}) {
    const n = Number(this.body[key]);
    if (!Number.isInteger(n) || n < min || n > max) { this.errors[key] = `${cap(label)} must be a whole number between ${min} and ${max}.`; return null; }
    return n;
  }
  oneOf(key, values, { label = key } = {}) {
    const v = this.body[key];
    if (!values.includes(v)) { this.errors[key] = `Choose a valid ${label}.`; return null; }
    return v;
  }
  bool(key) { return this.body[key] === true; }
  mustBeTrue(key, message) { if (this.body[key] !== true) this.errors[key] = message; return true; }
  fail(key, message) { this.errors[key] = message; }
  done() {
    if (Object.keys(this.errors).length) throw new HttpError(422, 'invalid_input', 'Some details need fixing.', this.errors);
    return true;
  }
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

/** { email } or { phone } from what someone typed, or null. Phones become 03XXXXXXXXX, so +92 and 0 are the same number. */
function readContact(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.includes('@')) return EMAIL.test(s) ? { email: s.toLowerCase() } : null;
  const digits = s.replace(/[\s-]/g, '');
  return PHONE_PK.test(digits) ? { phone: digits.replace(/^\+92/, '0') } : null;
}

module.exports = { EMAIL, PHONE_PK, readContact, HttpError, Checker };
