# Changelog

All notable changes to Threadboard are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Conventional Commits](https://www.conventionalcommits.org/).

## [1.2.3] - 2027-01-02

### Features

- Add local Tally integration foundation

### CI

- Fix mobile asset upload in release workflow

### Maintenance

- **cargo:** Bump mdns-sd from 0.22.1 to 0.23.1 in /desktop
- **cargo:** Bump tokio from 1.55.0 to 1.55.1 in /desktop
- **cargo:** Bump aes-gcm from 0.10.3 to 0.11.1 in /desktop

## [1.2.2] - 2027-01-02

### Features

- Improve onboarding vault selection and language options

### Bug Fixes

- Sync external file edits and repair desktop auto-updater

### Styling

- Tweak onboarding preview heading tracking
- Polish vault onboarding layout

## [1.2.1] - 2027-01-01

### Bug Fixes

- **web:** Remove duplicate Download link from center navbar pill
- **web:** Fix /api/download redirect loop, remove hero sublabel, and replace GitHub links with Download
- **android:** Prevent rustls-platform-verifier abort crash on launch and keep SAF bridge in R8
- **android,mobile,ui:** Polish mobile settings/history and enable Android release checks

### Performance

- **tauri:** Optimize cross-platform Tauri v2 config, deps, and formatting

### Refactoring

- **marketing,api:** Phase 6 - split marketing visuals, footer, navbar, shaders, showcase data, and link-preview helpers
- **lib:** Phase 5B - extract pure types, constants, and date helpers from core domain modules
- **workspace,history:** Phase 5A - split history, settings, sync, onboarding, palette, and library views
- **canvas,blocks:** Phase 4 - extract canvas glyphs, specs, style utils, graph config, chart canvas, and calendar drafts
- **database:** Phase 3B - extract cell primitives, form rules, row actions, property picker, and view registry
- **database:** Phase 3A - split views and panels and lazy-load Recharts/dialogs
- **editor:** Phase 2 - modularize comments, customization, BlockEditor, and BlockNoteSurface
- **workspace:** Phase 1B - split WorkspaceSidebar and extract navigation, file ops, and content outlet
- **workspace:** Phase 0 + 1A - extract hooks, sidebar, shell, and dialogs from VaultWorkspace

## [1.2.0] - 2026-12-31

### Features

- **android,mobile:** Add SAF folder picker, streaming media import, and mobile sidebar auto-close

## [1.1.1] - 2026-12-31

### Bug Fixes

- **android,sync,mobile:** Fix insets, LAN discovery, permissions, editor bar, and mobile vault creation

## [1.1.0] - 2026-12-31

### Bug Fixes

- **android,sync,banners:** Fix file chooser crash, add native vault, update icons, add Device Sync section, and enable CDN banners

## [1.0.0] - 2026-12-31

### Features

- **desktop,ui:** Polish download dialog and add self-healing local banner cache
- **desktop,web:** Optimize desktop runtime, fix tvcs tests, add Neon download tracking (v0.8.0)
- **ui:** Redesign desktop update banner and add auto-detected landing downloads

### Bug Fixes

- **android,sync:** Fix mobile APK build/signing and complete Rust LAN sync

## [0.7.0] - 2026-12-31

### Features

- **docs:** Integrate Fumadocs with Obsidian-style non-technical Help docs
- **editor:** Add smart auto-pairing for brackets and quotes with Settings toggle
- **settings:** Replace popup with full-page categorized Settings and Editor line numbers
- **editor:** Redesign linked page hover preview with cover strip and mini-blocks
- **editor:** Render linked [[pages]] as compact chips with hover preview
- **settings:** Add Updates & Version page with git changelog viewer

### Bug Fixes

- **ci:** Resolve pnpm release age policy, docs async load, and cover narrowing
- **docs:** Set instant = false for Next.js 16.5 docs route params
- **docs:** Use fumadocs-ui/layouts/docs/page import path for v17
- **docs:** Import Fumadocs CSS in globals.css so Tailwind v4 resolves @apply utilities
- **editor:** Declare handleSourceKeyDown after isPageLocked
- **editor:** Gate outline rail on showOutline setting and add showLineNumbers default
- **editor:** Override BlockNote font tokens so Sans/Serif/Mono switching works
- **editor:** Align line numbers across editors and reduce horizontal padding
- **editor:** Polish linked page hover preview sizing, alignment, and hierarchy
- **ci:** Build unsigned iOS archive via xcodebuild without Apple API keys

### Refactoring

- **workspace:** Move Device sync button from sidebar into Settings

### Styling

- **ui:** Polish workspace typography floor, motion-reduce, and remove orphaned dialog
- **settings:** Use balanced max-w-5xl padding in Settings view
- **settings:** Reduce left/right padding in Settings view
- **settings:** Polish Settings into calm hairline Operate layout

### Maintenance

- Update pnpm-lock.yaml for Fumadocs packages
- **editor:** Remove Linked Pages footer section from note pages

## [0.6.2] - 2026-12-31

### Features

- **desktop:** Add signed Tauri auto-updater with background download and Settings UI
- **desktop:** Add Phase 5 Rust markdown analyzer and asset deduplication
- **desktop:** Add Phase 4 Rust Barnes-Hut graph layout and canvas parser
- **desktop:** Add Phase 3 Rust DB query, formula, and CSV engine
- **desktop:** Add Phase 2 native atomic disk ops, rayon sync, and OS watcher
- **desktop:** Organize components and complete Phase 1 Rust index, diffs, and verify

### Bug Fixes

- **tvcs:** Remove unused variable warning in diff.rs
- **tvcs:** Add missing FileLinksResult path and fix borrow move in index.rs

### Maintenance

- Update Cargo.lock for Tauri updater plugins and bump package.json to 0.6.2
- Update pnpm-lock.yaml for Tauri updater plugins

## [0.6.0] - 2026-12-30

### Features

- **versioning:** Fix history deadlock, add tvcs Rust engine, and redesign visual diff
- **vault:** Encrypted local version history with sidebar diff editor
- **vault:** Add Obsidian date formats, natural dates, and reminder picker
- **editor:** Add standalone Calendar block for notes
- **search:** Full-text content search with visual rich-text previews

### Bug Fixes

- **lint:** Declare displayedEditorPathRef before effect and clean regex warnings

### Maintenance

- **android:** Commit generated Tauri Android project

## [0.5.0] - 2026-12-26

### Features

- **map:** Minimal top bar and colorful playable constellation
- **canvas:** Minimal Notes-style top bar, slim dock, and manual property pill

### Bug Fixes

- **ci:** Attach succeeded mobile release assets even if the other platform fails
- **ci:** Pass placeholder APPLE_DEVELOPMENT_TEAM for unsigned iOS build
- **map:** Replace in-place node mutation in handleShuffle with pure seed
- **canvas:** Cast updated Excalidraw elements via unknown for TS2352
- **canvas:** Replace setState-in-effect and render-time counter mutation

### CI

- **mobile:** Build Android APK and iOS IPA alongside desktop releases
- **actions:** Bump actions/setup-node from 4 to 7
- **actions:** Bump actions/setup-java from 4 to 6
- **actions:** Bump android-actions/setup-android from 3 to 4
- **actions:** Bump tauri-apps/tauri-action from 0 to 1
- **actions:** Bump actions/download-artifact from 4 to 8

### Maintenance

- **deps:** Bump @types/node from 20.19.43 to 26.6.12
- **deps:** Bump typescript from 5.9.3 to 7.1.2

## [0.4.0] - 2026-12-26

### Features

- **vault:** Add customizable command palette and .threadboard note history
- **vault:** Polish database Form view and add New database sidebar action
- **db-form:** Upgrade database Form view with React Hook Form, builder, and responses export

### Bug Fixes

- **shortcuts:** Prevent duplicate Ctrl+K palette and editor shortcut conflicts
- **p2p-sync:** Check device and vault identity before pairing role
- **p2p-sync:** Auto-switch offer QR to answer mode and auto-start sync engine

### Performance

- **banners:** Add 360px WebP thumbnails and immutable caching

### Refactoring

- **vault:** Refine version history dialog copy
- **desktop:** Rename src-tauri directory to desktop

### Styling

- Use canonical Tailwind utility classes in landing, chart, and editor

### CI

- **dependabot:** Fold commit-message scope into prefix

## [0.3.0] - 2026-12-25

### Features

- **banners:** Add uncropped museum, botanical, space, and vintage cover collections

## [0.2.0] - 2026-12-25

### Bug Fixes

- **lint:** Replace LayoutProps in RootLayout and remove sync setState in QR effect

### CI

- **release:** Add automatic SemVer bumping and desktop release workflow

## [0.1.0] - 2026-12-25

### Features

- **tauri:** Add Tauri v2 desktop and mobile setup, onboarding entry, and RSC export fix
- **sync-beta:** Harden P2P WebRTC/CRDT sync, add QR-first pairing with scanner, and optimize mobile UI
- **sync-beta:** Add BroadcastChannel multi-tab sync, resume banner, and LAN manifest diff
- **vault:** Add inline & page comments, hide scrollbars, and default wide editor width
- **ui,vault:** Directional theme transition, section/file favicons, mobile left-align, remove linked panel, and runtime fixes
- **landing:** Rebuild live editor showcase, scroll transitions, nav copy, and leak fixes
- **vault:** Add linked pages panel, YouTube/Maps/Excalidraw embeds, left move button, and scroll/resize fixes
- **landing,vault:** Scroll-driven use-cases, liquid nav swap, fresh screenshots, remove pills, and perf fixes
- **landing:** Add feature chroma grid and refine use-cases and footer
- **vault:** Add bookmark link previews, update landing visuals, and polish UI
- **vault:** Unify visual block theme, frameless table, spellcheck, citations, and top-level routes
- **notes:** Optimize SEO, a11y, editor safety, folder move, block rail, code and chart blocks
- **ui:** Keep mobile nav on top outside editor and sync favicon with page icon
- **vault:** Harden disk sync, add Notion-style routes, editor UI, emojis, banners, and slash menu
- Make landing static and streamline markdown note creation
- Apply brand logo, responsive polish, and search fix
- **nav:** Open files without browser history stacking and add Back-to-Home controls
- **a11y:** Improve database keyboard navigation, ARIA live feedback, and board/table focus accessibility
- Add subitems, dependencies, property sidebar, formula/rollup upgrades, and timeline wheel scroll
- Add FullCalendar/TanStack/dnd-kit/Virtuoso database views, Notion styling, and inline .md databases
- Add portable .db.md database views, AST formulas, and WebP asset pipeline
- Polish dashboard grid, tables, and UI accessibility
- Multi-note interactive demo and scroll-aware floating navbar
- Rebuild landing demo as interactive fixed-height sandbox
- Add vault preview and workspace help
- Add local disk markdown vault, BlockNote editor, glassmorphic command palette, and folder management
- Refine closing CTA section with desktop scale, keyword doodles, and rotating pill button
- Add interactive Modus footer, critique polish, and mobile web refinements
- Redesign front-facing hero illustration with brain idea trails and navbar GitHub hover
- Add floating 3-part navbar, Modus branding, mobile polish, and Vercel Next.js config
- Add Notion-inspired hero landing page, motion gliders, and PikaIcons UI

### Bug Fixes

- **a11y,ui:** Label checklist inputs, harden touch targets, fix name mismatches, add code scroll fade, and polish landing
- **security,perf:** Sanitize DB file/action URLs, close hex IPv6 SSRF gap, cap rate limiter, and code-split vault views
- **security:** Harden preview API, headers, and vulnerable deps
- **landing:** Wrap client-only dynamic components in Suspense for prerendering
- **security:** Allow Vercel Toolbar in CSP, drop browsing-topics, avoid unused font preloads
- Create a new note directly without the new-file dialog
- Hide note title controls from mobile editor toolbar
- Move mobile nav to bottom and improve toolbar sizing
- Simplify and make mobile top navigation clearer
- Messy nav bar and fix the padding
- Harden static landing export and finalize branding updates
- Make landing html export resilient on Vercel
- Create new databases as blank by default
- Restore database property editor back navigation
- Polish navbar touch targets, compact geometry, and focus rings
- Tighten GitHub button padding on small screens
- Show logo icon only on mobile navbar
- Equal navbar pill padding and responsive mobile navbar
- Improve landing and vault workspace UX
- Move well-known routes out of dotfolder for tsc/vp lint and fix jsx-a11y warnings
- **canvas:** Narrow fingerprint primitives to satisfy no-base-to-string

### Performance

- **vault,next:** Avoid frontmatter re-parsing per keystroke and expand optimizePackageImports
- Optimize landing assets for lighthouse
- Optimize landing bundle/animations and add security + Agentic AI discovery

### Refactoring

- **vault:** Adopt date-fns for relative and edited timestamps

### Styling

- Use canonical Tailwind utility classes in landing, chart, and editor

### CI

- Add desktop release, changelog, CI, PR title, mobile build, and Dependabot workflows

### Maintenance

- Normalize formatting in landing and workspace files
- Commit staged database updates
- Add shadcn/ui components and migrate toolchain to Vite+

### Polish

- **vault:** Optimize re-renders, a11y, focus, contrast, and keyboard UX
- Refine Notion Library dashboard, mobile nav, accessibility, and vault sync core
- Vertically center FAQ with ellipse glow, zero-shift accordion, and a11y polish
- Refine side-approach plane landing, liquid navbar swap, and mobile doodle animations

### Revert

- Restore landing and workspace to previous version

### Security

- **lib:** Harden path/URL/JSON validation and optimize vault/graph hot paths


