/**
 * Real-browser half of the overlay presentation check.
 *
 * Runs in its own process: the unit-test bootstrap replaces the global Event
 * with linkedom's, and Node's WebSocket then never opens.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBrowser } from './overlay-browser-bin.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @param {unknown} data
 * @returns {string}
 */
function messageText(data) {
    if (typeof data === 'string') {
        return data;
    }
    if (Buffer.isBuffer(data)) {
        return data.toString();
    }
    if (data instanceof ArrayBuffer) {
        return Buffer.from(data).toString();
    }
    return String(data);
}

/**
 * @param {number} port
 * @returns {Promise<string>}
 */
function waitForDebugger(port) {
    const started = Date.now();
    return new Promise((resolve, reject) => {
        const attempt = () => {
            fetch(`http://127.0.0.1:${port}/json/version`)
                .then((response) => response.json())
                .then((body) => resolve(body.webSocketDebuggerUrl))
                .catch(() => {
                    if (Date.now() - started > 8000) {
                        reject(new Error('Chrome DevTools did not open'));
                        return;
                    }
                    setTimeout(attempt, 50);
                });
        };
        attempt();
    });
}

/**
 * @param {WebSocket} socket
 */
function cdp(socket) {
    let nextId = 0;
    /** @type {Map<number, { resolve: (value: unknown) => void, reject: (reason?: unknown) => void }>} */
    const pending = new Map();
    /** @type {Map<string, (params: unknown) => void>} */
    const events = new Map();
    const logs = [];
    socket.addEventListener('message', (event) => {
        const message = JSON.parse(messageText(event.data));
        if (message.id && pending.has(message.id)) {
            const waiter = pending.get(message.id);
            pending.delete(message.id);
            if (message.error) {
                waiter.reject(new Error(message.error.message || 'CDP error'));
            } else {
                waiter.resolve(message.result);
            }
        }
        if (message.method === 'Runtime.consoleAPICalled') {
            logs.push(message.params.args?.map((arg) => arg.value ?? arg.description ?? '').join(' '));
        } else if (message.method === 'Runtime.exceptionThrown') {
            logs.push(message.params.exceptionDetails?.exception?.description
                || message.params.exceptionDetails?.text
                || 'exception');
        }
        if (message.method && events.has(message.method)) {
            events.get(message.method)(message.params);
        }
    });
    return {
        logs,
        /**
         * @param {string} method
         * @param {Record<string, unknown>} [params]
         */
        send(method, params) {
            const id = ++nextId;
            const result = new Promise((resolve, reject) => {
                const timer = setTimeout(() => {
                    pending.delete(id);
                    reject(new Error(`CDP ${method} timed out`));
                }, 8000);
                pending.set(id, {
                    resolve: (value) => {
                        clearTimeout(timer);
                        resolve(value);
                    },
                    reject: (reason) => {
                        clearTimeout(timer);
                        reject(reason);
                    }
                });
            });
            socket.send(JSON.stringify({ id, method, params }));
            return result;
        },
        /**
         * @param {string} method
         * @param {(params: unknown) => void} listener
         */
        once(method, listener) {
            events.set(method, listener);
        }
    };
}

async function main() {
    if (globalThis.Event?.name === 'GlobalEvent') {
        throw new Error('Runner inherited the linkedom Event. Start it without the test bootstrap.');
    }
    const chromePath = resolveBrowser();
    assert.equal(fs.existsSync(path.join(root, 'dist/core-ux.css')), true);

    const server = http.createServer((request, response) => {
        const url = new URL(request.url || '/', 'http://127.0.0.1');
        const filePath = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
        if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
            response.writeHead(404);
            response.end('missing');
            return;
        }
        const types = {
            '.html': 'text/html',
            '.css': 'text/css',
            '.js': 'text/javascript'
        };
        response.writeHead(200, { 'content-type': types[path.extname(filePath)] || 'text/plain' });
        fs.createReadStream(filePath).pipe(response);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'core-ux-overlay-'));
    const debugPort = 9400 + (process.pid % 400);
    const chrome = spawn(chromePath, [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${userData}`,
        '--window-size=1280,800',
        'about:blank'
    ], { stdio: 'ignore', detached: true });

    /**
     * @param {ReturnType<typeof cdp>} session
     * @param {string} expression
     */
    async function evaluate(session, expression) {
        const result = await session.send('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true
        });
        if (result.exceptionDetails) {
            const description = result.exceptionDetails.exception?.description
                || result.result?.description
                || result.exceptionDetails.text;
            throw new Error(description || 'Page evaluation failed');
        }
        return result.result?.value;
    }

    /** @type {ReturnType<typeof cdp>|null} */
    let session = null;
    /** @type {WebSocket|null} */
    let browser = null;
    /** @type {WebSocket|null} */
    let pageSocket = null;
    try {
        const browserSocket = await waitForDebugger(debugPort);
        browser = new WebSocket(browserSocket);
        await new Promise((resolve, reject) => {
            browser.addEventListener('open', resolve, { once: true });
            browser.addEventListener('error', reject, { once: true });
        });
        const browserCdp = cdp(browser);
        const created = await browserCdp.send('Target.createTarget', { url: 'about:blank' });
        const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        const page = targets.find((target) => target.id === created.targetId);
        if (!page?.webSocketDebuggerUrl) {
            throw new Error('Chrome page target is missing');
        }
        pageSocket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
            pageSocket.addEventListener('open', resolve, { once: true });
            pageSocket.addEventListener('error', reject, { once: true });
        });
        session = cdp(pageSocket);
        await session.send('Page.enable');
        await session.send('Runtime.enable');
        await session.send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }]
        });
        const loaded = new Promise((resolve) => {
            session.once('Page.loadEventFired', () => resolve());
        });
        await session.send('Page.navigate', {
            url: `http://127.0.0.1:${port}/tests/fixtures/overlay-presentation.html`
        });
        await Promise.race([
            loaded,
            new Promise((_, reject) => setTimeout(() => reject(new Error('Page load timed out')), 8000))
        ]);
        const ready = await evaluate(session, `new Promise((resolve) => {
            const started = Date.now();
            const tick = () => {
                if (document.documentElement.dataset.overlayLab === 'ready') {
                    resolve(true);
                    return;
                }
                if (Date.now() - started > 5000) {
                    resolve(false);
                    return;
                }
                setTimeout(tick, 20);
            };
            tick();
        })`);
        assert.equal(ready, true);
        const drawerToken = await evaluate(session, `getComputedStyle(document.documentElement).getPropertyValue('--core-overlay-drawer-translate').trim()`);
        assert.equal(drawerToken, '100%');

        const opened = await evaluate(session, `window.overlayLab.open('motion-modal')`);
        assert.equal(opened.open, true);
        assert.equal(opened.hidden, false);
        assert.equal(opened.phase, 'entering');
        assert.equal(opened.activeId, 'modal-field');
        assert.equal(opened.role, 'dialog');
        assert.equal(opened.ariaModal, 'true');
        assert.ok(opened.labelledBy);
        assert.equal(opened.inert, false);
        assert.equal(opened.reduced, false);
        assert.match(opened.backdropAnimation, /core-overlay-backdrop-in/);
        assert.match(opened.surfaceAnimation, /core-overlay-dialog-in/);
        assert.ok(opened.animations.some((animation) => animation.state === 'running'));
        assert.notEqual(opened.surfaceTransform, 'none');
        const openHit = await evaluate(session, `window.overlayLab.centerHit()`);
        assert.equal(openHit.overlayId, 'motion-modal');

        const closed = await evaluate(session, `window.overlayLab.close('motion-modal')`);
        assert.equal(closed.reason, 'escape');
        assert.equal(closed.openDuring, false);
        assert.equal(closed.open, false);
        assert.equal(closed.hidden, false);
        assert.equal(closed.phase, 'leaving');
        assert.equal(closed.inert, true);
        assert.equal(closed.ariaHidden, 'true');
        assert.equal(closed.role, 'presentation');
        assert.equal(closed.ariaModal, null);
        assert.equal(closed.pointerEvents, 'none');
        assert.equal(closed.descendantPointer, 'none');
        assert.equal(closed.activeId, 'trigger');
        assert.equal(closed.overflow, '');
        assert.equal(closed.hit.overlayId, '');
        assert.equal(closed.hit.id, 'page-target');

        const settled = await evaluate(session, `window.overlayLab.settle('motion-modal')`);
        assert.equal(settled.hidden, true);
        assert.equal(settled.phase, null);
        assert.equal(settled.open, false);
        assert.equal(settled.activeId, 'trigger');

        await evaluate(session, `window.overlayLab.open('motion-modal')`);
        await evaluate(session, `window.overlayLab.settle('motion-modal')`);
        const reopened = await evaluate(session, `window.overlayLab.reopenDuringLeave('motion-modal')`);
        assert.equal(reopened.during.open, true);
        assert.equal(reopened.during.hidden, false);
        assert.notEqual(reopened.during.phase, 'leaving');
        assert.ok(reopened.leavingCount >= 1);
        assert.equal(reopened.after.open, true);
        assert.equal(reopened.after.hidden, false, 'a finished leave must not hide the reopened dialog');
        assert.equal(reopened.after.activeId, 'modal-field');

        const denied = await evaluate(session, `window.overlayLab.denyEscape('motion-modal')`);
        assert.equal(denied.open, true);
        assert.equal(denied.hidden, false);
        assert.notEqual(denied.phase, 'leaving');
        assert.equal(denied.activeId, 'modal-field');
        assert.equal(denied.role, 'dialog');

        const rapid = await evaluate(session, `window.overlayLab.rapid('motion-modal')`);
        assert.equal(rapid.open, true);
        assert.equal(rapid.hidden, false);
        assert.equal(rapid.activeId, 'modal-field');
        assert.equal(rapid.role, 'dialog');
        await evaluate(session, `document.getElementById('motion-modal').close()`);

        const panelOpen = await evaluate(session, `window.overlayLab.open('motion-panel')`);
        assert.equal(panelOpen.open, true);
        assert.equal(panelOpen.phase, 'entering');
        assert.match(panelOpen.activeClass, /core-side-panel__close/);
        assert.match(panelOpen.surfaceAnimation, /core-overlay-drawer-in-right/);
        assert.match(panelOpen.backdropAnimation, /core-overlay-backdrop-in/);
        const panelHit = await evaluate(session, `window.overlayLab.centerHit()`);
        assert.equal(panelHit.overlayId, 'motion-panel');
        const panelClose = await evaluate(session, `window.overlayLab.close('motion-panel')`);
        assert.equal(panelClose.reason, 'close');
        assert.equal(panelClose.openDuring, false);
        assert.equal(panelClose.phase, 'leaving');
        assert.equal(panelClose.inert, true);
        assert.equal(panelClose.pointerEvents, 'none');
        assert.equal(panelClose.activeId, 'trigger');
        assert.equal(panelClose.hit.id, 'page-target');
        assert.equal(panelClose.hit.overlayId, '');
        const panelSettled = await evaluate(session, `window.overlayLab.settle('motion-panel')`);
        assert.equal(panelSettled.hidden, true);

        const stacked = await evaluate(session, `window.overlayLab.stack()`);
        assert.equal(stacked.beforeEscape.upper.open, false);
        assert.equal(stacked.beforeEscape.upper.phase, 'leaving');
        assert.equal(stacked.beforeEscape.upper.inert, true);
        assert.equal(stacked.beforeEscape.lower.open, true);
        assert.equal(stacked.beforeEscape.lower.activeId, 'lower-field');
        assert.equal(stacked.beforeEscape.hit.overlayId, 'lower-modal');
        assert.equal(stacked.beforeEscape.lower.overflow, '');
        assert.equal(stacked.afterEscape.lowerOpen, false);
        assert.equal(stacked.afterEscape.upperOpen, false);
        assert.equal(stacked.afterEscape.activeId, 'trigger');

        const immediateEnter = await evaluate(session, `(() => {
            window.overlayLab.focusTrigger();
            document.getElementById('motion-modal').setAttribute('open', '');
            const during = window.overlayLab.snapshot('motion-modal');
            const after = window.overlayLab.immediate('motion-modal');
            return { during, after };
        })()`);
        assert.equal(immediateEnter.during.open, true);
        assert.equal(immediateEnter.during.phase, 'entering');
        assert.equal(immediateEnter.after.open, false);
        assert.equal(immediateEnter.after.hidden, true);
        assert.equal(immediateEnter.after.phase, null);
        assert.equal(immediateEnter.after.events, 0);
        assert.equal(immediateEnter.after.connected, true);
        assert.equal(immediateEnter.after.activeId, 'trigger');

        const immediateLeave = await evaluate(session, `(() => {
            const overlay = document.getElementById('motion-modal');
            window.overlayLab.focusTrigger();
            overlay.setAttribute('open', '');
            let events = 0;
            overlay.addEventListener('core-modal-close', () => { events += 1; });
            overlay.requestClose('escape');
            const during = window.overlayLab.snapshot('motion-modal');
            const after = window.overlayLab.immediate('motion-modal');
            overlay.show();
            const reopened = window.overlayLab.snapshot('motion-modal');
            overlay.close({ immediate: true });
            return { events, during, after, reopened };
        })()`);
        assert.equal(immediateLeave.events, 1);
        assert.equal(immediateLeave.during.phase, 'leaving');
        assert.equal(immediateLeave.during.hidden, false);
        assert.equal(immediateLeave.after.events, 0);
        assert.equal(immediateLeave.after.hidden, true);
        assert.equal(immediateLeave.after.connected, true);
        assert.equal(immediateLeave.reopened.open, true);
        assert.equal(immediateLeave.reopened.hidden, false);
        assert.equal(immediateLeave.reopened.activeId, 'modal-field');

        const nested = await evaluate(session, `window.overlayLab.nested()`);
        assert.equal(nested.opened.nestedInsideOuter, true);
        assert.equal(nested.opened.outer.phase, 'entering');
        assert.match(nested.opened.outer.surfaceAnimation, /core-overlay-dialog-in/);
        assert.match(nested.opened.nested.surfaceAnimation, /core-overlay-dialog-in/);
        assert.equal(nested.opened.nested.activeId, 'nested-field');
        assert.equal(nested.leaving.nestedOpen, true);
        assert.equal(nested.leaving.nestedPhase, 'entering');
        assert.match(nested.leaving.nestedSurfaceAnimation, /core-overlay-dialog-in/);
        assert.match(nested.leaving.outer.surfaceAnimation, /core-overlay-dialog-out/);
        assert.equal(nested.leaving.nestedHidden, false);
        assert.equal(nested.leaving.outer.phase, 'leaving');
        assert.equal(nested.leaving.outer.inert, true);
        assert.equal(nested.leaving.outerContainsNested, true);
        assert.equal(nested.after.outerHidden, true);
        assert.equal(nested.after.nestedOpen, true);
        assert.equal(nested.after.nestedConnected, true);
        await evaluate(session, `document.getElementById('nested-modal').close({ immediate: true })`);

        const consumer = await evaluate(session, `window.overlayLab.consumerAnimation()`);
        assert.equal(consumer.duringLeave, 'running');
        assert.equal(consumer.after, 'running');
        assert.equal(consumer.hidden, true);

        const shortEnter = await evaluate(session, `window.overlayLab.shortEnter()`);
        assert.equal(shortEnter.open, true);
        assert.equal(shortEnter.phase, 'visible');
        assert.equal(shortEnter.hidden, false);
        assert.equal(shortEnter.activeId, 'modal-field');

        await session.send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
        });
        const reducedOpen = await evaluate(session, `window.overlayLab.open('motion-modal')`);
        assert.equal(reducedOpen.reduced, true);
        assert.equal(reducedOpen.open, true);
        assert.equal(reducedOpen.phase, 'visible');
        assert.equal(reducedOpen.activeId, 'modal-field');
        assert.equal(reducedOpen.backdropAnimation, 'none');
        assert.equal(reducedOpen.animations.length, 0);
        const reducedClose = await evaluate(session, `window.overlayLab.close('motion-modal')`);
        assert.equal(reducedClose.hidden, true);
        assert.equal(reducedClose.phase, null);
        assert.equal(reducedClose.activeId, 'trigger');

        const removed = await evaluate(session, `(() => {
            const overlay = document.getElementById('lower-modal');
            overlay.setAttribute('open', '');
            overlay.remove();
            return { connected: overlay.isConnected, open: overlay.hasAttribute('open') };
        })()`);
        assert.equal(removed.connected, false);
    } finally {
        pageSocket?.close();
        browser?.close();
        if (chrome.exitCode == null && chrome.pid) {
            try {
                process.kill(-chrome.pid, 'SIGKILL');
            } catch (_) {
                chrome.kill('SIGKILL');
            }
            await new Promise((resolve) => chrome.once('exit', resolve));
        }
        await new Promise((resolve) => server.close(resolve));
        try {
            fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 40 });
        } catch (_) {
            /* A helper process can keep the profile directory for a moment. */
        }
    }
}

/**
 * @param {{ ok: boolean, error?: string }} message
 */
function report(message) {
    return new Promise((resolve) => {
        if (typeof process.send !== 'function') {
            if (!message.ok) {
                console.error(message.error);
            }
            resolve();
            return;
        }
        process.send(message, () => resolve());
    });
}

main()
    .then(() => report({ ok: true }))
    .catch((error) => {
        process.exitCode = 1;
        return report({ ok: false, error: error?.stack || String(error) });
    })
    .finally(() => process.exit(process.exitCode || 0));
