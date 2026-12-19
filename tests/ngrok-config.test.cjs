'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractAuthtokenValue, hasNgrokAuthtoken, classifyNgrokFailure } = require('../scripts/ngrok-config.cjs');

test('detects v3 nested agent authtoken without exposing it', () => {
  const yaml = 'version: "3"\nagent:\n  authtoken: abc123_secret_value\n';
  assert.equal(extractAuthtokenValue(yaml), 'abc123_secret_value');
  assert.equal(hasNgrokAuthtoken(yaml), true);
});

test('detects quoted and inline authtoken values', () => {
  assert.equal(extractAuthtokenValue('version: "3"\nagent:\n  authtoken: "quoted-token"\n'), 'quoted-token');
  assert.equal(extractAuthtokenValue('version: "3"\nagent: { authtoken: inline-token }\n'), 'inline-token');
});

test('ignores missing, empty, placeholder, and commented tokens', () => {
  assert.equal(hasNgrokAuthtoken('version: "3"\nagent: {}\n'), false);
  assert.equal(hasNgrokAuthtoken('# authtoken: commented-out\n'), false);
  assert.equal(hasNgrokAuthtoken('agent:\n  authtoken:\n'), false);
  assert.equal(hasNgrokAuthtoken('agent:\n  authtoken: YOUR_TOKEN\n'), false);
});

test('environment token is accepted without reading it into output', () => {
  assert.equal(hasNgrokAuthtoken('', 'env-secret'), true);
});

test('classifies ngrok authentication failure with actionable local fix', () => {
  const result = classifyNgrokFailure('authentication failed: This ngrok session is not authenticated. ERR_NGROK_4018');
  assert.equal(result.code, 'ERR_NGROK_4018');
  assert.match(result.message, /SET_NGROK_TOKEN\.bat/);
  assert.doesNotMatch(result.message, /env-secret|abc123/);
});

test('classifies active session limit separately', () => {
  const result = classifyNgrokFailure('ERR_NGROK_108 session limit reached');
  assert.equal(result.code, 'ERR_NGROK_108');
});
