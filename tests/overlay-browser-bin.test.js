import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveBrowser } from './overlay-browser-bin.mjs';

test('CORE_UX_BROWSER uses that executable and no other', () => {
    let lookedUp = false;
    const resolved = resolveBrowser({
        env: { CORE_UX_BROWSER: '/opt/browsers/chrome' },
        exists: (path) => path === '/opt/browsers/chrome',
        lookup: () => {
            lookedUp = true;
            return '';
        }
    });
    assert.equal(resolved, '/opt/browsers/chrome');
    assert.equal(lookedUp, false);
});

test('a missing CORE_UX_BROWSER path fails instead of searching or skipping', () => {
    assert.throws(
        () => resolveBrowser({
            env: { CORE_UX_BROWSER: '/missing/chrome' },
            exists: () => false,
            lookup: () => '/usr/bin/chromium'
        }),
        /CORE_UX_BROWSER is set to \/missing\/chrome/
    );
});

test('without CORE_UX_BROWSER, the first existing Chrome or Chromium on PATH is used', () => {
    const resolved = resolveBrowser({
        env: {},
        exists: (path) => path === '/usr/bin/chromium',
        lookup: (command) => (command === 'chromium' ? '/usr/bin/chromium' : '')
    });
    assert.equal(resolved, '/usr/bin/chromium');
});

test('a machine without a browser fails with the test:browser prerequisite', () => {
    assert.throws(
        () => resolveBrowser({
            env: {},
            exists: () => false,
            lookup: () => ''
        }),
        /npm run test:browser/
    );
});
