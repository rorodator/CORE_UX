import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const runner = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../overlay-presentation-browser-runner.mjs'
);

test('K — real browser presentation, hit testing, focus, and rapid reopen', { timeout: 60000 }, async () => {
    // execArgv must be empty: the parent is started with the linkedom bootstrap,
    // which replaces Event and breaks Node's WebSocket.
    // This file is not part of `npm test`. Run it with `npm run test:browser`.
    // Set CORE_UX_BROWSER to an executable path when Chrome is not on PATH.
    const child = fork(runner, [], {
        execArgv: [],
        stdio: ['ignore', 'inherit', 'inherit', 'ipc']
    });
    const result = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error('Browser runner timed out'));
        }, 55000);
        child.once('message', (message) => {
            clearTimeout(timer);
            resolve(message);
        });
        child.once('exit', (code) => {
            if (code && code !== 0) {
                clearTimeout(timer);
                reject(new Error(`Browser runner exited ${code}`));
            }
        });
    });
    assert.equal(result?.ok, true, result?.error || 'Browser runner failed');
});
