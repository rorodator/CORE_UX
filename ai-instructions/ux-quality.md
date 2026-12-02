# UX quality — CORE_UX

This document defines generic composition and accessibility expectations for every app consuming CORE_UX. Product hierarchy and domain wording remain in the consuming app.

## Prefer semantic component APIs

- Use a form control's `label`, `hint`, `error`, `required`, and related attributes instead of rebuilding labels around it.
- Use documented attribute values only. If a layout value is broadly reusable, add it to CORE_UX with styles, documentation, and a live demo instead of creating an app-only substitute.
- Use `<form>` and submit semantics for forms. Button-only click handling is not a replacement for keyboard submission.
- Keep user/API values out of author markup and inject them with safe DOM APIs.

## Compose one shared application shell

A consuming app should normally own these once, above routed page content:

- primary header/navigation;
- authentication or other global overlays;
- notification host;
- skip link and main-content target.

Pages own their content and page-specific actions. They should not each duplicate global chrome or feedback hosts.

## State completeness

Every data-backed surface must deliberately cover:

- loading, with an accessible status;
- success/content;
- empty, with a useful next action when appropriate;
- recoverable error, with a retry action;
- unauthorized/not-found where relevant;
- busy/disabled mutation feedback.

Use the smallest CORE_UX primitives that express those states consistently.

## Accessibility baseline

- Use landmarks and one page-level heading.
- Give controls accessible names through their native component API.
- Keep all actions keyboard reachable and preserve visible focus.
- Do not rely on color alone for status.
- Design mobile-first and test narrow layouts.
- Respect `prefers-reduced-motion`; motion must not be required to understand state. The kit implements this in `styles/core-ux.css` (overlay presentation, notifications, spinners, and related transitions) and skips enter/exit animation classes in `core-notif` when the user prefers reduced motion. Overlay enter/leave is off unless `--core-overlay-*` durations are non-zero, and reduced motion settles that optional motion immediately. `close({ immediate: true })` hides a running leave without waiting for it.

Modal overlays (`core-modal`, `core-side-panel`) require a non-empty `title` or
`aria-label`. The components move focus inside only on opening, contain Tab and
Shift+Tab, support Escape, and restore a valid pre-open focus target on close.
Simple attribute updates must preserve focus and stateful slotted content.
Focus containment with `aria-modal="true"` is the baseline. Body scroll
locking stays deferred until it can be coordinated safely across concurrent
overlays. A leaving overlay host may be `inert` so its exit paint is not a
dialog; open overlays are not inert, and `inert` is never applied to the page.

`core-modal` focus and closing guidance:

- Forms: the first enabled, editable body field receives focus automatically.
  Mark another target with `data-core-initial-focus` only when the task starts
  elsewhere (e.g. the field being edited).
- Confirmations without fields: the dialog itself is focused so its name and
  message are announced. Never mark a destructive action as initial focus;
  mark the safe action (Cancel) when a button should be focused.
- Footer dismiss buttons use `data-core-modal-close` so they follow the same
  close policy as Escape, backdrop, and ×.
- During a critical mutation, deny user closes from a
  `core-modal-request-close` listener, show progress on the submitting action,
  then close with `close()` on success. On failure, keep the modal open with an
  actionable error; do not silently discard input.

## Icon-only actions in dense lists

Icon-only buttons fit **repeated, conventional local actions** in compact collections
(edit, delete, narrate a row) when the symbol is widely understood.

Requirements:

- mandatory accessible `label` on `<core-button icon-only>` (`aria-label`);
- tooltip via `<core-tooltip>` wrapper (label is not replaced by tooltip text);
- comfortable hit target (`core-btn--icon-only`);
- visible focus ring;
- delete uses trash semantics — reserve `close` / X for dismiss/cancel flows.

Prefer **visible text** for important, structural, or ambiguous actions (primary CTAs,
create flows, save/cancel). Do not default the whole app to icon-only controls.

## Product truth

Reusable components remain neutral. Consuming apps must not use polished mock UI or copy to imply unavailable capabilities. A UI may describe future work only when it is explicitly marked as such by the product.
