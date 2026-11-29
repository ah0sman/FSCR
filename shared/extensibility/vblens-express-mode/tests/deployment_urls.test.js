'use strict';

// Offline tests for deterministic Express Mode deployment URL derivation.
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_UI_PREFIX,
  buildDeploymentSearch,
  buildDeploymentUrl,
  deriveExplicitRouteTarget,
  derivePageId,
  normalizeBaseExtension,
  resolveBaseExtension,
  resolveChangedTargets,
  resolveExplicitRouteTargets,
} = require('../scripts/deployment_urls');

const BASE_URL = 'https://fusion.example.invalid/';
const PAGE_DIR = 'extension1/sources/ui/self/applications/hcmApp/flows/main/pages';

test('normalizeBaseExtension recognizes supported families and prefixed ids', () => {
  assert.equal(normalizeBaseExtension('HCM_Extension'), 'hcm_extension');
  assert.equal(normalizeBaseExtension('acme_fscm_extension'), 'fscm_extension');
  assert.equal(normalizeBaseExtension('unknown_extension'), null);
  assert.equal(normalizeBaseExtension(undefined), null);
});

test('resolveBaseExtension reports a conflict between repository and metadata evidence', () => {
  const conflict = resolveBaseExtension('/work/acme_hcm_extension', 'acme_scm_extension');
  assert.equal(conflict.source, 'conflict');
  assert.equal(conflict.baseExtension, null);
  assert.equal(conflict.uiPrefix, DEFAULT_UI_PREFIX);

  const fromMetadata = resolveBaseExtension('/work/repo', 'acme_cx_extension');
  assert.equal(fromMetadata.baseExtension, 'cx_extension');
  assert.equal(fromMetadata.source, 'extension-id');
});

test('derivePageId strips known page artifact suffixes only', () => {
  assert.equal(derivePageId('main-start-page.json'), 'main-start');
  assert.equal(derivePageId('main-start-page-rules-x.json'), 'main-start');
  assert.equal(derivePageId('main-start-page-chains'), 'main-start');
  assert.equal(derivePageId('README.md'), null);
});

test('resolveChangedTargets deduplicates artifacts of one page into a single target', () => {
  const result = resolveChangedTargets('/work/acme_hcm_extension', 'acme_hcm_extension', [
    `${PAGE_DIR}/main-start-page.json`,
    `${PAGE_DIR}/main-start-page-x.js`,
    'extension1/sources/README.md',
  ]);
  assert.equal(result.targets.length, 1);
  const [target] = result.targets;
  assert.equal(target.key, 'fscmUI/hcmApp/main/main-start');
  assert.deepEqual(target.routeSegments, ['hcmApp', 'main', 'main-start']);
  assert.deepEqual(target.changedFiles, [
    `${PAGE_DIR}/main-start-page-x.js`,
    `${PAGE_DIR}/main-start-page.json`,
  ]);
  assert.equal(result.unresolvedTargets.length, 1);
  assert.match(result.unresolvedTargets[0].reason, /not under a supported UI application path/);
});

test('resolveChangedTargets rejects UI targets other than fscmUI', () => {
  assert.throws(
    () => resolveChangedTargets('/work/repo', null, [], { uiTarget: 'hcmUI' }),
    /UI target must be fscmUI/,
  );
});

test('deriveExplicitRouteTarget requires the /fscmUI/redwood/ prefix', () => {
  const rejected = deriveExplicitRouteTarget('/hcmUI/redwood/app/page');
  assert.equal(rejected.key, undefined);
  assert.match(rejected.reason, /must begin with \/fscmUI\/redwood\//);
});

test('deriveExplicitRouteTarget hashes query context so keys do not expose it', () => {
  const target = deriveExplicitRouteTarget('/fscmUI/redwood/app/flow/page?personId=12345#tab');
  assert.equal(target.routeKey, 'fscmUI/app/flow/page');
  assert.match(target.key, /^fscmUI\/app\/flow\/page#context-[0-9a-f]{16}$/);
  assert.ok(!target.key.includes('12345'));
  assert.equal(target.page, 'page');
  assert.equal(target.flow, 'flow');
  assert.equal(target.suppliedSearch, '?personId=12345');
});

test('resolveExplicitRouteTargets deduplicates identical routes', () => {
  const result = resolveExplicitRouteTargets([
    '/fscmUI/redwood/app/page',
    '/fscmUI/redwood/app/page',
    'not-a-redwood-route',
  ]);
  assert.equal(result.targets.length, 1);
  assert.equal(result.unresolvedTargets.length, 1);
});

test('buildDeploymentSearch replaces only the preview version selector', () => {
  assert.equal(
    buildDeploymentSearch('?a=1&vbdt%3ApreferExtensionVersion=old&b=2', '1.0.1'),
    '?a=1&b=2&vbdt%3ApreferExtensionVersion=1.0.1',
  );
  assert.equal(buildDeploymentSearch('', '2.0'), '?vbdt%3ApreferExtensionVersion=2.0');
});

test('buildDeploymentUrl always uses fscmUI/redwood and encodes route segments', () => {
  const url = buildDeploymentUrl(BASE_URL, {
    routeSegments: ['app', 'page one'],
    suppliedSearch: '?x=1',
    suppliedHash: '#h',
  }, '3.1');
  assert.equal(
    url,
    'https://fusion.example.invalid/fscmUI/redwood/app/page%20one?x=1&vbdt%3ApreferExtensionVersion=3.1#h',
  );
});
