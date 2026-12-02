# CORE_UX components

Cursor rules: `.cursor/rules/core-ux-components.mdc`, `.cursor/rules/core-ux-documentation.mdc`. Skill: `.cursor/skills/core-ux-component/SKILL.md`.

## Role

- Reusable presentation layer: `<core-*>` custom elements + prebuilt CSS.
- No business logic, no `$svc('ajax')` in CORE_UX.
- Renders with `ui_render()` (pure DOM) — no Handlebars in this repo.
- Extends `Core_HTMLElement` from CORE_JS via `Core_UXElement`.
- Lifecycle/bindings (daily minimum): see rule `core-ux-components.mdc` — `onConnect` → `render` → `bindDelegated`/`bindUI`.
- Optional deep dive: `CORE_JS/ai-instructions/components.md` when the sibling repo is in the workspace.

## Base classes

| Class | Path | Use |
|-------|------|-----|
| `Core_UXElement` | `lib/base/core-ux-element.js` | Default base |
| `Core_UXSlotElement` | `lib/base/core-ux-slot-element.js` | Preserves light-DOM children |
| `Core_UXFormControl` | `lib/base/core-ux-form-control.js` | Labelled inputs |

## Adding a component

1. Create `components/core-<name>/core-<name>.js`.
2. Extend the appropriate base class; implement `onConnect()`, `ui_render()`, `ui_toFunctional()` if needed.
   - Wire DOM events with `bindDelegated()` / `bindUI()` from `Core_HTMLElement` — cleaned automatically each `render()`.
   - When overriding `cleanFunctional()`, call `super.cleanFunctional()` first.
3. Call `registerCoreComponent('core-<name>', Class)` at module bottom.
4. Import in `index.js` (barrel) if part of the full kit.
5. Add Tailwind/classes in `styles/core-ux.css`; run `npm run build`.
   - Use only `core-*` token utilities — no raw `gray-*`, hex, or Tailwind palette colours (see [theming.md](./theming.md)).
6. **Update documentation** (same change set):
   - `doc/components/core-<name>.html` — attributes, events, API, **live demos**
   - `doc/assets/sidebar.js` — if adding/removing a tag from the catalog
   - Optionally `COMPONENTS.md` (short index)
7. Run `npm run build` if styles changed.
8. Review semantics, keyboard behavior, accessible names, focus, responsive behavior, and documented states against [ux-quality.md](./ux-quality.md).

## Documentation maintenance (mandatory)

**Any change to the component library must update the HTML reference:**

| Change | Update |
|--------|--------|
| New `<core-*>` tag | New `doc/components/core-<name>.html` + entry in `doc/assets/sidebar.js` |
| Removed tag | Delete page + sidebar entry |
| New/changed attribute | Attribute table + demo on component page |
| New/changed event or public method | Events/API section + demo if applicable |
| Slot or footer pattern change | Architecture page and affected component pages |
| New/changed design token | `styles/tokens.css`, `tailwind.preset.js`, [theming.md](./theming.md), `doc/theming.html` |

Structure: **`CORE_UX/doc/`** — one page per component with doc + live demos (English). Do not ship component changes without syncing the doc.

## Theming (mandatory for styles)

See [theming.md](./theming.md) and `.cursor/rules/core-ux-theming.mdc`.

## Conventions

- Tag names: `core-<name>` (kebab-case).
- Boolean attrs: present and not `"false"` → true (`hasBoolAttr`).
- JSON attrs: `parseJsonAttr` with safe fallback.
- Register via `registerCoreComponent`; apps import subsets — see [app-integration.md](./app-integration.md).
- Keep supported attribute values explicit. Update implementation, styles, the attribute table, and a live demo together.

## DOM helpers (CORE_JS)

Import from `CORE_JS/lib/utils/dom.js` or use `$svc('dom')` when AppCore is bootstrapped:

| API | Use |
|-----|-----|
| `createElement(tag, { text })` | Plain text — user/API content |
| `createElement(tag, { trustedHtml })` | Author-controlled markup only |
| `mountTrustedHtml(parent, html)` | Append template/light-DOM fragments |
| `hasBoolAttr`, `parseJsonAttr`, `mirrorAttributes` | Host attribute helpers |

**Security:** never pass user input or API data to `trustedHtml` / `mountTrustedHtml`. Use `text` instead.

Slot components (`Core_UXSlotElement`, card/modal/side-panel) capture template light DOM via `lib/dom/trusted-html.js`, then re-inject with `mountTrustedHtml`. `core-multi-select` option field: `trustedHtml` (legacy `html` alias still accepted in JSON).

## Modal overlays

`core-modal` and `core-side-panel` use the small
`lib/overlays/overlay-focus-controller.js` helper. A modal overlay must:

- have a non-empty `title` (`aria-labelledby`) or host `aria-label`, which is
  mirrored to the element carrying `role="dialog"`;
- capture the previously active element only on the closed-to-open transition;
- move focus inside, trap Tab and Shift+Tab (including `contenteditable`
  editors), support Escape, and restore a still-connected, focusable trigger
  when closed;
- leave Escape to an inner widget that already handled it
  (`event.preventDefault()` — open menu, listbox, link panel…); inner popups
  must call `preventDefault()` only while they actually consume Escape;
- when several overlays are open, deliver Escape and Tab / Shift+Tab only to
  the innermost overlay that currently owns focus (or the most recently
  opened overlay if focus is outside all of them); never close more than one
  overlay per Escape, and never let a background overlay steal Tab;
- update simple attributes in place while open, without moving focus or
  rebuilding slotted content.

The controller accepts an optional `getInitialFocus(dialog)` resolver. Without
it (current `core-side-panel`), the first focusable element — usually the
header × — receives focus. `ensureFocusWithin()` moves focus back to the
initial target when it escaped the dialog while active.

### `core-modal` lifecycle contract

- **Open:** `open` attribute (canonical) or the reflecting `open` property;
  `show()` is an alias. Only the closed-to-open transition captures the
  trigger and applies initial focus.
- **Initial focus:** first available `[data-core-initial-focus]` (a wrapper
  resolves to its first focusable descendant; `tabindex="-1"` accepted;
  disabled/hidden targets skipped) → first enabled, editable body field →
  the dialog itself. Buttons/links are never auto-selected, so confirmations
  never pre-focus a destructive action.
- **Requested close:** Escape, backdrop, header ×, `[data-core-modal-close]`,
  and `requestClose(reason)` dispatch the cancelable
  `core-modal-request-close` (`detail.reason`). `preventDefault()` keeps the
  modal open, the trap active, and focus inside; no `core-modal-close` is
  dispatched and focus is not restored.
- **Actual close:** `core-modal-close` (`detail.reason`, not cancelable)
  fires only after a requested close succeeded. `close()`, `open = false`, or
  removing the attribute close unconditionally and silently — use them after
  a confirmed operation.
- The kit has no busy state: the consuming component decides in its
  `core-modal-request-close` listener which reasons to deny and shows progress
  on its own action controls.

An unnamed overlay emits a console warning; the kit does not invent visible
fallback text. Focus containment plus `aria-modal="true"` is the current
baseline. The kit deliberately does not apply document scroll locking: it
needs coordination across nested overlays, and a component-local lock could
unlock the page while another overlay remains open.

### Presentation vs functional state

`lib/overlays/overlay-presentation.js` is the shared enter/leave mechanism for
`core-modal` and `core-side-panel`. Do not duplicate it in either component.

- **Functional** state is the `open` attribute. `show()`, `close()`,
  `requestClose()`, focus, the focus stack, and close events settle in the
  same turn as today.
- **Presentation** phase is `hidden`, `entering`, `visible`, or `leaving`.
  It is not a business API and must not be waited on.
- Durations default to `0ms` (`--core-overlay-enter-duration`,
  `--core-overlay-leave-duration`, optional backdrop/surface overrides,
  easing, and `--core-overlay-translate`). Unset or zero durations keep the
  instant behavior. See [THEMING.md](../THEMING.md).
- A non-zero duration may leave the painted surface up briefly after a
  functional close. That surface is `inert`, `aria-hidden`, not a dialog,
  and does not receive pointer events, Escape, or backdrop clicks. It is
  removed from the focus stack immediately. The close event has already fired.
- Each overlay owns its generation. A stale animation completion cannot hide
  a reopened overlay or reveal one that closed. There is no animation queue.
- `close({ immediate: true })` on `core-modal` and `core-side-panel` hides the
  visual surface in the same turn, including a leave already running. It does
  not dispatch a close event, does not destroy the element, and does not
  require the consumer to touch internal DOM. User dismissal stays animated
  when durations are set. Disconnect, a structural re-render while leaving, or
  `prefers-reduced-motion: reduce` (including a change during the animation)
  also cancels the visual immediately. Reduced motion does not change focus or
  close behavior.
- Presentation selectors are direct children of that overlay's host. A nested
  modal or panel owns its own host and is not animated by its ancestor. An
  ancestor that is leaving stays inert, so descendants are not interactive.
  While an overlay's surface is hidden or inside an inert ancestor, its focus
  controller may stay active for a retained instance but must not own Escape
  or Tab.
- `inert` is applied only to a **leaving** overlay host, never to `document`
  or an ancestor. Opening removes it before focus moves inside.
- Dialog motion is opacity plus `--core-overlay-translate` on Y. Drawer
  motion uses `--core-overlay-drawer-translate` (default `100%`) and
  `--core-overlay-drawer-opacity` (default `1`, opaque). Both use the same
  duration and easing tokens. Floating menus are not part of this lifecycle.
- `npm test` stays portable and does not launch a browser. `npm run test:browser`
  is the required browser check. Set `CORE_UX_BROWSER` to an executable path
  to choose it; a missing path, or no Chrome/Chromium on `PATH`, fails the
  command instead of skipping coverage.

## i18n

- Form controls mirror `data-core-lang` to inner controls when needed.
- `core-menu-item`: classic `data-core-lang` on the host; patches `"child": "[data-core-menu-item-label]"` before render.
- Autocomplete supports `*-container` / `*-key` pairs resolved via `$svc('lang')` when available.
- `core-rich-text`: consumer `data-core-lang` stays on the host (never overwritten); internal toolbar/link hooks carry their own `data-core-lang` entries (`core_ux`). On connect and lang refresh the component runs `$svc('lang').process(this)` for descendants plus `processOneElement` for host entries (because `process(root)` skips the root node). Reference labels in `lang/labels-{en,fr,es,de}.json`.
- Client i18n mechanics: see `data-core-lang` usage above; optional `CORE_JS/ai-instructions/internationalization.md` for full `$svc('lang')` API.
