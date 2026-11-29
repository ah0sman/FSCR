'use strict';

// Offline tests for identifier validation and non-secret Fusion properties parsing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { validateIdentifier } = require('../scripts/resolve_business_rule_destination');
const { parseSafeEnvironment } = require('../scripts/fscr_rest_client');

function writeProperties(contents) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fscr-vblens-props-'));
  const file = path.join(directory, 'fusionEnv.properties');
  fs.writeFileSync(file, contents);
  return { directory, file };
}

function withProperties(contents, callback) {
  const { directory, file } = writeProperties(contents);
  try {
    return callback(file);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

test('validateIdentifier trims and accepts safe Express identifiers', () => {
  assert.equal(validateIdentifier('  validateBusinessRule ', 'Module'), 'validateBusinessRule');
  assert.equal(validateIdentifier('page_one-2', 'Layout'), 'page_one-2');
});

test('validateIdentifier rejects path traversal, leading digits and empty values', () => {
  for (const value of ['../etc', '1page', 'a b', 'a/b', '', null]) {
    assert.throws(() => validateIdentifier(value, 'Owner'), /Owner must be a safe Express identifier/);
  }
});

test('parseSafeEnvironment reads only routing fields and normalizes the origin', () => {
  withProperties([
    'environment=DEV1',
    'restBaseUrl=https://fusion.example.invalid/fscmRestApi/resources',
    'clientId=ignored-value',
    'enableProxy=FALSE',
  ].join('\n'), (file) => {
    const parsed = parseSafeEnvironment(file);
    assert.deepEqual(parsed, {
      environment: 'DEV1',
      enableProxy: false,
      restBaseUrl: 'https://fusion.example.invalid/',
      propertiesPath: path.resolve(file),
    });
    assert.ok(!('clientId' in parsed));
  });
});

test('parseSafeEnvironment defaults enableProxy to true when absent', () => {
  withProperties('environment=DEV1\nrestBaseUrl=https://fusion.example.invalid/\n', (file) => {
    assert.equal(parseSafeEnvironment(file).enableProxy, true);
  });
});

test('parseSafeEnvironment rejects missing fields, bad proxy flags and unsafe URLs', () => {
  withProperties('environment=DEV1\n', (file) => {
    assert.throws(() => parseSafeEnvironment(file), /must define environment and restBaseUrl/);
  });
  withProperties('environment=DEV1\nrestBaseUrl=https://fusion.example.invalid/\nenableProxy=maybe\n', (file) => {
    assert.throws(() => parseSafeEnvironment(file), /enableProxy must be true or false/);
  });
  withProperties('environment=DEV1\nrestBaseUrl=http://fusion.example.invalid/\n', (file) => {
    assert.throws(() => parseSafeEnvironment(file), /HTTPS URL without embedded credentials/);
  });
});
