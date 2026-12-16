# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

Pairs with librarium-spec 1.4.0, which lists the new `bing`, `keenable` and `specstream` sources and `meta-ai` engine; earlier spec versions do not, so they stay unavailable.

### Added

- A Serply Google Search adapter (`serply/search`, `SERPLY_API_KEY`). It always pins `gl` (default `us`), deduplicates results by link and trims them to `num`, and retries a 502 once. It is not selectable until librarium-spec lists the `serply` collector, and it has not passed a live test yet.
- The `keenable` research source (Keenable Search, `KEENABLE_API_KEY`), quick only. It returns up to 10 results from Keenable's own index with Cards turned off, and reports each call's cost from Keenable's `usage.credits`. It is selectable once librarium-spec 1.4.0 lists it.
- A Cloro-only `meta-ai` engine: Meta AI's logged-out answer, with `standard` and `live` priority and an optional US `state`.
- A `bing` research source: Bing's organic results through one synchronous Cloro call, read with `CLORO_API_KEY`.
- A `specstream` research source. Quick runs SpecStream's Search API (`speed: default` with an extracted answer, or `speed: fast` for ranked results only); deep runs a durable, resumable SpecStream research report (`report_depth: quick`, `standard` or `deep`). When there is an answer, the pages SpecStream cites are `citations` and every page it read is `search_results`; a search without an answer keeps its results as `citations`. It reads `SPECSTREAM_API_KEY`, records the price SpecStream charged as `cost.reported`, and prices each speed and depth in the pricing snapshot so `max_cost` can budget it.
- Results carry `search_queries` (spec 1.4) when the engine reports the web searches it ran: Meta AI usually does, ChatGPT only for the small share of answers that still include them. The field is absent otherwise.
- Queued Cloro tasks carry `deliverWithinMinutes` set to the attempt deadline, so Cloro drops, without charging, a task Librarium would no longer use.

### Fixed

- A prompt that Bing AI Mode or Meta AI declines (`PROMPT_REFUSED`) now fails as a non-retryable `invalid_request` that says the engine declined it, instead of a generic Cloro rejection.
- Bing AI Mode `sources` are now citations. Since 11 December 2026 Cloro lists only the pages the answer cites there, not every page Bing read, so results no longer carry them as `search_results`.
- A successful SerpBase response with `credits_charged: null`, which SerpBase sends when it has not confirmed the charge yet, is now a success with unknown cost instead of a malformed-response failure.

## [2.1.1] - 2026-12-04

### Fixed

- SearchAPI AI answers render `table` text blocks in the fallback used when `markdown` is unusable: a Markdown table from `table.headers` and `table.rows`, else the block's `answer`. Before, every table block was dropped, including Google AI Mode product comparisons (headers and rows, no answer, since SearchAPI's December 2026 changelog) and Bing Copilot tables.

## [2.1.0] - 2026-11-27

Requires librarium-spec 1.3.0. If you configure `collector: dataforseo` or `collector: cloro`, this release pairs with librarium-spec 1.3: the spec's JS ids for those collectors ship there, and earlier spec versions do not list them.

### Added

- DataForSEO collectors for the `chatgpt`, `gemini-app` and `google-ai-mode` engines (LLM Scraper and Google AI Mode), and `collector: dataforseo` on `openai`, `claude`, `perplexity` and `gemini` (LLM Responses Live). They read `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD`, and produce the same Run as the Laravel package.
- Cloro collectors for the `chatgpt`, `gemini-app`, `google-ai-mode` and `google-ai-overview` engines, a new Cloro-only `bing-ai-mode` engine, and `collector: cloro` on `google` (web and news). They read `CLORO_API_KEY` and need a `country` option on engines. Cloro reports credits, so `cost.reported` stays `null`.
- An engine `priority` option for DataForSEO and Cloro: `standard` (default) is a queued background task, `live` is one synchronous call.

### Fixed

- A catalog `js` id this release cannot bind now makes that source or engine unavailable (`no_collector` for engines) instead of failing every Run with `Missing adapter binding`.
- The v1 config migration's `visibility` group now lists only engines the migrated collector can observe.

## [2.0.2] - 2026-11-17

Version 2.0.1 was tagged on GitHub but never published to npm. Version 2.0.2 is the
first npm release that includes the 2.0.1 changes below.

### Security

- Updated `hono` to 4.13.18 ([GHSA-4m76-xfj5-7975](https://github.com/advisories/GHSA-4m76-xfj5-7975), [GHSA-h7mg-cq63-vhpq](https://github.com/advisories/GHSA-h7mg-cq63-vhpq), [GHSA-3gg2-335m-rxc6](https://github.com/advisories/GHSA-3gg2-335m-rxc6), [GHSA-46wx-v44x-9hh2](https://github.com/advisories/GHSA-46wx-v44x-9hh2), [GHSA-4h7h-rv7c-7m2v](https://github.com/advisories/GHSA-4h7h-rv7c-7m2v)) and `@hono/node-server` to 2.1.8 ([GHSA-qv5m-9pm6-hqp3](https://github.com/advisories/GHSA-qv5m-9pm6-hqp3), [GHSA-jpvv-r467-5p4w](https://github.com/advisories/GHSA-jpvv-r467-5p4w)) in the lockfile. Both are transitive dependencies of `@modelcontextprotocol/sdk`, and Librarium's MCP server uses only the stdio transport, which does not load them.

## [2.0.1] - 2026-10-30

### Security

- Updated `@hono/node-server` to 2.1.5 ([GHSA-rmxm-3fg6-px4f](https://github.com/advisories/GHSA-rmxm-3fg6-px4f): `serveStatic` decoded the request path a second time, allowing middleware bypass on static paths).

### Dependencies

- Updated `marked` to 18.1.2, `vitest` to 5.0.5, `zod` to 4.6.7 and `@modelcontextprotocol/sdk` to 1.32.2.
- Updated `@cloudflare/vitest-plugin` to 1.4.10. (`@biomejs/biome` 2.6.4 was assessed and deliberately reverted: it requires a `biome.json` schema migration and its new `useMathMinMax` rule suggests a `Math.max()` rewrite that is unsafe for the BigInt reduce in `request-deadline-migration.ts`.)
- Updated the build toolchain: `tsup` 9.0.0 (verified identical bundle output).
- `@types/node` deliberately remains on the supported Node.js 22 line.

## [2.0.0] - 2026-10-27

Version 2.0.0 replaces the 1.x commands, configuration, MCP tools, library
exports and run format. Read the [upgrade guide](docs/migration-v1-to-v2.md)
before upgrading.

### Breaking changes

- The npm package requires Node.js 22.12 or newer (1.x required 20.12).
- The CLI commands are `research`, `show`, `summarize`, `sources`,
  `groups add|remove`, `setup` and `mcp`. `run`, `status`, `answer`, `ls`,
  `init`, `doctor` and `refine` are removed and print their replacement.
  `-p`, `-g`, `--mode`, `--refine` and `--max-estimated-cost` are removed the
  same way.
- Sources have flat names: 16 research sources and 5 named-only engines from
  the shared `librarium-spec` catalog. 1.x provider ids such as
  `brave-answers` are rejected; former variants are source options such as
  `grok` with `search: both`.
- Groups are lists you save. Built-in groups, execution modes and provider
  `fallback` are removed. Without `--only`, every set-up research source runs; engines
  run only when named.
- Config is version 3. Loading a 1.x config writes `config.json.v1.backup`
  and then saves version 3, printing notices for settings it drops.
  `$VAR` references become `env:VAR`. Version 2 never shipped and is rejected.
- `show` cannot read 1.x run directories.
- The MCP server exposes exactly `research`, `get_run` and `list_sources`.
  `get_results`, `check_async`, `list_providers` and `list_groups` are removed.
- The library client is `createLibrarium()` with `research`, `get`, `sources`
  and `summarize`. Package exports are `librarium`, `librarium/core`,
  `librarium/node` and `librarium/testing`.

### Added

- Every request except a dry run is saved as a Run before the first provider
  call. Run ids are `run_` plus a ULID. Each result records its answer,
  citations, cost, `api` or `surface` observation and provenance.
- `quick` (default) and `deep` depth. `--deep --no-wait` detaches after
  submission. `show --wait`, `get(id, { wait: true })` and MCP `get_run`
  resume signed private task handles instead of submitting again. Ctrl-C
  detaches and prints the `show` command.
- `--max-cost`, config `max_cost` and MCP `max_cost` set a USD cap. Admission
  skips unpriced sources, then admits each source, in catalog order, whose
  estimate fits the remaining budget. Reported spend plus reservations stops
  unstarted work; in-flight calls can finish above the cap. An MCP `max_cost`
  can only lower the configured cap.
- RunStore has four methods (`get`, `save`, `list`, `delete`) with
  version-checked saves. `MemoryRunStore` and `FilesystemRunStore` ship, a
  config `runs.store.module` loads a custom store, and `librarium/testing`
  exports `runStoreContract`.
- The filesystem layout (`run.json`, versioned `state.json`, `answers/`,
  redacted `evidence/`) matches the Laravel package.
- `summarize` writes a separate Run linked by `summary_of`. It uses
  `summarize.source`, then `--source`, then the first set-up source among
  `openai`, `claude`, `gemini` and `openrouter`, and never retries another
  source after a failure. `--verify` checks the synthesis with the same
  source.
- `librarium/core` runs in Workers and browsers with a memory store by
  default and reads no process state or files on import.

### Changed

- Money is an exact USD decimal string. Unknown reported cost is `null`,
  never `"0"`, and estimates never replace provider-reported charges.
- `browse`, `html`, `jsonl`, `usage` and `cleanup` read the new Run layout,
  and `cleanup` follows `runs.keep_days`. `config` reads and edits v3 config.
  `completions`, `upgrade` and `install-skill` remain.
- Request and Run schemas, the source catalog and conformance fixtures come
  from the shared `librarium-spec` package, which the Laravel package also
  uses.


## [1.4.1] - 2026-07-23

### Fixed

- **`brave-answers` citations restored** (live-verified against the Answers
  API): `enable_citations` is a top-level request body parameter; nesting it
  under `web_search_options` silently disabled citations, so every answer came
  back with zero sources.
- **`brave-answers` inline `<usage>` accounting parsed** (live-verified):
  Brave delivers its cost breakdown as a trailing inline `<usage>` stream tag,
  not response headers. The raw tag previously leaked verbatim into answer
  content; it is now stripped and reported as token usage plus the
  API-reported dollar cost (`usage.costUsd` from `X-Request-Total-Cost`),
  which flows through to `metering.actual`.
- `brave-answers` token usage falls back to the final stream chunk's
  OpenAI-style `usage` counts when no inline tag is present; legacy
  `x-request-*` header parsing is retained as a further fallback.


## [1.4.0] - 2026-07-22

### Added

- **xAI Grok grounded provider** (`grok`, ai-grounded tier): queries xAI's
  official Responses API with the `web_search` tool, normalizes `url_citation`
  annotations into citations (inline `[[n]](url)` markers preserved), and
  reports honest API-reported cost converted from xAI's `cost_in_usd_ticks`.
  Defaults to `grok-4.5` with a per-provider model override (`grok-4.3` for
  cost-sensitive runs). Requires `XAI_API_KEY`. Joins the `comprehensive` and
  `all` groups only; deliberately not `quick`/`fast`, so default-group runs
  see no cost change. X/social search is intentionally excluded from requests.
- Benchmark CI guard lockstep test: every provider credential env var must be
  present in the benchmark secret blocklist.

### Changed

- **`brave-answers` migrated to Brave's Answers API** (the OpenAI-compatible
  `chat/completions` endpoint) from the deprecated Summarizer Search flow.
  Citations arrive as inline stream metadata and are normalized/deduplicated;
  usage comes from Brave's response headers; `usage.costUsd` is set only when
  Brave reports an explicit dollar figure. Provider id, env var, tier, and
  group membership are unchanged. Answer content is now the native Answers
  markdown; the adapter-fabricated `## AI Summary`/`## Web Results` headings
  are gone.
- `brave-answers` metering moved from `request_priced` (fixed $0.009 estimate)
  to `api_unit_priced` (search + token billing, units-only, no fabricated USD
  pre-dispatch estimate). `PRICING_VERSION` bumped to `2026-07`.
- Dependency refresh within existing ranges (biome 2.5.5, wrangler 4.113,
  marked, p-limit, vitest-pool-workers).

### Fixed

- Brave error messages now carry actionable hints keyed to live-verified error
  codes: an invalid key (`422 SUBSCRIPTION_TOKEN_INVALID`) points at
  `BRAVE_API_KEY`, and a key without the Answers subscription
  (`400 OPTION_NOT_IN_PLAN`) points at the plan upgrade. Grok's live-verified
  bad-key response (HTTP 400) also gets the `XAI_API_KEY` hint.
- Hardened Brave stream handling: byte-accurate response-size caps for streams
  and error bodies, JSON-string-aware citation-tag boundary parsing, malformed
  stream frames skipped instead of discarding the answer, and mid-stream
  aborts terminating hung streams without hanging on cancellation.
- README parity with the site docs: the `answer` example reflects the real
  `quick` group, the `run.json` sample documents the optional `usage`/`metering`
  fields, and the run-directory anatomy includes `answer.md` and
  `verification.json`.


## [1.3.0] - 2026-07-18

### Added
- **Opt-in claim verification**: `librarium answer --verify` extracts up to eight
  material factual claims from the synthesized answer, checks them against the
  fan-out's independent source evidence, runs at most three successful follow-up
  evidence queries (three provider attempts each, fast tiers only), and revises
  the answer only after a complete evidence-backed verification. Fails open: any
  incomplete evidence, budget exhaustion, or provider/LLM failure preserves the
  original grounded answer. A full audit trail lands in `verification.json`, the
  run manifest, `results.jsonl` (a `"type":"verification"` line), and
  `report.html`, with provider and verification-LLM spend accounted separately
  and unknown costs flagged as explicit lower bounds.
- `--no-fallback` flag on `librarium run` and `librarium answer`: disables
  configured provider fallbacks for an exact provider matrix.
- Repo-local, reproducible provider benchmark under `benchmark/` (not part of
  the npm package): curated stable and freshness-sensitive corpora, offline
  fixture replay in CI, pinned synthesis/judge configuration, resumable runs,
  and interactive confirmation before any paid call.

### Changed
- HTML report link sanitization hardened: URL-parse-based scheme allowlist,
  rejecting protocol-relative URLs, control characters, and backslashes.
- The answer/refine LLM cascade now records normalized token usage and reported
  cost per attempt.
- Claim selection treats modal statements with active verbs ("may require X")
  as checkable claims; only explicit hedges are excluded from verification.


## [1.1.0] - 2026-06-29

### Added
- **Guided first-run onboarding**: bare `librarium` now starts a setup wizard when no usable providers are configured. The flow explains what Librarium does, links to the docs, recommends starter providers, keeps the full provider list available, shows provider descriptions/setup URLs, prompts for API keys with masked input, and saves only providers with usable credentials.
- **Credential storage choices**: onboarding and `librarium config` support OS keychain storage, private shell env-file storage (`~/.config/librarium/env` or `env.fish`), and config-file fallback. Keychain/config/env references now resolve through the same credential layer across provider dispatch, `answer`, `refine`, the wizard, and MCP research.
- **First-query guidance from onboarding**: setup now offers to run a first query immediately. When an OpenAI, Gemini, or Perplexity synthesis key is configured, the first query uses the same grounded synthesis hook as `librarium answer` so the terminal shows the synthesized answer and writes `answer.md`; otherwise it shows the provider run summary and explains how to enable synthesis later.
- **Provider catalog and config menu**: providers now have catalog metadata for setup URLs, descriptions, family labels, recommendations, and alphabetical browsing. `librarium config` can configure providers/API keys and settings such as `defaults.llmWebSearch`.
- **LLM web search and citations**: LLM-tier providers can use provider-native web search/citations by default, with opt-out via `defaults.llmWebSearch: false` or per-provider `options.webSearch: false`. LLM providers remain opt-in for normal grounded runs.
- **Provider metering capability registry** (`librarium/core`): every provider now declares a `metering_kind` (`native_cost`, `native_tokens`, `request_priced`, `credit_priced`, `api_unit_priced`, or `manual_unmetered`), visible in `librarium ls` and `ls --json`. A network-free `estimateMetering()` returns a pre-dispatch estimate (`estimatedCostUsd`, `billableUnits`, `unit`, `pricingVersion`, `costConfidence`) without any API call, and `buildProviderMetering()` is the single normalization path used across sync dispatch, fallback, and async retrieval. New `getMeteringKind()`, `estimateMetering()`, `buildProviderMetering()`, and `createEstimateBudgetTracker()` exports.
- **`--max-estimated-cost <usd>` flag** (and `defaults.maxEstimatedCostUsd`) on `run` and `answer`: a pre-dispatch *reservation* ceiling that reserves each provider's estimated cost before it launches and skips launches once the estimate crosses the ceiling. Independent of the reported-only `--max-cost` (the two never reconcile); providers with no estimable cost reserve `0`.
- Metering is exposed through dispatch results, `run.json`, per-provider `.meta.json` (CLI run, MCP `research`, and both async-retrieval paths: `status --retrieve` and the MCP `check_async` tool), `results.jsonl`, MCP shaping, and the `usage` command (a separate `est. cost` lane).

### Changed
- `librarium init` now routes interactive setup through the onboarding wizard. `init --auto` remains non-interactive, but LLM-tier providers stay opt-in even when their shared API keys are present.
- Explicit `-p` and `--group` selections can use credentialed providers that are not enabled in config, which lets users opt into LLM providers on demand without making them part of default runs.

### Notes
- Honesty preserved: `usage.costUsd` remains provider-reported only. Estimates live under `metering.estimate` and never become facts; plan-dependent credit/API-unit providers emit unit metadata without a fabricated USD figure until pricing is configured via provider `options`. Actual-cost provenance is recorded under `metering.actual.source`.

## [1.0.0] - 2026-06-12

The first stable release: the 0.1.x research fan-out core plus a complete interactive and agent-integration layer shipped in one release -- live per-provider results table, interactive wizard, results browser with a fullscreen reader, HTML and JSONL reports, grounded `answer` synthesis, an MCP server, an `llm` provider tier, spend guardrails, true async deep research on Perplexity and Gemini, and committed PTY test coverage.

### Added
- New `librarium/node` package export: the documented Node-only bridge for loading npm- and script-based custom providers from library code (previously CLI-only). Exposes `loadCustomProviders(config, options?)` (loads with the same `trustedProviderIds` gating and reserved-ID protection the CLI uses, without registering) and `registerCustomProviders(config, options?)` (loads and registers into the core registry). The CLI now routes through this shared loader (one implementation, two callers); `librarium/core` stays Node-free, and edge users keep using fetch-based `registerProvider()`. The `core` and `node` entries are built with code splitting so the published dist shares a single provider-registry module instance: registrations made via `librarium/node` are visible to `getProvider()`/`dispatch()` imported from `librarium/core`, and reserved-ID protection sees core's registered built-ins
- Deep-research pre-flight confirm: in an interactive terminal, a `librarium run` that would dispatch three or more deep-research-tier providers shows a confirm first, listing the providers and warning that deep research takes minutes and bills per call. `-y, --yes` skips it. Non-TTY runs (pipes, CI) never prompt and are never refused, so scripts never hang. The wizard's own confirm counts as consent, so it never double-prompts
- `librarium run --max-cost <usd>` and the `defaults.maxCostUsd` config key (flag wins): an honest runtime cost circuit breaker, not an estimator. As provider results arrive, librarium accumulates each provider's API-reported `costUsd`; once the accumulated total crosses the budget, not-yet-started providers are skipped (shown as `skipped` in the table and `run.json` with a budget reason) while in-flight requests finish. The summary adds a `▸ budget reached: $X reported of $Y budget, skipped N providers` line. Only API-reported costs count (providers that report nothing count as 0); deep-research async costs land at retrieval and cannot be pre-metered. Core `dispatch()` gains an optional additive `budget` option (a `BudgetTracker` from the new `librarium/core` `budget` module)
- `librarium usage [--days N] [--json]`: aggregates the `run.json` manifests under the output base dir into per-provider totals (API-reported cost, tokens, run count), overall run count, total reported cost, and date range, rendered as an aligned table. `--days` filters by manifest timestamp; the output notes how many runs had no reported usage. Only API-reported costs are counted (honest lower bounds, never pricing-table estimates)
- PTY smoke test suite (`npm run test:pty`) covering librarium's interactive terminal flows end-to-end against the built CLI: the live run table (rows resolving to ✓/◷/✗, fallback `↳` notice and recovered row, summary lines, cursor restore), the wizard (query → group → mode → confirm → run → decline browse), `browse` + the fullscreen pager (status-line landmark, scroll, balanced alt-screen on exit), and Ctrl+C mid-run cursor restore with non-zero exit. Tests spawn the CLI in a real pseudo-terminal (`node-pty`, a dev dependency) against committed offline mock script providers with an isolated per-test `HOME`, so they're deterministic and never touch the user's real config. The suite is excluded from the default `npm test`, builds the CLI first, skips cleanly on Windows or when `node-pty` is unavailable, and runs in CI on Ubuntu + macOS (Node 22). See `tests/pty/README.md`
- `librarium run --providers` now accepts human-friendly provider display names in addition to canonical IDs and legacy aliases. Matching is case- and punctuation-insensitive (`"Exa Search"`, `exa-search`, and `EXA SEARCH` all resolve to `exa`). Display-name matches emit no warning (legacy aliases still warn). Ambiguous names error with the candidate list; unrecognized names error with up to three `id (Display Name)` suggestions. Names are a CLI input convenience; config files (provider keys, custom groups, fallback targets) still require canonical IDs or legacy aliases
- `librarium mcp`: start an MCP (Model Context Protocol) server over stdio so AI agents can drive librarium directly through tool calls. Register with `claude mcp add librarium -- librarium mcp` or any MCP client's stdio config. Exposes five tools: `research` (full run with the same file outputs as `run`, returning a compact structured result with per-provider tallies, top deduped sources capped at 25, and pending async task ids; provider text is not inlined), `get_results` (provider markdown from a run dir, default most recent, capped ~40k chars per provider with a truncation marker), `check_async` (one non-blocking poll pass over pending async tasks, optionally retrieving completed ones), `list_providers`, and `list_groups`. In MCP mode stdout carries only the protocol stream (all diagnostics route to stderr) and the research path uses the silent file-writing pipeline, not the interactive table. The new `@modelcontextprotocol/sdk` dependency is CLI-layer only; `librarium/core` stays dependency-clean
- `librarium answer <query>`: a grounded, cited quick-answer mode. Fans out exactly like `run` (defaulting to the `quick` group, overridable with `-g`/`-p`/`-m` and the usual run flags), then makes one LLM synthesis call over the successful providers' content plus the deduped source list. The model is instructed to answer only from the findings, cite with inline `[n]` indices that map to the numbered source list, and state what is uncertain rather than invent; per-provider content is truncated to a budget so the call stays affordable. The answer renders in the terminal through the markdown-ansi renderer followed by a hyperlinked numbered source list, and is written to `answer.md` in the run directory with `answer: {provider, model}` recorded additively in `run.json`. Synthesis fails open: if every client fails, a detailed warning prints and the run summary and output directory still appear, so the research is never lost, and the exit code reflects the run rather than the synthesis. The synthesis call shares `refine`'s key-based client resolution and cascade (OpenAI `gpt-5-mini`, then Gemini `gemini-2.5-flash`, then Perplexity `sonar`) with a longer 90s timeout, overridable via an `answer: {provider, model}` config key that falls back to the `refine` config.
- New `llm` provider tier with four ungrounded LLM adapters -- `claude` (Anthropic Messages API, `ANTHROPIC_API_KEY`), `openai-chat` (OpenAI chat completions, `OPENAI_API_KEY`), `gemini-chat` (Gemini `generateContent` with no grounding, `GEMINI_API_KEY`), and `openrouter-chat` (OpenRouter chat completions, `OPENROUTER_API_KEY`). Each returns the model's direct answer to the research prompt with **no citations** and contributes zero sources, so the dedupe pipeline, `sources.json`, and report tallies are unaffected. Each takes a cheap default model (haiku/gpt-5-mini/flash class) with a per-provider `model` config override. `openrouter-chat` requests usage accounting so it reports cost in USD when available. Provider count goes from 20 to 24
- New default group `llm` (`claude, openai-chat, gemini-chat, openrouter-chat`) for opt-in ungrounded baseline/contrast. The `llm` tier is **excluded from every grounded group** (`quick`, `fast`, `raw`, `deep`, `comprehensive`, `all`); `all` keeps its grounded-all semantics. Opt in via `-p`, a custom group, or `--group llm`. In the run table, `llm`-tier rows render a dim `ungrounded` in place of the source count
- `librarium clear` and `librarium cleanup --all`: delete every run directory regardless of age (one implementation, two names). In a terminal `--all` shows an interactive confirm with run count and total size on disk before deleting; in a non-TTY context it refuses unless `--yes` is passed. `--dry-run` lists what would go (count, total size, oldest/newest) without deleting, and deletion reports a human-readable freed-space figure
- `librarium clear -i` / `cleanup -i`: interactive multiselect of runs (date, query, size, pending-async marker) to delete exactly the chosen ones with a confirm. Runs with pending async tasks are flagged in the list hint and called out in the confirm, since deleting one orphans the server-side task handle
- Cleanup safety guards: every candidate path is verified to be strictly inside the resolved output base dir before removal, and the command refuses to operate when the base dir resolves to your home directory or a filesystem root
- Live per-provider results table for `librarium run`: each provider prints an aligned status line as it finishes (✓ success / ✗ error with reason / ◷ async-submitted), with tier, duration, and source/result counts, plus an indented `↳ falling back to …` notice when a fallback fires
- Resolve-in-place rendering in interactive terminals: all provider rows print at fan-out with an animated spinner glyph and ticking elapsed time, then update in place as results arrive (non-TTY and NO_COLOR environments keep append-on-completion output)
- End-of-run summary with `▸` unique-source and output-directory lines, and a `librarium status --wait` hint when async tasks are pending
- Wall-clock total on the tallies line (`4 succeeded, 0 failed, 0 async pending in 13.3s`) and a yellow highlight on provider durations of 10s or more
- `librarium run --open`: opens the output directory when the run completes (`open` on macOS, `xdg-open` on Linux)
- `librarium status --wait` / `--retrieve` now render retrieved results with the same table line format as `run`, with the output file and word count as a dim suffix
- Dispatcher progress events now include the provider report on `error` and `async-submitted` events (additive; `ProgressEvent.report` was already optional)
- Interactive wizard: bare `librarium` in a terminal prompts for query, providers (enabled set, a group with tier-breakdown hints, or hand-picked), and mode, confirms, then runs the standard flow with the live table and offers to browse the results (non-TTY bare invocations keep printing help)
- `librarium browse`: results browser over past run manifests; pick a recent run (date, query, tallies), see providers in the run table format, and open any provider's result or the run's summary.md in the built-in reader
- Fullscreen in-terminal reader for `browse`: provider markdown rendered with ANSI styling (bold headings, dim inline code and indented code blocks, normalized list bullets, blockquote gutters, OSC 8 hyperlinks) and hard-wrapped to the terminal width, re-wrapping on resize. Scroll with j/k or arrow keys, page with space/b or PageDown/PageUp, jump with g/G, press o to open the raw file in `$PAGER` (fallback `less -R`), q or escape to go back. Replaces the old static 25-line preview
- New CLI-only dependency `@clack/prompts` powers the wizard and browser; `librarium/core` remains dependency-clean
- `librarium run --html`: writes a self-contained `report.html` into the run directory (query title, run metadata, provider results table as native `<details>` blocks with rendered markdown, deduped sources with provider attribution); with `--open` the report opens instead of the directory
- `librarium html [run-dir]`: regenerates the report for any existing run (default: most recent), also available as an "export HTML report" action in `browse`; `status --retrieve` regenerates an existing report.html so retrieved deep-research results fill in
- Report styling matches the marketing site (inline CSS only): IBM Plex Mono and Geist via Google Fonts with swap fallbacks, white background, neutral text scale, amber accents, dark rounded code blocks. Markdown is rendered with `marked` (CLI-layer dependency) with raw HTML escaped so provider output cannot inject script; external links get `rel="noopener"`
- `librarium ls` dims providers that have no entry in config (API Key shows "Not configured") and suggests `librarium init --auto` when builtins are missing; `librarium doctor` warns about builtin providers absent from config
- `librarium run --open` now also works on Windows (`cmd /c start`)
- Usage and cost tracking (honest data only): a normalized optional `usage` object (`inputTokens`, `outputTokens`, `totalTokens`, `costUsd`, `raw`) on `ProviderResult`/`ProviderDispatchResult`/`ProviderReport`, populated from whatever each provider's API actually reports (never estimated from pricing tables). Shown as a dim suffix on run table lines (`· 8.4k tok`, `· $0.012`), included in `.meta.json` and `run.json`, surfaced in `report.html`, and totaled in a `▸ reported cost` summary line when at least one provider reported cost
- `librarium run --refine` and standalone `librarium refine <goal>`: one LLM call rewrites the query into tier-tuned variants (deep-research brief, ai-grounded question, raw-search keywords) which dispatch per tier; variants are recorded in `run.json` and `prompt.md`. Client resolution: OpenAI, then Gemini, then Perplexity by available API key, overridable via the `refine` config key; refine failures never break a run. The wizard offers refine as a toggle. Core `dispatch()` gains an optional additive `tierQueries` override
- `librarium completions <zsh|bash|fish>`: static shell completion scripts covering commands, flags, and builtin group names

- `librarium html --open` opens the generated report, and the browse "export HTML report" action offers to open it in the browser
- `librarium run --jsonl`: writes a `results.jsonl` (JSONL / newline-delimited JSON) into the run directory alongside other outputs; `--jsonl` and `--html` are independent and combinable
- `librarium jsonl [run-dir]`: regenerates `results.jsonl` for any existing run (default: most recent); also available as an "export JSONL" action in `librarium browse`
- `status --retrieve` regenerates an existing `results.jsonl` automatically when one is present, keeping it in sync with retrieved async deep-research results
- JSONL format: line 1 is a run header (`type:run`) with counts and optional refinedQueries; one line per provider (`type:result`) with full markdown content embedded (null when missing or pending); one line per deduped source (`type:source`); undefined-valued keys are omitted throughout
- Printed paths are now clickable in modern terminals via OSC 8 hyperlinks (output directory summary line, report.html paths from run --html, librarium html, browse export, and the status --retrieve regeneration notice); non-TTY and NO_COLOR output stays plain

### Changed
- HTML report layout: the provider table now drives tabs instead of accordions. Each single-line row (glyph, provider, tier, duration, result count or truncated error with full title tooltip, right-aligned usage) is a real tab trigger with aria-selected and arrow-key support; one panel below shows the active provider's full rendered output (default: first success). Sources move into their own tab so long lists no longer render on initial view; the unique-source count stays in the always-visible meta line. Content column widened to 940px; tiny inline vanilla JS with a noscript fallback that stacks all panels
- Perplexity Sonar/provider paths now use the shared `/v1/agent` client. Grounded
  Sonar Pro uses Agent low inline; Deep Research uses durable Agent medium; and
  Sonar Deep uses durable Agent high. Accepted background submissions persist
  the provider id and never resubmit after an ambiguous write.
- `gemini-deep` now runs Google's real Deep Research agent via the Interactions API (`POST /v1beta/interactions` with `background: true`, polled via `GET /v1beta/interactions/{id}`) instead of a synchronous `generateContent` imitation. Mixed and async modes submit and return immediately; `librarium status --wait --retrieve` polls and retrieves like the other async deep providers. Sync mode polls inline within `asyncTimeout`. Citations are extracted from `url_citation` annotations on the report text (real source URLs), and token usage is taken from the interaction's `usage` totals. Defaults to the `deep-research-preview-04-2026` agent; set `model` to `deep-research-max-preview-04-2026` for the heavier variant
- Refine failures now include the API's own error detail (code and message, truncated), and refine cascades to the next available provider (openai, then gemini, then perplexity) before falling back to the original query; an explicit `refine.provider` pin disables the cascade
- Wizard copy: execution modes explain themselves (mixed recommended), the refine toggle gets a one-line explainer and is skipped entirely when no refine-capable API key is configured
- `librarium run --json` now keeps stdout pure JSON: all pretty/table output is routed to stderr in that mode

### Fixed
- README groups table said the `all` group covers 18 providers; there are 20 builtin adapters



### Previously staged (never published as 0.2.0; first shipped here)

#### Added
- `librarium/core` package export for programmatic use from Workers-compatible runtimes
- Structured in-memory dispatch results with provider text, citations/source URLs, duration, status, and errors
- Gemini Grounded Search provider adapter: `gemini-grounded`: Gemini `gemini-2.5-flash` with the `googleSearch` tool
- OpenRouter Online Search provider adapter: `openrouter-online`: OpenRouter `openai/gpt-4o-mini:online` with Exa-backed grounding annotations
- Cloudflare Workers compatibility test suite using `@cloudflare/vitest-pool-workers`

#### Changed
- Split core orchestration from CLI filesystem output so the CLI consumes the same in-memory dispatcher API exported by `librarium/core`
- Provider API key resolution now flows through injectable credentials while the CLI preserves `$ENV_VAR` resolution from `process.env`

## [0.1.3] - 2026-04-11

### Added
- Firecrawl Search provider adapter: `firecrawl-search`: web search via Firecrawl v2 Search API (raw-search tier)
- OpenAI Deep Research (o3) provider adapter: `openai-deep-o3`: higher-quality deep research using the o3-deep-research model
- You.com Research provider adapter: `you-research`: AI-powered research with cited answers (ai-grounded tier)
- Jina AI Search provider adapter: `jina-search`: search-to-markdown API for LLM-native content (raw-search tier)
- Kagi FastGPT provider adapter: `kagi-fastgpt`: AI answers with curated, ad-free sources (ai-grounded tier)

### Fixed
- Perplexity Agent API endpoint updated from `/v1/responses` to canonical `/v1/agent`: fixes HTTP 400 errors for the canonical Agent providers (`perplexity-sonar-pro`, `perplexity-sonar-deep`, `perplexity-deep-research`) in both health checks and live queries
- Perplexity Deep Research health check: removed unsupported `max_output_tokens` parameter from test request
- OpenAI Deep Research health check failing with HTTP 404: deep research models don't appear in `/v1/models` endpoint; test now verifies API key via general models list

## [0.1.2] - 2026-02-23

### Added
- Perplexity Agent API provider adapters: `perplexity-deep-research` and `perplexity-advanced-deep`
- Perplexity Search API provider adapter: `perplexity-search` (raw-search tier)

### Changed
- Renamed Perplexity provider IDs to match current product naming:
  - `perplexity-sonar` -> `perplexity-sonar-pro`
  - `perplexity-deep` -> `perplexity-sonar-deep`
- Updated default provider groups and docs to include 13 total providers

### Fixed
- Added backward-compatible legacy ID support for `perplexity-sonar` and `perplexity-deep` across CLI provider selection, config provider keys, group members, and fallback targets
- `librarium ls` output table now uses dynamic column widths for long provider IDs


## [0.1.1] - 2026-02-23

### Added
- Provider-level fallback on failure: optional `fallback` field in provider config triggers a backup provider when the primary fails for any reason (exception, error response, or timeout). Fallback providers can be `enabled: false` to only activate as backups. ([#2](https://github.com/jkudish/librarium/issues/2), thanks @taocoding99)


## [0.1.0] - 2026-02-21

### Added
- Multi-provider parallel dispatch with `p-limit` and progress callbacks
- 10 provider adapters across three tiers: deep-research (Perplexity Deep, OpenAI Deep, Gemini Deep), ai-grounded (Perplexity Sonar, Brave Answers, Exa), raw-search (Brave Search, SearchAPI, SerpAPI, Tavily)
- Mixed async mode: sync providers return immediately, deep-research providers submit background tasks
- Cross-provider citation deduplication with URL normalization (strips tracking params, www, trailing slashes)
- Layered configuration: global (`~/.config/librarium/config.json`) -> project (`.librarium.json`) -> CLI flags
- `$ENV_VAR` pattern for API keys in config (resolved at runtime, never stored in plaintext)
- Commands: `run`, `status`, `ls`, `groups`, `init`, `doctor`, `config`, `cleanup`
- Provider groups: `deep`, `quick`, `raw`, `fast`, `comprehensive`, `all` with custom group support
- Structured output: `run.json` manifest, `summary.md`, `sources.json`, per-provider `.md` and `.meta.json`
- Async task management with `status --wait` polling and `status --retrieve` for completed results
- Claude Code skill (`SKILL.md`) with 7-phase research workflow
- Atomic file writes via temp+rename pattern
- Standalone binaries via Node.js Single Executable Applications (SEA) for Linux (x64, arm64), macOS (x64, arm64), and Windows (x64)
- Curl-based installer script (`scripts/install.sh`) for one-line binary installation
- Homebrew tap (`brew install jkudish/tap/librarium`) for macOS and Linux
- Install method detection (`detectInstallMethod()`) supporting npm, pnpm, yarn, Homebrew, and standalone binary
- Multi-method upgrade command: `librarium upgrade` auto-detects install method and uses the correct upgrade path
- GitHub Releases with platform binaries attached automatically on release
- `build:sea` script for building standalone executables locally

### Security
- Sanitize provider IDs before use in filenames
- API keys use environment variable references, never stored in plaintext
- Response size guard (10MB) on HTTP client

[Unreleased]: https://github.com/jkudish/librarium/compare/v2.0.0...HEAD
[1.1.0]: https://github.com/jkudish/librarium/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/jkudish/librarium/releases/tag/v1.0.0
[0.2.0]: https://github.com/jkudish/librarium/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/jkudish/librarium/compare/v0.1.2...v0.1.3
[0.1.0]: https://github.com/jkudish/librarium/releases/tag/v0.1.0
[0.1.1]: https://github.com/jkudish/librarium/compare/v0.1.0...v0.1.1
[0.1.2]: https://github.com/jkudish/librarium/compare/v0.1.1...v0.1.2
[1.3.0]: https://github.com/jkudish/librarium/releases/tag/v1.3.0
[1.4.0]: https://github.com/jkudish/librarium/releases/tag/v1.4.0
[1.4.1]: https://github.com/jkudish/librarium/releases/tag/v1.4.1
[2.0.1]: https://github.com/jkudish/librarium/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/jkudish/librarium/releases/tag/v2.0.0
