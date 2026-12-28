# MG Fit Book

Customer measurement app for **Mode Glamour**, a fashion design business in Nigeria.
Built mobile-first for an iPhone used while holding a measuring tape, and designed to
work offline.

**Current state: Phase 1 complete (local only).** Phase 2 (installable PWA) and
Phase 3 (Django backend + sync) are not built yet.

## What works in Phase 1

- Customer list with search by name or phone; add, edit and delete (soft delete)
- Duplicate-phone warning when adding or editing a customer (warns, still allows saving)
- Customer page with latest measurements, full immutable history and notes
- Measurement form for the customer's gender, pre-filled from the latest saved set
- Draft of the measurement form saved on every change, restored after an interruption
- Measurement fields per gender: add, rename, reorder and soft-delete
- JSON backup export, plus import with Merge (newest `updated_at` wins) or Replace
- Light / Dark / System theme switcher, remembered on the device, applied before first paint
- Everything is stored in IndexedDB on the device through Dexie; no network calls yet

## Quick start

Requirements: **Node 22.22+** (Vite 8 requirement) and npm. Tested with Node 26.

```bash
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm test` | Run the data-logic test suite once |
| `npm run test:watch` | Run tests in watch mode |
| `npm run typecheck` | TypeScript check only |
| `npm run build` | Typecheck, then build the production app into `frontend/dist/` |
| `npm run preview` | Serve the production build locally |

### Trying it on an iPhone (Phase 1)

Phase 1 is not installable yet — that is Phase 2. To use it in Safari during development:

1. Put the iPhone and computer on the same Wi-Fi.
2. Run `cd frontend && npm run dev -- --host`.
3. Open `http://<your-computer-LAN-IP>:5173` in Safari on the iPhone.

The dev server is plain HTTP, not HTTPS. Over a LAN address Safari does not expose
`crypto.randomUUID()`, so the app falls back to building UUIDs from
`crypto.getRandomValues()`. Adding to the Home Screen in Phase 1 only creates a
bookmark; full offline launch arrives with the service worker in Phase 2.

## Folder structure

```text
MGFitBook/
├── README.md
├── .gitignore
└── frontend/
    ├── index.html                  # viewport-fit=cover + pre-paint theme script
    ├── package.json
    ├── vite.config.ts              # Vite + React + Tailwind; Vitest config
    ├── public/favicon.svg
    └── src/
        ├── main.tsx                # apply theme, seed fixed fields, mount app
        ├── App.tsx                 # routes
        ├── styles/
        │   ├── theme.css           # ALL theme colour tokens (light + dark)
        │   └── index.css           # Tailwind import, token mapping, base styles
        ├── db/
        │   ├── db.ts               # Dexie database and schema versioning
        │   ├── types.ts            # Customer, MeasurementField, MeasurementSet, Draft
        │   ├── seedFields.ts       # fixed-UUID seed fields + idempotent seeding
        │   ├── customers.ts        # repo functions for customers
        │   ├── fields.ts           # repo functions for fields
        │   ├── measurementSets.ts  # repo functions + prefill/draft helpers
        │   ├── drafts.ts           # measurement draft storage
        │   └── backup.ts           # backup format, validation, export, merge/replace
        ├── lib/
        │   ├── ids.ts              # UUID v4 with non-secure-context fallback
        │   ├── phone.ts            # phone digit normalisation
        │   ├── customerSearch.ts   # search + duplicate-phone matching
        │   ├── numbers.ts          # strict positive-decimal parsing
        │   ├── time.ts             # timestamps, dates, taken_at helpers
        │   ├── theme.ts            # theme store, persistence, system listener
        │   ├── files.ts            # file download helper
        │   ├── errors.ts, cx.ts    # small helpers
        │   └── *.test.ts           # helper tests
        ├── components/             # Button, Screen, PageHeader, SegmentedControl,
        │                           # ConfirmDialog, FormField, Notice, EmptyState, icons
        ├── features/
        │   ├── customers/          # CustomerListPage, CustomerFormPage, CustomerDetailPage
        │   ├── measurements/       # MeasurementFormPage
        │   ├── fields/             # FieldsPage
        │   ├── settings/           # SettingsPage (theme switcher + links)
        │   ├── backup/             # BackupPage
        │   └── NotFoundPage.tsx
        └── test/                   # fake-indexeddb setup, DB reset, factories
```

`backend/` will be added in Phase 3.

## How the data layer works

The screens **never read or write IndexedDB directly**. They call small functions in
`src/db/`, and reads use `useLiveQuery` (from `dexie-react-hooks`) so a screen updates by
itself when its table changes. In Phase 3 the same write functions are where outbox
entries will be added, without rewriting the screens.

### Records and tables

All domain records have `id` (UUID made on the device), `created_at`, `updated_at` and
`deleted_at` (timestamp while soft-deleted, `null` while live). Timestamps are ISO
strings in UTC; `owner` and `server_updated_at` are added on the server in Phase 3.

| Dexie table | Key / indexes | Contents |
| --- | --- | --- |
| `customers` | `id`, `name`, `updated_at` | `name, phone, gender (M/F), notes` |
| `fields` | `id`, `gender`, `[gender+position]`, `updated_at` | `name, gender, position` |
| `measurement_sets` | `id`, `customer_id`, `taken_at`, `updated_at` | `customer_id, taken_at, unit (in/cm), values {field_id: number}, notes` |
| `measurement_drafts` | `customer_id` | unsaved form state; **not** a synced record |

Schema versioning lives in `db.ts`. When Phase 3 needs a new table or index, add
`this.version(2).stores({...})` — never edit version 1, or existing phones cannot upgrade.

### Seeding and fixed IDs

`seedFields.ts` hard-codes the 27 seed fields with fixed UUIDs (UUID v5 of
`field/<gender>/<slug>`). Seeding runs on every launch and only inserts IDs that are
missing. A seed field that was renamed stays renamed; one that was soft-deleted is not
brought back. The Phase 3 Django seed/fixture must copy these exact IDs, because
measurement sets refer to fields by ID.

### Soft deletes

- **Customer:** `deleted_at` is set, the customer disappears from the list, and their
  draft is removed. Their measurement sets stay in the database so backups and later sync
  keep history.
- **Field:** `deleted_at` is set, so it vanishes from new measurement forms and from the
  field manager. The row stays, so older sets still resolve the field's ID to its name.
  Renaming a field updates how old sets display it, because sets store IDs, not names.
- **Backup:** includes soft-deleted rows as tombstones so a restore is faithful. Drafts
  are intentionally excluded — they are unsaved working state, not customer data.

### Measurement sets

- Saving always **inserts a new set**; history is never edited or overwritten.
- A new form is pre-filled from the customer's latest set by `taken_at` (ties broken by
  `created_at`). Only fields that are still live for the customer's current gender are
  copied. With no previous set it starts blank in inches.
- One unit per set. Numbers are parsed as positive decimals (`15`, `15.25`) and stored
  unchanged in that unit. **Switching the unit does not convert existing numbers.**
- Blank fields are allowed; at least one measurement is required. Invalid entries show a
  per-field message and nothing is saved.
- `taken_at` defaults to now (date picker can change it). Backdated sets sort by
  `taken_at`, so the newest date is still "Latest measurements".
- Changing a customer's gender is allowed with a warning: old sets keep showing their
  original fields, new forms use the new gender's fields, and a pending draft for that
  customer is discarded on save.

### Duplicate phone numbers

Phone is optional and **not unique**. The warning compares normalised digits and treats
`0803 123 4567`, `2348031234567` and `+234 803 123 4567` as the same Nigerian number.
The customer being edited is excluded. The same normalisation powers phone search,
including partial numbers and the `+234` / leading-`0` forms.

### Drafts

The measurement form writes a draft on every change — values as **raw text** (so `"15."`
survives), plus date, unit and notes. Reopening the form restores it and shows a
"Discard draft" option. Saving a set deletes the draft in the same IndexedDB transaction,
so an interruption can never leave both. Deleting the customer or changing their gender
also clears the draft. Leaving the form without editing creates no draft.

### Backup format and import

```json
{
  "format": "mg-fit-book-backup",
  "version": 1,
  "exported_at": "2026-12-28T10:00:00.000Z",
  "data": {
    "customers": [],
    "fields": [],
    "measurement_sets": []
  }
}
```

- Export writes every row of the three domain tables (including tombstones), sorted by
  ID. On iPhone the file lands in Downloads (Files app) or opens the share sheet.
- Import reads the whole file first, validates every field, type, UUID, timestamp,
  duplicate ID and reference (sets → customers and fields, values → fields) before
  touching the database. Any problem rejects the file with a readable message.
- **Merge** keeps local records and only writes incoming records that are missing or have
  a strictly newer `updated_at`. A local record wins a timestamp tie. Drafts for
  customers who end up deleted are removed.
- **Replace** asks for confirmation, clears customers, fields, sets and drafts, and
  restores the backup exactly.
- Both modes run in one transaction. The file includes soft-deleted tombstones, so the
  "live" counts shown in the UI can be lower than the raw row counts in the JSON.

## Theme and colours

All app colours live in **`frontend/src/styles/theme.css`** as CSS variables. Tailwind
maps them to semantic classes (`bg-bg`, `bg-surface`, `text-text`, `text-muted`,
`text-accent`, `bg-primary`, `text-on-primary`, `border-border`, `bg-danger`,
`text-on-danger`) in `styles/index.css`. Change the hex values in `theme.css` and the
whole app re-colours.

| Role | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--mg-bg` | `#FFFFFF` | `#16121C` | Page background, input wells, selected labels |
| `--mg-surface` | `#F7F3FB` | `#211B2A` | Cards, segmented tracks, notices |
| `--mg-primary` | `#B794D6` | `#C9ACE8` | Primary button / selected segment background |
| `--mg-on-primary` | `#241B2F` | `#241B2F` | Text and icons on primary |
| `--mg-accent` | `#6B4A8E` | `#C9ACE8` | Eyebrows, links, badges, warnings, focus outline |
| `--mg-text` | `#241B2F` | `#F4F0F8` | Main text |
| `--mg-muted` | `#6E6479` | `#B3A9BF` | Hints, dates, placeholders, secondary text |
| `--mg-border` | `#E6DCF0` | `#362D43` | Borders and dividers |
| `--mg-danger` | `#A1263D` | `#FF9EAD` | Delete buttons, error text, invalid borders |
| `--mg-on-danger` | `#FFFFFF` | `#241B2F` | Text on danger buttons |

`--mg-danger` / `--mg-on-danger` are the only additions beyond the supplied palette,
needed for destructive actions and error messages.

**Contrast (WCAG 2.1, AA needs 4.5:1 for normal text).** The pale primary lilac is never
used as text on a light background; it is only a button background with `#241B2F` text.

| Pair | Light | Dark |
| --- | --- | --- |
| Text on background | 16.5 | 16.4 |
| Text on surface | 15.1 | 14.9 |
| Muted on background | 5.6 | 8.2 |
| Muted on surface | 5.1 | 7.5 |
| Accent on background | 7.0 | 9.3 |
| Accent on surface | 6.4 | 8.4 |
| `on-primary` on primary | 6.5 | 8.3 |
| `on-danger` on danger | 7.3 | 8.4 |
| Danger on surface | 6.7 | 8.6 |

### Theme switcher

- Options are **Light, Dark, System**; default is **System** (follows
  `prefers-color-scheme` and reacts when the phone switches appearance while the app is
  open). The choice is stored in `localStorage` under `mgfb.theme`.
- **No flash:** a small inline script in `index.html` runs in `<head>` before the
  stylesheet and sets `<html data-theme="light|dark">` from the saved choice (or the
  system setting). `theme.css` switches tokens on `html[data-theme="dark"]`.
- `src/lib/theme.ts` reads the resolved background from the `--mg-bg` CSS variable and
  updates `<meta name="theme-color">`; the static value in `index.html` is only a
  pre-script fallback.
- Works offline: it uses only CSS variables, `localStorage` and `matchMedia`.
- The switcher is on **Settings**. If `localStorage` is blocked, the choice still applies
  for the session.

## Notes for React / TypeScript / Dexie newcomers

- **Components and hooks.** Each screen is a function that returns JSX. `useState` holds
  values that change (form fields, dialogs); `useEffect` runs side effects such as loading
  initial data or showing a native `<dialog>`. Everything is typed, and
  `npm run typecheck` (also part of `npm run build`) catches mistakes.
- **Live reads with Dexie.** `useLiveQuery(() => listCustomers(), [])` runs an IndexedDB
  query and re-runs it automatically when the underlying tables change. That is why
  saving a field or importing a backup updates lists without manual refreshes. The
  measurement form deliberately loads once with `useEffect` instead, so draft writes
  cannot reset what is being typed.
- **Why client UUIDs?** Records must be creatable offline and uploaded later without
  asking the server for an ID. IDs are therefore made on the device; Phase 3 upserts by
  this ID. The `getRandomValues` fallback exists for plain-HTTP LAN testing on iPhone.
- **Why raw strings in drafts?** Converting to numbers too early would lose unfinished
  input like `"15."`. Parsing happens only on save.
- **Tailwind v4 tokens.** `styles/index.css` imports Tailwind and maps each `--mg-*`
  variable to a Tailwind colour with `@theme inline`, which is why utilities like
  `bg-surface` follow theme switches at runtime without rebuilding CSS.
- **Custom utilities.** `pt-safe`, `pb-safe`, `pb-safe-bar` and `pb-safe-content` add
  `env(safe-area-inset-*)` padding for the notch and home indicator; the sticky header
  and bottom action bars use them.
- **Routing.** `react-router` renders each screen on its own URL (browser back/forward
  work). `ScrollToTop` resets scroll on navigation. If the built app is hosted on a plain
  static host, configure a fallback of unknown paths to `index.html` (Phase 2's service
  worker will also handle navigations offline).
- **Native dialog.** `ConfirmDialog` uses the browser's `<dialog>` element for focus
  trapping, backdrop and Escape handling instead of a custom modal.
- **Testing.** Vitest runs in Node against `fake-indexeddb`, so the real Dexie code is
  exercised without a browser. Tests cover the fixed seed fields, customer/field/measurement
  repositories, drafts, pre-fill rules, backup validation, merge/replace, phone/search,
  number parsing, dates and theme resolution. UI behaviour was additionally verified in
  headless Chromium at 375 px wide in light and dark themes.

## Manual test checklist (Phase 1)

1. **Theme:** open Settings. Pick Dark → app turns dark immediately and the browser bar
   colour follows; reload → still dark. Pick System and change the phone's appearance →
   app follows. Pick Light. Clear storage / use a fresh tab → defaults to System.
2. **Fields:** Settings → Measurement fields. Switch Female/Male. Add a field, try a
   duplicate name (error), rename, move up/down, delete one and read the confirmation.
3. **Customers:** add a customer. Add a second using the first one's phone written as
   `+234…` → duplicate warning appears, saving still works. Search by partial name and by
   phone digits.
4. **Measurements:** open a customer → Take measurements. Fill some fields (leave others
   blank), try `15.` then Save → validation message. Reload the page mid-entry → draft
   is restored with raw text, unit, date and notes. Fix and Save → new set appears as
   Latest measurements. Take another set → fields are pre-filled, switching unit does not
   convert numbers, and the first set moves to History (expand it).
5. **Deleted field:** delete `waist` in Settings → Fields. Existing sets still show
   "waist" and its values; a new measurement form no longer has it.
6. **Gender change:** edit a customer with measurements, switch gender → warning shown;
   existing sets remain and new forms use the new gender's fields.
7. **Backup:** Settings → Backup & restore → Export backup → JSON file downloads. Add a
   temporary customer, then import the file with Merge (temporary customer stays; existing
   records kept as identical) and again with Replace (temporary customer disappears).
   Try importing a non-JSON or unrelated JSON file → clear error, no changes.
8. **Delete:** edit a customer → Delete customer → confirm. They leave the list.

## Not built yet

Phase 2 (PWA install, offline app shell, icons, iOS home-screen meta tags, storage
persistence, Add-to-Home-Screen help) and Phase 3 (Django API, login, outbox, push/pull
sync, sync status). Staff accounts, orders, payments, photos and customer-facing pages
are out of scope for now.
