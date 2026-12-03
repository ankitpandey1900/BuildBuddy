# BuildBuddy Design Tokens & Visual Specification

**Status:** Approved Visual System
**Reference:** [AGENTS.md](../AGENTS.md)
**Visual Style:** macOS system appearance (System Settings, Xcode, Finder) applied to an engineering workbench

Tokens live in `src/index.css` (CSS variables per theme) and `tailwind.config.ts` (scale, radii, fonts).

---

## 1. Core Principles

1. **Hierarchy through type, not boxes.** Pages open with a large title (`PageHeader`). Sections are a 15px semibold heading above a grouped inset list. No boxed header bars, no cards inside cards.
2. **Grouped inset lists.** Content sits in white (light) or `#1F1F21` (dark) groups on a grey canvas, with inset hairline separators between rows. Rows are at least 44px tall and end in a chevron when they navigate.
3. **One accent.** Graphite is the only accent: near-black in light mode, near-white in dark. It drives primary buttons, selection, links, focus ring and progress. Links carry a quiet underline because they share the label color. Status colors appear only where they carry meaning (severity, warnings).
4. **Sentence case everywhere.** No all-caps labels, no tracked-out eyebrows. The only caps are acronyms and file formats (`GET`, `SVG`).
5. **Monospace only for code.** File paths, routes, symbol names, hashes and source. Never for buttons, labels, counts or headings.
6. **Floating layers only get shadows.** Menus, popovers, dialogs, the command palette and diagram HUDs. Base views stay flat.
7. **No decoration.** No gradients, glows, sparkles or decorative animation (AGENTS.md).

---

## 2. Typography

### 2.1 Font Stacks
* **UI:** `-apple-system`, `BlinkMacSystemFont`, `"SF Pro Text"`, `"Inter Variable"`, `"Segoe UI Variable"`, `"Segoe UI"`, `system-ui`, `sans-serif`
  * macOS renders SF Pro. Windows and Linux render Inter (bundled offline via `@fontsource-variable/inter`, optical sizing on).
* **Code:** `"SF Mono"`, `"Cascadia Code"`, `Consolas`, `Menlo`, `Monaco`, `monospace`

### 2.2 Type Scale

| Token | Size / Line | Tracking | Usage |
|---|---|---|---|
| `text-caption` / `text-micro` | 11 / 14 | 0 | Keyboard hints, smallest metadata |
| `text-meta` | 12 / 16 | 0 | Secondary text, table headers, row subtitles |
| `text-body` | 13 / 18 | -0.003em | Default UI text |
| `text-subheading` | 15 / 20 | -0.01em | Section headings above grouped lists |
| `text-heading` | 20 / 25 | -0.017em | Headline figures, document section titles |
| `text-title` | 22 / 28 | -0.02em | Page titles (`PageHeader`) |
| `text-display` | 28 / 34 | -0.022em | Overview project name, welcome window |

Document body copy (Markdown) is 14 / 24 for reading comfort.

---

## 3. Spacing & Radii

* 4px grid. Page gutters: 20px (narrow) / 32px. Gap between Overview sections: 36px.
* **`rounded-sm` 6px:** buttons, inputs, segmented-control thumbs.
* **`rounded-md` 8px:** list rows, segmented-control tracks, small panels.
* **`rounded-lg` 12px:** grouped lists, menus, popovers, diagram HUDs.
* **`rounded-xl` 14px:** dialogs, command palette, welcome window, document sheet.

---

## 4. Color Tokens

### 4.1 Surfaces

| Token | CSS Variable | Dark | Light | Usage |
|---|---|---|---|---|
| Canvas | `--bg-canvas` | `#161617` | `#F5F5F7` | Window background behind groups |
| Surface | `--bg-surface` | `#1F1F21` | `#FFFFFF` | Grouped lists, tables, toolbar |
| Elevated | `--bg-elevated` | `#2A2A2D` | `#EDEDF0` | Segmented-control tracks, inputs in dark, menus in dark |
| Sidebar | `--bg-sidebar` | `#1B1B1D` | `#EEEEF0` | Navigation sidebar, status bar |
| Hover | `--bg-hover` | `rgba(255,255,255,.06)` | `rgba(0,0,0,.045)` | Row and button hover |
| Active | `--bg-active` | `rgba(255,255,255,.10)` | `rgba(0,0,0,.08)` | Selected sidebar row, pressed |

### 4.2 Labels

| Token | Dark | Light | Usage |
|---|---|---|---|
| `--text-primary` | `#F5F5F7` | `#1D1D1F` | Titles, primary text |
| `--text-secondary` | `#A1A1A6` | `#5E5E63` | Body copy, descriptions |
| `--text-muted` | `#8E8E93` | `#6E6E73` | Metadata, table headers |
| `--text-faint` | `#5C5C61` | `#AEAEB2` | Chevrons, placeholders for empty values |

### 4.3 Separators

| Token | Dark | Light |
|---|---|---|
| `--border-subtle` | `rgba(255,255,255,.07)` | `rgba(0,0,0,.06)` |
| `--border-default` | `rgba(255,255,255,.11)` | `rgba(0,0,0,.10)` |
| `--border-strong` | `rgba(255,255,255,.20)` | `rgba(0,0,0,.20)` |
| `--border-focus` | `#AEAEB2` | `#6E6E73` |

### 4.4 Accent (Graphite)

| Token | Dark | Light |
|---|---|---|
| `--accent-default` | `#F5F5F7` | `#1D1D1F` |
| `--accent-hover` | `#FFFFFF` | `#3A3A3C` |
| `--accent-contrast` | `#1D1D1F` | `#FFFFFF` |
| `--accent-subtle` | `rgba(255,255,255,.10)` | `rgba(0,0,0,.06)` |
| `--accent-text` | `#F5F5F7` | `#1D1D1F` |

Text and icons placed on an accent fill use `text-accent-contrast`, never `text-white`.

### 4.5 Status

| Semantic | Dark text | Light text |
|---|---|---|
| Success | `#30D158` | `#248A3D` |
| Warning | `#FF9F0A` | `#B25000` |
| Danger | `#FF453A` | `#D70015` |
| Info | `#409CFF` | `#0066CC` |

Each has a `-bg` tint (~10–14% alpha) and `-border` (~26–30% alpha).

### 4.6 Architecture Layers & Chart Series

| Layer | Dark | Light |
|---|---|---|
| Frontend | `#0A84FF` | `#0071E3` |
| Backend | `#FF9F0A` | `#C96800` |
| Data | `#30D158` | `#248A3D` |
| Shared | `#BF5AF2` | `#8944AB` |
| Config | `#8E8E93` | `#6E6E73` |
| External | `#FF375F` | `#D30F45` |

Language and layer bars use these in order; series beyond five fall back to Config grey.

### 4.7 HTTP Methods

Colored monospace text, no chip: GET success, POST accent, PUT/PATCH warning, DELETE danger (`src/lib/httpMethod.ts`).

---

## 5. Shared Components

* **`PageHeader`** (`ui/PageHeader.tsx`): large title, optional count, one-sentence subtitle, actions on the right. Used by every top-level page.
* **`StatFigures`** (`ui/StatFigures.tsx`): headline numbers on the canvas, no boxes. Clickable figures filter the page; the active one shows `bg-active`.
* **`Section` / `Row`** (`overview/OverviewSections.tsx`): grouped inset list with section header, footer note and chevron rows.
* **`SegmentedControl`**: grey track with a raised white thumb (lifted grey in dark).
* **Menus:** rounded-lg, highlighted item in graphite with contrasting text.

---

## 6. Focus & Motion

* **Focus ring:** `2px solid var(--border-focus)` on `:focus-visible`, `outline-offset: 2px`.
* **Motion:** 150ms `cubic-bezier(0.25, 0.1, 0.25, 1)` on color and opacity. Disabled under `prefers-reduced-motion`.
* **Floating shadows:** `--shadow-menu` and `--shadow-modal` include a 0.5px ring so floating layers read without a border.
