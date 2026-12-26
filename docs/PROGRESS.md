# Progress log

## 2026-10-15 — Build plan Phases 0–5 for the native app

**Changed**
- Read the build plan and adapted it to this repo: a real Expo app instead of the Median web wrapper (avoids App
  Store Guideline 4.2), built against the live Railway API. The real route list came from the public web app.
- Fixed bugs that shipped in the previous native code:
  - Posts rendered blank (the API returns `body`/`author_id`).
  - Host photos and going counts were missing (`host_avatar`/`confirmed_rsvps`).
  - CSS-gradient avatar colors were invalid in React Native.
  - Push registration crashed.
  - Sessions over 2 KB failed to persist.
  - The app could not bundle at all (unused NativeWind needed a Reanimated 4 plugin; removed).
  - The Expo CLI crashed on an ajv version conflict.
  - Sentry 8 was too new for SDK 51.
- Design system, all screens and signature moments (docs/STATUS.md lists every feature, file and backend route).
- Supabase migration + seed + push-dispatch Edge Function for Phase 3 features and store compliance.
- 154 unit tests (fees match production, API route contract, QR, recurrence, clustering, formatting); CI now
  type-checks, lints, tests, bundles iOS + Android and parses the SQL.
- Docs: CLAUDE.md, STATUS, PAYMENTS, SECURITY, STORE (listings, privacy labels, launch checklist), REVIEW, deeplinks.

**Not finished / needs you or the server**
- Apply `supabase/migrations/20261015000000_native_features.sql` (dev project first). Until then, churches, Prayer
  Wall, verses, Serve, reports, settings and account deletion show "coming soon".
- `.env.local` uses a **live** Stripe key: switch to `pk_test_` for testing (plan: test mode until Phase 5).
- `eas init` (project id for remote push), Google Maps Android key, Sentry DSN.
- Server/web: wallet signed link, payout history, ticket-type update endpoint, `price=0` fee bug,
  `.well-known` files + `/event/:id` redirect, old RLS policies scoped to `service_role` (docs/SECURITY.md).
- Nothing has been run on a physical device yet in this session — screens are verified by type-check, lint,
  unit tests and a full iOS/Android bundle build only.

**Test on your phone (`npx expo start`, Expo Go)**
1. Onboarding (3 steps) → browse as a guest → sign in with the email code (terms checkbox required).
2. Home: verse card, Your week, Happening tonight carousel snap, category rails; pull to refresh; light/dark
   (Settings → Appearance) and `/styleguide`.
3. Free event: RSVP → light burst + haptic + ticket lands in Tickets; cancel RSVP.
4. Paid event (test key): Get tickets → see ticket, 7% fee and tax as separate lines → pay with test card
   4242 4242 4242 4242 → ticket in Tickets → open QR (screen brightens) → request refund.
5. Host: create a free event through the 4 steps with live preview → publish → scan your own ticket QR from a second
   phone → green flash. Sales screen numbers vs Stripe test dashboard.
6. Community: post with a type label, double-tap to Amen, report a post, block a user.
7. After applying the migration: Prayer Wall (pray, mark answered → testimony in feed), church page + Home Church,
   Serve sign-up + volunteer QR, Settings → notifications toggles, Delete account on a test account.

## 2026-10-20 — Expo SDK 51 → 58 upgrade and audit fixes

Upgraded one SDK at a time (`npx expo install expo@^N --fix`, `npx expo install --fix`, `expo-doctor`), with
typecheck, lint, tests and iOS + Android `expo export` green after every step. Final: expo 58.0.16, React Native
0.88.0, React 19.3.0, expo-router 58.0.24, TypeScript 6.0, Jest 30, Reanimated 4.7.1 + react-native-worklets 0.13,
Sentry 8.28, Stripe RN 0.81, react-native-maps 1.29.11, gesture-handler 3.3, screens 4.30, safe-area-context 5.10,
svg 15.16. New Architecture and Hermes V1 are the default (no config needed). `expo-doctor`: 20/20 checks pass.

**Breaking changes fixed, per SDK**
- 52 (RN 0.76, React Navigation 7): `sceneContainerStyle` on Tabs → `screenOptions.sceneStyle`. `splash` in
  app.json (deprecated) → `expo-splash-screen` config plugin. Intermediate expo-router 4/5 builds needed the
  transitive `query-string`; no longer needed from SDK 55, so nothing was added.
- 53 (React 19, RN 0.79): TS 5.8 narrows `filter(type => type !== 'All')`, so the Home category rails needed an
  explicit `EventType` type; RN fetch `AbortSignal` type cast in `lib/api.ts`; notification handler
  `shouldShowAlert` → `shouldShowBanner` + `shouldShowList`. `expo export` now refuses an output dir outside the
  project. Added the `expo-web-browser` config plugin that the install step asked for.
- 54 (RN 0.81, Reanimated 4): installed `react-native-worklets` (babel-preset-expo adds its plugin, so
  babel.config.js is unchanged); `Notifications.removeNotificationSubscription` removed → `subscription.remove()`.
- 55 (RN 0.83, New Architecture only): react-native-maps prop `showsPointsOfInterest` → `showsPointsOfInterests`;
  `useColorScheme()` can return `'unspecified'` (`resolveScheme` accepts any string).
- 56 (RN 0.85, expo-router drops React Navigation): ran the expo-router codemod (TabBar types now from
  `expo-router/js-tabs`); `StyleSheet.absoluteFillObject` removed → `absoluteFill`; jest-expo needs
  `@react-native/jest-preset`. Passed straight through 56 (Hermes V1 memory regression) to 57.0.9+.
- 57 (RN 0.86): no code changes.
- 58 (RN 0.88 strict TS API): refs use `ViewInstance` / `ScrollViewInstance` / `TextInputInstance`;
  `StyleSheet.NamedStyles` removed (`makeStyles` constraint now derives from `StyleSheet.create`); custom tab bar
  props are `emitter` + `navigateToTab` (no `navigation`); `react-test-renderer@19.3.0` added for Testing Library.
- Tooling: `.npmrc` with `legacy-peer-deps=true` (eslint 10 vs eslint-plugin-react peer conflict made plain
  `npm ci`, and so EAS builds, fail); CI on Node 22; eas.json uses the `latest` build image (JDK 17+, Xcode 27,
  which satisfies Apple's "Xcode 26 or later" rule). Removed unused `@testing-library/jest-native`.

**Audit fixes**
- ErrorBoundary sends errors to Sentry (`captureException` with the component stack).
- Sign-out cancels all scheduled local reminders, not just the stored ID map.
- Event create: ticket tiers are tracked per draft tier (key → server id), so retrying publish never duplicates
  tiers, and edits after a declined listing fee are sent with the new `updateTicketType`
  (`PATCH /api/ticket-types/:id`, new backend only; contract test row added).
- Saved events and hidden posts reset and reload on user change; the Tickets tab clears another user's tickets.
- Push taps that cold-start the app are routed (`useLastNotificationResponse`, once navigation is mounted).
- A deep link or push tap on first launch is remembered through onboarding and opened afterwards.
- Admin test push moved out of the screen into `sendTestPush` in `lib/notifications.ts`.
- Segmented control: 44pt segments, labels shrink/wrap, the bar grows instead of clipping at large text.
- Ticket screen brightness restore waits for the raise to finish (no stuck full brightness).
- On-image theme tokens (`onImage`, `onImageMuted`, `onImageGold`, `onImageHairline`, `onImageBorder`, `scrim`,
  `scrimStrong`, `stage`, `onStatus`) replace hardcoded colors in scan, gallery, RSVP celebration, DateBlock,
  Badge, IconButton and EventCard. EventHero parallax is off with Reduce Motion.
- Android App Links now cover `www.christlinksocial.com/church`.

**Not finished**
- Everything native needs a new development build (`eas build --profile development`) and a phone test: SDK 58
  Expo Go only runs SDK 58. Not run on a device in this session.
- Ticket tiers deleted from the draft after a partial failure are not deleted on the server.
- The tier update only works once the new backend ships `PATCH /api/ticket-types/:id`; on the old API an
  edited tier after a failed publish gets a 404 (unchanged tiers are skipped, so plain retries still work).
- ProfileHero still has hardcoded on-image colors (outside this audit's list).

**Test on your phone (dev build)**
1. Sign in, background the app, send a push from Admin → Tools, force-quit, tap the push → it opens the right screen.
2. Fresh install, open an `https://christlinksocial.com/event/<id>` link → finish onboarding → the event opens.
3. Paid event create with a card that declines → edit a tier price → publish again → one set of tiers, new price.
4. Sign out / sign in as another user: Saved, hidden posts and Tickets show only that user's data; reminders gone.
5. Ticket QR: open and swipe away fast → brightness returns to normal. Reduce Motion on → event cover doesn't
   parallax. Largest text size → segmented controls readable. Android release build: Stripe, Sentry and maps
   still work with R8 minify (on by default in SDK 58).

## 2026-10-20 — Railway backend replaces server.js + Supabase; app ready for phone testing

**Changed** (branch `claude/railway-launch`, deployed to Railway project "ChristLink Staging")
- Plan: docs/LAUNCH.pdf added; docs/BACKEND.md is the backend architecture + API contract; CLAUDE.md updated (A.1);
  dev builds warn on a `pk_live_` Stripe key.
- `backend/` NestJS API at parity with server.js's 100 routes plus every former Supabase feature (churches,
  prayers, verses, serve, reports, blocks, settings, push tokens, account deletion): email-code auth with rotating
  refresh tokens (Resend), Cloudflare R2 uploads, Stripe payments/Connect/webhook, BullMQ worker (pushes, emails,
  scheduled publish, daily prayer summary). Same table/column names as production, so data copies straight across.
  Fixes from plan step B.1 are in the new backend: signed Apple Wallet link, hidden RSVPs honored, `price=0` fees,
  ticket-type update route, push notifications for purchases/refunds/forum/verification. Also fixed server.js bugs:
  check-in without a host check, double refunds, draft events visible to anyone, last-spot RSVP race, reply counts.
- Tests: backend 43 unit + 110 contract + e2e suites (local Postgres/Redis via docker compose); app 220 tests.
  `backend/test/contract.e2e-spec.ts` fails if any route the app calls is missing.
- App: Expo SDK 51 → 58 (section above), audit fixes, Supabase removed — sign-in and all features use the API
  (`lib/session.ts`), sign-out removes the phone's push token, Apple Wallet button on iOS tickets.
- Data copy tools: `backend/scripts/import-supabase.mjs` (production dump → Railway) and `copy-storage.mjs`
  (Supabase Storage images → R2, rewrites URLs). Tested on a synthetic dump, not on real data yet.
- Staging verified live: health, every route group, sign-up → code → profile, settings, anonymous prayer,
  community post, admin guard (403), refresh rotation + reuse rejected, account deletion; worker runs jobs.

**Not finished / needs you** — see the checklist in the session summary (Railway secrets, Stripe test webhook,
R2 bucket, `.env.local` test key, production dump, Expo Go test, `eas init` + dev build). Production (project
"ChristLink") is untouched: merging this branch to `master` deploys the new backend there, so set production
variables first and don't merge until phone testing passes. The website still runs on server.js + Supabase.

**Test on your phone**: docs/PROGRESS.md test flows 1–6 above, now against staging; plus Prayer Wall, churches,
Serve, Settings → notifications and Delete account (on a test account).

<!-- Sessions below ran on branch claude/blissful-mccarthy-qc0y20 (SDK 51 + Supabase) before the switch. -->

## 2026-10-23 — EAS build readiness check (no app code changed)

**Changed**
- Nothing in the app. Ran the full build-readiness check and logged the result here.

**What passed**
- `npm ci`, typecheck, lint, 154/154 unit tests, `expo-doctor` (17/17), `expo install --check` (all SDK 51 versions).
- `expo export` bundles iOS + Android; `expo prebuild` generates both native projects with every config plugin.
- Icons are the right sizes; the iOS App Store icon comes out of prebuild without transparency.

**Blockers before `eas build` works**
1. `eas.json` production profile: `"buildType": "aab"` is rejected by EAS CLI (`eas build` refuses to start for
   any profile). Must be `"app-bundle"`.
2. `app.json` `extra.eas.projectId` is still `REPLACE_WITH_EAS_PROJECT_ID`. Run `eas init` and paste the real id
   (the config is dynamic via `app.config.js`, so EAS may ask you to add it by hand).
3. Env vars: `.env.local` is git-ignored, so EAS cloud builds never see it, and the preview/production profiles
   set no `EXPO_PUBLIC_*` values. Without `EXPO_PUBLIC_SUPABASE_URL` the app crashes on launch
   (`createClient` throws "supabaseUrl is required"). Add them as EAS environment variables
   (`eas env:create`) for preview and production. GitHub secrets in the CI job are not forwarded to the build worker.
4. Sentry source-map upload runs in the native build and fails without `SENTRY_ORG`, `SENTRY_PROJECT` and
   `SENTRY_AUTH_TOKEN`. On iOS a failed upload also skips the JS bundle step. Either set those three as EAS secrets
   or set `SENTRY_DISABLE_AUTO_UPLOAD=true` in each build profile's `env`.

**Not blocking, but fix soon**
- First iOS build must be run interactively (`eas build -p ios`) so EAS can create certificates, the Apple Pay
  merchant id `merchant.com.christlinksocial.app` and the Associated Domains capability. The CI job uses
  `--non-interactive` and also needs an `EXPO_TOKEN` secret.
- `GOOGLE_MAPS_API_KEY` is empty, so Android maps render blank.
- `eas.json` has no `cli.appVersionSource` (EAS warns; set `"remote"` to pair with `autoIncrement`).
- `eas.json` submit block still has `REPLACE_WITH_*` Apple ids (only needed for `eas submit`).
- Android `userInterfaceStyle: automatic` needs `expo-system-ui` installed to take effect.

**Test**
- After the four blockers: `eas build --profile preview --platform android` first (no Apple credentials needed),
  install the APK, and confirm sign-in and the events feed load.

## 2026-10-24 — Fix EAS build blockers; first Android preview build succeeds

**Changed**
- `eas.json`: production Android `buildType` `aab` → `app-bundle` (EAS refused the whole file before).
  Profiles share a `base`: `EXPO_PUBLIC_API_BASE` pinned to the ChristLink1 API and `SENTRY_DISABLE_AUTO_UPLOAD=true`.
  Each profile names its EAS environment. `cli.appVersionSource: remote` so `autoIncrement` persists.
- `app.json`: linked the existing EAS project `@nolimittechs-organization/christlink` and set `owner`.
- `app.config.js`: an EAS build now fails early if the Supabase URL, anon key or API host is missing.
- `.npmrc` with `legacy-peer-deps=true`: EAS runs plain `npm install`, which failed on the eslint peer range.
- Installed `expo-system-ui` so Android follows the light/dark setting.
- EAS environment variables (development, preview, production): `EXPO_PUBLIC_SUPABASE_URL` and
  `EXPO_PUBLIC_SUPABASE_ANON_KEY` for the **ChristLink** Supabase project (the live one; ChristLink Dev is empty).
  The existing `EXPO_PUBLIC_API_BASE` staging values were left alone; this branch overrides them in `eas.json`.
- Android preview build finished (build a7fca629 on expo.dev). The APK contains the live Supabase URL and the
  ChristLink1 API host.

**Watch out**
- Branch `claude/railway-launch` is a separate rewrite (SDK 58, no Supabase, staging NestJS API) that uses the same
  EAS project and the same shared environment variables. Decide which branch is the future before merging;
  their `eas.json` files will conflict.

**Not finished / needs you**
- `EXPO_PUBLIC_STRIPE_PK` (a `pk_test_` key) is not set, so paid checkout is off in builds. Free RSVPs still work.
- Supabase migration `20261015000000_native_features.sql` is not applied to any project yet.
- iOS: no build yet. The first one must be run interactively to sign in to Apple and create certificates.
- Google Maps Android key, Sentry org/project/auth token, `eas submit` Apple ids, `EXPO_TOKEN` GitHub secret.

**Test**
- Install the preview APK on an Android phone and run the 2026-10-15 checklist below (skip paid checkout).

## 2026-10-24 (later) — EAS Update + Vendly-style build setup

**Changed**
- Added `expo-updates` and `expo-dev-client`; `app.json` has `runtimeVersion: { policy: appVersion }` and the
  `u.expo.dev` update URL. Prebuild writes both into the iOS and Android projects.
- `eas.json` copies the Vendly layout: Node 20.18.0, Android image `latest`, iOS image `sdk-51`, `appVersionSource:
  local`, preview reads the **development** EAS environment, channels development / preview / production.
  Kept for this app: Sentry upload off, preview Android as an installable APK, production as an AAB.
- The API host moved out of `eas.json`; it must now come from EAS environment variables.
- New docs/BUILDS.md (profiles, env variables, commands). CLAUDE.md Deploys section points to it.
- typecheck, lint, 154 tests, expo-doctor 17/17, iOS + Android bundle and prebuild all pass.

**Not finished / needs you**
- Set `EXPO_PUBLIC_API_BASE` in the development and production EAS environments (commands in docs/BUILDS.md and
  the session summary). The current value is one variable shared by preview and development that points at the
  staging NestJS API used by `claude/railway-launch`. Until it is split, a preview build from this branch would
  talk to the wrong API. I was not allowed to change the shared value from the cloud session.
- No build has been run with the new eas.json yet. Run the Android preview build first.
- Both branches use the same EAS project, channel names and app version 1.0.0. Once both have builds, an update
  published from one branch could reach the other's builds and crash them. Give one branch a different `version` or
  channel before that happens.

## 2026-10-24 (evening) — "Logins are not working": investigation only, no code changed

**Found**
- No sign-in request from any app reached any backend in the last 48 hours: Supabase auth (ChristLink project),
  ChristLink1 on Railway, ChristLink-API production, or the staging API. A test request from the session showed up in
  the Supabase logs within seconds, so the logs are reliable.
- Supabase has never issued an email sign-in code on the ChristLink project (only 4 password-reset tokens, August).
  All 74 existing users sign in with a password on the web; the last sign-in was 2026-09-20.
- The endpoint itself works: the app's key is valid, email sign-in and sign-up are on.
- The auth Site URL is still `https://christlink.netlify.app`.

**Will break code sign-in once requests arrive (Supabase dashboard, not code)**
1. Auth → Email Templates → Magic Link must contain `{{ .Token }}`. By default it only sends a link, and the app
   asks for a 6-digit code.
2. Auth → SMTP: without a custom SMTP server, Supabase only emails members of the Supabase team, a few per hour.
3. Auth → URL Configuration: Site URL should be `https://christlinksocial.com`, plus `christlink://` as a redirect URL.

**Need from you**
- Which app and phone you tested (Android APK from the expo.dev link, or something on iPhone) and the exact message.
  There is no iPhone build of this branch yet, and current Expo Go cannot open an SDK 51 project.

## 2026-10-27 — Password sign-in, API host fixed, new Android build

**Decided (owner):** this branch is the app; `claude/railway-launch` is not.

**Changed**
- EAS: `EXPO_PUBLIC_API_BASE` is now the ChristLink1 API in development, preview and production (was staging).
- Sign-in screen: Sign in / Create account with email + password (same accounts as the website; works with no
  email setup), forgot password, show/hide password, plain error messages (`lib/authMessages.ts`, 14 new tests).
  The email code stays as "Email me a sign-in code instead".
- README, CLAUDE.md and STORE.md (App Review demo account) describe password sign-in.
- Android preview build 3f910532 finished: ChristLink1 API, live Supabase, update channel `preview`.
- Checked the native-features migration against the live schema: no name clashes, all referenced columns and
  constraint names exist. Not applied (see below).

**Not finished / needs you**
- Apply `supabase/migrations/20261015000000_native_features.sql`: Supabase → ChristLink → SQL Editor → paste the
  whole file → Run. It is one transaction. Not applied from the session because the tool needs the 54 KB file
  retyped by hand, which risks a silent copy error in the live database.
- Supabase Auth settings for email codes and password reset: Magic Link template with `{{ .Token }}`,
  custom SMTP, Site URL `https://christlinksocial.com` + redirect `christlink://`.
- `EXPO_PUBLIC_STRIPE_PK` (pk_test) in the development EAS environment, then a rebuild or update.
- iPhone: Apple Developer account, `eas device:create`, first `eas build --profile preview --platform ios`.

**Test**
- Install the new APK. Sign in with an existing website account. Create a new account. Wrong password shows
  "Wrong email or password". Browse events, RSVP to a free event, open the ticket QR.

## 2026-10-28 — Supabase migration applied; owner switching to the Railway backend

**Changed**
- Applied `20261015000000_native_features.sql` to the live Supabase project (ChristLink). It was sent in four
  hash-checked pieces and run in one transaction only after the full text matched the file. Verified: 15 tables
  with RLS, 28 functions, 6 triggers, 31 verses, tickets FK now `on delete set null`. Scratch schema removed.

**Direction change (owner, mid-session):** Supabase is no longer used; the app moves to the Railway backend.
- This branch is built on Supabase (auth, churches, prayers, serve, settings). Its `backend/` is only a stub.
- `claude/railway-launch` already has the full NestJS + Prisma backend (auth with email codes via Resend, events,
  tickets, payments, community, prayers, churches, serve, reports, settings, admin), an app with Supabase removed
  (Expo SDK 58), and `backend/scripts/import-supabase.mjs` to copy the live data.
- Railway: staging API is live with an empty database; production `ChristLink-API` only answers `/api/health`.
- The Supabase migration applied today is additive. One live effect: website RSVPs now create "friend is going"
  notifications for mutual followers. It can be reverted if wanted.

**Needs the owner**
- Confirm moving to `claude/railway-launch` as the app, then: deploy the production API, import the Supabase data,
  set `RESEND_API_KEY` on Railway, point the EAS API variable at the Railway API, build and test.

## 2026-10-28 (later) — App moved to the Railway backend; Android build fixes

**Decided (owner):** Supabase is retired. The app uses the Railway backend from `claude/railway-launch`; the Supabase
migration applied earlier today stays (harmless while the website still runs on Supabase).

**Changed** (branch `claude/blissful-mccarthy-qc0y20`)
- Merged `claude/railway-launch` and took its tree as-is (Expo SDK 58, Supabase removed, NestJS backend).
- Expo SDK 58 patch updates (`expo install --fix`); expo-doctor 20/20; added `expo-dev-client`.
- eas.json: public config from EAS environments; Sentry upload off in every profile (production had it on).
  EAS variables: development + preview → `https://christlink-api-staging.up.railway.app`, production →
  `https://christlink-api-production.up.railway.app`; the Supabase variables were deleted.
- app.config.js stops an EAS build that has no `EXPO_PUBLIC_API_BASE`.
- `plugins/withStripeTapAndPayExclude.js`: Android release builds failed because Stripe RN pulls Google's
  issuer-only `play-services-tapandpay`; the plugin excludes it and adds R8 `-dontwarn` rules for Stripe's
  compile-only push-provisioning classes (the app never adds cards to Google Wallet).
- docs/BUILDS.md rewritten for Railway; CLAUDE.md deploy notes.
- Android preview build 153ecab1 finished (SDK 58): API = Railway staging, no Supabase, update channel `preview`.
- Staging checked live with a throwaway account: sign-in code → verify → profile, settings, verses, events, prayers,
  tickets all 200; account deleted afterwards. **Staging has no Resend key**: codes are only written to the
  server log, so nobody can sign in until `RESEND_API_KEY` is set.

**Not finished / needs the owner**
- Railway staging variables: `RESEND_API_KEY` (+ verified sending domain), Stripe test secret + webhook secret,
  R2 bucket keys (uploads).
- `EXPO_PUBLIC_STRIPE_PK` (pk_test) in the development EAS environment.
- Copy real data: `backend/scripts/import-supabase.mjs` needs the Supabase database connection string.
- Production: the `ChristLink-API` service deploys `backend/` from `master`; set its variables before any merge.
- Two databases until the website moves off server.js + Supabase: users and RSVPs made in the app won't show on the
  website and the other way round.

**Test** (Android APK from build 153ecab1, after `RESEND_API_KEY` is set on staging)
- Sign in with an email code, browse events, RSVP to a free event, open the ticket QR, post on the Prayer Wall,
  change a setting, sign out and back in.

## 2026-10-29 — UI demo screenshots (no app code changed)

**Changed**
- Nothing in the repo. Rendered 15 screens with Expo web in a throwaway copy (react-native-web plus stand-ins for
  Stripe, maps, secure storage and notifications) at iPhone size, with sample events, posts, prayers and a ticket
  injected in the browser. No request reached staging.

**Noticed (check on a phone)**
- Explore: the first filter-chip row (Near me / Free / Paid / Online) looks clipped at the bottom by the type row.
  Could be web-only.
- The floating tab bar is see-through on web (no blur); on iOS/Android `expo-blur` should cover the content.

## 2026-10-29 (later) — Ticket notches and a slimmer tab bar (owner feedback)

**Changed**
- Ticket notches: the side circles were full outlined rings sitting on the card edge. `TicketPerforation`
  (components/ui/Card.tsx) now draws clean half-circle cutouts that cover the card border; used by the ticket
  screen and the Tickets list card (`TicketShell`). Cards keep their shadows (no clipping).
- Tab bar: 64 → 54pt, the + (Host) button is a 42pt gold circle inside the bar (no raised button or dark ring),
  icons 21pt, smaller active dot. The bar sits on its own layer (`zIndex`/`elevation`) and is solid on Android and
  web, where there is no real blur, so scrolled content no longer ghosts through. iOS keeps the frosted blur.
- Checked in the web demo, dark and light: Home, Explore, Tickets, ticket QR, Host.

**Test on a phone**
- Ticket screen and Tickets tab: notches read as cutouts on both edges, in dark and light mode.
- Tab bar: every tab and the + are easy to hit (each tab keeps a full-height touch area); content scrolls fully
  above the bar; on iPhone the blur still shows.

## 2026-10-29 (evening) — Docked tab bar: Discover, Events, Tickets, Community, Profile (owner mockup)

**Changed**
- `components/TabBar.tsx`: docked full-width bar (hairline top border, `bgElevated`), five labelled tabs, gold
  when active. Discover = the former Home screen, Events = Explore (title renamed "Events"), Tickets, Community,
  Profile. Screens now end above the bar, so the 120–140pt bottom paddings and the Explore/Prayer Wall offsets for
  the old floating bar were removed.
- New `components/icons/TicketIcon.tsx`: tilted ticket with notched sides, dotted tear line and two print lines;
  outline when inactive, filled gold with knocked-out details when active.
- Profile is now a tab (`app/(tabs)/profile.tsx`, no back button). Host left the bar: it stays a hidden tab, opened
  from a new "Host dashboard" / "Host an event" button on Profile (and existing links); Profile stays highlighted
  there, and tapping Profile from Host goes back.
- CLAUDE.md design rule updated (docked bar, no extra bottom padding).

**Test on a phone**
- All five tabs switch; labels sit on one line at the largest text size; home indicator area is not covered.
- Profile → Host dashboard → Create an event; tapping Profile returns.
- Lists on every tab scroll to their last item with no big empty gap at the bottom.

## 2026-10-29 (night) — Back to the floating tab bar (owner)

**Changed**
- `components/TabBar.tsx` floats again (56pt frosted pill, solid off iOS, on its own layer) and keeps the five
  tabs and the new ticket icon. Labels 10.5pt so "Community" fits in a fifth of the pill.
- New `useTabBarClearance()` replaces the hard-coded 120–140pt paddings: Discover, Events, Tickets, Community
  (feed + Prayer Wall button), Profile and Host pad their content by the bar height + offset + a small gap.
- CLAUDE.md design rule updated.

**Test on a phone**
- The last item of every tab list scrolls fully above the bar; the Prayer Wall "Share a prayer" button sits above it.
- At the largest text size the five labels stay on one line.

## 2026-10-29 (late) — Sliding active capsule on the floating tab bar (owner reference)

**Changed**
- `components/TabBar.tsx`: a gold capsule (`goldDim` fill, `goldHairline` edge) sits behind the active tab and
  springs to the new tab on change (jumps with Reduce Motion). Outline icons in every state; active = gold,
  inactive = ivory/ink. Bold 10.5pt labels, 60pt bar with a gold hairline edge, 10pt side margins.
- Kept brand colours instead of the blue in the reference, and the five tabs + ticket icon.

**Test on a phone**
- Switch tabs quickly: the capsule follows without overshooting badly or lagging; with Reduce Motion on it jumps.
- "Community" fits inside its capsule at the default text size.

## 2026-10-29 (late night) — Edit profile: every website profile option (owner request, UI unchanged)

**Changed**
- `components/profile/EditProfileSheet.tsx` now edits everything the website's Edit Profile has, with the existing
  components (Field, Chip, ChipRow, Avatar): avatar color (8 web gradients), profile ring (none + 9 colors), name,
  city, bio, Instagram, Facebook, TikTok, favorite verse + reference + translation, hot takes (300), hobbies &
  interests (20 chips), open to connect (10 chips), prayer request (400, was 500, matches web), latest testimony (600).
  Avatar photo and banner stay on the profile header (camera buttons).
- `lib/profileOptions.ts`: option lists in the website's stored format (hobbies = labels joined by ", " in list
  order, connect_tags = web ids such as `bible`, `new-friends`), social-link normalizing; 14 tests.
- Backend unchanged: PATCH /api/profile already accepted every field.
- Checked in the web demo: the PATCH body matched the website format exactly.

**Not done**
- The app's public profile screens don't display hobbies, connect tags, hot takes or testimony yet.
- Teal avatar gradient and 7 ring colors are matched by eye (not present in the live data); the website may use
  slightly different hex values.

**Test on a phone**
- Edit profile: pick a color and ring, tick hobbies and connect options, change translation, save, reopen: all kept.
- Open the same account on christlinksocial.com: hobbies and connect options show as selected there too.

## 2026-10-30 — Icon audit (owner request)

**Found** (135 distinct icons, 389 uses; all names valid)
- Prayer used a raised hand ("stop"/high-five) and, elsewhere, a heart and a flame for the same count; Amen used the
  same heart as saving an event; churches used an office building; Serve/volunteer had four different icons;
  Roller Skating was a bicycle; Mentorship and Bible study had two icons each; Blocked accounts used a raised hand.

**Changed**
- New `components/icons/AppIcon.tsx` + generated `glyphs.ts`: praying hands, church, hand-with-heart (Phosphor, MIT)
  and Bible, roller skate (Tabler, MIT), outline + solid. `Button`, `IconButton`, `Chip`, `ListRow`, `ActionMenu`,
  `RequirementCard`, `HostEventRow`, `EventSections` and onboarding `Steps` accept them.
- Prayer/Amen → praying hands everywhere (prayer cards, counts, Discover row, posts, notifications, onboarding,
  profile options). Church → church glyph (Settings, Profile, onboarding, serve, notifications, Prayer Wall toggle).
  Serve/volunteer → hand with heart. Verse of the day / Bible study → Bible. Blocked accounts → `ban-outline`.
  Answered post type → sparkles (matches the Answered banner). Payouts → wallet in all three places.
  Profile options: Traveling → airplane, Community Outreach → megaphone, Family → home, Meet up → calendar.
- docs/ICONS.md (concept → icon table), CLAUDE.md rule, `/styleguide` "Faith icons" block.

**Test on a phone**
- Prayer Wall, Discover prayers and community posts show praying hands; double-tap a post shows the praying-hands burst.
- Settings, Profile and onboarding church rows show the church glyph; custom glyphs look crisp at small sizes.

## 2026-10-30 — iPhone build on hold (owner: skip Apple for now)

- Checked: the Expo account has a valid Apple distribution certificate (team QKP52JF8KD, from Vendly, until
  2027-05-10) and the owner's iPhone is registered, but no provisioning profile for `com.christlink.app` and no App
  Store Connect API key, so iOS builds can't be created from a cloud session.
- To resume later: run `eas build --profile preview --platform ios` once on a computer (Apple sign-in), or add an App
  Store Connect API key (Admin) as environment variables `EXPO_ASC_KEY_ID`, `EXPO_ASC_ISSUER_ID`, `EXPO_ASC_API_KEY_P8`.
- Android preview build 153ecab1 + over-the-air updates remain the test path.

## 2026-10-30 (later) — iPhone testing through Expo Go (no Apple credentials)

- Published an Expo Go update: `EXPO_GO_UPDATE=1 eas update --branch expo-go --environment development`
  (runtime `exposdk:58.0.0`, update group 2eafab20-13ea-48f8-8628-e1651bec8e90, API = Railway staging).
  Open on iPhone: `exp://u.expo.dev/d64de815-22a9-48e7-8e89-f1da181fab6a/group/2eafab20-13ea-48f8-8628-e1651bec8e90`
  or the QR on the EAS dashboard update page.
- Every native package the app imports ships in Expo Go except Sentry, which runs JS-only (no DSN set anyway).
- Expo Go limits: no Apple Pay, no remote push; the app icon/splash are Expo Go's. Republish the same command after
  JS changes (a new link each time; the dashboard lists them).

## 2026-10-30 (evening) — App Store Connect key added; Apple membership is inactive

- The owner added `EXPO_ASC_KEY_ID`, `EXPO_ASC_ISSUER_ID`, `EXPO_ASC_API_KEY_P8` (key body only; the session adds the
  PEM header/footer when writing it to a temporary file). The key is valid: App Store Connect `/v1/apps` returns 200.
- Apple refuses every certificate/profile/device call: "Team ID 'QKP52JF8KD' is not associated with an active
  membership." The Apple Developer Program membership has lapsed, so no iPhone build can be signed (cloud or local)
  until it is renewed at developer.apple.com/account → Membership details.
- After renewal: EAS non-interactive won't pick devices for internal distribution, so create the `com.christlink.app`
  App ID and an ad hoc profile (cert PN5AQA5DBR, the registered iPhone) through the App Store Connect API, store it in
  EAS credentials, then `eas build --profile preview --platform ios --non-interactive`.

## 2026-11-01 — Improvements from competitor research (Eventbrite, Luma, Partiful, Dice, YouVersion, Hallow, Echo, Church Center)

**Changed**
- Bug: Discover "Your week" showed Sunday twice on the day clocks fall back (24-hour steps). `weekDays()` now uses
  calendar days; Jest now runs in America/New_York (jest.globalSetup.js) so DST bugs fail tests.
- Add to calendar: event menu, a "Add to calendar · Directions" row for people going, ticket screen, and church
  visits. Uses the system "new event" sheet (expo-calendar, no calendar permission) and falls back to Google
  Calendar on builds made before expo-calendar was added (lib/calendar.ts). Directions open Apple Maps / Google
  navigation (lib/maps.ts).
- Ticket screen keeps the phone awake while the QR is open (expo-keep-awake), next to the existing brightness boost.
- Prayer Wall: "Remind me to pray tomorrow" / "daily for a week" (local 9am reminders, permission asked on tap),
  "Stop prayer reminders"; deleting a prayer cancels them.
- Verse of the day: gentle habit row — this week's dots and "N days in a row" / "Perfect week", stored on the device
  (lib/streak.ts). No loud resets.
- Kindness nudge (Instagram-style): posts, replies, event discussion and prayers with insults, profanity, threats or
  shouting get "Is this kind and true?" with Edit / Post anyway (lib/kindness.ts). Reports stay the moderation.
- Church pages: "Plan a visit" sheet for non-members — pick one of the next services (two weeks), add it to the
  calendar, reminders 24h/2h before, directions.
- Onboarding: new "What draws you in?" interests step; Settings → Discover → Interests edits them; Discover puts
  those categories first (lib/interests.ts).
- Chips get a 4pt hit slop (44pt touch targets).

**Needs a new build** (JS works over the air with fallbacks until then): expo-calendar (native "add event" sheet)
and its app.json plugin. Current Android APK uses the Google Calendar fallback.

**Not done (need backend)**: waitlist for sold-out events, "someone prayed for you" real-time push per tap
(the daily summary exists), church connect card to the church admin, Google Wallet.

**Test on a phone**
- Discover: week strip days are consecutive; verse card shows the dots row after it loads.
- Event you RSVP'd to: "Add to calendar" and "Directions" under the host; "…" menu → Add to calendar.
- Ticket: Calendar / Directions buttons; screen doesn't sleep while the QR is open.
- Prayer Wall → "…" on a prayer → Remind me tomorrow (allow notifications) → menu now shows "Stop prayer reminders".
- Post "you are an idiot" in Community → kindness prompt; Edit keeps the text.
- A church page with service times (not your Home Church) → Plan a visit.
- Fresh install / reset onboarding → interests step; Settings → Interests.

## 2026-11-01 (later) — Backend: waitlist, "prayed for you" push, church visit cards, Google Wallet

**Changed (backend/, with e2e tests; app wired with graceful fallbacks until staging has it)**
- Waitlist (`/api/events/:id/waitlist`, migration `20261101000000_event_waitlist` adds `status` to the website's
  existing `event_waitlist` table). Free events: a cancelled RSVP or a raised capacity RSVPs the next person
  automatically and pushes "You're in". Paid events: a refund or more tickets pushes "Tickets are available" to the next
  people (a notice holds its seat for 12 h). App: "Join waitlist" / "On the waitlist · You're #3 in line" on full and
  sold-out events.
- Instant "Grace prayed for you" push on each new pray tap; further taps within 6 h update the same unread inbox row
  ("3 people prayed for you") without another push. Blocked users never trigger it. The daily summary stays.
- Church visit cards (`/api/churches/:id/visits`, migration `20261101010000_church_visits`): Plan a visit can tell the
  church (party size, note, optional email); the owner gets a push and a "Planned visits" list on the church page.
- Google Wallet (`/api/tickets/:id/google-wallet-link`): creates the class/object via the Wallet REST API and returns a
  short save link; Android ticket screen shows "Add to Google Wallet". Needs `GOOGLE_WALLET_ISSUER_ID` and
  `GOOGLE_WALLET_KEY_JSON_BASE64` in Railway (503 until then; the app says passes are coming soon).
- Backend checks: typecheck, 49 unit, 161 e2e, build, and `prisma migrate diff` (empty) all pass.

**To deploy**: staging deploys from `claude/railway-launch`; these commits are on `claude/blissful-mccarthy-qc0y20`.

**Test on a phone (after staging deploy)**
- Fill a free event (capacity 1), join the waitlist from a second account, cancel the first RSVP → second account gets
  "You're in" and the RSVP shows in Tickets.
- Pray for someone's prayer → they get "<name> prayed for you" right away.
- Plan a visit on a claimed church with "Let them know" on → the owner sees it under Planned visits.
- Deploy: owner approved; `claude/railway-launch` was fast-forwarded to 2ea1f39 (2026-11-01 05:07 UTC), but Railway
  staging did not start a build from the push (last staging deploy is still dcf01c1 from 2026-10-20). In Railway →
  ChristLink Staging → ChristLink-API and ChristLink-Worker → Settings → Source, check the trigger branch is
  `claude/railway-launch` with auto-deploy on, or press Deploy on the latest commit. The pre-deploy step runs the two
  new migrations (additive: a column + index on `event_waitlist`, a new `church_visits` table).

## 2026-11-02 — Web preview of the app (sample data) at https://christlink.expo.app

- The real app screens now build for the web: `metro.config.js` swaps Stripe, Maps, SecureStore and Notifications for
  stand-ins in `web-preview/stubs/` on web only; `expo-router` async routes are off for web (EAS Hosting doesn't
  serve chunk files named like `[id]-….js`).
- `EXPO_PUBLIC_DEMO=1` web builds load `web-preview/demo.tsx`: sample data for every screen, a signed-in sample user,
  interactions that change state until reload, and a phone frame on wide screens. Deployed with EAS Hosting
  (`npm run web:preview && npx eas-cli deploy --prod`; docs/WEB-PREVIEW.md).
- Checked: app tests/typecheck/lint, Android bundle still exports, and every main screen on the deployed site with no
  page errors.
- Not in the preview: payments, notifications, maps, camera.

## 2026-11-02 (later) — Add your church; web filter bar fix

- Onboarding "Find your Home Church": "Can't find your church? Add it" (and an "Add your church" action when a search
  finds nothing) opens a short form (name, city, state, optional address and denomination, "I'm a pastor or on staff
  here"). Members' listings stay unclaimed (backend `POST /api/churches { as_member: true }`), so the real leaders can
  still claim the page; the same name in the same city returns the existing church instead of a duplicate. Guests'
  churches are created and set as Home Church right after sign-in (components/onboarding/pendingChurch.ts).
- Web: horizontal chip rows no longer get squeezed (Explore filter bar was cut off); the web preview hides scrollbars
  and focus outlines.
- Needs the backend change on staging (`as_member`); until then a member who adds a church becomes its owner.
- Fixed: other people's profiles crashed when the name was missing (`full_name.split`); a malformed profile now
  shows the "couldn't load" state. Web preview has sample public profiles and follow/unfollow.
- Fixed: event header photo slid below the hero while scrolling (parallax without a bottom clip), showing behind the
  title and "Hosted by" — very visible in light mode. The photo is now clipped at the hero's bottom edge; the pull-down
  stretch still has room above.

## 2026-11-02 (evening) — Motion and polish pass (Apple "Designing Fluid Interfaces")

- `lib/motion.ts`: springs described by damping ratio + response (`SPRING.press/move/sheet/momentum/pop`),
  momentum projection and rubber-band helpers (tested).
- Press feedback on touch-down for buttons, cards, event cards, chips and tab icons (`PressScale`: shrink in 90 ms,
  settle back critically damped; Reduce Motion dims instead). Buttons no longer bounce on release.
- Tab bar highlight and segmented control: critically damped (a tap has no momentum, so no overshoot).
- Bottom sheets: grab mid-animation from where they are, 1:1 drag with the backdrop dimming as you pull, rubber-band
  upward (sheet extends below the screen so no gap shows), dismiss decided by projected landing point, and the exit
  continues at the finger's speed; otherwise it springs back with the release velocity.
- Save heart pops in (small earned bounce) on the same frame as the haptic.
- Content that replaces a skeleton rises and fades in, staggered (Discover rails, Tonight, Events list first screen,
  Tickets wallet and memories); Reduce Motion: cross-fade only.
- Serif title tracking tightened slightly at 24/20 pt.
- Test on a phone: drag a sheet down slowly (follows, backdrop lightens) vs. a quick flick (closes at your speed);
  pull a sheet up (resists); press and hold an event card (shrinks immediately); save an event (heart pops).

## 2026-11-02 (night) — Profiles show what people shared

- Other people's profiles (and your own) now show "Open to" (connect tags), Hobbies, Testimony, Hot takes and social
  links from Edit Profile (`components/profile/ProfileDetails.tsx`; empty sections are hidden), plus a "Prayers" list of
  their Prayer Wall prayers with "I prayed" and report.
- Backend: `GET /api/prayers?author=<id>` (never that person's anonymous prayers, except to themselves); the app also
  filters by author so an older API can't show other people's prayers there.

## 2026-11-02 (late) — Performance pass

**Changed — backend**
- Notification fan-outs (new event to followers, invites, serve messages, friend RSVPs, answered prayers, daily prayer
  summary, waitlist) were N+1: one insert + one queue job per person. Now `NotificationsService.createMany`: one bulk
  insert + one bulk queue add per 500.
- Migration `20261103000000_query_indexes`: feed by date/author, prayers by author/church, prayer_prays by date/user,
  notifications by user+date, serve shifts/sign-ups, block/follow/church-event reverse lookups, confirmed RSVPs.
- gzip/Brotli response compression (`compression`, > 1 KB) — e2e tested (`test/perf.e2e-spec.ts`).
- Redis read-through cache (`src/cache`): public event lists 30 s (dropped on publish/edit/hide/delete), verse of the
  day 10 min (dropped on admin edits). Fails open if Redis is down.
- Timeouts on every external call: Stripe 20 s (+1 retry with the same idempotency key), Resend 10 s, Expo push 15 s,
  Google Wallet 10 s (geocoding already had 5 s). pg pool: `DB_POOL_MAX` (10), 5 s connect timeout.
- Uploaded images are resized (avatars 600 px, others 1600 px) and stored as WebP with `sharp`; falls back to the
  original if it can't decode (e.g. some HEIC). Public files already had 1-year immutable cache headers on R2 (CDN).
- OpenTelemetry (`src/tracing.ts`): http, express, Nest, pg (every SQL query), ioredis spans; on only when an OTLP
  endpoint is set — Railway sets it when tracing is enabled on the service. Verified exporting with a local collector.
- Caught before shipping: `import compression from 'compression'` type-checks but crashes at startup in this CJS
  build; it's `import compression = require('compression')`.

**Changed — app**
- Concurrent identical GETs share one request (`apiFetch` in-flight de-dup; writes never shared; tested).
- Community feed and Prayer Wall load more pages while scrolling (offset / `before` cursor), with skeleton footers.
- Someone's profile loads the profile, their events and their prayers in parallel.

**Already in place (checked, no change)**: skeleton loaders everywhere, 300 ms debounced searches, retries for GETs
only, request timeouts in `apiFetch`, optimistic updates (pray, amen, follow, save), virtualized lists (FlatList for
feed, events, rails), memoized contexts and list items, BullMQ for push/email/scheduled jobs, API + Postgres + Redis
in the same Railway region (us-west2), fonts bundled in the app (self-hosted, 4 Montserrat weights all used),
no unused dependencies (depcheck).

**Not applicable to a native app**: AI streaming (no AI features), server/build-time page rendering, third-party
script loading, browser caching and per-page JS splitting (the app's JS ships inside the build). The web preview is a
single 4.5 MB (1.1 MB compressed) bundle: ~3.4 s on fast networks, ~18.5 s on slow 3G with 4x CPU throttling
(measured with Playwright); fine for a demo, and the real site is a separate project.

**Recommendations, not changed**: run 2 API replicas on production (the API is stateless: sessions, rate limits and
queues are in Redis/Postgres); turn on Railway tracing for ChristLink-API; set `SENTRY_DSN`/`EXPO_PUBLIC_SENTRY_DSN`
for real-user crash and speed data (the app already samples 20% of sessions when a DSN is set).
- Staging: pushed d368a75 to `claude/railway-launch` and turned on Railway tracing for ChristLink-API (staging only).
  Because neither staging service has a branch linked (Railway shows `branch: null`), enabling tracing redeployed the
  API from `master` (old f962774). It was rolled back within ~3 minutes by redeploying the previous build (11230a1);
  data was untouched. **To do (owner):** in Railway → ChristLink Staging → ChristLink-API and ChristLink-Worker →
  Settings → Source, set the branch to `claude/railway-launch` (reconnect GitHub if branches won't load), then Deploy
  the latest commit. Tracing spans appear once the d368a75 build (with src/tracing.ts) is live.

## 2026-11-03 — Fix: onboarding showed twice

- Finishing or skipping onboarding saved the flag and navigated to the tabs in the same moment; the root layout's
  in-memory flag was still "not done", so it redirected straight back to onboarding (reproduced on the web preview:
  onboarding reappeared after both "Get started" and "Skip"). The redirect now re-reads storage first
  (app/_layout.tsx). Verified: both paths land on Discover and stay there; a fresh install still starts onboarding.

## 2026-11-03 — New typefaces: Newsreader + Instrument Sans

- Researched type that doesn't read as AI/template-made: avoid defaults (Inter, Roboto, Open Sans, Lato, Arial) and
  the faces AI tools now reach for instead (Space Grotesk, Satoshi, Clash Display, Geist, Plus Jakarta Sans);
  Montserrat is a template staple and wide at small sizes.
- Titles and verses: **Newsreader Medium** (screen-first editorial serif) instead of DM Serif Display. Text and UI:
  **Instrument Sans** 400/500/600/700 instead of Montserrat. Both SIL OFL, bundled via @expo-google-fonts; the old
  font packages were removed. One place to change: `fonts` in lib/theme.ts (+ the loader in app/_layout.tsx).
- Checked on Home, event, Prayer Wall, a profile, Tickets and onboarding in light and dark: no clipping or layout breaks.

## 2026-11-03 (later) — Design pass: remove template/"AI" tells

Checked the app against published lists of AI-design tells (avoid-ai-design catalog, Anthropic's frontend guidance)
and changed what applied, within the existing design system:
- Section titles: no decorative gold rule after them; serif titles at 24 pt carry the hierarchy.
- All-caps tracked labels only where they're a convention (event type kicker, calendar month, ticket stub, badges,
  settings groups). Card and section labels are a new sentence-case `label` style ("Verse of the day", "Who's going",
  "Pinned prayer", testimony, event info tiles, Home Church). Dropped redundant eyebrows ("Soon", "1 gathering").
- No icons in tinted squares: event info tiles, onboarding promises, menus and Settings rows use plain line icons;
  gold is kept for real accents.
- Sparkles (reads as "AI") replaced by a checkmark for answered prayers/testimonies (ICONS.md updated).
- No arrows on buttons or links ("Next", "Explore events", "Browse churches"); "→" in Friends this week became words.
  Onboarding's last button says "Go to Discover" instead of "Get started".
- Home sections no longer all fade up the same way (kept only for list rows replacing skeletons).
- Faint text raised to WCAG AA (4.5:1+) in both themes: dark #8F8574, light #726858.

## 2026-11-03 (evening) — Tappable profile numbers

- Your profile: Followers / Following → `app/connections.tsx` (one screen, Followers · N / Following · N switch, both
  lists fetched together, tap a person → their profile); Events hosted → `app/hosted.tsx` (your drafts marked; other
  people's published events); Hours served → `app/serve/history.tsx` (total + each completed shift with its hours).
- Other people's profiles: Followers / Following open the same lists for them.
- Backend: `GET /api/serve/history` (your completed shifts with hours; e2e tested). Followers/following used the
  existing public `/api/followers/:id` and `/api/following/:id` (newest 200).
- Stats now give press feedback (PressScale) and tell screen readers they open a list.

## 2026-11-03 (night) — Apple HIG pass: large titles, minimizing tab bar, quieter haptics

**Changed**
- Type ramp now matches the HIG Large defaults (body/headline/button 17, callout 15, caption 12, label 13,
  display 34, titles 28/22/20) with tighter tracking on the serif titles.
- Discover, Tickets, Profile and Host have iOS large titles: the serif title scrolls away and a frosted compact bar with a
  centered 17 pt title fades in; its hairline appears only while content is underneath (scroll edge effect). Pulling
  down grows the large title slightly. Tapping the compact bar scrolls back to the top. On Android/web the bar is solid
  (no real blur there), so scrolled text never ghosts through it.
- The floating tab bar minimizes while you scroll down through content (labels fade, icons settle to the middle, the
  bar shrinks a touch) and comes back when you scroll up, reach the top or switch tabs. Reduce Motion: labels fade only.
- Haptics follow the HIG: `Button` and `IconButton` no longer buzz on every press; success/error/selection feedback
  stays where something actually happened (RSVP, payment, publish, toggles, segmented controls, tab switches).
- Concentric corners: `concentric()` helper in lib/theme.ts (used by the prayer testimony box; the tab bar capsule and
  segmented control were already concentric).
- Removed the last template tells: tinted icon squares in Notifications, church sections, onboarding church step and
  payouts; section hairlines on the church page.

- Explore (events, churches, serve) and Community (feed, Prayer Wall) lists minimize the tab bar too.
- Long-press any event card → quick actions sheet (Save, Share, Add to calendar, Directions, Open event) with a medium
  impact haptic, like an iOS context menu; screen readers get it as a "Quick actions" custom action. One shared sheet
  (`components/EventQuickActions.tsx`, mounted in app/_layout.tsx), so long lists stay light.
- Menu sheets drop the navigation chevron on their rows (ListRow inside a BottomSheet = menu item).
- Composer shows a character count only in the last 200 characters ("38 left"), not a permanent 0/1000.
- Host: zero stats are no longer gold/green (color only when there's real money or sales); the setup checklist uses
  plain line icons.

**Not finished**
- Explore and Community keep their own headers (search bar and segmented feed) instead of large titles.

**Test on your phone**
1. Scroll Discover, Tickets, Profile and Host: the big title slides away, the compact title fades in with a hairline;
   tap the compact bar → back to the top. Pull down at the top → the title grows slightly and pull-to-refresh still works.
2. Scroll down → the tab bar's labels fade and it shrinks; scroll up a little → it comes back. Switch tabs → full bar.
3. Turn on Reduce Motion: no title growth, the tab bar only fades its labels.
4. Taps on buttons/icon buttons are silent; RSVP, saving an event, toggles and tab switches still give haptics.
5. Long-press an event card anywhere (Discover, Events, Profile) → the quick actions sheet; try Save and Add to calendar.

## 2026-11-03 (late) — Large titles on Events and Community

**Changed**
- Events and Community now use the same 34 pt serif large title as the other tabs (`components/ui/CollapsingHeader.tsx`).
  Their controls (Events/Map/Churches/Serve, Feed/Prayer Wall) stay pinned, so the title isn't part of the list:
  scrolling 40 pt into a list tucks the title away with a spring and the controls slide up under the status bar,
  giving the list ~49 pt more room; a hairline appears under the controls while content runs beneath them. Back near
  the top (or switching segment) the title returns. Reduce Motion: the title stays put.
- Bottom-pinned elements (Share a prayer, the map's event preview card) stay exactly in place in both states
  (`useFloatingOffset`).
- The same scroll handler still minimizes the tab bar.
- Web preview: the map stand-in accepts camera calls (no more `animateToRegion` error on the Map tab).

**Not finished**
- Nothing open from the HIG pass.

**Test on your phone**
1. Events: scroll the list → "Events" slides away, the switch and search move up; scroll back to the top → it returns.
   Same on Churches and Serve; switching to Map brings the title back.
2. Community: same on Feed and Prayer Wall; the Share a prayer button never moves.
3. With Reduce Motion on, the titles never move.

## 2026-11-06 — Logo everywhere it belongs + the website on the new app (accounts kept)

**Changed**
- **Logo** (the refined mark from the logo canvas: open ring + gold cross with a rounded tip, CHRISTLINK / SOCIAL
  wordmark). `scripts/brand/build-brand.mjs` generates everything from one source: the in-app `Logo` / `LogoMark`
  components (outlined wordmark, no extra fonts), SVG masters in assets/brand, the app icon, Android adaptive and
  notification icons, splash, favicon, web touch icon, link-preview image and email logo.
  Placed on: onboarding welcome, sign-in, share cards, Settings footer, `/styleguide`, the web page icons/preview, and
  the sign-in email header (`EMAIL_LOGO_URL`). Map pins stay pins.
- **Website build** of this app for christlinksocial.com (docs/CUTOVER.md):
  - Real web versions of native-only modules in `web/shims/`: Stripe (Payment Element dialog for tickets, card field
    for the listing fee, bank-redirect returns confirmed on Tickets), sessions in localStorage, the browser's
    date/time inputs (event and church times now work on the web), no-op notifications. Map tab hidden on the web.
  - Old `#event/<id>`, `#user/<id>`, `#forum/<id>` links open the matching page; onboarding isn't forced on the web.
  - `public/index.html` (title, description, link previews, icons, no white flash), `manifest.json`, robots.txt.
  - `web/server.mjs` (no dependencies): serves the build with long caching for hashed files, brotli/gzip, security
    headers, `www` → apex redirect, `.well-known` app-link files from env, and passes Stripe's `POST /webhook` to the
    API so the webhook URL never changes. `Dockerfile.web` + `web/railway.toml` for a new Railway service.
- **Accounts carry over**: the old site already used email codes (no passwords), the import keeps every user id, and
  sign-in matches by email. New `POST /api/auth/legacy-exchange` keeps people who are signed in on the old site signed
  in (Supabase confirms the old session; existing accounts only). The import now stores emails lower-case and refuses
  to run (changing nothing) when an imported profile would lose its login.
- Share cards on the web share text + link (browsers can't capture the image). Home's prayer row no longer calls the
  API for guests and reloads after sign-in.
- Tests: backend 6 legacy-exchange + 2 email tests; app 7 session hand-over, 3 old-link, 6 web-shim tests; 8 web
  server tests (`npm run test:web`, also in CI). Verified end to end in a browser against a local backend: old-site
  session carried over (and kept after reload), old link opened the right page, email-code sign-in, no forced
  onboarding. Import guards checked against a scratch database.

**Not finished / needs you**
- The switch itself (docs/CUTOVER.md): create the ChristLink-Web Railway service, set the production variables, rehearse
  the import on staging, then move the domain. Nothing in production was changed.
- The new app icon and splash need a new native build (`eas build`); everything else ships over the air.
- Stripe: add christlinksocial.com under Payment method domains for Apple Pay / Google Pay on the web.
- Not tested here: a real web payment (no Stripe test key in this environment) and the Docker image build (Docker Hub
  is blocked here; the same steps were run in a clean copy instead).

**Test**
1. Phone (OTA): onboarding welcome, sign-in, Settings footer and a share card show the new logo.
2. https://christlink.expo.app (demo): logo, link preview icon, event creation date/time fields work in the browser.
3. After the website service exists on Railway (its Railway URL, before moving the domain): sign in with your email,
   buy and refund a ticket with a real card, create a draft event with a date and time.

## 2026-11-06 (evening) — Production built out and loaded with the old site's data

**Changed** (details and remaining steps: docs/CUTOVER.md "Status")
- PR #2 merged to `master`. Staging API + worker follow `claude/railway-launch`; production API follows `master` with
  its settings filled in (generated JWT secret; Stripe, Apple Wallet and Supabase values referenced from the old
  ChristLink1 service so nothing secret was copied by hand). New production services: ChristLink-Worker, ChristLink-Web
  (https://christlink-web-production.up.railway.app) and a temporary Data-Copy-Temp job.
- New `backend/scripts/supabase-migrate`: copies the old site's data inside Railway (no database password needed, no key
  leaves Railway). Dry run, then the real copy: 75 accounts and profiles, 12 events, 11 tickets, 69 RSVPs, 64 follows,
  25 event chat posts, 19 notifications, posts, coupons and the host's Stripe account. Production had no data before.
- Checked: production website loads live data; an old `#user/<id>` link opens that member's imported profile; the
  session hand-over reaches the real Supabase; the Apple app-link file is served.

**Not finished / needs you**
- The domain still points at the old site. Blockers: no Resend key on the ChristLink projects (sign-in emails), no R2 keys
  (photo uploads). The DNS change is in Cloudflare.

**Test**
- Open https://christlink-web-production.up.railway.app on your phone and computer; browse Events and a profile.
  (Signing in there works once the Resend key is added.)

## 2026-11-07 — christlinksocial.com switched to the new app

**Changed**
- Production (Railway project ChristLink) now runs this repo from `master`: ChristLink-API (migrated, all settings;
  Stripe/Apple/Supabase values referenced from the old ChristLink1 service), a new ChristLink-Worker, and a new
  ChristLink-Web serving christlinksocial.com. Staging follows `claude/railway-launch` with the same code.
- One-time data copy job (`backend/scripts/supabase-migrate`) runs inside Railway, so no key passed through anyone:
  final copy at the switch = 75 accounts, 75 profiles, 12 events, 11 tickets, 69 RSVPs, 64 follows and the rest,
  identical to the old site. The job is now disarmed (dry run only).
- Uploads refuse cleanly (503) when `R2_PUBLIC_URL` is missing instead of saving broken photo links (PR #3).
- Sign-in emails verified from production (Resend); email header shows the logo.
- Live smoke test: home and an old `#event/<id>` link opened the right page with live data; CORS, Apple app-link
  file and Stripe's `/webhook` path checked.

**Not finished / needs you** (docs/CUTOVER.md → Status)
- `www.christlinksocial.com`: add the CNAME + TXT records in Cloudflare.
- Photo uploads: make the `christlink-media` bucket public (custom domain `media.christlinksocial.com`), then set
  `R2_PUBLIC_URL`; later run `copy-storage.mjs` to move old photos off Supabase.
- Optional: Android app-link fingerprint; Stripe payment-method domain for Apple Pay / Google Pay on the web.
- Delete the Data-Copy-Temp service (production) and the fn-check-temp service (staging) when convenient; keep
  Supabase + ChristLink1 for ~60 days.

**Test**
1. Open christlinksocial.com in a browser where you were signed in on the old site: you should land signed in.
2. Sign out, sign in with your email code: your profile, hosted events and followers are there.
3. Open an old shared link (`christlinksocial.com/#event/<id>`): it opens the event.
4. After `R2_PUBLIC_URL` is set: change your profile photo.

## 2026-11-07 (later) — Fix: social links on profiles didn't open

- Profiles copied from the old website stored links as typed (5 of the 8 social links were like `instagram.com/name`,
  no https), and the profile opened the raw value, so tapping did nothing. Profiles now clean the link when showing it
  (`normalizeSocial`, also used when saving), which also handles `m.facebook.com`, `fb.com`, `instagr.am`, TikTok
  names without `@`, and links to other sites; a link that still fails to open is logged instead of ignored.
- Test: open a profile with Instagram/Facebook/TikTok and tap each (phone and christlinksocial.com).

## 2026-11-07 (later) — Prayer Wall for visitors; honest "couldn't load" messages

- The Prayer Wall empty-state art was an abstract shape that read as a rocket; it is now the app's praying-hands
  glyph (Phosphor hands-praying, thin weight, MIT) at the same line weight as the other illustrations.
- Signed-out visitors saw "Couldn't load prayers — check your connection" on All/Answered: the API answers 401 to
  visitors (prayer requests are members-only), and the screen blamed the connection for every error. Visitors now
  get "Sign in to see the Prayer Wall" on every filter.
- New `lib/loadFailure.ts` + `components/LoadError.tsx`: failed screens say what actually happened — no connection
  ("check your connection"), signed out / session ended (Sign in button) or a server error ("on our side"). Used on
  the Prayer Wall, feed, notifications, followers/following, hosted events, serve history, the event page and the
  onboarding church search. `FeatureError` now carries the HTTP status.
- Test: christlinksocial.com signed out → Community → Prayer Wall → every filter shows the sign-in message with
  praying hands; turn on airplane mode and pull to refresh a list → "check your connection".

## 2026-11-08 — Praying hands with fingers

- Every prayer icon ("I prayed", Prayed, prayer counts, Amen, the Prayer chip) and the Prayer Wall illustration now use
  Material Symbols' rounded "folded hands" (Apache 2.0), which shows fingers and thumbs, instead of Phosphor's
  finger-less praying hands. One glyph source (`PRAY_GLYPH` in components/icons/glyphs.ts): weight 400 for icons,
  weight 200 for the illustration so its line matches the other empty-state drawings. docs/ICONS.md updated.
- Test: Community → Prayer Wall (cards and the signed-out message) and a post's Amen on phone and website.

## 2026-11-12 — App Store readiness

**Changed**
- iOS config for review: privacy manifest (required-reason APIs, no tracking); removed permission prompts the app
  never uses (Face ID, microphone, Reminders, "Always" location, motion, full-accuracy location, the unused
  notifications string); one specific camera purpose string; store builds drop the dev-client local-network keys and
  use production push (`plugins/withAppStoreRelease.js`). Checked with `expo prebuild`.
- All Expo SDK 58 packages on the SDK's expected patch versions. Runtime version is now the native **fingerprint**
  (was the app version), so existing preview builds stop receiving OTA updates until they are rebuilt.
- New Support page (`/support`, christlinksocial.com/support: FAQ + email), linked from Settings. Privacy policy
  updated to the new backend (processors, calendar, location while in use, website). Legal "View on the web" link
  hidden on the website itself.
- Money shows thousands separators ("$1,061.43").
- 6 App Store screenshots (6.9", 1320×2868) in `store/screenshots/iphone-6.9/`, generated from the sample-data
  preview by `scripts/store/screenshots.js`.
- docs/APP-STORE.md: the full App Store Connect sheet (listing copy, keywords, privacy labels, age rating, review
  account + notes, steps). docs/STORE.md rewritten for the current backend (Google Play + launch checklist).
- Production: App Review account `appreview@christlinksocial.com` signs in with the fixed `REVIEW_CODE`
  (Railway → ChristLink-API); live Stripe publishable key added to the EAS production environment.

**Not finished / needs you**
- **Apple Developer Program membership for team QKP52JF8KD is not active** (Apple's API: "Unable to find a team"),
  so no store build, bundle ID, merchant ID or App Store Connect app could be created. Steps in docs/APP-STORE.md.
- Publish a few real upcoming events in production (all copied events are past; Discover is empty).
- Decide on the host listing fee (possible Guideline 3.1.1 issue) and the "Draft — pending legal review" label.
- Optional: Sentry DSN in EAS production.

**Test**
- Settings → Help & support on the phone and christlinksocial.com/support.
- Sign in as the review account on the website with the review code.
- After the next build: camera, photo and location prompts show the new wording; no Face ID prompt.

## 2026-11-13 — Payments check: Stripe webhooks moved to the new backend

- Found that both live Stripe webhook endpoints still called the old server (`christlink1-production…/webhook`, still
  running on Supabase), so the new API never heard about payments, refunds or host onboarding. No live payments had
  happened since the cutover. Both now call `https://christlinksocial.com/webhook` (forwarded to the API, same signing
  secrets); the payments endpoint also sends `charge.refunded` and `charge.dispute.created`.
- Registered `christlinksocial.com` as a Stripe payment method domain: Apple Pay, Google Pay and Link on the website.
- Checked: Stripe account verified, charges and payouts enabled; live keys on the API, website and EAS production.
- Not done: no host has a Stripe Connect payout account yet (none exist on the platform), so no paid event can sell
  tickets until its host taps Set up payouts. Apple Pay in the iOS app waits on the Apple membership (docs/APP-STORE.md).
- Test: set up payouts as a host, create a $1 event, buy a ticket on christlinksocial.com, refund it; in Stripe →
  Developers → Webhooks both endpoints should show 200s.

## 2026-11-13 (later) — Payouts embedded in Christ Link

**Changed**
- Hosts set up and manage payouts without leaving the app or website: Stripe's embedded onboarding form and payouts
  view (balance, history, schedule, bank account) render inside Host → Payouts. Connected accounts are created with no
  Stripe dashboard, so there is no Stripe sign-in or redirect; Stripe still verifies hosts and covers account losses.
- New `POST /api/connect/account-session`; `react-native-webview`, `@stripe/connect-js`, `@stripe/react-connect-js`.
- Card statements: change the descriptor to `CHRISTLINK` in the Stripe Dashboard (the API can't change it).

**Not finished / needs you**
- The phone version needs a new build (new native module). Expo Go keeps opening Stripe's page.
- Not tested on staging (no Stripe keys there). Live check with the App Review account: sign-in and the new route
  work, but Stripe refuses to create host accounts until **Stripe Dashboard → Connect** setup (platform profile) is
  finished. Nobody can set up payouts until then; the Payouts screen says so.

**Test**
- christlinksocial.com → Host → Payouts → Set up payouts: the Stripe form appears in the page; finish it with your
  real details and bank; status turns "Payouts active"; View payouts shows your balance.
- After the next build, the same on the phone.

## 2026-11-14 — Payout setup without leaving Christ Link; hosts paid after their event

**Changed**
- Stripe Connect platform profile finished (embedded onboarding, no Stripe dashboard, liability = Platform, site links
  → christlinksocial.com/host/payouts). Host accounts are platform-liable with Stripe's sign-in window disabled:
  verified live on christlinksocial.com with the App Review account (form in the page, no popup).
- Hosts are paid the day after their event: manual payout schedule + worker job `host-payouts`, new table
  `host_payouts` and `tickets.payout_id` (migration 20261114000000_host_payouts).
- Refunds take the host's share back (`reverse_transfer`); the platform keeps its 7% plus card processing
  (`application_fee_amount`), so hosts get exactly what the Sales screen shows.

**Not finished / needs you**
- Statement name `CHRISTLINK` in Stripe → Settings → Business → Public details.
- An old, unused test account from the App Review account (acct_1UbZ1W…) can be deleted in Stripe → Connect.
- Phone app needs a new build for the embedded payout screens.

**Test**
- Set up your own payouts on christlinksocial.com, sell yourself a $1 ticket to a test event that ends today, refund a
  second one; the day after the event, Payouts → View payouts shows one payout of the remaining ticket's share.

## 2026-11-14 (later) — Admin dashboard

**Changed**
- Admin (Profile → Host → shield, or Settings → Admin dashboard) is now a dashboard: members, new this week, ticket
  sales, platform fees, events, tickets, RSVPs (with 30-day trends), "Needs attention" (open reports, pending host
  verifications), recent activity, and sections for Reports, Host verification, **Users** (search, filter, change
  role, disconnect a payout account), **Events** (search, filter, open, sales, cancel, delete), **Promo codes**
  (create percent/dollar listing-fee codes with use limit and last day, turn on/off), **Host payouts** (held, due,
  each payout and failures), **Community posts** (remove), Church claims, Verses and Tools.
- New API: `GET /api/admin/events`, `GET /api/admin/payouts`; overview adds platform fees, new users this week, open
  reports and pending verifications. `ADMIN_EMAILS` promotes the owner account to admin when the API starts.
- Confirmations now work on the website too (the Reports "Remove" confirm did nothing in a browser).

**Test**
- christlinksocial.com signed in as the owner → Settings → Admin dashboard; create a promo code and use it when
  paying a listing fee; change a test account's role.

## 2026-11-16 — Fix: "Pay & publish" failed with a 99% promo code

- CL99 left $0.20 to pay and Stripe refuses card charges under $0.50 ("Amount must be at least $0.50 USD" in the API
  log, five attempts). A discount that leaves less than 50 cents now makes the listing free, on the promo check and
  on the charge. Also fixed: a free listing (100% code) was rejected with "Payment method required" because the app
  sent no card; the server now needs a card only when something is charged.
- Test: Edit the draft event → Review → apply CL99 → the fee shows Free and the button says Publish → publish.

## 2026-11-16 (later) — First visit: explainer, faster start, no Draft label

Feedback: a stranger saw "Welcome / Monday, November 16" with no idea what Christ Link is, a blank cream screen then
skeletons for seconds, and "Draft — pending legal review" on the terms.

**Changed**
- **Explainer.** Signed-out visitors get a hero at the top of Discover (logo, "Faith events and community, in
  person.", three plain points, Join free / Browse events) instead of the Welcome header. The website also paints a
  short explainer from plain HTML the moment the page arrives, before any script (`public/index.html`), removed when
  the first screen is ready.
- **Faster start.** Measured first: nothing showed until a 982 KB (compressed) script and five fonts had loaded.
  The website no longer bundles the Sentry SDK (a third of the script; not enabled in production): 671 KB now.
  Fonts are preloaded with the page and the API connection is opened early (`Link` header from `web/server.mjs`).
  Discover and the Events tab start from the last events list seen, and the verse of the day shows at once
  (`lib/viewCache.ts`), so return visits have no skeletons.
- **Legal.** The Draft label is gone from Terms, Privacy, Host terms and Guidelines. The text still hasn't had a
  lawyer's review.

**Not finished**
- zod (form validation) is another ~10% of the web script; replacing it needs care with the event form rules.
- Production still has no upcoming events: Discover shows "No upcoming events yet" under the hero.

**Test**
- Open christlinksocial.com in a private window: the explainer appears at once, then the hero; Join free → sign-in;
  Browse events → Events tab. Reload: no loading skeletons. Terms page: no Draft line.

## 2026-11-17 — Website welcome page

- The introduction is now its own page (`/welcome`): logo, "Faith events and community, in person.", three points,
  **Join free** and **Look around first**. A signed-out visitor who opens christlinksocial.com for the first time
  lands there, once per browser; either button goes on to Discover (Join free opens sign-in over it). Links to an
  event, church, legal page or any other page still open that page. Signed-in people never see it.
- Discover for signed-out visitors is back to a small header (logo, tagline, Join free) instead of the long intro.
- The instant HTML splash stays up until the welcome page is on screen, so Discover doesn't flash in between.
- Test: private window → christlinksocial.com → welcome page → Look around first → Discover; reload stays on
  Discover. Private window → an event link → the event, no welcome page.

## 2026-11-17 (later) — Reposts: share an event from another platform

**Changed**
- Any signed-in member can share an event that's listed elsewhere (docs/REPOSTS.md). "Share an event" form: paste the
  listing link to fill in the title, date, place, description and picture; or add a flyer; or type it in. The page is
  tagged **Repost**, shows "Shared by" and "Hosted by", links to the original listing and its tickets / RSVP, has an
  **I'm going** button and a discussion. Sharing the same listing twice opens the existing page. 5 shares a day each.
- Entry points: Events tab, Discover's empty state, Host tab.
- Flyer reading (details read off a flyer photo) is built but off until `ANTHROPIC_API_KEY` is set on the API service.
  Privacy policy updated to name Anthropic for it.
- Fixed on the website: cancelling an RSVP or leaving a waitlist did nothing (the confirmation box doesn't exist in
  browsers); the description box showed a second focus ring.
- Fixed a backend test left failing by the admin dashboard change (overview fields).

**Not finished / needs you**
- Flyer reading: add an Anthropic API key in Railway → ChristLink-API → Variables as `ANTHROPIC_API_KEY`.
- Facebook event links can't be read automatically (Facebook blocks it); the form is filled in by hand for those.

**Test**
- Events tab → Share an event → paste an Eventbrite link → Get details → Share event. Open the page signed in as
  someone else → I'm going → Discussion. Try sharing the same link again.

**Live on production (checked 2026-11-17)**
- Migration `20261117000000_event_reposts` applied on staging and production; API, worker and website deployed.
- Real Eventbrite listings filled in completely (title, organizer, date and time with time zone, venue, address,
  description, picture copied to our storage). An internal network address was refused.
- Fixed after the live check: a Facebook event link redirected to Facebook's login page and the form was filled
  with "Facebook". A redirect to a sign-in page now counts as unreadable, so the person sees the "fill it in
  yourself" note instead.

## 2026-11-17 (later) — Welcome tour, setup checklist and thank-you

**Changed**
- **Welcome tour** (`app/get-started.tsx`): a new account (made in the last 14 days) sees it once, right after its
  first sign-in, on the phone and the website: Welcome → events → prayer → church and serving → "Let's set up your
  account" (Start setup / Later). Each page has its own picture and a gold light burst.
- **Setup checklist** at the top of Notifications, with a progress bar: profile photo, cover photo, bio, interests,
  home church, a first post (Community post or prayer request) and an RSVP (or ticket). Each row opens the place where
  it's done; photo and cover open the picker right there, bio and interests open the profile editor. Steps tick
  themselves (the server checks what the person has actually done, so it's right on every device). "Hide checklist"
  hides it. The bell on Discover gets a dot while steps are waiting.
- **Thank-you** when the last step is done: a popup with confetti, a gold burst and a check that pops in ("You're all
  set, {name}!"), a success haptic, and a "You're all set up" notification (also pushed to the phone). Shown once per
  account. Reduce Motion: no confetti, a plain fade.
- Older accounts see the checklist too if their profile isn't complete; an account that was already complete is
  marked done quietly (no thank-you for nothing).
- Backend: `GET /api/getting-started`, `POST /api/getting-started/{celebrate,welcomed,hide}`; migration
  `20261118000000_getting_started` (4 date columns on `user_settings`).

**Test**
- Sign in with a new email → the tour opens → Start setup → Notifications shows "Get set up 0/7". Add a photo from
  the checklist, write a bio, pick a hobby, choose a church (Events → Churches), post in Community, RSVP to an event
  → the thank-you pops up. Reload: no second thank-you, checklist gone, "You're all set up" in the list.
- Turn on Reduce Motion and repeat the last step on a second test account: no confetti.

## 2026-11-17 (later) — Profile ring fix

- The ring picked in Edit profile was saved but never drawn: the profile header and the Discover header always used
  gold. Both now use the chosen ring (other people's profiles too). "No ring" shows a background-coloured edge on the
  profile header so the photo still stands off the banner, and a hairline in the Discover header.
- Test: Profile → Edit profile → pick a ring → Save → the ring on your profile and the Discover avatar changes.

## 2026-11-18 — Repeating free events

**Changed**
- Hosts can make a free event repeat: **Weekly**, **Every 2 weeks** or **Monthly** (same weekday: "2nd Tuesday",
  "last Friday"), with no end date or until a chosen day (up to a year). Set on the When & where step (docs/RECURRING.md).
- Each date is its own event (own RSVPs, reminders, check-in, forum). Publishing the first date adds three months of
  dates; an hourly job keeps adding the next ones. Times stay the same local time across daylight saving.
- Lists show a repeating event once, at its next date, tagged "Free · Weekly". The event page has a Repeats card with
  chips for the next dates. The host's Upcoming list shows it once ("Weekly · 12 more dates").
- Editing a date asks "This date only" or "This and later dates". Host menu: "Cancel this date" and "Cancel this and
  later dates" (stops it repeating).
- Repeating events can't be paid/ticketed.
- Backend: migration `20261119000000_event_series` (table `event_series`, `events.series_id/series_index`), job
  `event-series` (hourly at :25).

**Test**
- Host → Create event → When & where → Repeats: Weekly → Publish. Events shows it once with "Free · Weekly"; the
  event page lists the next dates. RSVP to one date and check the others still say 0 going. Manage → change the
  description → "This and later dates" → later dates change. Menu → Cancel this date / Cancel this and later dates.

## 2026-11-26 — App Review hardening

**Changed**
- iOS: the listing fee for paid events is taken from the event's first ticket sales instead of a card payment in
  the app (Guideline 3.1.1). Migration `20261126000000_listing_fee_from_sales`; `POST /api/listing-fee-from-sales`.
- Server-side content filter on everything members post (Guideline 1.2); zero-tolerance wording in Terms and
  Community Guidelines (updated Nov 26, 2026).
- `GET /api/app-config`: the Wallet button only shows when passes are set up; flyer AI reading asks permission first.

**Not finished / needs you**
- Publish real upcoming events in production (there are none today): the biggest remaining rejection risk.
- Build and upload: `eas build --platform ios --profile production --auto-submit` (docs/APP-STORE.md).
- Backend e2e: the upload tests return 503 in a fresh cloud container with or without these changes; check
  locally with `docker compose up -d`.

**Test (TestFlight)**
- Create a paid event on iPhone: no card form, "comes out of your first ticket sales", Publish works.
- Post "sh1t" in Community: blocked. Quote "the cock crew": allowed.
- A ticket page shows no Wallet button unless APPLE_PASS_* is set in Railway.

## 2026-12-01 — Stay signed in on iPhone, instant event pages, event polls

**Changed**
- TestFlight sign-out fixed: session saved with keychain "after first unlock" (iOS prewarm launches before unlock
  couldn't read it) and a failed read is retried; the server accepts a refresh retried within 10 minutes when the
  new token was never used (iOS suspending the app mid-refresh used to log people out).
- Event pages open instantly from events already loaded in lists (`lib/eventCache.ts`), then refresh.
- Event polls: hosts add a question with 2-6 choices (Create event → Basics → "Add a poll", or on the event page);
  signed-in people vote, change or take back their vote; results show after voting; host can close, reopen, delete.
  Migration `20261201000000_event_polls`.

**Test (needs a new iOS build)**
- Stay signed in: open the app after a few hours / after a restart.
- Create an event with a poll; vote from another account; close it as host.

## 2026-12-01 — TestFlight build 3, iPhone uploads
- Changed: build 3 (sign-in fix, instant event pages, polls) is in TestFlight and attached to version 1.0. Photo
  uploads from iPhone failed with "File content does not match its type" (the picker labels a re-encoded JPEG as
  HEIC/PNG); the server now stores the allowed image type the bytes show (PR 27, live).
- Not finished: App Review contact phone + sign-in notes, App Privacy answers, Submit for Review (owner).
- Test: cover photo, gallery and profile photo uploads in build 3; staying signed in; polls.

## 2026-12-06 — RSVP passes with QR check-in
- Changed: every RSVP has a door code (migration `20261206000000_rsvp_passes`: `rsvps.code`, `checked_in_at`,
  `checked_in_by`; existing RSVPs get codes). Tickets tab shows the code on RSVP cards and opens a pass screen with a
  QR (`/ticket/<rsvpId>?rsvp=1`, same screen as tickets, no price/wallet/refund); the event page shows "Pass" next to
  "Going". QR payload `{"rsvpId","eventId","code","status"}` (ticket payload unchanged). The scanner and
  `POST /api/tickets/verify` check in RSVPs by QR or typed code, host only, once; attendance counts RSVPs.
- Wallet: RSVP passes can be added to Apple Wallet / Google Wallet (`/api/rsvps/:id/wallet-link`,
  `google-wallet-link`, signed `wallet.pkpass`); the button shows only when the server has the wallet keys
  (APPLE_PASS_* / GOOGLE_WALLET_*), same as tickets.
- Test: RSVP to a free event from one account → Tickets → open the pass; as host, scan it (Valid RSVP), scan again
  (Already checked in), type the code; the check-in counter goes up.

## 2026-12-10 — One photo on Community posts
- Changed: the Community composer has a photo button (library, max 5 MB) with a removable thumbnail; the photo uploads
  through new `POST /api/upload-post-image` (R2 `posts/<user>/`, WebP like other images) and its URL is saved on the
  post (migration `20261210000000_post_images`: `community_posts.image_url`). The server only accepts the author's
  own upload URL (`isOwnUpload` in storage.service). A post may be photo-only (text empty); text, when present, still
  goes through the content filter and kindness check. Post cards show the photo rounded at its own shape (clamped
  4:5 to 1.91:1); tap opens it full screen (the event gallery viewer). Reporting a post covers its photo.
- Not finished: there is no separate post detail screen (the card with its replies is the detail); editing a post
  can't add/remove its photo; the old website doesn't show post photos.
- Test: post with photo + text, photo only, text only; remove the photo before posting; tap a photo in the feed;
  a very tall and a very wide photo; an iPhone HEIC photo.

## 2026-12-10 — Songs on posts, profiles and events (needs a new native build: expo-audio)
- Changed: `GET /api/music/search?q=` (signed in) proxies Apple's iTunes Search API: trimmed results, 600 px artwork,
  30 s preview, Apple link; 6 h cache, 6 s timeout, per-IP limit, and at most 18 uncached Apple calls a minute
  server-wide (Apple allows about 20 per IP). A song `{ title, artist, artwork_url, preview_url, apple_url, start_ms }`
  can be set on a Community post (composer), the profile (Edit profile → Profile song) and an event (Create/Edit
  event → Basics → Song); migration `20261210010000_songs` adds `song jsonb` to `community_posts`, `profiles`,
  `events`. The server keeps only those keys, Apple hosts only (apple.com / mzstatic.com on a dot boundary), start
  0–25 s, text through the word filter; `null` removes it. Repeating-event dates and duplicated events copy the song.
- App: `SongCard` (cover, title, artist, play/pause, "Listen on" → Apple Music, Spotify, YouTube Music, YouTube) on
  post cards, both profile screens and the event page. `SongPicker` sheet: search (350 ms debounce, skeleton rows),
  tap to hear, drag the start scrubber (gold band = the ~15 s that plays; VoiceOver adjusts in 1 s steps), Done.
  `lib/songPlayer.ts` is the one shared player: one snippet at a time, never autoplays, fades out after 15 s, stops
  when the screen loses focus or the app leaves the foreground. It plays with the silent switch on (only ever after
  a tap, like a music app) and pauses other audio while it plays. expo-audio is loaded on first play (`import()`),
  so it is a separate 38 KB chunk on the website; the website's main script grew about 17 KB.
- expo-audio plugin: no microphone string, no RECORD_AUDIO (already blocked), no background audio; it adds
  MODIFY_AUDIO_SETTINGS on Android. Post photo/song now sit outside the double-tap-to-Amen area so VoiceOver reaches them.
- Not finished: no autoplay or "now playing" bar by design; a post's song can't be changed after posting; the old
  website doesn't show songs; Apple Music previews need the device's region to have the song (search uses the US store).
- Test (new iOS/Android build, then also the website): search a song, preview, move the start, Done; post with only a
  song; play two cards (the first stops); leave the screen while playing (stops); silent switch on; "Listen on" each
  app; profile song on your and someone else's profile; event song on create, edit, remove, and on a repeating event.

## 2026-12-09 — Online links, church page links, church logo and banner
- Changed: the online link is optional (FaceTime/phone calls) and can't point at a Christ Link page; editing an event
  now clears fields the host emptied (they used to keep their old value, e.g. DW's self-link and "TBD" venue).
  Church pages list linked events plus the owner's own events, minus ones taken off (`events.hidden_from_church`,
  whole series at once; a series shows once). Hosts who run a church see "Church page · Link/Unlink" on their event
  page. Church owners add a logo and a banner (Manage page); the banner tops the church page. Migration
  `20261209000000_church_pages`. Routes: `DELETE /api/churches/:id/events/:eventId`, `GET /api/events/:id/church-links`.
- Test: edit DW Bible Study, clear the online link, save (all dates) → "The host will share how to join", no "TBD";
  on an event you host, Unlink → gone from the church page, Link → back; add a logo and banner to the church.

## 2026-12-10 — Music: no previews, links and cover art only
- **Changed:** removed song previews. The song picker adds a song as soon as you tap it; the song card shows cover art,
  title, artist and "Listen on" (Apple Music, Spotify, YouTube Music…). Deleted `lib/songPlayer.ts`,
  `components/music/StartScrubber.tsx` and its test; removed expo-audio from package.json and app.json. Backend unchanged
  (the app sends `start_ms: 0`).
- **Why it matters:** without expo-audio the iOS runtime is back to build 3's (283eba48…), so photos on posts and songs
  can reach build 3 by an over-the-air update. Build 4 was built with expo-audio, so it has a different runtime and
  won't receive OTAs published from this code.
- **Test:** add a song to a post, your profile and an event; tap "Listen on" and pick each platform.
- **Later the same day:** the photos/songs OTA to build 3 was followed by a "Something went wrong" screen on the
  user's phone (cause not found: the same code runs cleanly in the web preview). Rolled build 3 back to the previous
  update (republished group 0ee8084e). Build 4 (had expo-audio) replaced by **build 5** (no expo-audio, same runtime as
  build 3, 283eba48…), now in TestFlight. **Test build 5:** Community, Profile, an event, a post with a photo and a
  song. If it's clean, resend the photos/songs OTA to build 3.
- **Waiting on purpose:** the user chose to hold the photos/songs OTA for build 3 until App Review approves 1.0.
  After approval: merge the branch (wording fix), then `eas update --channel production` from code whose iOS runtime is
  283eba48…. Next build: mention Community post photos in the photo permission text (app.json, native change).

## 2026-12-10 — Church giving links
- **Changed:** church owners add up to 3 giving links (Manage page → Giving: address + optional name; known services
  like Tithe.ly, Pushpay, PayPal are named automatically). The church page shows a "Give" section that opens each link
  in Safari (`Linking.openURL`, not the in-app browser): the church collects the gift, so App Store 3.2.2 is met.
  Migration `20261211000000_church_giving` (`churches.giving_links JSONB`). Server rules (`churches/giving.ts`): https
  only, not christlinksocial.com, owner/admin only, dropped when a member lists a church (`as_member`), and hidden
  from everyone but the owner and admins until the church is verified (no giving in a church's name by a stranger).
- **Not shipped to phones yet:** JS-only (runtime 283eba48…); goes out with the photos/songs OTA after App Review.
- **Test:** add a Tithe.ly link to a verified church, open it from the church page, check an unverified church's
  owner sees "Only you can see these…" and a signed-out visitor sees nothing.

## 2026-12-10 — Apple Wallet: new look, christlinksocial.com links, add in the app
- **Design B ("event colors"):** the pass takes the event's cover as its (Wallet-blurred) background, a 2:3 poster
  thumbnail and the photo's main color darkened for white text (`backend/src/modules/payments/pass-art.ts`). Without a
  cover: warm black with gold labels. Real logo and icon now (`wallet-brand.ts`, generated by
  `backend/scripts/wallet-brand.mjs`; they were transparent before). Header: admission; fields: event, date, location,
  guest; host, ticket type and confirmation on the back. Covers are fetched only from R2 and images.unsplash.com.
- **Date fix:** passes used to print the server's UTC clock (a 7 PM Atlanta event read as midnight); the date is now an
  ISO value with Wallet date styles, shown in the phone's time zone.
- **Links:** with `WALLET_LINK_BASE=https://christlinksocial.com` on the API, wallet links open
  christlinksocial.com/wallet/<ticket|rsvp>/<id> (web/server.mjs): a short page that starts the pass download, which
  the website fetches from the API's signed route. Without it (staging) links stay on the API.
- **In the app:** on iPhone "Add to Apple Wallet" opens in the in-app browser, so Apple's Add card shows over Christ
  Link and Done comes back. A fully native sheet would need a native module and a new build.
- **Test:** add an RSVP and a ticket to Wallet from an event with a cover and one without; check the time, the guest
  name, the logo, and that the address shown is christlinksocial.com.

## 2026-12-10 — Hosts export RSVPs and sales to a spreadsheet; error screen details
- **Export:** Sales screen → "Export to a spreadsheet" → Ticket sales or RSVPs. A CSV (Numbers, Excel, Google Sheets)
  built from the sales data the screen already loads (`lib/exportSheet.ts`; formula-looking text is defused), written to
  the cache and shared with the share sheet (`lib/shareFile.ts`: expo-file-system + expo-sharing, both already in builds
  3 and 5 — the runtime stays 283eba48…); the website downloads it (`lib/shareFile.web.ts`). The sales API now adds
  `checked_in_at` to tickets (flat, from ticket_checkins), `code`/`checked_in_at` to RSVPs and `discount_cents`.
- **Error screen:** "Something went wrong" now shows the error and the components it broke in, in small print
  (`lib/errorPath.ts`), so a screenshot names the cause. Production is rolled back to update 0ee8084e (republished as
  c7110fc7) after a crash on the owner's phone that the other phone doesn't show; cause still unknown.

## 2026-12-10 — Home church crash ("Cannot read property 'split' of undefined in HomeChurchCard")
- Cause: the API's validation turned every `service_times` / `leaders` item into an empty array on church create/update
  (`object[]` DTO + implicit conversion), so saved churches held `[[], []]`. The home church card read `st.time` and crashed —
  only for accounts whose home church had been saved that way.
- Fixed: churches controller keeps the raw lists and `church-lists.ts` validates them (day 0–6, HH:MM, label ≤60; leader
  name/title ≤80); e2e checks they round-trip. Migration `20261212000000_church_list_cleanup` removes empty entries already saved.
  The app skips bad entries everywhere (`validServiceTimes`, `validLeaders`, safe `formatClock`/recurrence parsing).
- Test: open the affected church's Manage page and re-enter its service times and leaders (the old values were lost);
  confirm Home shows the card and the church page shows times and leaders.

## 2026-12-11 — Church page: Follow button flipped after load
- The church page showed "Follow", then switched to "Following" (and service times/gatherings popped in) only after every
  linked event had loaded. `useChurchPage` now fetches the church, follow state and gatherings together before showing the
  page; events and serve shifts fill in after. Test: open a church you follow — the button reads "Following" from the start.

## 2026-12-11 — Production moved next to the database
- The API, worker and website ran in us-west2 while Postgres and Redis run in us-east4, so every query crossed the country
  (server p50 ~340ms). All three now run in us-east4 (Railway region setting); Railway's measured request time dropped to
  ~140ms including the trip back to the client. Keep new services in us-east4.

## 2026-12-11 — Fewer requests per screen
- New `GET /api/events/batch?ids=a,b` (≤50, order kept, drafts only for their host; e2e in events.e2e-spec) and
  `getEventsByIds` in lib/api.ts (chunks of 50; falls back to one request per event on an API without the route).
- Church page: its events load in one request instead of one per event, and start at the same time as the church
  (was church → ids → each event). Profile saved events: one request instead of one per saved event.
- Test: open a church with linked events and Profile → Saved; both should fill in noticeably faster.

## 2026-12-26: addresses for any country

**Changed**: events, shared events and churches have a `country` (two-letter code, migration `20261226000000_country`; null on
older rows). All four address forms use `components/address/AddressFields.tsx`: a searchable country list (starts at the
phone's region), region and postal code named the local way, letters allowed in postal codes, full region names. The map
lookup includes the country. Addresses outside the US show the country. Links and flyers fill it in when they give it.

**Not finished**: paid events still need a US host and charge US dollars; dates, times and miles are US style.

**Test**: create an event and edit a church with a UK or Nigerian address; check the map pin and Directions.

## 2026-12-24: Serve and church visit reminders restored too

**Changed**: the restore on launch (`lib/restoreReminders.ts`) now also covers Serve shifts the member signed up for and
their planned church visits (`GET /api/my-visits`, new), a day and two hours before. Turning off "Serve shift reminders" or
"Event reminders" in Settings skips that kind.

**Not finished**: a visit saved without telling the church is only on the phone, so its reminders can't be restored.

**Test**: with a shift or visit booked before the update, open the app, wait 10 seconds, and watch for the reminders.

## 2026-12-24: reminders restored for people who already RSVP'd

**Changed**: the old "send now" bug used up event reminders as they were set. A few seconds after opening, the app now sets
the missing day-before and hour-before reminders for every upcoming event the member has an RSVP or ticket for
(`lib/restoreReminders.ts`). It runs on every launch, so signing back in or reinstalling gets them back too. It skips
cancelled events (`event_status`, new in my-rsvps and my-tickets) and members who turned event reminders off.

**Not finished**: reminders live on each phone, so nothing comes back until
that person opens the updated app.

**Test**: with an upcoming RSVP from before the update, open the app, wait 10 seconds, close it; a reminder should come a day
and an hour before the event.

## 2026-12-24: church events say "Hosted by" the church

**Changed**: an event on a church's page (linked, or by default because the host runs that church) shows "Hosted by" with
the church's name and logo and opens the church page. The API sends it as `host_church` (`event-helpers.ts`). Unlinking
the event shows the person again. A host who runs several churches needs to link the event to one. Reposts are unchanged.

**Test**: open an event you host; link and unlink your church under "Church page" and watch the host line change.

## 2026-12-24: photo cropping and framing

**Changed**
- Choosing a photo opens a framing screen (`components/photo/PhotoCropper.tsx`): drag, pinch or +/- to zoom. Used for
  profile photos, profile and church banners, church logos, event covers, gallery photos, shared-event flyers and
  Community posts (Original, Square, Portrait, Wide). Banners, logos and event photos have "Fit whole photo", which keeps
  a whole poster on a blurred backdrop. Event photos mark the middle square the event page shows.
- "Adjust framing" reopens an event cover or flyer chosen on this visit; Community photos can be adjusted before posting.
- The server cuts the photo (`crop` on the upload routes, `storage.service.ts`), so no new app build is needed. Uploads
  accept up to 10 MB and get 90 s on slow signal. Flyer reading still reads the whole flyer.

**Not done**: photos uploaded earlier can't be reframed (only the cut version is kept); choose the photo again.

**Test on an iPhone**: change a profile photo and an event cover; the framing screen must open after the photo library
closes. Try a photo taken sideways and a tall poster.

## 2026-12-24: Prayer Wall flashes, live updates

**Changed**
- Prayer Wall: switching filters no longer flashes skeletons. Each filter keeps its list for the session; a filter opened
  for the first time keeps the current list and shows skeletons only if loading takes over 0.4 s. A late answer for a
  filter you left can't replace the one you're on. Feed and Prayer Wall also keep their lists when switching between them.
- Live updates (`hooks/useLive.ts`): open screens refresh quietly. Every 15 s: Feed, Prayer Wall, open replies, event page,
  tickets and passes (they turn to "Checked in"), notifications, sales, check-in count. Every 30 s: Discover, Events, Serve, Tickets, member profiles. Every 60 s: church
  pages, own profile, host dashboard. Also on returning to a screen or the app. Stops in the background. New posts and
  prayers wait behind a "2 new posts" button when someone is scrolled down.
- A failed refresh no longer empties RSVPs (Tickets), plans and church events (Discover) or the host dashboard.
- Backend: request limits count per signed-in member, not per address, so a church on one Wi-Fi doesn't hit them
  (`common/member-throttler.guard.ts`). Signed-out requests and `/api/auth/*` stay per address.

**Not done**: this is polling, not a push connection, so changes take up to 15-60 s (public event lists up to 30 s more,
server cache). The churches list and map don't refresh by themselves.

**Test on a phone**: tap quickly through the Prayer Wall filters; with two phones, pray or post on one and watch the other.

## 2026-12-24 — Prayer Wall: read the full prayer, open the author's profile
- `ExpandableText` (components/community) shows "Read more" / "Show less" only when text is really cut off (it measures).
  Used for prayers (12 lines) and testimonies (4 lines).
- Tapping the picture or name on a prayer opens that member's profile; so does the picture on a feed reply. Anonymous
  prayers never link, including your own.
- Not done: pictures in event forums still don't open profiles.
- Test on a phone: a long prayer opens and closes; long-pressing a reply still reports it.

## 2026-12-24 — Reminders all arrived at once
- "Remind me daily for a week" sent every reminder immediately. The local notification trigger had no `type: 'date'`, and
  Expo treats that as "send now"; a type cast hid it. Event (24h/1h), serve shift and church visit reminders had the same bug.
- Fixed with one typed `triggerAt()` in lib/notifications.ts; `reminder-schedule.test.ts` runs Expo's own trigger parsing.
- Reminders set before this fix already fired and are not re-created: people need to set prayer reminders again, and
  existing RSVPs/shifts/visits have no upcoming local reminder.
- Test on a phone: set a week of prayer reminders; nothing should arrive now, and one should arrive at 9am.
