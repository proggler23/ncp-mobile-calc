# Maintenance: data refresh, NCP sync, gates and deploy

The site is built **only from committed files**. Everything that needs the network (game data,
usage stats, the NCP upstream) happens in a separate, gated update step that results in a normal
commit; the deploy workflow never downloads anything.

## Overview

```
weekly (Mon 06:00 UTC) / manual           auto-update.yml
job build-and-check  (read-only token)
  build:data --refresh   (ACTIVE_FORMATS only)
  ncp:sync               (only if upstream main moved: re-vendor, bridge, goldens)
  build:bridge
  sync:learnsets --check (Champions learnsets vs Showdown master; anomaly on drift)
  check:data --full      schema + count deltas + bridge coverage + upstream parity
                         + vendor checksums + lint/typecheck/test/build
  -> artifact: update.patch (allowed paths only) + gate summary
job publish          (contents + pull-requests write; runs no repository code)
  applies the patch after checking its paths
        |
        +-- pass     -> bot commit on main -> deploy.yml (called in the same run)
        +-- anomaly  -> PR "needs review" (body = gate summary), nothing pushed to main
        +-- fail     -> job fails (GitHub notifies), nothing committed
```

`deploy.yml` (push to main, manual, or `workflow_call`) runs `npm ci`, `check:generated`
(generated files present, schema-valid, bridge maps identical to an offline rebuild) and
`check:vendor` and `build:offline` (the normal build with outbound network access blocked by
`scripts/check-data/block-network.cjs`). `ci.yml` runs lint, typecheck (app + scripts), tests
(including the golden suite, which also holds the sandbox containment test), `check:generated`,
`ncp:patches`, `check:vendor` and `build:offline`.

`npm run check:vendor` verifies the sha256 of every file under `vendor/ncp/script_res/` against the
list in `vendor/ncp/UPSTREAM.md` (and flags missing / unlisted files). Those hashes are of the
pristine UPSTREAM bytes, so when `vendor/ncp-patches/*.patch` exist the check reverse-applies them
(last first) on a temporary copy before hashing: patched files pass only if the patch captures every
local change. A hand edit of a vendored file without a patch fails it.

All third-party actions are pinned to full commit SHAs (`uses: owner/repo@<sha> # vX.Y.Z`);
Dependabot (github-actions ecosystem) proposes updates. Do not replace them with floating tags.

## Frozen vs active generations

`scripts/build-data/config.ts` exports `ACTIVE_FORMATS` (initially `['champions']`).

- `npm run build:data` and the weekly refresh regenerate **only** active gens.
- Every other gen's files in `src/data/generated/<gen>/` are committed snapshots and are never
  touched by the refresh.
- `npm run build:data -- --all` regenerates everything (manual use, e.g. after a Showdown bump);
  `--gen sv,za` regenerates specific gens.

### Adding a format / generation to `ACTIVE_FORMATS`

1. New game/format with its own folder: add a `GenConfig` to `GENS` in `config.ts` (id, label,
   `source` = `{kind:'gen', gen}` for mainline `Dex.forGen` or `{kind:'ps', mod, learnGen}` for a
   Showdown data mod, `vgc` = Smogon stats formats + candidate months, `gaps`), add the id to
   `GEN_IDS` in `src/data/types.ts` and to `GENS` in `scripts/build-bridge/index.ts` (+ NCP engine
   gen mapping), then run `npm run build:data -- --gen <id>` and `npm run build:bridge`.
2. Add the id to `ACTIVE_FORMATS` so the weekly job keeps it fresh. Optional candidates (left
   frozen by default because the games/formats are finished): `'sv'` (while a VGC regulation is
   still being played) and `'za'` (if Showdown's `gen9legends` mod is still changing).
3. To freeze a finished gen, remove it from `ACTIVE_FORMATS`; its last output stays committed.

## Gates and thresholds

`npm run check:data` (add `--full` for lint/typecheck/tests/build, `--merge <result.json>` to fold
in the NCP sync result, `--base <ref>` to compare against another commit than `HEAD`). It writes
`.cache/check-data/result.json` (`{status: pass|anomaly|fail, reasons[], notes[], checks[]}`) and
`result.md`, and exits 1 only for `fail`.

| condition                                                                                                                                                                                 | result  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| JSON schema / referential validation fails (zod, `scripts/check-data/schema.ts`)                                                                                                          | fail    |
| `build:bridge`, lint, typecheck, tests (incl. goldens) or build fail                                                                                                                      | fail    |
| species/moves/items/abilities/learnsets/sets count drops by more than 5% vs the previous committed snapshot (per gen)                                                                     | anomaly |
| ... by 50% or more, or a gen's data disappears                                                                                                                                            | fail    |
| a regulation's legal species/items drop by more than 5% vs the previous snapshot (per `<gen>/<regulation>`)                                                                               | anomaly |
| ... by 50% or more, or a regulation disappears; regulations.json invalid (dangling ids, no/two defaults, manual entry without `verified`, regulation of `config.ts` missing)              | fail    |
| a new unmatched NCP<->Showdown entity appears (`src/bridge/generated/coverage.json`, either side)                                                                                         | anomaly |
| more than 10% of golden scenarios changed after an NCP sync                                                                                                                               | anomaly |
| NCP structural change: vendored file removed/renamed upstream, no longer loaded by a page, or a new script that is neither vendored nor on the ignore list (`scripts/ncp-sync/config.ts`) | anomaly |
| NCP loader failure (bridge build / sandbox cannot evaluate the new scripts), golden capture failure                                                                                       | anomaly |
| an NCP patch no longer applies to the new upstream                                                                                                                                        | anomaly |
| the NCP engine reads a form input that is neither filled by the adapter nor ignored, e.g. a new upstream button (`scripts/ncp-sync/engine-inputs.ts`)                                     | anomaly |
| Showdown master's Champions learnsets differ from the newest regulation's learnset changes, or that check failed (`sync:learnsets --check`)                                               | anomaly |
| a value (types, base stats, move type/category/power) or a curated set differs from NCP without an entry in `parity-accepted.json`, or the parity check failed                            | anomaly |

Thresholds live in `THRESHOLDS` (`scripts/check-data/gates.ts`). Notes (never affect the status):
German names that fell back to English, usage stats that were unavailable (committed sets kept),
auto-discovered regulations without Smogon stats yet (`champions/<id>: no Smogon usage stats yet
(auto-discovery)`; `usage fetch failed (...)`), common-set formats skipped for too few battles, usage discovery unavailable (auto formats skipped), known data quirks. Anomaly with nothing to commit (e.g. vendored file removed upstream: nothing is
re-vendored) fails the job instead of opening an empty PR.

## Running locally

```sh
npm ci
npm run build:data                     # active gens (add -- --refresh to re-download usage stats)
npm run build:data -- --all            # all gens
npm run ncp:sync                       # no-op unless upstream main moved; -- --force to re-run
npm run ncp:sync -- --dry-run          # analyse only
npm run build:bridge
npm run check:data -- --full           # the same gate CI runs; see .cache/check-data/result.md
```

`ncp:sync` needs Playwright Chromium for the golden re-capture (`npx playwright install chromium`).
Downloads and the upstream clone live in the gitignored `.cache/` (`build-data/downloads`,
`ncp-sync/work`). Downloaded data is treated as untrusted: it is parsed, never executed (the NCP
clone is only copied and served to the headless browser).

## Data provenance (`version.json`)

`src/data/generated/version.json` is exposed as `getDataVersionInfo()` (`src/data/version.ts`):
`ncpSha`, `ncpSyncedAt`, `showdownVersion`, `usageMonths` per gen, `namesSnapshotDate`, `builtAt`
(only moves when something else changed).

## Updating Showdown

`pokemon-showdown` is pinned to an exact version (devDependency). Dependabot opens separate PRs
for it. After merging a bump run `npm run build:data` (active gens; `-- --all` if frozen gens
should pick up fixes too), review the diff, commit. The weekly job also picks it up for active gens.
Check `npm view pokemon-showdown versions` for a release that contains a newer Champions / VGC
format (`config/formats.js` in the tarball) and then update the regulations, see below.

## Regulations

Each regulation (a legal pool: species, items, moves) of `champions` and `sv` is built into
`src/data/generated/<gen>/regulations.json`; the app's pickers show exactly that pool ("No filter" =
everything the engine knows). Regulations are listed in `scripts/build-data/config.ts`
(`GenConfig.regulations`, one `default`), derived from the pinned Showdown formats or kept by hand in
`scripts/build-data/regulations/manual.json` (schema and procedure: `scripts/build-data/README.md`).

### New Champions regulations

**Primary: review the draft PR from the regulation watch.** `.github/workflows/regulation-watch.yml`
runs on Mondays at 08:00 UTC (after the 06:00 data refresh) and can be started by hand (Actions ->
_Regulation watch (Champions)_ -> Run workflow; the optional `ref` input is a full 40-character
Showdown commit SHA, default: Showdown master HEAD). It reads Showdown's `config/formats.ts` as text
(never executed) and looks for `[Gen 9 Champions] VGC YYYY Reg X-Y` formats that sort after the
current newest regulation. If it finds one, `scripts/detect-regulations` adds it as an **unverified**
manual regulation, the data is rebuilt offline (no usage refresh), the gates run, and a **draft PR**
is opened on `auto-update/regulation-<ids>`. The PR body lists the added and removed species and
items, the detector warnings, the gate summary and the checklist below.

Outcomes: no new regulation -> nothing happens; gate pass or anomaly -> draft PR; gate fail or a
detector error -> the run fails and no PR is opened. Nothing is pushed to the default branch and
nothing is auto-merged; a person merges the PR.

Review checklist (the PR body repeats it):

1. Read the detector warnings: ruleset entries it does not understand, older regulations it ignored,
   implausibly many lifted bans.
2. Compare the species and item lists with the official announcement (pokemon.com news). Showdown is
   not an authoritative source; correct `manual.json` where they differ.
3. Set `verified: true` in `manual.json` once confirmed, and add the announcement to `source` (until
   then `source` names the Showdown commit).
4. No config edit for usage: a regulation without `usage` in `config.ts` gets its Smogon usage
   discovered automatically (see "Popular lists", bullet "Usage discovery"). Until Smogon publishes stats for its
   format, the regulation is _pending_: no "Popular" section, gate note only. Once the stats exist,
   the next weekly refresh fills it in. To pin fixed months instead, add `usage: { id, months }`.
5. Check the rest of the diff: the new default in `config.ts`, the entry in `genRegulations.ts`, the
   `manual.json` entry (`base`, deltas, restated learnsets), the regenerated `regulations.json`,
   `version.json`, the bridge and share-id files. The usage-derived files (`sets.json`, `popular.json`,
   `sources.json`) must not change; the workflow refuses the PR if they do.
6. Tests: the default and the order come from the data (`src/test/regulations.ts`,
   `e2e/regulations.ts`), so only regulation-specific assertions need edits.
7. Do not push commits to the watch's branch. Every run rebuilds it from the default branch and
   force-pushes it, which discards them. For manual changes, push a new branch, open a PR from it and
   close the draft (the watch recreates the draft weekly until the regulation is on the default branch).

Requirements and CI: the repository setting _Settings -> Actions -> General -> Allow GitHub Actions to
create and approve pull requests_, or the `AUTO_UPDATE_TOKEN` secret (see "Branch protection and
tokens"). A PR opened with the default `GITHUB_TOKEN` does not start CI; re-run CI from the PR or use
the token.

**Fallback: manual procedure.** Run the detector locally, then the usual build and gates:

```sh
npm run detect:regulations -- --dry-run   # report only (writes nothing)
npm run detect:regulations                # writes config.ts, manual.json, src/state/genRegulations.ts
npm run build:data
npm run build:bridge
npm run build:share-ids
npm run check:data -- --full
```

The detector's flags, report and exit codes are in `scripts/detect-regulations/README.md`. If it
cannot handle a format, edit by hand:

- `config.ts`: add the entry first in the champions `regulations` (`id`, `label`, `format`), move
  `default: true` to it.
- `manual.json`: an entry under `gens.champions` keyed by the regulation id, with `base` = the
  previous newest regulation, `addSpecies` / `addItems` / `addMoves` / `removeSpecies` /
  `removeItems`, `learnsets` (not inherited through `base`; generate them with
  `npm run sync:learnsets`, see "Champions learnsets"), `verified` and `source`. List only a Mega
  Stone, not its Mega Evolution: the build makes a Mega legal whenever its stone and the form it
  evolves from are (`removeSpecies` can still ban it), even when the pinned Showdown package still
  flags the Mega non-standard.
- `src/state/genRegulations.ts`: add the same id and labels to the champions list.

`verified: true` only with an authoritative source. When Showdown ships the format, move the
regulation to `format` and delete the manual entry.

Example: **Reg M-D** (`regmd`, live from 2 Dec 2026) is the current default. It is a manual entry with
`base: "regmc"` that lifts 24 species and 4 Mega Stones (the official announcement's "24 newly added
Pokémon alongside four Mega Evolutions"). Its 8 item unbans (Adrenaline Orb, Assault Vest, Choice Band,
Choice Specs, Flame Orb, Mirror Herb, Toxic Orb, Weakness Policy) follow Showdown master and are not in
the official announcement; the entry's `note` says so even though `verified` is `true`. It has no
`usage`, so its Smogon usage is discovered automatically: the format id is
`gen9championsvgc2026regmd` (the Showdown format name without a trailing "(Bo3)" / "(Bo<number>)", through
`toID`). Stats for December 2026 are expected around 1-2 January 2027, so its "Popular" section and
its common sets should appear with the first weekly refresh after that (Monday 4 January 2027,
06:00 UTC), with no config edit. Until then it is pending and has no "Popular" section.

### Champions learnsets

Our Champions dex learnsets come from the pinned pokemon-showdown npm package (Reg M-B era). Later
regulations change movepools: new species and their signature moves (Reg M-D: Magma Storm, Mist Ball,
Order Up, ...), and balance updates (e.g. Play Rough for the Eeveelutions). Showdown master's
`data/mods/champions/learnsets.ts` always describes the current regulation, so the newest regulation's
`learnsets` delta in `manual.json` is generated from it:

```sh
npm run sync:learnsets                  # latest Showdown commit; or -- --ref <40-hex sha>
npm run build:data                      # may pull the new moves into the dex
npm run build:bridge && npm run build:share-ids
npm run sync:learnsets -- --check       # must report "pass" now
npm run check:data -- --full
```

The script (`scripts/detect-regulations/learnsets-cli.ts`) reads the file as text, adds only moves
the NCP engine can calculate, removes moves Showdown no longer lists (never for `inherit: true`
entries), records the Showdown commit in the entry's `learnsetsSource` and leaves species Showdown has
no learnset for unchanged (listed as a note). Moves a regulation adds to learnsets are legal in it, and
a species without a dex learnset gets its whole movepool from the regulation's `add` list.

The weekly refresh runs `sync:learnsets -- --check` and reports drift as the anomaly
`champions-learnsets-drift` (the PR body names the changed moves). It is never applied automatically:
Showdown may switch master to the next regulation's movepools before that regulation exists here.
Decide which regulation Showdown now describes; if it is the newest one here, run the commands above
with the reported `--ref`; if it is a newer one, add that regulation first (regulation watch), then
sync. Older regulations keep their delta.

### Other notes

- **Active vs frozen**: `champions` is active, so the weekly refresh rebuilds its regulations; `sv` is
  frozen (rebuilt with `--gen sv` / `--all`).
- The state of the lists is visible in-app (menu -> data sources: active regulation and whether its
  list is derived or hand-maintained) and in `version.json` (`regulations`).

## Popular lists (Smogon usage per regulation)

`src/data/generated/<gen>/popular.json` (champions, sv) holds, per regulation and species, the top 10
moves, items, abilities and natures of the Smogon VGC chaos stats with their usage in % (1 decimal):
moves are the share of the species' users that run the move (can sum to 400 %), items / abilities /
natures are shares of the species' total (natures aggregated from the spread keys, also for
Champions stat-point spreads). Names are mapped to Showdown ids and entries outside the gen's dex
(and `Other` / `Nothing` / empty) are dropped before the top-10 cut. Shape:
`{ source: 'smogon', regs: { <regId>: { format, month, cutoff, battles, species: { <speciesId>:
{ moves: [[id, pct]...], items, abilities, natures } } } } }` (`meta` is per regulation because each
regulation has its own format and month).

- Source per regulation: `RegConfig.usage` in `config.ts` (`{ id, months }`; months = candidates, newest
  first), or the automatic discovery described next. Cutoff 1760, falling back to 1630 / 1500 / 0 per
  month, then to the next candidate month.
- Usage discovery (`scripts/build-data/usage-discovery.ts`): a regulation with a `format` but no
  `usage` is discovered automatically.
  - Smogon id: the Showdown format name without a trailing "(Bo3)" / "(Bo<number>)", through `toID`. For
    example `[Gen 9 Champions] VGC 2026 Reg M-D` gives `gen9championsvgc2026regmd`.
  - Months: the newest four `YYYY-MM` entries of the index on https://www.smogon.com/stats/, newest first,
    plus the months of the previously committed data of that format (the committed `popular.json`
    entry and the `sets.json` sets), also when they left the four-month window. So data of a finished
    regulation stays reachable and is not silently lost or replaced by older formats; no extra note is
    needed because the committed month is always a candidate.
  - File choice: the same as for the common sets (`chooseChaos`): cutoffs 1760 / 1630 / 1500 / 0, at
    least 20 species, the most battles across the candidate months (the search stops early at a month
    with 5000 battles or more).
  - Explicit `usage` always wins. Set `usage: { id, months }` to pin a regulation to fixed months, e.g.
    once it is over. If Smogon has no usable stats for an explicit `usage`, the regulation has no
    popular data and the schema gate fails.
  - No stats yet: a discovered regulation without usable stats is **pending**, which is not an error.
    Its previously committed popular entry is kept if there is one. Otherwise its id is listed in
    `sources.json` -> `gens.<gen>.popularPending`, and the gate note "no Smogon usage stats yet
    (auto-discovery)" is shown. Nothing is written for it until stats exist.
  - Discovery failure (the stats index cannot be read): no auto format is fetched. Their committed common
    sets are kept (at their normal priority, before the explicit formats; the format id comes from the
    regulation's `format`, no network needed). Auto regulations
    keep their committed popular entry, or are listed as unchecked when there is none (`popularUnchecked`
    in `sources.json`, gate note "usage not checked (discovery unavailable)"; not "pending"); explicit regulations and
    the explicit common-set formats are unaffected. The error is recorded as `usageDiscoveryError` in
    `sources.json` and shown as a gate note ("Usage discovery unavailable ..."). See
    `scripts/build-data/README.md`.
  - Fetch error (e.g. a transient 5xx) of an auto regulation's stats file: the committed entry is kept;
    without one the id is listed in `sources.json` -> `gens.<gen>.popularFailed` (`{ id, reason }`) and
    the gate note is "<gen>/<id>: usage fetch failed (<reason>)" (not "no stats yet").
  - Common sets: an auto format's chosen stats file needs at least 1000 battles
    (`MIN_AUTO_SETS_BATTLES` in `sets.ts`); below that the format is skipped for the sets (its species fall
    through to the next format; if the format has previously committed sets they are kept instead) and recorded in `sources.json` -> `gens.<gen>.setsThin`
    (`{ format, month, battles }`, gate note). The Popular list is not affected. An auto format that
    errors or has no data keeps its sets of the previous build; a fetch error never triggers the whole-gen
    `usageFallback` for an auto format. Explicit formats have no minimum.
  - `sources.json` -> `gens.<gen>.popular.<regId>.usageSource` is `config` (explicit) or `auto`.
- Same fallback as the sets: if a regulation's download fails or has no usable stats, the previously
  committed entry for that regulation is kept (`sources.json` -> `gens.<gen>.popularFallback`).
- Refresh: `npm run build:data -- --refresh` (champions, also in the weekly job; `UPDATE_PATHS`
  already covers `src/data/generated`). sv is frozen: `npm run build:data -- --gen sv`. A new
  regulation needs no config edit for its Popular section. The gates (`check:generated`,
  `check:data`) fail when a regulation with explicit `usage` lacks popular data. They validate the
  schema (ids in the dex, sorted, <= 10 entries, 0 < pct <= 100) and compare the species count per
  regulation with `HEAD` (>5 % drop = anomaly, >= 50 % or a regulation disappearing = fail). A large
  change of the popular data can therefore turn the weekly run into a review PR (anomaly) instead of
  a push.
- Provenance: `version.json` -> `popular` (format, month, cutoff per regulation), shown in the menu
  under "Popular lists" for the active regulation.
- In the app (`state/popular.ts`, `ui/SearchOverlay.tsx`): the move, item, ability and nature pickers
  show "Popular in <regulation>" (sorted by %, right-aligned %, attribution caption) before the full
  alphabetical list. Popular entries are filtered to what the picker offers (legal in the
  regulation, learnable, species-own ability). With a search query the matching popular entries stay
  on top with their % and are not repeated below (no headers). No popular section for "No filter",
  for species/regulations without data, or when nothing remains after filtering. The nature field is a
  picker (not a native select) so it can have the same sections.

## Roll back

Every automatic update is one commit on `main` ("chore(data): weekly refresh ..."): `git revert
<sha>` (or revert the merged PR) and push; the deploy workflow redeploys the previous data.
Roll back the NCP engine the same way (the commit contains vendored files, UPSTREAM.md and goldens).

## Branch protection and tokens

The publish job pushes to `main`. If `main` is protected, give the workflow a token that may bypass
it: create a fine-grained PAT (Contents + Pull requests: read/write on this repo) or a GitHub App
installation token that is allowed to bypass the ruleset, and store it as the repository secret
**`AUTO_UPDATE_TOKEN`**. The workflow uses it if present, otherwise `GITHUB_TOKEN`.

Differences: pushes with `GITHUB_TOKEN` do not trigger other workflows, so the update run calls
`deploy.yml` itself (`workflow_call`); with `AUTO_UPDATE_TOKEN` the push triggers `deploy.yml` and
`ci.yml` normally and the explicit call is skipped. PRs opened with `GITHUB_TOKEN` do not trigger
CI either (re-run it from the PR or use the PAT). Also enable _Settings -> Actions -> General ->
Allow GitHub Actions to create and approve pull requests_. Permissions per job: build-and-check =
`contents: read` (all downloading, building and testing happens here, with no write token);
publish = `contents: write`, `pull-requests: write` (only applies the artifact, commits / pushes or
opens the PR; the artifact patch is rejected if it touches paths outside `UPDATE_PATHS`; the
`AUTO_UPDATE_TOKEN` PAT is only used by this job); deploy = `contents: read`, `pages: write`,
`id-token: write`. Runs are serialised by the `auto-update` concurrency group.

## Usage statistics (GoatCounter)

Anonymous, cookieless statistics (`src/analytics/`, events listed in the privacy policy,
README "Privacy policy"). The build only contains them if `VITE_GOATCOUNTER_URL` is set; local builds, forks and
the unit tests have none.

One-time setup:

1. Create a free site at goatcounter.com (site code e.g. `ncpcalc`). GoatCounter counts a
   visit from a session key (site, IP, user agent) kept only in memory for up to 8 hours; no cookies.
2. GitHub: _Settings → Secrets and variables → Actions → **Variables** → New repository variable_,
   name `GOATCOUNTER_URL`, value `https://<code>.goatcounter.com/count` (a plain variable, not a
   secret: the URL is public in the shipped JavaScript anyway).
3. Re-run the deploy workflow (or push to `main`). The weekly auto-update deploy uses the same
   variable.

`deploy.yml` passes the variable as `VITE_GOATCOUNTER_URL`; `scripts/goatcounter-url.ts`
(called from `vite.config.ts`) rejects anything that is not `https://<code>.goatcounter.com[/count]`
or `https://<host>/count` (self-hosted) and fails the build. To switch statistics off, delete the
variable and redeploy. Events appear in GoatCounter as pages (`/`) and events (`gen/...`,
`share/...`, `install/...`); the site's title is only informative. If no hits show up, check the
site's settings in GoatCounter (it may restrict which domains may send data). E2E tests build
with a fake endpoint (`https://test.goatcounter.com/count`) and intercept all requests; the window
flag `__NCP_ANALYTICS_FORCE__` (set by the Playwright fixture) lifts only the "automated browser"
block, never the opt-out, Do Not Track or Global Privacy Control.

## German names

- `scripts/build-data/names/de.json`: committed snapshot (kind -> Showdown id of the English name ->
  German), built from PokeAPI CSVs. Rewrite it only with `npm run build:data -- --update-names`
  (the only code path that contacts PokeAPI); review the diff.
- `scripts/build-data/names/overrides.de.json`: hand-maintained, wins over the snapshot. Same shape,
  e.g. `{"moves": {"newmove": "Neuer Angriff"}}`. Keys are lowercase alphanumerics (the id of the
  English name, e.g. `hiddenpowerfire`). Add entries for names listed as "German name missing" in the
  gate notes, then `npm run build:data -- --gen <id>`.
- Entities without a German name fall back to English (listed in the gate report).

## Curated sets

`scripts/build-data/sets/curated.json` (empty initially) layers hand-written sets over the
generated Smogon-usage sets:

```json
{
  "gens": {
    "champions": {
      "garchomp": {
        "mode": "prepend",
        "sets": [
          {
            "ability": "roughskin",
            "item": "focussash",
            "nature": "Jolly",
            "evs": { "atk": 32, "spe": 32 },
            "moves": ["earthquake", "protect"],
            "teraType": "Steel"
          }
        ]
      }
    }
  }
}
```

`mode`: `replace` (default; only the curated sets), `prepend`, `append`. Ids are Showdown ids as in
`dex.json`; unknown ids fail the build. Curated sets carry `source: "curated"`, `usagePct: 0`,
`month: ""`. They are applied whenever that gen is built (so for a frozen gen run
`npm run build:data -- --gen <id>`).

Smogon usage is optional: if the download fails or no usable stats exist (format renamed), the last
committed `sets.json` is kept and `sources.json` records `usageFallback`.

## NCP patches

`npm run ncp:sync` compares `git ls-remote` of upstream `main` with the SHA in
`vendor/ncp/UPSTREAM.md`. Unchanged: nothing happens. Changed: it clones upstream into
`.cache/ncp-sync/work`, analyses the structure (script tags of `index.html`, `lgpe-calc.html`,
`za-calc.html` vs the vendored list in UPSTREAM.md), applies `vendor/ncp-patches/*.patch`, re-vendors
the same file list, rewrites UPSTREAM.md (SHA, sync time, sha256 of the pristine files, applied
patches), rebuilds the bridge, re-captures all goldens with Playwright against the (patched)
upstream copy and reports how many golden scenarios changed. Result: `.cache/ncp-sync/result.json`.

To add a patch: edit the vendored file, then produce a git-format diff with `a/script_res/<file>`
paths relative to the upstream root against the pristine upstream file, e.g. from a fresh clone
`cp vendor/ncp/script_res/x.js <clone>/script_res/x.js && git -C <clone> diff > vendor/ncp-patches/001-description.patch`.
Patches are applied in file-name order. `npm run ncp:patches` (also in CI) verifies that every patch
is applied to `vendor/ncp`. If a patch stops applying after an upstream change the sync reports an
anomaly (`ncp-patch-failed`) and leaves the patch unapplied for you to rebase. Goldens are captured
from the patched copy, so intentional patch behaviour is part of the oracle.

### New upstream options (engine inputs)

The vendored scripts read the original page's form through jQuery (`$("#reflectL")`,
`.find(".move-bp")`, ...). `src/engine/adapter.ts` fills exactly those inputs; anything it does not
fill stays unchecked/empty without an error. So a new upstream button (e.g. "Single Target" and
"Flash Fire Boost", added upstream 2026-12-03) would otherwise go unnoticed. During a sync,
`scripts/ncp-sync/engine-inputs.ts` extracts every selector of the new engine scripts and compares
it with two lists in that file: `ADAPTER` (filled by us) and `IGNORED` (output fields, page chrome,
mechanics-testing tools, ...). Unlisted selectors produce the anomaly `ncp-new-engine-input`, naming
each selector and the file that reads it in the PR body; selectors no longer read are listed as a
note. The same check runs as a unit test against `vendor/ncp` (`engine-inputs.test.ts`), so CI on
the update PR fails until each new input is resolved:

1. Look up the button in the upstream pages (`git grep <id>` in a clone: `index.html`,
   `za-calc.html`, `lgpe-calc.html`; its `gen-specific gN` / `format-specific` classes tell where it
   is shown) and in the engine scripts (what it changes).
2. Implement it: `SideInput`/`PokemonInput` in `src/engine/types.ts`, the adapter mapping (and the
   same mapping in `scripts/ncp-golden/capture.mjs`), the UI option (`src/state/field.ts`), i18n
   labels, share keys (`src/share/v2.ts`, append only) and a golden variant in
   `scripts/ncp-golden/scenarios.mjs`; then move the selector to `ADAPTER`. If it has no calc
   relevance for us, add it to `IGNORED` with a comment instead.

### Upstream parity (values and curated sets)

NCP computes damage from its own data, while our pickers and labels come from Showdown. So the two
can disagree without any name changing: a Champions balance change Showdown has not released yet,
a form the bridge folds into the wrong NCP entry (a Mega calculated as the non-Mega form), or a
movepool that does not offer a move NCP's own sets use. NCP itself has no learnsets (it offers every
move to every species), so its curated sets (`setdex_ncp-g9.js` / `setdex_ncp-g10.js`, vendored as
data only) are the only upstream statement about movepools.

`scripts/ncp-sync/parity.ts` compares, for every generation, the types and base stats of every
mapped species, whether NCP's default ability for it is one we offer (engines with abilities), and
the type, category and power of every mapped move with NCP's tables, and checks
that every move of NCP's S/V and Champions sets is selectable for that species in our app (in any
regulation, using the app's own `movesForSpecies`). Not differences: NCP's placeholder power (0/1:
variable or fixed damage, Z/Max moves), the typeless generic Hidden Power, categories before gen 4,
the single gen 1 Special stat, and the types of folded formes (Arceus-Fire, Galarian Slowpoke in
Z-A, ...: the adapter passes our types to the engine). Variable-power moves our dex stores as 0
(Return, Beat Up) are accepted entries. Every
remaining difference must be listed with a reason in `scripts/ncp-sync/parity-accepted.json`; the
test `parity.test.ts` fails in CI otherwise. In the weekly gate (`check:data`, step 3b) the same
test runs with `NCP_PARITY_RESULT=<file>` and reports instead of failing: anomaly `ncp-parity`
(the refresh becomes a PR), accepted entries that no longer occur as a note.

On an `ncp-parity` anomaly, for each difference:

1. Our bug (wrong bridge mapping, missing form, movepool too small): fix it. The bridge only folds
   a form into another NCP entry when its base stats match that entry (`sameBattleData` in
   `scripts/build-bridge/index.ts`); shared entries go in `SPECIES_ALIASES`, name mismatches in
   `SPECIES_OVERRIDES` (`scripts/build-bridge/overrides.ts`; e.g. Showdown's `wishiwashi` /
   `minior` are the Solo / Core forms, NCP's plain entries School / Meteor).
2. Showdown lags (e.g. a Champions balance change only on Showdown master): accept it with that
   reason; it is display-only, because damage uses NCP's data.
3. Upstream bug (NCP data differs from the game): accept it and report it upstream; NCP's data is
   not patched silently.

Record the current differences with
`NCP_PARITY_WRITE=1 npx vitest run scripts/ncp-sync/parity.test.ts` (keeps existing reasons; new
entries get `TODO`, which the test rejects until replaced by a reason).

Adding a new ignored (non-engine) upstream script: extend `IGNORED_REFS` in
`scripts/ncp-sync/config.ts`. Adding a new vendored script: add it to the hash list in UPSTREAM.md
and to the engine sources (`src/engine/sources`).

New Megas the pinned Showdown release still lists with a placeholder ability (the base form's) are
corrected in `PENDING_MEGA_ABILITIES` (`scripts/build-data/dex-sources.ts`, values from Showdown
master). Abilities the release does not know yet are added by name, and their German names go in
`names/overrides.de.json`. The build fails once the release has caught up, so the entry gets removed.

## Legal texts

Imprint, privacy policy and disclaimer live in `src/legal/content.ts` (German and English; owner and
contact in `src/config.ts`; the event list comes from `src/analytics/events.ts`). The in-app pages
(`#/impressum`, `#/datenschutz`, `#/haftungsausschluss`), the README region between
`<!-- legal:start -->` and `<!-- legal:end -->` and `docs/PRIVACY.md` are generated from it:
edit the content, bump `LEGAL_UPDATED`, run `npm run docs:legal` and commit. A unit test fails when
the generated files are stale.
