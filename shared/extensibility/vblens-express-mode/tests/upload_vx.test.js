'use strict';

// Offline tests for the VX upload guards. No request is sent and no real token is used.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  UPLOAD_PATH,
  readCachedAccessToken,
  redactResponse,
  resolveUploadEndpoint,
  validateArchive,
} = require('../scripts/upload_vx');

function withTempDir(callback) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fscr-vblens-test-'));
  try {
    return callback(directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('validateArchive accepts a non-empty regular .vx file', () => {
  withTempDir((directory) => {
    const archive = path.join(directory, 'extension.vx');
    fs.writeFileSync(archive, 'PK');
    assert.deepEqual(validateArchive(archive), { path: archive, size: 2 });
  });
});

test('validateArchive rejects wrong extensions, empty files and symlinks', () => {
  withTempDir((directory) => {
    const zip = path.join(directory, 'extension.zip');
    fs.writeFileSync(zip, 'PK');
    assert.throws(() => validateArchive(zip), /\.vx extension/);

    const empty = path.join(directory, 'empty.vx');
    fs.writeFileSync(empty, '');
    assert.throws(() => validateArchive(empty), /size must be between/);

    const target = path.join(directory, 'real.vx');
    const link = path.join(directory, 'link.vx');
    fs.writeFileSync(target, 'PK');
    fs.symlinkSync(target, link);
    assert.throws(() => validateArchive(link), /non-symlink file/);
  });
});

test('readCachedAccessToken returns an unexpired bearer token', () => {
  withTempDir((directory) => {
    const cache = path.join(directory, 'token.json');
    fs.writeFileSync(cache, JSON.stringify({
      token_type: 'Bearer',
      access_token: 'placeholder-value',
      expires_at: 2_000,
    }));
    assert.equal(readCachedAccessToken(cache, 1_000), 'placeholder-value');
  });
});

test('readCachedAccessToken rejects expired, non-bearer, missing and invalid caches', () => {
  withTempDir((directory) => {
    const cache = path.join(directory, 'token.json');
    const write = (payload) => fs.writeFileSync(cache, typeof payload === 'string' ? payload : JSON.stringify(payload));

    // Expiry within the 60-second skew counts as expired.
    write({ access_token: 'placeholder-value', expires_at: 1_030 });
    assert.throws(() => readCachedAccessToken(cache, 1_000), /expired/);

    write({ token_type: 'MAC', access_token: 'placeholder-value', expires_at: 2_000 });
    assert.throws(() => readCachedAccessToken(cache, 1_000), /Bearer token/);

    write({ expires_at: 2_000 });
    assert.throws(() => readCachedAccessToken(cache, 1_000), /does not contain an access token/);

    write('not json');
    assert.throws(() => readCachedAccessToken(cache, 1_000), /not valid JSON/);

    assert.throws(() => readCachedAccessToken(null), /requires --token-cache/);
  });
});

test('resolveUploadEndpoint pins the HTTPS origin to the fixed upload path', () => {
  const endpoint = resolveUploadEndpoint('https://fusion.example.invalid/some/other/path?q=1');
  assert.equal(endpoint.toString(), `https://fusion.example.invalid${UPLOAD_PATH}`);
  assert.throws(() => resolveUploadEndpoint('http://fusion.example.invalid/'), /HTTPS URL/);
  assert.throws(() => resolveUploadEndpoint('https://user:pw@fusion.example.invalid/'), /embedded credentials/);
});

test('redactResponse masks credential-shaped keys recursively', () => {
  assert.deepEqual(redactResponse({
    status: 'ok',
    access_token: 'x',
    nested: [{ Authorization: 'y', sessionId: 'z', name: 'keep' }],
  }), {
    status: 'ok',
    access_token: '[redacted]',
    nested: [{ Authorization: '[redacted]', sessionId: '[redacted]', name: 'keep' }],
  });
});
