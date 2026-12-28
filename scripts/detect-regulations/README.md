# scripts/detect-regulations

`npm run detect:regulations` (tsx) looks for new Pokemon Champions VGC regulations in Showdown's
`config/formats.ts` and adds them as **unverified** manual regulations. The weekly regulation watch
(`.github/workflows/regulation-watch.yml`) runs it; the review steps are in docs/MAINTENANCE.md
("New Champions regulations").

- `npm run detect:regulations -- --dry-run`: report only; the edit anchors are still checked, nothing
  is written.
- `npm run detect:regulations`: writes the files below when new regulations are found.
- `--ref <40-hex sha>`: read `config/formats.ts` at a given Showdown commit (full lowercase SHA).
- `--formats-file <path>`: read a local copy instead of fetching (`--ref` then only labels it).
- `--report <path>`: also write the JSON report to a file.
- `--allow-unresolved`: go on although some banlist entries are not in the pinned dex.
- `--root <dir>`: repository root holding the files to edit (default: this repo).

## What it reads

- Only `config/formats.ts` from `smogon/pokemon-showdown`. The text is parsed with a small
  comment- and string-aware scanner (`parse-formats.ts`); the file is never imported or evaluated.
  A cross-check fails the run if the scanner loses track of the `Formats` array.
- Without `--ref` the latest commit that touches the file is looked up through the GitHub API. Set
  `GITHUB_TOKEN` to avoid the anonymous rate limit. Downloads are capped at 5 MB and retried on
  network errors, HTTP 429 and 5xx.
- Regulation formats are named `[Gen 9 Champions] VGC YYYY Reg X-Y`. A regulation is **new** when it is
  not in the champions list of `config.ts` and sorts after the current newest one (year, then id).
  Older regulations missing from `config.ts` are reported, never applied.
- The banlist of a regulation is its effective banlist (own bans plus referenced formats, minus
  `unbanlist`). Its diff against the base regulation gives the lifted bans (`addSpecies` /
  `addItems`) and the added bans (`removeSpecies` / `removeItems`). Each entry is classified with the
  pinned pokemon-showdown dex (species, item, or unknown).

## What it writes

Only when there is at least one new regulation:

- `scripts/build-data/config.ts`: the new entry goes first in the champions `regulations`, with
  `default: true` moved to it. No `usage`: its Smogon usage is discovered automatically from the
  format name (see `scripts/build-data/README.md`, "Usage discovery"). Until Smogon publishes stats for
  the format it is pending, which is not an error.
- `scripts/build-data/regulations/manual.json` (under `gens.champions`): `verified: false`, `base` =
  the previous newest regulation, `source` = the Showdown commit, the lists above, and `learnsets`
  copied from the base's manual entry when that entry has any (learnsets are not inherited through
  `base`, so they must be restated).
- `src/state/genRegulations.ts`: the id and labels in the champions list.

It does not rebuild the data. Afterwards run `npm run build:data`, `npm run build:bridge`,
`npm run build:share-ids` and `npm run check:data -- --full`.

## Report

JSON on stdout (and to `--report`): `showdownSha`, `dryRun`, `currentRegulations`, `newRegulations`
(each with its `manualEntry`), `unresolved` and `warnings`. Progress goes to stderr.

Warnings never fail the run:

- `ignored <id>`: not in `config.ts` and not newer than the current newest regulation.
- `format name looks like a regulation but is not recognized`: a near miss of the name pattern.
- `ruleset entries not understood`: ruleset tokens with a `+`, `-`, `*` or `!` prefix, or names that
  are neither a known plain rule nor a format of the file. The regulation may then lift or add bans
  the detector does not model.
- `implausibly many lifted bans`: more than 100 species plus items in one regulation; check the parse.

`unresolved` lists banlist entries that are neither a species nor an item in the pinned dex.

## Exit codes

- `0`: success, including "no new regulations" and `--dry-run`.
- `1`: fetch, parse or anchor failure, bad arguments, or unresolved banlist entries (unless
  `--allow-unresolved`, which leaves those entries out of `manual.json`; they stay in the report).

Tests are the colocated `*.test.ts` files; their fixtures are in `__fixtures__/`.

## Champions learnsets (`npm run sync:learnsets`)

`learnsets.ts` / `learnsets-cli.ts` read Showdown's `data/mods/champions/learnsets.ts` (same fetch
rules: pinned SHA, size cap, text only) and write the newest regulation's `learnsets` delta into
`manual.json`; `--check` only compares and writes a gate result (`.cache/learnsets/result.json`) that
the weekly refresh merges into `check:data`. Details and the review steps: docs/MAINTENANCE.md,
"Champions learnsets".
