import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../components/core-modal/core-modal.js';
import '../components/core-side-panel/core-side-panel.js';

let focusedElement = null;
Object.defineProperty(document, 'activeElement', {
    configurable: true,
    get: () => focusedElement
});
HTMLElement.prototype.focus = function focus() {
    focusedElement = this;
};
HTMLElement.prototype.blur = function blur() {
    if (focusedElement === this) {
        focusedElement = null;
    }
};

/** @type {'running' | 'missing' | 'events' | 'finished'} */
let animationMode = 'running';
let reducedMotion = false;
const motionListeners = new Set();
let motionAdds = 0;
let motionRemoves = 0;

/** @type {Array<{ element: HTMLElement, phase: string, playState: string, resolve: () => void, reject: (reason?: unknown) => void }>} */
const animationRecords = [];

window.matchMedia = (query) => ({
    get matches() {
        return query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false;
    },
    addEventListener(type, listener) {
        if (type === 'change') {
            motionAdds += 1;
            motionListeners.add(listener);
        }
    },
    removeEventListener(type, listener) {
        if (type === 'change') {
            motionRemoves += 1;
            motionListeners.delete(listener);
        }
    }
});

/**
 * @param {boolean} value
 */
function setReducedMotion(value) {
    reducedMotion = value;
    for (const listener of [...motionListeners]) {
        listener({ matches: value });
    }
}

/**
 * @param {HTMLElement} element
 * @param {string} phase
 * @returns {string}
 */
function ownedAnimationName(element, phase) {
    const leaving = phase === 'leaving';
    if (element.matches('.core-modal-backdrop, .core-side-panel-backdrop')) {
        return leaving ? 'core-overlay-backdrop-out' : 'core-overlay-backdrop-in';
    }
    if (element.matches('.core-side-panel')) {
        return leaving ? 'core-overlay-drawer-out-right' : 'core-overlay-drawer-in-right';
    }
    return leaving ? 'core-overlay-dialog-out' : 'core-overlay-dialog-in';
}

/**
 * @param {HTMLElement} element
 * @returns {boolean}
 */
function isOwnedLayer(element) {
    return element.matches('.core-modal-backdrop, .core-modal, .core-side-panel-backdrop, .core-side-panel');
}

/**
 * @param {HTMLElement} element
 * @param {'animationend' | 'animationcancel'} type
 * @param {string} animationName
 * @returns {Event}
 */
function ownedAnimationEvent(element, type, animationName) {
    const event = new document.defaultView.Event(type, { bubbles: true });
    Object.defineProperty(event, 'target', { value: element });
    Object.defineProperty(event, 'animationName', { value: animationName });
    return event;
}

HTMLElement.prototype.getAnimations = function getAnimations() {
    if (animationMode === 'missing' || animationMode === 'events') {
        return [];
    }
    const phaseHost = this.closest?.('[data-core-overlay-phase]');
    const phase = phaseHost?.getAttribute('data-core-overlay-phase');
    if (phase !== 'entering' && phase !== 'leaving') {
        return [];
    }
    if (!isOwnedLayer(this)) {
        return [];
    }
    if (animationMode === 'finished') {
        return [{
            animationName: ownedAnimationName(this, phase),
            playState: 'finished',
            finished: Promise.resolve(),
            cancel() {}
        }];
    }
    const existing = animationRecords.find((record) => (
        record.element === this && record.phase === phase && record.playState === 'running'
    ));
    if (existing) {
        return [existing.animation];
    }
    let resolveFinish = () => {};
    let rejectFinish = () => {};
    const finished = new Promise((resolve, reject) => {
        resolveFinish = resolve;
        rejectFinish = reject;
    });
    const record = {
        element: this,
        phase,
        playState: 'running',
        resolve: resolveFinish,
        reject: rejectFinish,
        animation: null
    };
    const animation = {
        animationName: ownedAnimationName(this, phase),
        get playState() {
            return record.playState;
        },
        finished,
        cancel() {
            if (record.playState !== 'running') {
                return;
            }
            record.playState = 'idle';
            record.reject(new Error('abort'));
        }
    };
    record.animation = animation;
    animationRecords.push(record);
    return [animation];
};

/**
 * @param {string} phase
 * @returns {typeof animationRecords}
 */
function runningRecords(phase) {
    return animationRecords.filter((record) => record.phase === phase && record.playState === 'running');
}

/**
 * @param {string} phase
 */
async function finishPhase(phase) {
    const pending = runningRecords(phase);
    for (const record of pending) {
        record.playState = 'finished';
        record.resolve();
    }
    // Animation completion is a short promise chain. A timer turn flushes it.
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    return pending.length;
}

/**
 * @param {number} [count]
 */
async function frames(count = 2) {
    for (let index = 0; index < count; index += 1) {
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
    }
}

/**
 * @param {HTMLElement} overlay
 * @param {{ enter?: string, leave?: string, backdropEnter?: string, backdropLeave?: string, surfaceEnter?: string, surfaceLeave?: string }} [durations]
 */
function enableMotion(overlay, durations = {}) {
    overlay.style.setProperty('--core-overlay-enter-duration', durations.enter ?? '240ms');
    overlay.style.setProperty('--core-overlay-leave-duration', durations.leave ?? '240ms');
    if (durations.backdropEnter != null) {
        overlay.style.setProperty('--core-overlay-backdrop-enter-duration', durations.backdropEnter);
    }
    if (durations.backdropLeave != null) {
        overlay.style.setProperty('--core-overlay-backdrop-leave-duration', durations.backdropLeave);
    }
    if (durations.surfaceEnter != null) {
        overlay.style.setProperty('--core-overlay-surface-enter-duration', durations.surfaceEnter);
    }
    if (durations.surfaceLeave != null) {
        overlay.style.setProperty('--core-overlay-surface-leave-duration', durations.surfaceLeave);
    }
}

/**
 * @param {HTMLElement} overlay
 * @returns {HTMLElement}
 */
function hostOf(overlay) {
    return overlay.querySelector('.core-modal-host, .core-side-panel-host');
}

/**
 * @param {HTMLElement} overlay
 * @returns {HTMLElement}
 */
function surfaceOf(overlay) {
    return overlay.querySelector(':scope > .core-modal-host > .core-modal, :scope > .core-side-panel-host > .core-side-panel');
}

/**
 * @param {{ tag?: string, title?: string, content?: string, attrs?: string }} [options]
 */
function mount({
    tag = 'core-modal',
    title = 'Dialog title',
    content = '<input id="name"><button id="stay" type="button">Stay</button>',
    attrs = ''
} = {}) {
    animationRecords.length = 0;
    animationMode = 'running';
    reducedMotion = false;
    document.body.replaceChildren();
    focusedElement = null;
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';

    const trigger = document.createElement('button');
    trigger.id = 'trigger';
    trigger.textContent = 'Open';
    document.body.appendChild(trigger);
    trigger.focus();

    const holder = document.createElement('div');
    holder.innerHTML = `<${tag} title="${title}" ${attrs}>${content}</${tag}>`;
    const overlay = holder.firstElementChild;
    document.body.appendChild(overlay);
    return { overlay, trigger };
}

/**
 * @param {string} type
 * @param {{ key?: string }} [properties]
 */
function dispatchDocument(type, properties = {}) {
    const event = new document.defaultView.Event(type, { bubbles: true, cancelable: true });
    Object.entries(properties).forEach(([name, value]) => {
        Object.defineProperty(event, name, { value });
    });
    document.dispatchEvent(event);
    return event;
}

test('A — without motion config, open and close stay instant', () => {
    const { overlay, trigger } = mount();
    const host = hostOf(overlay);

    overlay.show();
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(document.activeElement, overlay.querySelector('#name'));
    assert.equal(animationRecords.length, 0);

    overlay.close();
    assert.equal(overlay.open, false);
    assert.equal(host.hasAttribute('hidden'), true);
    assert.equal(host.hasAttribute('data-core-overlay-phase'), false);
    assert.equal(host.hasAttribute('inert'), false);
    assert.equal(document.activeElement, trigger);
    assert.equal(document.body.style.overflow, '');
});

test('B — functional open and focus are immediate while presentation is still entering', async () => {
    const { overlay } = mount();
    enableMotion(overlay);
    const host = hostOf(overlay);

    overlay.setAttribute('open', '');

    assert.equal(overlay.open, true);
    assert.equal(document.activeElement, overlay.querySelector('#name'));
    assert.equal(host.hasAttribute('hidden'), false);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'entering');
    assert.equal(surfaceOf(overlay).getAttribute('role'), 'dialog');
    assert.equal(surfaceOf(overlay).getAttribute('aria-modal'), 'true');
    assert.equal(host.hasAttribute('inert'), false);

    await frames();
    assert.ok(runningRecords('entering').length >= 1);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'entering');
    assert.equal(document.activeElement, overlay.querySelector('#name'));

    await finishPhase('entering');
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(overlay.open, true);
    assert.equal(document.activeElement, overlay.querySelector('#name'));
});

test('C — functional close, notification, and focus restore do not wait for the exit', async () => {
    const { overlay, trigger } = mount();
    enableMotion(overlay);
    const host = hostOf(overlay);
    const surface = surfaceOf(overlay);
    /** @type {object|null} */
    let duringClose = null;
    overlay.addEventListener('core-modal-close', (event) => {
        duringClose = {
            reason: event.detail.reason,
            open: overlay.hasAttribute('open'),
            hidden: host.hasAttribute('hidden'),
            phase: host.getAttribute('data-core-overlay-phase'),
            focused: document.activeElement?.id || null,
            inert: host.hasAttribute('inert'),
            ariaHidden: host.getAttribute('aria-hidden'),
            role: surface.getAttribute('role'),
            ariaModal: surface.hasAttribute('aria-modal')
        };
    });

    overlay.show();
    await frames();
    overlay.requestClose('escape');

    assert.deepEqual(duringClose, {
        reason: 'escape',
        open: false,
        hidden: false,
        phase: 'leaving',
        focused: 'trigger',
        inert: true,
        ariaHidden: 'true',
        role: 'presentation',
        ariaModal: false
    });
    assert.equal(document.activeElement, trigger);
    assert.equal(host.style.pointerEvents, 'none');
    assert.equal(overlay.open, false);

    overlay.requestClose('escape');
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'leaving');

    await frames();
    assert.ok(runningRecords('leaving').length >= 1);
    await finishPhase('leaving');

    assert.equal(host.hasAttribute('hidden'), true);
    assert.equal(host.hasAttribute('data-core-overlay-phase'), false);
    assert.equal(host.hasAttribute('inert'), false);
    assert.equal(host.hasAttribute('aria-hidden'), false);
    assert.equal(surface.getAttribute('role'), 'dialog');
    assert.equal(surface.getAttribute('aria-modal'), 'true');
    assert.equal(document.activeElement, trigger);
});

test('D — close during entry and reopen during exit ignore stale completions', async () => {
    const { overlay } = mount();
    enableMotion(overlay);
    const host = hostOf(overlay);

    overlay.show();
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'entering');
    overlay.show();
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'entering');

    await frames();
    const enterRecords = runningRecords('entering').slice();
    overlay.close();
    assert.equal(overlay.open, false);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'leaving');
    assert.equal(host.hasAttribute('hidden'), false);

    for (const record of enterRecords) {
        record.playState = 'finished';
        record.resolve();
    }
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'leaving', 'stale enter must not settle visible or hidden');
    assert.equal(host.hasAttribute('hidden'), false);

    await frames();
    const leaveRecords = runningRecords('leaving').slice();
    assert.ok(leaveRecords.length >= 1);
    overlay.show();
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'entering');
    assert.equal(host.hasAttribute('inert'), false);
    assert.equal(surfaceOf(overlay).getAttribute('role'), 'dialog');
    assert.equal(document.activeElement, overlay.querySelector('#name'));

    for (const record of leaveRecords) {
        record.playState = 'finished';
        record.resolve();
    }
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false, 'stale leave must not hide the reopened overlay');
    assert.notEqual(host.getAttribute('data-core-overlay-phase'), 'leaving');

    await frames();
    await finishPhase('entering');
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(host.hasAttribute('hidden'), false);
});

test('D — repeated close does not queue another exit', async () => {
    const { overlay } = mount();
    enableMotion(overlay);
    const closes = [];
    overlay.addEventListener('core-modal-close', () => closes.push('close'));
    overlay.show();
    await frames();
    assert.equal(overlay.requestClose('close'), true);
    assert.equal(overlay.requestClose('close'), false);
    overlay.close();
    assert.deepEqual(closes, ['close']);
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'leaving');
});

test('D — structural re-render drops in-flight motion and does not hide a reopened tree', async () => {
    const { overlay } = mount();
    enableMotion(overlay);
    overlay.show();
    const field = overlay.querySelector('#name');
    field.focus();
    await frames();
    const enterRecords = runningRecords('entering').slice();

    overlay.render();

    const host = hostOf(overlay);
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(document.activeElement, overlay.querySelector('#name'));
    assert.notEqual(document.activeElement, field);

    for (const record of enterRecords) {
        record.playState = 'finished';
        record.resolve();
    }
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false);
});

test('E — a denied close starts no exit and keeps focus', async () => {
    const { overlay, trigger } = mount();
    enableMotion(overlay);
    const host = hostOf(overlay);
    const closes = [];
    overlay.addEventListener('core-modal-request-close', (event) => event.preventDefault());
    overlay.addEventListener('core-modal-close', () => closes.push('close'));
    overlay.show();
    await frames();
    await finishPhase('entering');

    dispatchDocument('keydown', { key: 'Escape' });

    assert.deepEqual(closes, []);
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(host.hasAttribute('inert'), false);
    assert.equal(runningRecords('leaving').length, 0);
    assert.notEqual(document.activeElement, trigger);
    assert.ok(surfaceOf(overlay).contains(document.activeElement));
});

test('F — a leaving overlay leaves focus, Escape, and scroll-lock to the overlay that is still open', async () => {
    const { overlay: lower } = mount({ content: '<input id="lower-name">' });
    enableMotion(lower);
    const upperHolder = document.createElement('div');
    upperHolder.innerHTML = '<core-modal id="upper" title="Upper"><input id="upper-name"></core-modal>';
    const upper = upperHolder.firstElementChild;
    document.body.appendChild(upper);
    enableMotion(upper);

    const lowerCloses = [];
    const upperCloses = [];
    lower.addEventListener('core-modal-close', () => lowerCloses.push('close'));
    upper.addEventListener('core-modal-close', () => upperCloses.push('close'));

    lower.show();
    const lowerField = lower.querySelector('#lower-name');
    upper.show();
    assert.equal(document.activeElement, upper.querySelector('#upper-name'));

    upper.requestClose('escape');

    assert.deepEqual(upperCloses, ['close']);
    assert.deepEqual(lowerCloses, []);
    assert.equal(upper.open, false);
    assert.equal(lower.open, true);
    assert.equal(hostOf(upper).getAttribute('data-core-overlay-phase'), 'leaving');
    assert.equal(hostOf(upper).hasAttribute('inert'), true);
    assert.equal(hostOf(upper).style.pointerEvents, 'none');
    assert.equal(hostOf(lower).hasAttribute('hidden'), false);
    assert.equal(document.activeElement, lowerField);
    assert.equal(document.body.style.overflow, '');
    assert.equal(document.documentElement.style.overflow, '');

    upper.querySelector('[data-core-modal-backdrop]').dispatchEvent(
        new document.defaultView.Event('click', { bubbles: true, cancelable: true })
    );
    assert.deepEqual(upperCloses, ['close']);

    dispatchDocument('keydown', { key: 'Escape' });
    assert.deepEqual(lowerCloses, ['close']);
    assert.deepEqual(upperCloses, ['close']);
    assert.equal(lower.open, false);
    assert.equal(document.activeElement.id, 'trigger');
});

test('G — disconnect during entry or exit drops motion listeners', async () => {
    const addsBefore = motionAdds;
    const removesBefore = motionRemoves;
    const { overlay } = mount();
    enableMotion(overlay);
    overlay.show();
    assert.ok(motionAdds > addsBefore);

    const originalAdd = document.addEventListener;
    const originalRemove = document.removeEventListener;
    const keyListeners = new Set();
    document.addEventListener = function addEventListener(type, listener, options) {
        if (type === 'keydown') {
            keyListeners.add(listener);
        }
        return originalAdd.call(this, type, listener, options);
    };
    document.removeEventListener = function removeEventListener(type, listener, options) {
        if (type === 'keydown') {
            keyListeners.delete(listener);
        }
        return originalRemove.call(this, type, listener, options);
    };

    try {
        const leaving = mount();
        enableMotion(leaving.overlay);
        leaving.overlay.show();
        assert.equal(keyListeners.size, 1);
        leaving.overlay.close();
        assert.equal(keyListeners.size, 0);
        assert.equal(hostOf(leaving.overlay).getAttribute('data-core-overlay-phase'), 'leaving');
        const removesAtLeave = motionRemoves;
        leaving.overlay.remove();
        assert.ok(motionRemoves > removesAtLeave);
        await frames();
        assert.equal(leaving.overlay.isConnected, false);
    } finally {
        document.addEventListener = originalAdd;
        document.removeEventListener = originalRemove;
    }

    const entering = mount();
    enableMotion(entering.overlay);
    entering.overlay.show();
    const removesAtEnter = motionRemoves;
    entering.overlay.remove();
    assert.ok(motionRemoves > removesAtEnter);
    await frames();

    const next = mount();
    next.overlay.show();
    assert.equal(next.overlay.open, true);
    assert.equal(hostOf(next.overlay).hasAttribute('hidden'), false);
    assert.equal(document.activeElement, next.overlay.querySelector('#name'));
});

test('H — reduced motion and a runtime preference change skip transitions', async () => {
    const { overlay, trigger } = mount();
    enableMotion(overlay);
    setReducedMotion(true);

    overlay.show();
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(animationRecords.length, 0);
    assert.equal(document.activeElement.id, 'name');
    overlay.close();
    assert.equal(hostOf(overlay).hasAttribute('hidden'), true);
    assert.equal(document.activeElement, trigger);

    setReducedMotion(false);
    overlay.show();
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'entering');
    setReducedMotion(true);
    assert.equal(overlay.open, true);
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(hostOf(overlay).hasAttribute('hidden'), false);

    setReducedMotion(false);
    overlay.close();
    overlay.show();
    await frames();
    await finishPhase('entering');
    overlay.close();
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'leaving');
    setReducedMotion(true);
    assert.equal(hostOf(overlay).hasAttribute('hidden'), true);
    assert.equal(overlay.open, false);
    assert.equal(document.activeElement, trigger);
});

test('I — missing, cancelled, and unsupported animations still settle', async () => {
    const missing = mount();
    enableMotion(missing.overlay);
    animationMode = 'missing';
    missing.overlay.show();
    assert.equal(hostOf(missing.overlay).getAttribute('data-core-overlay-phase'), 'entering');
    await frames(3);
    assert.equal(hostOf(missing.overlay).getAttribute('data-core-overlay-phase'), 'visible');
    missing.overlay.close();
    assert.equal(hostOf(missing.overlay).getAttribute('data-core-overlay-phase'), 'leaving');
    await frames(3);
    assert.equal(hostOf(missing.overlay).hasAttribute('hidden'), true);

    const cancelled = mount();
    enableMotion(cancelled.overlay);
    cancelled.overlay.show();
    await frames();
    const enter = runningRecords('entering').slice();
    assert.ok(enter.length >= 1);
    for (const record of enter) {
        record.animation.cancel();
    }
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    assert.equal(cancelled.overlay.open, true);
    assert.equal(hostOf(cancelled.overlay).getAttribute('data-core-overlay-phase'), 'visible');

    cancelled.overlay.close();
    await frames();
    const leave = runningRecords('leaving').slice();
    for (const record of leave) {
        record.animation.cancel();
    }
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    assert.equal(hostOf(cancelled.overlay).hasAttribute('hidden'), true);

    const previousGetAnimations = HTMLElement.prototype.getAnimations;
    delete HTMLElement.prototype.getAnimations;
    try {
        const unsupported = mount();
        enableMotion(unsupported.overlay);
        unsupported.overlay.show();
        await frames(3);
        assert.equal(unsupported.overlay.open, true);
        assert.equal(hostOf(unsupported.overlay).getAttribute('data-core-overlay-phase'), 'visible');
        assert.equal(document.activeElement.id, 'name');
        unsupported.overlay.close();
        await frames(3);
        assert.equal(unsupported.overlay.open, false);
        assert.equal(hostOf(unsupported.overlay).hasAttribute('hidden'), true);
    } finally {
        HTMLElement.prototype.getAnimations = previousGetAnimations;
    }
});

test('I — a declared CSS animation completes on animationend or animationcancel', async () => {
    const { overlay } = mount();
    enableMotion(overlay);
    animationMode = 'events';
    const original = window.getComputedStyle;
    window.getComputedStyle = (element) => ({
        display: '',
        visibility: 'visible',
        animationDuration: '240ms',
        get animationName() {
            const phase = element.closest?.('[data-core-overlay-phase]')?.getAttribute('data-core-overlay-phase');
            if (phase !== 'entering' && phase !== 'leaving') {
                return 'none';
            }
            if (element.matches('.core-modal-backdrop, .core-side-panel-backdrop')) {
                return phase === 'entering' ? 'core-overlay-backdrop-in' : 'core-overlay-backdrop-out';
            }
            if (element.matches('.core-modal, .core-side-panel')) {
                return phase === 'entering' ? 'core-overlay-dialog-in' : 'core-overlay-dialog-out';
            }
            return 'none';
        },
        getPropertyValue(name) {
            let current = element;
            while (current) {
                const value = current.style?.getPropertyValue?.(name)?.trim();
                if (value) {
                    return value;
                }
                current = current.parentElement;
            }
            return '';
        }
    });

    try {
        overlay.show();
        await frames();
        assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'entering');
        const backdrop = overlay.querySelector('.core-modal-backdrop');
        const surface = surfaceOf(overlay);
        backdrop.dispatchEvent(ownedAnimationEvent(
            backdrop,
            'animationcancel',
            'core-overlay-backdrop-in'
        ));
        surface.dispatchEvent(ownedAnimationEvent(
            surface,
            'animationend',
            'core-overlay-dialog-in'
        ));
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
        assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'visible');

        overlay.close();
        await frames();
        assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'leaving');
        const leavingSurface = surfaceOf(overlay);
        overlay.querySelector('.core-modal-backdrop').dispatchEvent(ownedAnimationEvent(
            /** @type {HTMLElement} */ (overlay.querySelector('.core-modal-backdrop')),
            'animationend',
            'core-overlay-backdrop-out'
        ));
        leavingSurface.dispatchEvent(ownedAnimationEvent(
            leavingSurface,
            'animationend',
            'core-overlay-dialog-out'
        ));
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
        assert.equal(hostOf(overlay).hasAttribute('hidden'), true);
    } finally {
        if (original) {
            window.getComputedStyle = original;
        } else {
            delete window.getComputedStyle;
        }
        animationMode = 'running';
    }
});

test('fallback animation events ignore bubbled consumer animations', async () => {
    const { overlay } = mount();
    enableMotion(overlay);
    animationMode = 'events';
    const originalGetAnimations = HTMLElement.prototype.getAnimations;
    delete HTMLElement.prototype.getAnimations;
    const original = window.getComputedStyle;
    window.getComputedStyle = (element) => ({
        display: '',
        visibility: 'visible',
        animationDuration: '240ms',
        get animationName() {
            const phase = element.closest?.('[data-core-overlay-phase]')?.getAttribute('data-core-overlay-phase');
            return phase === 'leaving' ? 'core-overlay-dialog-out' : 'core-overlay-dialog-in';
        },
        getPropertyValue() {
            return '';
        }
    });

    try {
        overlay.show();
        await finishPhase('entering');
        overlay.close();
        await frames();
        assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'leaving');
        const surface = surfaceOf(overlay);
        const child = document.createElement('motion-child');
        surface.appendChild(child);
        child.dispatchEvent(ownedAnimationEvent(child, 'animationend', 'consumer-spin'));
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
        assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'leaving');
        surface.dispatchEvent(ownedAnimationEvent(surface, 'animationend', 'consumer-spin'));
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
        assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'leaving');
        const backdrop = overlay.querySelector('.core-modal-backdrop');
        backdrop.dispatchEvent(ownedAnimationEvent(
            /** @type {HTMLElement} */ (backdrop),
            'animationend',
            'core-overlay-backdrop-out'
        ));
        surface.dispatchEvent(ownedAnimationEvent(surface, 'animationend', 'core-overlay-dialog-out'));
        await new Promise((resolve) => {
            setTimeout(resolve, 0);
        });
        assert.equal(hostOf(overlay).hasAttribute('hidden'), true);
    } finally {
        if (originalGetAnimations) {
            HTMLElement.prototype.getAnimations = originalGetAnimations;
        } else {
            delete HTMLElement.prototype.getAnimations;
        }
        if (original) {
            window.getComputedStyle = original;
        } else {
            delete window.getComputedStyle;
        }
        animationMode = 'running';
    }
});

test('J — core-side-panel keeps the same immediate functional contract', async () => {
    const { overlay, trigger } = mount({
        tag: 'core-side-panel',
        content: '<button id="panel-action" type="button">Go</button>'
    });
    const host = hostOf(overlay);
    const closes = [];
    overlay.addEventListener('core-side-panel-close', (event) => {
        closes.push({
            reason: event.detail.reason,
            open: overlay.hasAttribute('open'),
            hidden: host.hasAttribute('hidden'),
            phase: host.getAttribute('data-core-overlay-phase'),
            focusedId: document.activeElement?.id || null
        });
    });

    overlay.setAttribute('open', '');
    assert.equal(host.hasAttribute('hidden'), false);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(document.activeElement, overlay.querySelector('[data-core-side-panel-close]'));
    assert.equal(animationRecords.length, 0);

    overlay.removeAttribute('open');
    assert.equal(host.hasAttribute('hidden'), true);
    assert.equal(document.activeElement, trigger);
    assert.deepEqual(closes, []);

    enableMotion(overlay, { backdropLeave: '0ms', surfaceLeave: '240ms', leave: '240ms' });
    overlay.setAttribute('open', '');
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'entering');
    assert.equal(document.activeElement, overlay.querySelector('[data-core-side-panel-close]'));
    await frames();
    await finishPhase('entering');

    overlay.querySelector('[data-core-side-panel-close]').dispatchEvent(
        new document.defaultView.Event('click', { bubbles: true, cancelable: true })
    );
    assert.equal(closes.length, 1);
    assert.equal(closes[0].reason, 'close');
    assert.equal(closes[0].open, false);
    assert.equal(closes[0].hidden, false);
    assert.equal(closes[0].phase, 'leaving');
    assert.equal(closes[0].focusedId, 'trigger');
    assert.equal(host.hasAttribute('inert'), true);
    assert.equal(surfaceOf(overlay).getAttribute('role'), 'presentation');
    assert.equal(document.activeElement, trigger);

    overlay.querySelector('[data-core-side-panel-backdrop]').dispatchEvent(
        new document.defaultView.Event('click', { bubbles: true, cancelable: true })
    );
    assert.equal(closes.length, 1);

    await frames();
    const leaveRecords = runningRecords('leaving').slice();
    assert.ok(leaveRecords.length >= 1);
    overlay.setAttribute('open', '');
    for (const record of leaveRecords) {
        record.playState = 'finished';
        record.resolve();
    }
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    assert.equal(overlay.hasAttribute('open'), true);
    assert.equal(host.hasAttribute('hidden'), false);

    overlay.removeAttribute('open');
    overlay.remove();
    await frames();
    assert.equal(overlay.isConnected, false);
});

test('immediate close hides during entry and during leave without a second notification', async () => {
    const { overlay, trigger } = mount();
    enableMotion(overlay);
    const host = hostOf(overlay);
    const reasons = [];
    overlay.addEventListener('core-modal-close', (event) => {
        reasons.push(event.detail.reason);
    });

    overlay.show();
    await frames();
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'entering');
    overlay.close({ immediate: true });
    assert.equal(overlay.open, false);
    assert.equal(overlay.isConnected, true);
    assert.equal(host.hasAttribute('hidden'), true);
    assert.equal(host.hasAttribute('data-core-overlay-phase'), false);
    assert.equal(host.hasAttribute('inert'), false);
    assert.equal(document.activeElement, trigger);
    assert.deepEqual(reasons, []);

    overlay.show();
    await frames();
    await finishPhase('entering');
    overlay.requestClose('escape');
    assert.equal(reasons.length, 1);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'leaving');
    assert.equal(host.hasAttribute('hidden'), false);
    overlay.close({ immediate: true });
    assert.equal(reasons.length, 1);
    assert.equal(overlay.open, false);
    assert.equal(overlay.isConnected, true);
    assert.equal(host.hasAttribute('hidden'), true);
    assert.equal(document.activeElement, trigger);

    overlay.show();
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false);
    assert.equal(document.activeElement, overlay.querySelector('#name'));
    await frames();
    const stale = animationRecords.filter((record) => record.phase === 'leaving');
    for (const record of stale) {
        record.playState = 'finished';
        record.resolve();
    }
    await new Promise((resolve) => {
        setTimeout(resolve, 0);
    });
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false);
});

test('immediate close on a side panel keeps the instance and does not repeat the close event', async () => {
    const { overlay, trigger } = mount({
        tag: 'core-side-panel',
        content: '<button id="panel-action" type="button">Go</button>'
    });
    enableMotion(overlay);
    const host = hostOf(overlay);
    let closes = 0;
    overlay.addEventListener('core-side-panel-close', () => {
        closes += 1;
    });

    overlay.setAttribute('open', '');
    await frames();
    overlay.querySelector('[data-core-side-panel-close]').dispatchEvent(
        new document.defaultView.Event('click', { bubbles: true, cancelable: true })
    );
    assert.equal(closes, 1);
    assert.equal(host.getAttribute('data-core-overlay-phase'), 'leaving');
    overlay.close({ immediate: true });
    assert.equal(closes, 1);
    assert.equal(overlay.isConnected, true);
    assert.equal(host.hasAttribute('hidden'), true);
    assert.equal(document.activeElement, trigger);

    overlay.setAttribute('open', '');
    assert.equal(overlay.open, true);
    assert.equal(host.hasAttribute('hidden'), false);
});

test('an animation that already finished before arming still settles', async () => {
    const { overlay } = mount();
    enableMotion(overlay);
    animationMode = 'finished';
    overlay.show();
    assert.equal(overlay.open, true);
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'entering');
    await frames(3);
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'visible');
    assert.equal(hostOf(overlay).hasAttribute('hidden'), false);

    animationMode = 'finished';
    overlay.close();
    assert.equal(overlay.open, false);
    await frames(3);
    assert.equal(hostOf(overlay).hasAttribute('hidden'), true);
    assert.equal(document.activeElement?.id, 'trigger');
});

test('a declared animation that already ended still settles without the event', async () => {
    const { overlay } = mount();
    enableMotion(overlay, { enter: '20ms', leave: '20ms' });
    animationMode = 'events';
    const original = window.getComputedStyle;
    window.getComputedStyle = (element) => ({
        animationDuration: '20ms',
        get animationName() {
            const phase = element.closest?.('[data-core-overlay-phase]')?.getAttribute('data-core-overlay-phase');
            if (phase === 'entering' && element.matches('.core-modal, .core-modal-backdrop')) {
                return element.matches('.core-modal-backdrop')
                    ? 'core-overlay-backdrop-in'
                    : 'core-overlay-dialog-in';
            }
            if (phase === 'leaving' && element.matches('.core-modal, .core-modal-backdrop')) {
                return element.matches('.core-modal-backdrop')
                    ? 'core-overlay-backdrop-out'
                    : 'core-overlay-dialog-out';
            }
            return 'none';
        },
        getPropertyValue(name) {
            let current = element;
            while (current) {
                const value = current.style?.getPropertyValue?.(name)?.trim();
                if (value) {
                    return value;
                }
                current = current.parentElement;
            }
            return '';
        }
    });
    try {
        overlay.show();
        await new Promise((resolve) => {
            setTimeout(resolve, 80);
        });
        assert.equal(overlay.open, true);
        assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'visible');
        overlay.close();
        await new Promise((resolve) => {
            setTimeout(resolve, 80);
        });
        assert.equal(overlay.open, false);
        assert.equal(hostOf(overlay).hasAttribute('hidden'), true);
    } finally {
        if (original) {
            window.getComputedStyle = original;
        } else {
            delete window.getComputedStyle;
        }
    }
});

test('an unrelated animation on the surface is not cancelled', async () => {
    const { overlay } = mount();
    enableMotion(overlay);
    const consumer = {
        animationName: 'consumer-spin',
        playState: 'running',
        finished: new Promise(() => {}),
        cancel() {
            this.playState = 'idle';
        }
    };
    const original = HTMLElement.prototype.getAnimations;
    HTMLElement.prototype.getAnimations = function getAnimationsWithConsumer() {
        const owned = original.call(this);
        if (this.classList.contains('core-modal') && owned.length) {
            return [...owned, consumer];
        }
        return owned;
    };
    try {
        overlay.show();
        await frames();
        overlay.close();
        assert.equal(consumer.playState, 'running');
        assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'leaving');
        overlay.close({ immediate: true });
        assert.equal(consumer.playState, 'running');
        assert.equal(hostOf(overlay).hasAttribute('hidden'), true);
    } finally {
        HTMLElement.prototype.getAnimations = original;
    }
});

test('a nested modal keeps its own presentation when the outer one moves', async () => {
    const { overlay, trigger } = mount({
        content: '<core-modal id="inner" title="Inner"><input id="inner-field"></core-modal>'
    });
    enableMotion(overlay);
    const inner = overlay.querySelector('#inner');
    const outerHost = hostOf(overlay);
    const innerHost = hostOf(inner);

    overlay.show();
    inner.show();
    assert.equal(overlay.open, true);
    assert.equal(inner.open, true);
    assert.equal(outerHost.getAttribute('data-core-overlay-phase'), 'entering');
    assert.equal(innerHost.getAttribute('data-core-overlay-phase'), 'entering');
    assert.equal(innerHost.parentElement, inner);
    assert.equal(document.activeElement, inner.querySelector('#inner-field'));

    overlay.close();
    assert.equal(overlay.open, false);
    assert.equal(inner.open, true);
    assert.equal(inner.isConnected, true);
    assert.equal(outerHost.hasAttribute('inert'), true);
    assert.equal(outerHost.contains(innerHost), true);
    assert.equal(innerHost.hasAttribute('hidden'), false);
    const innerCloses = [];
    inner.addEventListener('core-modal-close', (event) => {
        if (event.target === inner) {
            innerCloses.push(event.detail.reason);
        }
    });
    dispatchDocument('keydown', { key: 'Escape' });
    assert.deepEqual(innerCloses, []);
    assert.equal(inner.open, true);
    const tabDuringLeave = dispatchDocument('keydown', { key: 'Tab' });
    assert.equal(tabDuringLeave.defaultPrevented, false);

    overlay.close({ immediate: true });
    assert.equal(outerHost.hasAttribute('hidden'), true);
    assert.equal(inner.open, true);
    assert.equal(inner.isConnected, true);
    assert.equal(document.activeElement, trigger);
    dispatchDocument('keydown', { key: 'Escape' });
    assert.deepEqual(innerCloses, []);
    assert.equal(inner.open, true);
    const tabAfterHidden = dispatchDocument('keydown', { key: 'Tab' });
    assert.equal(tabAfterHidden.defaultPrevented, false);

    inner.close({ immediate: true });
    assert.equal(inner.open, false);
    assert.equal(innerHost.hasAttribute('hidden'), true);
    assert.equal(inner.isConnected, true);
});

test('sibling overlays stay independent while one leave is immediate', async () => {
    const first = mount();
    enableMotion(first.overlay);
    const secondHolder = document.createElement('div');
    secondHolder.innerHTML = '<core-modal id="second" title="Second"><input id="second-field"></core-modal>';
    const second = secondHolder.firstElementChild;
    document.body.appendChild(second);
    enableMotion(second);

    first.overlay.show();
    second.show();
    await frames();
    await finishPhase('entering');
    second.requestClose('escape');
    assert.equal(hostOf(second).getAttribute('data-core-overlay-phase'), 'leaving');
    assert.equal(first.overlay.open, true);
    assert.equal(hostOf(first.overlay).hasAttribute('inert'), false);
    assert.equal(hostOf(first.overlay).contains(hostOf(second)), false);
    second.close({ immediate: true });
    assert.equal(hostOf(second).hasAttribute('hidden'), true);
    assert.equal(first.overlay.open, true);
    assert.equal(document.activeElement, first.overlay.querySelector('#name'));
});

test('surface duration alone still runs presentation, and a zero duration does not', async () => {
    const { overlay } = mount();
    enableMotion(overlay, {
        enter: '0ms',
        leave: '0ms',
        surfaceEnter: '180ms',
        surfaceLeave: '180ms',
        backdropEnter: '0ms',
        backdropLeave: '0ms'
    });
    overlay.show();
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'entering');
    await frames();
    const enterTargets = runningRecords('entering').map((record) => record.element);
    assert.ok(enterTargets.some((element) => element.classList.contains('core-modal')));
    assert.equal(enterTargets.some((element) => element.classList.contains('core-modal-backdrop')), false);
    await finishPhase('entering');
    overlay.close();
    assert.equal(hostOf(overlay).getAttribute('data-core-overlay-phase'), 'leaving');
    await frames();
    await finishPhase('leaving');
    assert.equal(hostOf(overlay).hasAttribute('hidden'), true);
});
