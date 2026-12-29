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
- `--tap` is 2.75rem: every control is at least 44 px tall below 48rem. Wider layouts may tighten
  rows only when the main pointer is a mouse (`pointer: fine`), so a landscape iPad keeps 44 px.
- Form controls use 16 px text on any touch screen (`any-pointer: coarse`), because iOS Safari
  zooms into smaller text on focus.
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

| Component                                              | File                  | Rules                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------ | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Button`, `ButtonLink`                                 | `ui/Button`           | Variants: `primary` (accent; at most one per view), `secondary`, `ink`, `ghost`. `Button` defaults to `type="button"`. Use `ButtonLink` for navigation; never use a button to navigate.                                                                                                                                                                         |
| `Badge`, `Chip`, `RemovableChip`                       | `ui/Badge`            | A Badge is a status word (Archived, 2 of 3 skills). A Chip is a tag. A RemovableChip is an active-filter link and its label names the filter.                                                                                                                                                                                                                   |
| `Notice`                                               | `ui/Notice`           | Inline message with an icon and a title. Tones: info, caution, danger, positive. Pass `role="alert"` only for errors that appear after an action.                                                                                                                                                                                                               |
| `EmptyState`                                           | `ui/EmptyState`       | Say what is empty, why, and give one next step. Set the heading level to fit its context.                                                                                                                                                                                                                                                                       |
| `PageHeader`, `RunningHead`, `Breadcrumbs`             | `ui/PageHeader`       | One per page. It owns the page's only h1. The running head is a mono label over an ink rule.                                                                                                                                                                                                                                                                    |
| `Section`, `SectionAction`                             | `ui/Section`          | Each section has an ink rule, then an h2. `split` places the title in a 4-column aside at 64rem and wider.                                                                                                                                                                                                                                                      |
| `StatGrid`                                             | `ui/StatGrid`         | Two to four real figures, each with a label and an optional note. Hairlines appear only between tiles.                                                                                                                                                                                                                                                          |
| `DataTable`                                            | `ui/DataTable`        | Numeric columns are right-aligned in mono. Below 40rem each row becomes a block: row header, then label-over-value pairs two to a line (`wide` columns take the line). Always give it a caption.                                                                                                                                                                |
| `LinkGrid`                                             | `ui/LinkGrid`         | An index of links with optional counts or a description line: categories, related pages, the companies A–Z. `minColumn` accepts any length, including `clamp()`.                                                                                                                                                                                                |
| `Faq`                                                  | `ui/Faq`              | Built on native `<details>`. The questions must match any FAQ JSON-LD on the page word for word.                                                                                                                                                                                                                                                                |
| `Prose`, `ProseNote`                                   | `ui/Prose`            | Long-form text. It is also used for parsed job descriptions.                                                                                                                                                                                                                                                                                                    |
| `Pagination`                                           | `ui/Pagination`       | Crawlable links with `rel` prev/next. Shows compact "x / y" on phones and always includes a summary line.                                                                                                                                                                                                                                                       |
| `Field`, `TextInput`, `Select`, `Choice`, `FieldError` | `ui/Field`            | Every control has a visible or screen-reader-only label. Errors use `role="alert"` and are linked with `aria-describedby`.                                                                                                                                                                                                                                      |
| `FilterGroup`                                          | `ui/FilterGroup`      | A fieldset of radio or checkbox options with counts. Zero-count options are disabled unless already selected. The `form` attribute lets it live outside the `<form>`. `collapseAfter` + `moreLabel` put a long tail behind a native `<details>` (open when its option is selected; scrolls in place only in the desktop sidebar). "Any" options carry no count. |
| `JobRow`, `JobList`                                    | `jobs/JobRow`         | The core unit (see below).                                                                                                                                                                                                                                                                                                                                      |
| `CompanyLogo` ●                                        | `jobs/CompanyLogo`    | A plain `<img>`: explicit size, lazy loading, `decoding=async`, `referrerPolicy=no-referrer`. A monogram sits underneath as the fallback, so there is no shift and no broken icon.                                                                                                                                                                              |
| `SaveToggle` ●, `MatchScore` ●                         | `jobs/…`              | Islands inside server-rendered rows.                                                                                                                                                                                                                                                                                                                            |
| `JobDetail`, `JobDescription`                          | `jobs/…`              | The description is parsed into headings, lists and paragraphs by `description.ts`. HTML is never injected. See "Job page anatomy".                                                                                                                                                                                                                              |
| `CompactJobList`                                       | `jobs/CompactJobList` | Logo, two-line title, company · place, stated pay. For asides and narrow columns. No tags, no save toggle.                                                                                                                                                                                                                                                      |
| `eligibilityView`, `countryName` (server only)         | `jobs/eligibility`    | "Where you can work from" in words: country names (never ISO codes), regions, readable time-zone spans, the raw text. Imports the country table: never use it in a client component.                                                                                                                                                                            |
| `companyLogo`, `withCompanyLogos` (server only)        | `jobs/logos`          | When a listing has no logo but the same company (canonical key) has one on another live listing, rows borrow it. Only the logo is borrowed.                                                                                                                                                                                                                     |
| `timezoneSpans`, `utcOffset`, `listSummary`            | `jobs/format`         | `["-8","-7","-6"]` → "UTC−8 to UTC−6"; "A, B and 12 more". Use these instead of joining raw values.                                                                                                                                                                                                                                                             |
| `BrowseSections`                                       | `home/HomeSections`   | Data-driven browse columns: `{ title, links: { href, label, count? }[], more? }[]`. Each count must equal what its link shows.                                                                                                                                                                                                                                  |
| `MarketNumbers`, `marketStats`                         | `home/HomeSections`   | `StatGrid` figures from `jobStats`, each with its sample size, plus a method note. Figures below the minimum sample are omitted, never shown as zero.                                                                                                                                                                                                           |
| `QuickSearch`                                          | `jobs/QuickSearch`    | A GET form to `/jobs`. It works without JavaScript.                                                                                                                                                                                                                                                                                                             |
| `JobsDirectory` ●, `ActiveFilters`                     | `directory/…`         | The `/jobs` shell. URL-driven state, focus preserved, and a filter sheet on mobile. All labels (country names, skill and role labels) arrive resolved from the server as props. See "Directory anatomy".                                                                                                                                                        |
| `FactsTable`, `RelatedLinks`, `MoreLink`, `MethodNote` | `hubs/HubParts`       | Landing-page furniture. Facts: measure, value (mono), based on; value and basis are `wide` on phones. Related: an h3 label over a `LinkGrid` per group.                                                                                                                                                                                                         |
| `Refreshed`, `HeaderLinks`, `FeedLink`                 | `hubs/HubParts`       | "Data refreshed … UTC" in the running head; the feed link on its own line under the lede.                                                                                                                                                                                                                                                                       |
| `ShareBar`                                             | `hubs/HubParts`       | Percentage with a thin ink bar on a rule-coloured track, for distributions only. The bar is `aria-hidden`; the figure is the content.                                                                                                                                                                                                                           |
| `LetterIndex`, `letterId`                              | `hubs/HubParts`       | A–Z jump strip of 44 px targets; one row on desktop, wraps on phones. "#" is announced as "(other)".                                                                                                                                                                                                                                                            |
| `PayTable`                                             | `hubs/PayTable`       | Median, middle half, postings with pay, share stating pay; optional "Share of listings" column when rows carry `share`. "—" below the minimum sample.                                                                                                                                                                                                           |
| `HubLanding`, `CompanyHub`                             | `hubs/…`              | Full page bodies for registry pages (see section 5). Server-only.                                                                                                                                                                                                                                                                                               |
| `SiteHeader`, `SiteFooter`, `nav-config`               | `site/…`              | Navigation is generated from config. Routes marked `live: false` are never rendered. Six primary items: from 48rem to 64rem the gaps tighten and Saved is icon-only (count as a badge) so nothing wraps.                                                                                                                                                        |
| `ArticleLayout`, `AsideBlock`                          | `content/…`           | About and legal pages.                                                                                                                                                                                                                                                                                                                                          |

**Job row anatomy.**

```
[logo]  Title (the link; stretched over the whole row)              USD 120k–150k /yr   [save]
        Company · Location, clamped to one line                       3d ago · Himalayas
        [Archived] [2 of 3 skills] Tag  Tag  Tag  +2
```

- The save toggle sits above the stretched link and has its own tab stop.
- The date is `<time datetime>`. Updated dates read "Updated 3d ago".
- Below 40rem of container width the row stacks: title, meta, facts, tags.
- The location is `displayLocation(job)` (the normalised short label, e.g. "Americas · 40+ countries"),
  with the source's text in `title`. Under a country filter `/jobs` rewrites it to
  "Germany and 33 more countries" so the row confirms the match. "40+" means the source list was
  cut at 40; keep the "+".
- `data-job-row`, `data-job-id` and `data-archived` are stable test hooks. Do not style with them.

**Directory anatomy (`/jobs`).**

- Search bar: keyword + "Where you can work from" country select (`#job-country`; optgroups
  "Most listed" and "All countries"; each option's count is what selecting it returns) + submit.
- Panel, in this order: Where you can work from (strict radios "Named or worldwide" / "Named only",
  shown once a place is chosen, with counts; Region select), Skill (10 + "All N skills"), Role
  (8 + "All N roles"), Seniority, Pay ("Salary listed"), Posted within (Any time / Past week / Past
  24 hours; `days=30` selects Any time because listings leave after 30 days), Job type, Source.
- Sort: Newest first, Highest pay, Company A–Z. Highest pay prints a note: annual USD first, other
  currencies unconverted, then no pay.
- 20 rows per page. Every active filter is a `RemovableChip`; a legacy `location=` text filter is
  kept as a hidden input and a "Location text" chip.
- Counts come from `facetCounts` (one pass). Country counts are strict; worldwide jobs are added
  only when the reading is "Named or worldwide". Any query string makes the page `noindex`.
- Without JavaScript: the same GET form; "Apply filters" submits the panel.

**Job page anatomy.**

```
[breadcrumbs]
[notice: closed | also listed on X]             ┌ apply panel ──────────┐
[logo] Company                                   │ Apply on Source ↗     │
Title (h1, lang= when not English)               │ Save                  │
┌ Work from ──────┬ Salary ──┬ Type ┬ Seniority ┬ Posted ┐ (flex tiles)  └───────────────────────┘
Where you can work from (countries in words,     About this listing: source, exact date,
  "and 37 more" + Show all, regions, time zones,   last seen open, expiry, also listed on
  as written)                                    Company: logo, name, open listings, links
About the role (description, 46rem column)      Explore: hubLinks (when given)
                                                 Similar roles: CompactJobList
```

- Grid from 64rem: `minmax(0, 46rem) minmax(19rem, 1fr)`; the reading column is the measure, the
  aside takes the rest, so there is no dead gutter.
- The facts strip is for scanning (relative age, no repeated source); the aside is the record
  (exact dates, provenance). They never repeat a row.
- Long country lists collapse after three names into a native `<details>`; a raw "As written" row
  is hidden when it only repeats the country list.
- Optional props wired at integration: `hubLinks`, `companyHref`, `lastConfirmedOpen` (falls back
  to the feed's `lastSeenAt`).
- Below 64rem the apply bar sticks to the bottom of the viewport while the article is on screen.

## 4. Usage rules

- **Links.**
  - Use `next/link` for internal links.
  - Job links, pagination, footer, breadcrumbs and grids use `prefetch={false}`, because every job
    page is rendered on demand by the Worker. Only the header's primary nav (static pages) prefetches.
  - Links that open in a new tab use `rel="noopener noreferrer"` and show an arrow icon.
- **Home.** Hero (headline left, lede and search right) → "Engineering roles worth a look"
  (`featuredJobs(12)`) → "Browse the index" (`BrowseSections`) → "The market right now"
  (`MarketNumbers`) → "How the index works" (steps and what "honest" means) → sources → visible
  questions. No FAQ structured data on the home page.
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
  `faq-section`, `theme-toggle`, `pagination`, `mobile-menu`, `eligibility`, `key-facts`,
  `duplicate-notice`, `archived-notice`, `also-listed`, `hub-links`, `compact-jobs`,
  `browse-sections`, `matches-empty`, `page-header`, `hub-page`, `direct-answer`, `refreshed`,
  `related`, `company-more`, `closed-job`, `closed-notice`, `saved-closed`, `listings-checked`. Ids `#job-search`, `#job-country`, `#job-region`.
- **Saved jobs.** `validateSavedJobs` keeps the optional summary fields (`companyLogo` https only,
  `skills`, `role`, `countries`, `worldwide`, `lang`, `locationLabel`) when well-formed and drops
  them otherwise; records saved before these fields existed stay valid. The board downloads
  `/saved/open-jobs.json` (IDs of open listings) and shows saved jobs missing from it as Archived;
  saved IDs are never sent to the server.
- **Error page.** `error.tsx` calls `retry()` (Next 16.2+, re-fetches the segment) and falls
  back to `reset()`.

## 5. Landing pages (as shipped)

Routes: `/remote-jobs` (browse index), `/remote-jobs/{skill|role|level|type}`,
`/remote-jobs/in/{country|region}`, `/remote-jobs/worldwide`, combinations such as
`/remote-jobs/python/in/united-states`, `/companies`, `/companies/{slug}`, `/salaries`,
`/salaries/{slug}`, `/insights`. Pages come from the registry (`src/shared/hub-registry.ts`); copy
comes from `src/shared/hubs.ts` and `hub-copy.ts`. Presentation lives in `src/components/hubs`.
These components read the registry, so they are server-only; client code never imports them.

**Shared skeleton** (every landing page, in this order).

```
Breadcrumbs
RUNNING HEAD · KIND ...................................... DATA REFRESHED 10 DEC 2026, 02:29 UTC
h1
Direct answer (the lede: one paragraph of real numbers, data-direct-answer)
[RSS feed]                                     ← HeaderLinks, only when the page has a feed
┌ stat ┬ stat ┬ stat ┬ stat ┐                  ← compact StatGrid, 3–4 tiles, notes carry n
Section: listings (kicker "25 of 498", action "Search all N" only when the list is partial)
Section: "Also open worldwide" (place pages only; kicker "10 of 356 · not included in the 12")
Section: Facts (FactsTable: measure, value, based on)
Section: Related pages (RelatedLinks: h3 label over a LinkGrid per group)
Section (split): Questions (Faq; no FAQPage JSON-LD on landing pages)
Section (split): How these numbers are calculated (MethodNote)
```

- **Remembered country.** The /jobs country select stores the last pick in local storage
  (`homeCountry`, ISO-2; "Any country" removes it; the chip and Clear all only change the
  results). The filter panel then offers "Use {country} again (N jobs)", like the time zone
  suggestion, and the select lists it under "Last picked". It is never applied without a click,
  so shared links and bookmarks show exactly the results in their URL. Test hook
  `use-my-country`.
- **Rhythm.** The first section after a `PageHeader` sits at half the section gap
  (`[data-page-header] + section`), and a header that ends in a stat strip keeps only
  `--space-4` of padding below it. Between sections the full `--section-gap` applies. Never add a
  spacer; if a gap looks wrong, fix the rule here.
- **Feed link.** Under the lede, left-aligned, never in `actions` at the right of the h1 (it
  floated alone beside a three-line lede).
- **Missing pay.** The median tile shows "—" with a note: "No listing states pay" when none do,
  otherwise "Too few annual USD ranges (N state any pay)". Never 0, never hidden on landing pages
  (the empty tile is the information).
- **Direct answer and facts.** The answer is the lede; the facts table repeats its figures with
  their sample ("Based on") lower down, for readers and machines that want the table. Keep them
  in step: both come from the same registry page.
- **Place pages.** Listings that name the place come first; worldwide listings are a separate
  section, never added to the count, with at most 10 rows and a link to the worldwide page.

**Browse index (`/remote-jobs`).** Header with four tiles, then LinkGrid sections: By skill
(`13rem` columns), By role, By seniority and employment type, By place (indexable places only),
Newest listings (one per company), then Companies / Salaries / Insights links, Questions, method.

**Companies index (`/companies`).** Header with three tiles (companies with a live listing, with 3+
roles, most roles at one company). "Hiring the most" (24 largest, `LinkGrid`) then "A–Z":
`LetterIndex` (a ruled strip of 44 px letter targets that share one row on desktop and wrap on a
phone; never a sideways scroller) and one `LinkGrid` per letter under a display-face letter
heading. Only companies with 3+ roles are listed; the rest are reached from their listings. The
A–Z grid uses `clamp(10rem, 30vw, 15rem)` columns: two columns on a 390 px phone.

**Company page (`/companies/{slug}`).** Logo (56 px) beside the h1, above it below 48rem; names
longer than 32 characters (legal names with registration numbers) are set at `--text-2xl`. Running
head meta is the refresh time only. Tiles: open roles (singular when 1), share stating pay,
median (only when it exists), newest. The list shows 25 rows, then a native `<details>`
"Show the other N roles" holds the rest (all rows stay in the HTML). Then Key facts (adds "Found
on"), Recently closed roles, Related pages, Questions, method. No descriptions or ratings, ever.

**Salaries (`/salaries`, `/salaries/{slug}`).** Index: tiles (median, middle half, share stating
pay), `PayTable` by skill and by role, distribution table with `ShareBar`, method. Salary page:
tiles (median, middle half, typical minimum and maximum, each with n); Distribution (bands with
`ShareBar` beside pay by seniority, `.pair`); By country named; Listings with published pay;
Related (the jobs page, then other skills or roles as name + "$170k median · n = 259");
Questions; method. Only annual USD ranges count; "—" below the minimum sample.

**Insights (`/insights`).** Not an article layout: a single data page with a full-size
`StatGrid`, then Skills in demand and Roles (`PayTable` with a "Share of listings" column), Where
you can work from (countries beside eligibility, `.pair`), Pay (bands with `ShareBar` beside pay
by seniority, `.pair`), Sources and freshness (`.pair`), then a split Methodology section in
`Prose compact` ending with how to cite the page and the snapshot time.

**Closed listing (`/jobs/{slug}` after closing).** Breadcrumbs, caution `Notice` "This role has
closed" with the recorded reason, company (linked to its page when one exists) and title in
`--color-ink-2`, a ruled facts `dl` (source, posted, last confirmed open, closed, role), skills,
then "Similar open roles" at `--space-12` (not a full section gap) with links to the company's
open roles, the role and the top skills. No apply link, no JobPosting, noindex.

**Tables on phones.** Below 40rem a `DataTable` row becomes a block: the row header on its own
line, then label-over-value pairs two to a line; columns marked `wide` (long text such as the
facts table's value and basis) take the whole line. Headers wrap on wider screens; a table that
still does not fit scrolls inside its figure, never the page.

**Job page hub links.** `JobDetail` receives `hubLinks` (top two skills, role, first named country
or Worldwide, with counts), `companyHref` and `lastConfirmedOpen`.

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
| Show country names and readable time zones ("UTC−8 to UTC−5")            | Print ISO codes or raw offsets to readers                 |
| Keep the "+" of a truncated source list ("40+ countries")                | Present a capped list as complete                         |
| Put counts beside every filter option and browse link                    | Show a count that differs from what the link returns      |
