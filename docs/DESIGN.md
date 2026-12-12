# DevJobs design system

**The honest remote developer job index.** The interface should read like a well-set technical
reference: calm, precise and dense where it helps. It should earn trust by showing facts plainly,
including the facts that are missing.

Live reference: `/styleguide` (development only; it returns a 404 in production builds). Tokens
live in `src/app/globals.css`. Components live in `src/components/`.

## 1. Principles

1. **Facts first, in the same place every time.** Every listing answers the same questions in the
   same order: who, what, where you can work from, salary when disclosed, how recent, and which
   source.
2. **Say what is missing.** An undisclosed salary is shown as a quiet "—" in rows and as "Not
   disclosed" on detail pages. It is never left blank in the facts panel and never estimated.
   Unknown dates stay unknown.
3. **Editorial hierarchy, not decoration.** Serif display headings, sans body text and mono
   metadata do the work. Structure comes from hairline rules and alignment, not boxes, shadows or
   gradients.
4. **One accent.** Vermilion marks the primary action, the current location and links in prose.
   Company logos supply all other colour.
5. **Works before JavaScript.** Search, filters, pagination, the FAQ and navigation are plain HTML
   (GET forms, `<a href>` and `<details>`). JavaScript enhances them and is never required.
6. **Honest numbers only.** Any number on a page is computed from the catalog at render time.
   Nothing is invented or rounded up.

## 2. Tokens

All tokens are CSS custom properties on `:root` in `globals.css`.

**Colour.** Colours use `light-dark()` and are driven by `color-scheme`.
`:root[data-theme=light|dark]` pins a theme. Without a pinned theme, the page follows the system
setting.

| Token                                     | Light / Dark          | Use                                                                                    |
| ----------------------------------------- | --------------------- | -------------------------------------------------------------------------------------- |
| `--color-bg`                              | `#f6f5f1` / `#121211` | Page (warm paper / near black)                                                         |
| `--color-surface`                         | `#fff` / `#1a1a18`    | Panels, inputs, the apply card                                                         |
| `--color-sunken`                          | `#eeece6` / `#0c0c0b` | Chips, hover fills, skeletons                                                          |
| `--color-ink`                             | `#16161a` / `#edebe5` | Text and strong rules (section heads)                                                  |
| `--color-ink-2`                           | `#46464d` / `#bcb9b1` | Secondary text                                                                         |
| `--color-ink-3`                           | `#66656c` / `#94918a` | Metadata. Lowest text contrast allowed (≥ 4.5:1 on bg and surface)                     |
| `--color-rule`                            | `#dcd9d1` / `#2c2b28` | Decorative hairlines only                                                              |
| `--color-rule-strong`                     | `#8c8a84` / `#6e6b65` | Borders of controls (≥ 3:1, WCAG 1.4.11)                                               |
| `--color-accent`                          | `#c2410c` / `#ff7b47` | Primary buttons, current-page bar, focus                                               |
| `--color-accent-text`                     | `#ad3a0b` / `#ff8a5b` | The accent used as small text                                                          |
| `--color-positive` / `caution` / `danger` | (see file)            | Status only. Always paired with a word or icon; colour is never the signal on its own. |
| `--color-logo-tile`                       | `#fff` / `#f4f3ef`    | Logos always sit on a light tile, so dark marks stay visible in dark mode              |

`prefers-contrast: more` darkens ink-2, ink-3 and rules and thickens borders.
`forced-colors` falls back to system colours.

**Type.** Three families are loaded through `next/font` with metric-matched fallbacks, so there is
no layout shift:

- Schibsted Grotesk (`--font-sans`): interface and body text.
- Newsreader (`--font-display`): h1 and h2 only.
- IBM Plex Mono (`--font-mono`): metadata, numbers and labels. Tabular figures are always on.

| Token        | Size             | Family  | Use                            |
| ------------ | ---------------- | ------- | ------------------------------ |
| `--text-4xl` | 36→60 px (fluid) | display | Home headline only             |
| `--text-3xl` | 30→42 px         | display | Page h1                        |
| `--text-2xl` | 24→30 px         | display | Section h2                     |
| `--text-xl`  | 22 px            | sans    | h3, prose sub-headings         |
| `--text-lg`  | 18 px            | sans    | Ledes, prose                   |
| `--text-md`  | 16 px            | sans    | Body, row titles               |
| `--text-sm`  | 14 px            | sans    | Secondary text                 |
| `--text-xs`  | 12 px            | mono    | Metadata (age, salary, source) |
| `--text-2xs` | 11 px            | mono    | Upper-case labels, legends     |

Headings use `text-wrap: balance` and paragraphs use `text-wrap: pretty`. Prose runs at a
`--prose-max` (42rem) measure.

**Space and layout.**

- Spacing follows a 4 px scale (`--space-1` to `--space-24`). `--section-gap` sets the vertical
  rhythm between sections.
- `--page-max` is 78rem and `--gutter` is fluid.
- `--tap` is 2.75rem: every control is at least 44 px tall below 48rem.
- Breakpoints, in rem: 40 (rows stop stacking), 48 (tablet), 64 (sidebars and split sections) and
  80 (wide boards).
- The job row uses a container query (`job-row`) rather than viewport width, so it works in narrow
  columns too.

**Shape and motion.**

- Radii run from 2 to 10 px. Pills are not used.
- Shadows are reserved for floating layers (the mobile menu, the filter sheet and popovers).
- Motion lasts 120–200 ms on colour and opacity only, and is disabled under
  `prefers-reduced-motion`.

## 3. Components

Server Components are the default. Client components are marked with ●.

| Component                                              | File               | Rules                                                                                                                                                                                   |
| ------------------------------------------------------ | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`, `ButtonLink`                                 | `ui/Button`        | Variants: `primary` (accent; at most one per view), `secondary`, `ink`, `ghost`. `Button` defaults to `type="button"`. Use `ButtonLink` for navigation; never use a button to navigate. |
| `Badge`, `Chip`, `RemovableChip`                       | `ui/Badge`         | A Badge is a status word (Archived, 72% match). A Chip is a tag. A RemovableChip is an active-filter link and its label names the filter.                                               |
| `Notice`                                               | `ui/Notice`        | Inline message with an icon and a title. Tones: info, caution, danger, positive. Pass `role="alert"` only for errors that appear after an action.                                       |
| `EmptyState`                                           | `ui/EmptyState`    | Say what is empty, why, and give one next step. Set the heading level to fit its context.                                                                                               |
| `PageHeader`, `RunningHead`, `Breadcrumbs`             | `ui/PageHeader`    | One per page. It owns the page's only h1. The running head is a mono label over an ink rule.                                                                                            |
| `Section`, `SectionAction`                             | `ui/Section`       | Each section has an ink rule, then an h2. `split` places the title in a 4-column aside at 64rem and wider.                                                                              |
| `StatGrid`                                             | `ui/StatGrid`      | Two to four real figures, each with a label and an optional note. Hairlines appear only between tiles.                                                                                  |
| `DataTable`                                            | `ui/DataTable`     | Numeric columns are right-aligned in mono. Below 40rem each row stacks into label/value pairs. Always give it a caption.                                                                |
| `LinkGrid`                                             | `ui/LinkGrid`      | An index of links with optional counts, such as categories, shortcuts and (later) companies.                                                                                            |
| `Faq`                                                  | `ui/Faq`           | Built on native `<details>`. The questions must match any FAQ JSON-LD on the page word for word.                                                                                        |
| `Prose`, `ProseNote`                                   | `ui/Prose`         | Long-form text. It is also used for parsed job descriptions.                                                                                                                            |
| `Pagination`                                           | `ui/Pagination`    | Crawlable links with `rel` prev/next. Shows compact "x / y" on phones and always includes a summary line.                                                                               |
| `Field`, `TextInput`, `Select`, `Choice`, `FieldError` | `ui/Field`         | Every control has a visible or screen-reader-only label. Errors use `role="alert"` and are linked with `aria-describedby`.                                                              |
| `FilterGroup`                                          | `ui/FilterGroup`   | A fieldset of radio or checkbox options with counts. Zero-count options are disabled unless already selected. The `form` attribute lets it live outside the `<form>`.                   |
| `JobRow`, `JobList`                                    | `jobs/JobRow`      | The core unit (see below).                                                                                                                                                              |
| `CompanyLogo` ●                                        | `jobs/CompanyLogo` | A plain `<img>`: explicit size, lazy loading, `decoding=async`, `referrerPolicy=no-referrer`. A monogram sits underneath as the fallback, so there is no shift and no broken icon.      |
| `SaveToggle` ●, `MatchScore` ●                         | `jobs/…`           | Islands inside server-rendered rows.                                                                                                                                                    |
| `JobDetail`, `JobDescription`                          | `jobs/…`           | The description is parsed into headings, lists and paragraphs by `description.ts`. HTML is never injected.                                                                              |
| `QuickSearch`                                          | `jobs/QuickSearch` | A GET form to `/jobs`. It works without JavaScript.                                                                                                                                     |
| `JobsDirectory` ●, `ActiveFilters`                     | `directory/…`      | The `/jobs` shell. URL-driven state, focus preserved, and a filter sheet on mobile.                                                                                                     |
| `SiteHeader`, `SiteFooter`, `nav-config`               | `site/…`           | Navigation is generated from config. Routes marked `live: false` are never rendered.                                                                                                    |
| `ArticleLayout`, `AsideBlock`                          | `content/…`        | About and legal pages.                                                                                                                                                                  |

**Job row anatomy.**

```
[logo]  Title (the link; stretched over the whole row)              USD 120k–150k /yr   [save]
        Company · Location, clamped to one line                       3d ago · Himalayas
        [Archived] [72% match] Tag  Tag  Tag  +2
```

- The save toggle sits above the stretched link and has its own tab stop.
- The date is `<time datetime>`. Updated dates read "Updated 3d ago".
- Below 40rem of container width the row stacks: title, meta, facts, tags.
- `data-job-row`, `data-job-id` and `data-archived` are stable test hooks. Do not style with them.

## 4. Usage rules

- **Links.**
  - Use `next/link` for internal links.
  - Job links, pagination, footer, breadcrumbs and grids use `prefetch={false}`, because every job
    page is rendered on demand by the Worker. Only the header's primary nav (static pages) prefetches.
  - Links that open in a new tab use `rel="noopener noreferrer"` and show an arrow icon.
- **Headings.**
  - One h1 per page, always from `PageHeader` or `Hero`.
  - Sections use h2; rows in a list use h3.
  - Never skip a level for size; use a class instead.
- **Colour.**
  - Accent fill is for the primary action and current state only.
  - Status colour always comes with text or an icon.
  - Never place text on `--color-rule`.
- **Numbers.**
  - Mono with tabular figures, always.
  - Format with `formatCount`.
  - Show salary ranges as written by the source and compacted (`compactSalary`). Never convert
    currencies.
- **Analytics.** Mark links with `data-track-view` or `data-track-apply` instead of adding click
  handlers. `SiteAnalytics` listens at the document level.
- **Client components.** Add a client component only for state that must react to the visitor:
  storage, the theme or the filter sheet. Pass the smallest props you can.
- **Test hooks** (`data-*`): `job-row`, `save-toggle`, `apply-panel`, `apply`, `field-error`,
  `filter-group`, `active-filter`, `saved-empty`, `saved-link`, `match-score`, `faq`,
  `faq-section`, `theme-toggle`, `pagination`, `mobile-menu`.

## 5. Page anatomies for the next phase

These routes exist in `nav-config.ts` as `live: false`. Set `live: true` only once the route ships.

**`/remote-jobs` (Browse).**

- `PageHeader`: breadcrumbs, h1, a lede with real counts.
- A `StatGrid` showing active listings, listings with salary, and the newest listing.
- A `LinkGrid` per axis (specialty, seniority, region) with counts.
- A Section "Newest" holding a `JobList` of 12 and a `SectionAction` linking to `/jobs`.
- An FAQ with matching JSON-LD.

**`/companies` and `/companies/[slug]`.**

- Index: `PageHeader`, then an A–Z `LinkGrid` (company name with its active-listing count).
  Paginate it with `Pagination` if it grows beyond about 300.
- Company page:
  - header with `CompanyLogo` at 56 px, the h1 and a `RunningHead` meta "N active listings";
  - a key-facts `dl` built only from data present in listings (sources, locations, salary
    disclosure rate);
  - a `JobList` of all active roles;
  - an archived roles list, using a caution `Badge` on each row;
  - never an invented description or rating.

**`/insights`.**

- `ArticleLayout` with dated posts.
- Each figure is a `DataTable` or `StatGrid` computed at build time from the catalog, with a
  `ProseNote` naming the snapshot date and method.
- Charts, if added, must have a table equivalent.

## 6. Do / don't

| Do                                                                       | Don't                                                     |
| ------------------------------------------------------------------------ | --------------------------------------------------------- |
| Align metadata in a mono column so values can be scanned down the page   | Centre long lists or put each fact in its own card        |
| Use hairlines and an ink rule above sections                             | Use drop shadows, gradients, glow or glass on content     |
| Show "—" or "Not disclosed" for missing data                             | Hide the field or estimate a value                        |
| Let logos bring colour                                                   | Add illustration, emoji icons or a second accent          |
| Write precise, plain labels ("Apply on Himalayas", "Updated 3d ago")     | Use hype ("Dream job!", "Top talent")                     |
| Keep primary content in SSR HTML                                         | Load listings with client-side fetches on indexable pages |
| Test both themes, 320 to 1920 px, keyboard only, and with reduced motion | Ship a component that only works with a mouse             |
