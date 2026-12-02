/**
 * Resolves the browser used by `npm run test:browser`.
 *
 * `CORE_UX_BROWSER` is the explicit executable path. When it is set, no other
 * location is tried: a missing file fails the run. When it is unset, the
 * lookup searches PATH for Chrome or Chromium, then a few well-known paths.
 * A machine without a browser fails with that prerequisite. Coverage is not skipped.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const PATH_COMMANDS = [
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
    'chrome'
];

const KNOWN_PATHS = [
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/local/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
];

const MISSING = 'No Chrome or Chromium executable found. Browser coverage is required and was not skipped. '
    + 'Install google-chrome or chromium, or set CORE_UX_BROWSER to the executable path, then run npm run test:browser.';

/**
 * @param {string} command
 * @returns {string}
 */
function which(command) {
    try {
        return execFileSync('which', [command], { encoding: 'utf8' }).trim();
    } catch (_) {
        return '';
    }
}

/**
 * @param {{
 *   env?: Record<string, string|undefined>,
 *   exists?: (path: string) => boolean,
 *   lookup?: (command: string) => string
 * }} [options]
 * @returns {string}
 */
export function resolveBrowser({
    env = process.env,
    exists = fs.existsSync,
    lookup = which
} = {}) {
    const explicit = env.CORE_UX_BROWSER;
    if (explicit) {
        if (!exists(explicit)) {
            throw new Error(
                `CORE_UX_BROWSER is set to ${explicit}, but that file does not exist. ${MISSING}`
            );
        }
        return explicit;
    }
    for (const command of PATH_COMMANDS) {
        const found = lookup(command);
        if (found && exists(found)) {
            return found;
        }
    }
    for (const candidate of KNOWN_PATHS) {
        if (exists(candidate)) {
            return candidate;
        }
    }
    throw new Error(MISSING);
}
