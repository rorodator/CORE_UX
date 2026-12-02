/**
 * Presentation lifecycle for modal overlays.
 *
 * Functional open/closed stays on the component (`open`). This controller only
 * owns the visual phase: hidden, entering, visible, leaving. Animation never
 * delays focus, close notification, stack membership, or dismissal.
 *
 * Motion is opt-in through `--core-overlay-*` duration tokens (default 0ms).
 * Each overlay has its own generation: a superseded animation cannot hide or
 * reveal a later phase. There is no animation queue and no timer for state.
 */

/** @typedef {'hidden' | 'entering' | 'visible' | 'leaving'} OverlayPhase */
/** @typedef {'enter' | 'leave'} OverlayMotionDirection */

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

/** Keyframe names this controller starts. Consumer animations are never watched or cancelled. */
const OWNED_ANIMATION_NAME = /^core-overlay-(?:backdrop|dialog|drawer)-(?:in|out)(?:-[a-z]+)?$/;

/**
 * Direct-child lookup so an outer overlay cannot bind a nested overlay's host.
 *
 * @param {Element|null|undefined} element
 * @param {string} className
 * @returns {HTMLElement|null}
 */
function directChild(element, className) {
    if (!element?.children) {
        return null;
    }
    for (const child of element.children) {
        if (child.classList?.contains(className)) {
            return /** @type {HTMLElement} */ (child);
        }
    }
    return null;
}

/**
 * The host, or a part that is a direct child of that host.
 * Nested overlays live deeper and are ignored.
 *
 * @param {Element|null|undefined} root
 * @param {string} hostClass
 * @param {string} [partClass]
 * @returns {HTMLElement|null}
 */
export function ownedOverlayPart(root, hostClass, partClass) {
    const host = directChild(root, hostClass);
    if (!partClass) {
        return host;
    }
    return directChild(host, partClass);
}

/**
 * @param {Animation} animation
 * @returns {string}
 */
function animationNameOf(animation) {
    return typeof animation?.animationName === 'string' ? animation.animationName : '';
}

/**
 * @param {HTMLElement} element
 * @returns {Animation[]|null} `null` when the animations API is missing
 */
function listOwnedAnimations(element) {
    if (typeof element.getAnimations !== 'function') {
        return null;
    }
    let listed;
    try {
        listed = element.getAnimations({ subtree: false });
    } catch (_) {
        try {
            listed = element.getAnimations();
        } catch (_) {
            return null;
        }
    }
    return listed.filter((animation) => OWNED_ANIMATION_NAME.test(animationNameOf(animation)));
}

/**
 * @param {Animation} animation
 * @returns {boolean}
 */
function isInFlight(animation) {
    return animation.playState === 'running'
        || animation.playState === 'pending'
        || animation.playState === 'paused';
}

const DURATION_TOKENS = {
    enter: {
        backdrop: ['--core-overlay-backdrop-enter-duration', '--core-overlay-enter-duration'],
        surface: ['--core-overlay-surface-enter-duration', '--core-overlay-enter-duration']
    },
    leave: {
        backdrop: ['--core-overlay-backdrop-leave-duration', '--core-overlay-leave-duration'],
        surface: ['--core-overlay-surface-leave-duration', '--core-overlay-leave-duration']
    }
};

/**
 * @param {string} value
 * @returns {number} milliseconds, or 0 when the value is missing or not a time
 */
function parseDurationMs(value) {
    if (!value) {
        return 0;
    }
    let max = 0;
    for (const part of value.split(',')) {
        const match = /^(-?\d*\.?\d+)(ms|s)$/.exec(part.trim());
        if (!match) {
            continue;
        }
        const amount = Number(match[1]);
        if (!Number.isFinite(amount) || amount <= 0) {
            continue;
        }
        const ms = match[2] === 's' ? amount * 1000 : amount;
        if (ms > max) {
            max = ms;
        }
    }
    return max;
}

/**
 * Reads a custom property from computed style, then from inline styles walking
 * up the tree (test DOMs without a CSS engine).
 *
 * @param {HTMLElement} element
 * @param {string} name
 * @returns {string}
 */
function readToken(element, name) {
    const view = element.ownerDocument?.defaultView;
    if (typeof view?.getComputedStyle === 'function') {
        const computed = view.getComputedStyle(element).getPropertyValue(name).trim();
        if (computed) {
            return computed;
        }
    }
    let current = element;
    while (current) {
        const inline = current.style?.getPropertyValue?.(name)?.trim();
        if (inline) {
            return inline;
        }
        current = current.parentElement;
    }
    return '';
}

/**
 * @param {HTMLElement} element
 * @param {OverlayMotionDirection} direction
 * @param {'backdrop' | 'surface'} layer
 * @returns {number}
 */
function layerDurationMs(element, direction, layer) {
    for (const name of DURATION_TOKENS[direction][layer]) {
        const value = readToken(element, name);
        if (value) {
            return parseDurationMs(value);
        }
    }
    return 0;
}

/**
 * @param {HTMLElement} element
 * @param {boolean} inert
 */
function setInert(element, inert) {
    if ('inert' in element) {
        try {
            element.inert = inert;
        } catch (_) {
            /* Some DOM implementations expose the attribute only. */
        }
    }
    if (inert) {
        element.setAttribute('inert', '');
    } else {
        element.removeAttribute('inert');
    }
}

/**
 * Shared enter/leave presentation for `core-modal` and `core-side-panel`.
 */
export class OverlayPresentation {

    /**
     * @param {{
     *   getHost: () => HTMLElement|null,
     *   getSurface: () => HTMLElement|null,
     *   getBackdrop: () => HTMLElement|null
     * }} options
     */
    constructor({ getHost, getSurface, getBackdrop }) {
        this._getHost = getHost;
        this._getSurface = getSurface;
        this._getBackdrop = getBackdrop;
        /** @type {OverlayPhase} */
        this._phase = 'hidden';
        this._generation = 0;
        this._structureSnap = false;
        /** @type {MediaQueryList|null} */
        this._motionMedia = null;
        this._onMotionChange = null;
        /** @type {AbortController|null} */
        this._armAbort = null;
        /** @type {Animation[]} Owned animations watched for the current generation. */
        this._animations = [];
        /** @type {number|null} */
        this._deadline = null;
        /** @type {((handle: number) => void)|null} */
        this._cancelDeadline = null;
        /** @type {number} */
        this._completedGeneration = 0;
        /** @type {number|null} */
        this._frame = null;
        /** @type {Window|null} */
        this._frameView = null;
    }

    /**
     * @returns {OverlayPhase}
     */
    get phase() {
        return this._phase;
    }

    /**
     * Shows the host immediately. Starts an enter animation only when a
     * duration token is non-zero and the user does not prefer reduced motion.
     * Repeated calls while entering or visible do not restart or queue motion.
     */
    presentOpen() {
        const host = this._getHost();
        if (!host) {
            return;
        }
        if (this._phase === 'entering' || this._phase === 'visible') {
            return;
        }
        const snap = this._structureSnap;
        this._structureSnap = false;
        const generation = this._supersede();
        this._bindMotion();
        if (snap || !this._motionEnabled('enter')) {
            this._applyPhase('visible');
            return;
        }
        this._applyPhase('entering');
        this._scheduleArm('enter', generation);
    }

    /**
     * Functional close has already happened. Leaves immediately when motion is
     * off or `immediate` is set. Otherwise the host stays painted, non-interactive,
     * until the leave animation finishes. A second animated close does nothing.
     * `immediate` also cuts short a leave that is already running.
     *
     * @param {{ immediate?: boolean }} [options]
     */
    presentClose(options = {}) {
        if (options.immediate) {
            this.dismiss();
            return;
        }
        this._structureSnap = false;
        if (this._phase === 'hidden' || this._phase === 'leaving') {
            return;
        }
        const host = this._getHost();
        const generation = this._supersede();
        if (!host?.isConnected || !this._motionEnabled('leave')) {
            this._applyPhase('hidden');
            return;
        }
        this._bindMotion();
        this._applyPhase('leaving');
        this._scheduleArm('leave', generation);
    }

    /**
     * Hides the visual host in this turn and cancels in-flight presentation.
     * Does not change functional open/closed. Safe when already hidden.
     * The component instance stays connected.
     */
    dismiss() {
        this._structureSnap = false;
        const host = this._getHost();
        if (this._phase === 'hidden' && !host?.hasAttribute('data-core-overlay-phase')) {
            this._supersede();
            return;
        }
        this._supersede();
        if (host?.isConnected) {
            this._applyPhase('hidden');
            return;
        }
        this._phase = 'hidden';
    }

    /**
     * The host DOM was replaced. In-flight callbacks are obsolete. A following
     * `presentOpen` snaps to visible instead of replaying enter; a following
     * `presentClose` does not keep the new tree on screen to finish a leave.
     */
    invalidateStructure() {
        const snap = this._phase === 'entering' || this._phase === 'visible';
        this._supersede();
        this._phase = 'hidden';
        this._structureSnap = snap;
    }

    /**
     * Disconnect / teardown. Cancels motion immediately and drops listeners.
     * Safe to call more than once. The controller can present again if the
     * element is reconnected.
     */
    release() {
        this._structureSnap = false;
        this._supersede();
        this._unbindMotion();
        const host = this._getHost();
        if (host?.isConnected) {
            this._applyPhase('hidden');
        } else {
            this._phase = 'hidden';
        }
    }

    /**
     * @returns {number}
     */
    _supersede() {
        this._generation += 1;
        this._abortArm();
        return this._generation;
    }

    /**
     * Drops generation-owned listeners, timers, and animation references.
     * Does not cancel animations. Used when a generation completes normally.
     */
    _releaseWatch() {
        if (this._armAbort) {
            this._armAbort.abort();
            this._armAbort = null;
        }
        if (this._frame != null && this._frameView) {
            this._frameView.cancelAnimationFrame?.(this._frame);
        }
        this._frame = null;
        this._frameView = null;
        if (this._deadline != null) {
            this._cancelDeadline?.(this._deadline);
            this._deadline = null;
        }
        this._animations = [];
    }

    _abortArm() {
        const animations = this._animations.filter(isInFlight);
        this._releaseWatch();
        // Only animations this controller started. A replaced CSS animation
        // does not always settle Animation.finished, so cancel those we own.
        for (const animation of animations) {
            try {
                animation.cancel();
            } catch (_) {
                /* The animation already left the element. */
            }
        }
    }

    /**
     * @returns {Window|null}
     */
    _view() {
        const host = this._getHost();
        return host?.ownerDocument?.defaultView
            || this._getSurface()?.ownerDocument?.defaultView
            || null;
    }

    _bindMotion() {
        if (this._motionMedia) {
            return;
        }
        const view = this._view();
        if (typeof view?.matchMedia !== 'function') {
            return;
        }
        const media = view.matchMedia(REDUCED_MOTION_QUERY);
        this._onMotionChange = () => this._handleMotionChange();
        if (typeof media.addEventListener === 'function') {
            media.addEventListener('change', this._onMotionChange);
        } else if (typeof media.addListener === 'function') {
            media.addListener(this._onMotionChange);
        }
        this._motionMedia = media;
    }

    _unbindMotion() {
        const media = this._motionMedia;
        const listener = this._onMotionChange;
        this._motionMedia = null;
        this._onMotionChange = null;
        if (!media || !listener) {
            return;
        }
        if (typeof media.removeEventListener === 'function') {
            media.removeEventListener('change', listener);
        } else if (typeof media.removeListener === 'function') {
            media.removeListener(listener);
        }
    }

    /**
     * Reduced motion snaps the current phase. It does not start an animation
     * when the preference later allows motion.
     */
    _handleMotionChange() {
        if (!this._prefersReduced()) {
            return;
        }
        if (this._phase === 'entering') {
            this._supersede();
            this._applyPhase('visible');
            return;
        }
        if (this._phase === 'leaving') {
            this._supersede();
            this._applyPhase('hidden');
        }
    }

    /**
     * @returns {boolean}
     */
    _prefersReduced() {
        if (this._motionMedia) {
            return this._motionMedia.matches === true;
        }
        const view = this._view();
        if (typeof view?.matchMedia !== 'function') {
            return false;
        }
        return view.matchMedia(REDUCED_MOTION_QUERY).matches === true;
    }

    /**
     * @param {OverlayMotionDirection} direction
     * @returns {boolean}
     */
    _motionEnabled(direction) {
        if (this._prefersReduced()) {
            return false;
        }
        const backdrop = this._getBackdrop();
        const surface = this._getSurface();
        const probe = surface || backdrop;
        if (!probe) {
            return false;
        }
        const backdropMs = backdrop ? layerDurationMs(backdrop, direction, 'backdrop') : 0;
        const surfaceMs = surface ? layerDurationMs(surface, direction, 'surface') : 0;
        return backdropMs > 0 || surfaceMs > 0;
    }

    /**
     * @param {OverlayPhase} phase
     */
    _applyPhase(phase) {
        this._phase = phase;
        const host = this._getHost();
        const surface = this._getSurface();
        if (!host) {
            return;
        }

        if (phase === 'hidden') {
            host.setAttribute('hidden', '');
            host.removeAttribute('data-core-overlay-phase');
            host.removeAttribute('aria-hidden');
            host.style.pointerEvents = '';
            setInert(host, false);
            this._restoreDialogSemantics(surface);
            return;
        }

        if (phase === 'leaving') {
            host.setAttribute('aria-hidden', 'true');
            host.style.pointerEvents = 'none';
            setInert(host, true);
            if (surface) {
                surface.setAttribute('role', 'presentation');
                surface.removeAttribute('aria-modal');
            }
        } else {
            host.removeAttribute('aria-hidden');
            host.style.pointerEvents = '';
            setInert(host, false);
            this._restoreDialogSemantics(surface);
        }

        if (phase === 'entering') {
            host.removeAttribute('hidden');
            host.removeAttribute('data-core-overlay-phase');
            // Commit display before the animation name, so a host that was
            // `display: none` can still start its enter animation.
            void host.offsetWidth;
        } else {
            host.removeAttribute('hidden');
        }
        host.setAttribute('data-core-overlay-phase', phase);
    }

    /**
     * @param {HTMLElement|null} surface
     */
    _restoreDialogSemantics(surface) {
        if (!surface) {
            return;
        }
        surface.setAttribute('role', 'dialog');
        surface.setAttribute('aria-modal', 'true');
    }

    /**
     * @param {OverlayMotionDirection} direction
     * @param {number} generation
     */
    _scheduleArm(direction, generation) {
        const view = this._view();
        const arm = () => this._arm(direction, generation, 0);
        if (typeof view?.requestAnimationFrame === 'function') {
            this._frameView = view;
            this._frame = view.requestAnimationFrame(() => {
                this._frame = null;
                if (generation !== this._generation) {
                    return;
                }
                arm();
            });
            return;
        }
        arm();
    }

    /**
     * @param {OverlayMotionDirection} direction
     * @returns {number}
     */
    _directionDurationMs(direction) {
        const backdrop = this._getBackdrop();
        const surface = this._getSurface();
        return Math.max(
            backdrop ? layerDurationMs(backdrop, direction, 'backdrop') : 0,
            surface ? layerDurationMs(surface, direction, 'surface') : 0
        );
    }

    /**
     * @param {OverlayMotionDirection} direction
     * @param {number} generation
     * @param {0|1} attempt
     */
    _arm(direction, generation, attempt) {
        if (generation !== this._generation) {
            return;
        }
        const sample = this._sampleLayers(direction);
        if (sample.finished && !sample.running.length && !sample.unseen) {
            this._complete(direction, generation);
            return;
        }
        // One extra frame when the owned animation has not been created yet
        // (a host that was `display: none` can defer its start).
        if (attempt === 0 && sample.unseen && !sample.running.length) {
            const view = this._view();
            if (typeof view?.requestAnimationFrame === 'function') {
                this._frameView = view;
                this._frame = view.requestAnimationFrame(() => {
                    this._frame = null;
                    this._arm(direction, generation, 1);
                });
                return;
            }
        }
        /** @type {Promise<void>[]} */
        const waits = [];
        if (sample.running.length) {
            this._animations.push(...sample.running);
            waits.push(Promise.all(sample.running.map((animation) => animation.finished.then(
                () => undefined,
                () => undefined
            ))).then(() => undefined));
        }
        for (const element of sample.eventTargets) {
            const watched = this._watchEvents(element);
            if (watched) {
                waits.push(watched);
            }
        }
        if (waits.length) {
            Promise.all(waits).then(() => this._complete(direction, generation));
        }
        // Presentation-only backstop. It never changes functional open/closed.
        // It covers an animation that finished before we subscribed, a missing
        // event, or a CSS animation whose finished promise never settles.
        if (sample.running.length || sample.unseen || sample.unsupported) {
            this._scheduleDeadline(direction, generation);
        }
        if (!waits.length && !this._deadline) {
            this._complete(direction, generation);
        }
    }

    /**
     * @param {OverlayMotionDirection} direction
     * @returns {{
     *   running: Animation[],
     *   finished: boolean,
     *   unseen: boolean,
     *   unsupported: boolean,
     *   eventTargets: HTMLElement[]
     * }}
     */
    _sampleLayers(direction) {
        /** @type {Animation[]} */
        const running = [];
        let finished = false;
        let unseen = false;
        let unsupported = false;
        /** @type {HTMLElement[]} */
        const eventTargets = [];
        const layers = [
            ['backdrop', this._getBackdrop()],
            ['surface', this._getSurface()]
        ];
        for (const [layer, element] of layers) {
            if (!(element instanceof HTMLElement)) {
                continue;
            }
            if (layerDurationMs(element, direction, /** @type {'backdrop'|'surface'} */ (layer)) <= 0) {
                continue;
            }
            const owned = listOwnedAnimations(element);
            if (owned == null) {
                if (declaredOwnedAnimation(element)) {
                    unsupported = true;
                    eventTargets.push(element);
                }
                continue;
            }
            const inFlight = owned.filter(isInFlight);
            if (inFlight.length) {
                running.push(...inFlight);
                continue;
            }
            if (owned.some((animation) => animation.playState === 'finished')) {
                finished = true;
                continue;
            }
            if (declaredOwnedAnimation(element)) {
                unseen = true;
                eventTargets.push(element);
            }
        }
        return { running, finished, unseen, unsupported, eventTargets };
    }

    /**
     * @param {HTMLElement} element
     * @returns {Promise<void>|null}
     */
    _watchEvents(element) {
        if (!this._armAbort) {
            this._armAbort = new AbortController();
        }
        const signal = this._armAbort.signal;
        return new Promise((resolve) => {
            if (signal.aborted) {
                resolve();
                return;
            }
            /**
             * @param {Event} event
             */
            const onAnimationEvent = (event) => {
                if (event.target !== element) {
                    return;
                }
                const name = typeof /** @type {AnimationEvent} */ (event).animationName === 'string'
                    ? /** @type {AnimationEvent} */ (event).animationName
                    : '';
                if (!OWNED_ANIMATION_NAME.test(name)) {
                    return;
                }
                resolve();
            };
            const finish = () => resolve();
            element.addEventListener('animationend', onAnimationEvent, { signal });
            element.addEventListener('animationcancel', onAnimationEvent, { signal });
            signal.addEventListener('abort', finish, { once: true });
        });
    }

    /**
     * @param {OverlayMotionDirection} direction
     * @param {number} generation
     */
    _scheduleDeadline(direction, generation) {
        const ms = this._directionDurationMs(direction);
        if (ms <= 0 || this._deadline != null) {
            return;
        }
        const view = this._view();
        const schedule = typeof view?.setTimeout === 'function' ? view.setTimeout.bind(view) : setTimeout;
        this._cancelDeadline = typeof view?.clearTimeout === 'function' ? view.clearTimeout.bind(view) : clearTimeout;
        this._deadline = schedule(() => {
            this._deadline = null;
            this._complete(direction, generation);
        }, ms);
    }

    /**
     * @param {OverlayMotionDirection} direction
     * @param {number} generation
     */
    _complete(direction, generation) {
        if (generation !== this._generation || this._completedGeneration === generation) {
            return;
        }
        this._completedGeneration = generation;
        this._releaseWatch();
        if (direction === 'enter') {
            if (this._phase === 'leaving' || this._phase === 'hidden') {
                return;
            }
            this._applyPhase('visible');
            return;
        }
        if (this._phase !== 'leaving') {
            return;
        }
        this._applyPhase('hidden');
    }
}

/**
 * @param {HTMLElement} element
 * @returns {boolean}
 */
function declaredOwnedAnimation(element) {
    const view = element.ownerDocument?.defaultView;
    if (typeof view?.getComputedStyle !== 'function') {
        return false;
    }
    const style = view.getComputedStyle(element);
    const names = (style.animationName || '')
        .split(',')
        .map((name) => name.trim());
    return names.some((name) => OWNED_ANIMATION_NAME.test(name))
        && parseDurationMs(style.animationDuration) > 0;
}
