# CORE_UX components

Responsive, mobile-first kit. Register via `import 'CORE_UX/index.js'`.

> **Full reference:** [doc/index.html](./doc/index.html) — one page per component with live demos. Update on every catalog change.
>
> **Theming:** [THEMING.md](./THEMING.md) — runtime `--core-*` CSS variables; [doc/theming.html](./doc/theming.html) — live presets.

Components extend `Core_HTMLElement` via `Core_UXElement` and render with `ui_render()` (no Handlebars in CORE_UX).

## Actions

| Tag | Notes |
|-----|--------|
| `<core-icon>` | `name` edit \| delete \| story \| add \| close \| pin \| pin-off; optional `size` (px) — semantic glyph via Lucide, inherits `currentColor` |
| `<core-button>` | `variant` primary \| secondary \| ghost \| danger; `size` sm \| lg; `icon`, `icon-only`, `icon-danger`; `block`; `label` |
| `<core-link>` | `href`, `label`, `external` |
| `<core-menu>` | `label`, `align` start \| end, `open`; children `<core-menu-item>`, `<core-menu-separator>`, `<core-menu-submenu>`; one open root per document; keyboard nav; event `core-menu-select` |
| `<core-menu-item>` | `value`, `label`, `disabled`, `data-core-lang` on host (projected to inner label) |
| `<core-menu-separator>` | non-interactive rule between items |
| `<core-menu-submenu>` | `label`, `disabled`, reflective `open`; recursive children; `openSubmenu()` / `closeSubmenu()`; stays closed while an ancestor is closed or disabled |

## Forms

| Tag | Notes |
|-----|--------|
| `<core-field>` | `type` text \| email \| password \| number \| date \| tel \| url \| search; `min`, `max`, `step`, `label`, `hint`, `error` |
| `<core-formatted-field>` | Opt-in exact text entry (not a date picker). `value-type` integer \| decimal \| date \| time \| datetime \| relative-date; `locale`, `format`, `temporal` local \| offset, separators, `max-fraction-digits` (reject, never rounds), `fraction-digits`, `excess-precision` keep. Events `core-formatted-field-input`, `core-formatted-field-change`. `getValueState()` |
| `<core-range-field>` | Two bounds, partial range valid. Same format attrs. `value` is JSON `{ "min", "max" }`. Events `core-range-field-input`, `core-range-field-change` |
| `<core-filter-picker>` | Search-first catalog. `setEntries()` accepts definition records (`id`, `label`, `keywords`, `group` or `groupPath`, `disabled`, `visible`). Event `core-filter-picker-select`. Does not know instances |
| `<core-filter-bar>` | Facade over the filter engine and the picker. `configure(config)`, same mutations as the engine, `state$` / `events$`. Layout `wrap` \| `scroll` \| `vertical`. Editors are adapters. `destroy()` ends the streams. Examples: `doc/filter-bar.html` |
| `<core-textarea>` | `rows`, `maxlength`, `label`, `hint`, `error` |
| `<core-rich-text>` | WYSIWYG editor; `min-height`, `maxlength` (plain text), `toolbar` (`full`/`narrative`/`compact`), `sanitize`; events `core-rich-text-input`, `core-rich-text-change`; methods `getHtml()`, `getText()`, `setHtml()`, `isMaxLengthExceeded()`; i18n container `core_ux`; helpers in `lib/html/rich-text-html.js` |
| `<core-select>` | `options` JSON `[{ "value", "label", "selected"? }]` |
| `<core-checkbox>` | `label`, `checked`, `value` |
| `<core-radio-group>` | `name`, `options` JSON, `layout` stack \| inline |
| `<core-autocomplete>` | async/local search; attrs: `min-characters`, `delay`, `clearable`, `floating`, … |
| `<core-autocomplete-chips>` | multi-select + chips; `max-chips`, `chips-position`, `unique` |
| `<core-multi-select>` | checkbox dropdown + search; `max-visible`, `max-height`, `floating` |

## Feedback

| Tag | Notes |
|-----|--------|
| `<core-alert>` | `variant` info \| success \| warning \| error; `dismissible` — inline banner |
| `<core-notif-host>` | Corner toast stack; `position`, offsets, `gap`; API `show()`, `clear()` |
| `<core-notif>` | Single toast; `variant`, `message`, `duration` (ms), `dismissible` |
| `<core-tooltip>` | `text`, `position` top \| bottom \| left \| right; `delay`, `hide-delay`; wraps trigger slot |
| `<core-badge>` | `variant` neutral \| primary \| success \| warning \| error; `label` |
| `<core-spinner>` | `size` sm \| md \| lg; `label` (accessible name) |

## Layout

| Tag | Notes |
|-----|--------|
| `<core-container>` | `size` sm \| md \| lg \| xl \| fluid — wraps light DOM |
| `<core-stack>` | `direction` col \| row; `gap` 1 \| 2 \| 3 \| 4 \| 5 \| 6 \| 8; `align` start \| center \| end \| stretch; `justify` start \| center \| end \| between |
| `<core-grid>` | `cols` 1 \| 2 \| 3 \| 4 \| auto |
| `<core-divider>` | optional `label` |
| `<core-card>` | `title`, `subtitle`; body = children; footer = child with `data-core-footer` |
| `<core-tabs>` | `value`, `layout` pills \| underline; children `<core-tab>` + `<core-tab-panel>`; event `core-tabs-change` |
| `<core-tab>` | `value`, `label`, `disabled` — declarative marker for `<core-tabs>` |
| `<core-tab-panel>` | `value` — declarative panel content for `<core-tabs>` |

## Overlay

| Tag | Notes |
|-----|--------|
| `<core-modal>` | `open` (attr/property), accessible `title` or `aria-label`, `size` sm \| lg \| full; `data-core-initial-focus`, `data-core-modal-close`; `show()`, `close()`, `close({ immediate: true })`, `requestClose(reason)`; trapped focus, Escape, focus restoration; events `core-modal-request-close` (cancelable), `core-modal-close`. Optional enter/leave via `--core-overlay-*` (default instant) |
| `<core-side-panel>` | `open`, accessible `title` or `aria-label`, `position` left \| right \| top \| bottom, `size` sm \| lg \| full; `close()`, `close({ immediate: true })`; trapped focus, Escape, focus restoration; event `core-side-panel-close`. Same optional `--core-overlay-*` motion; drawers travel by `--core-overlay-drawer-translate` (default `100%`) |

## Examples

```html
<core-stack direction="row" gap="4" justify="between">
  <core-field label="Email" type="email" placeholder="you@example.com"></core-field>
  <core-button variant="primary" label="Send"></core-button>
</core-stack>

<core-grid cols="auto">
  <core-card title="Step 1">Content</core-card>
  <core-card title="Step 2">Content</core-card>
</core-grid>
```

Rebuild CSS after kit changes: `npm run build` in `CORE_UX`.
