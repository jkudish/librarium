# Configure sources and Run storage

The CLI and Node client load `~/.config/librarium/config.json`. `setup` writes
version 3. The website's
[configuration guide](https://librarium.si/docs/configuration) covers the
same file. A source is set up when it has a resolved key and `enabled` is
not false. An environment variable works without a config entry.

```json
{
  "version": 3,
  "sources": {
    "exa": { "key": "env:EXA_API_KEY" },
    "parallel": { "key": "env:PARALLEL_API_KEY", "processor": "pro" },
    "valyu": { "key": "env:VALYU_API_KEY", "mode": "standard", "output": ["markdown", "pdf"] },
    "grok": { "key": "env:XAI_API_KEY", "search": "both", "enabled": false }
  },
  "engines": { "collector": "searchapi", "key": "env:SEARCHAPI_API_KEY" },
  "groups": { "visibility": ["chatgpt", "gemini-app", "google-ai-mode"] },
  "summarize": { "source": "openai" },
  "max_cost": "1.00",
  "runs": { "store": "filesystem", "path": "./agents/librarium", "keep_days": null }
}
```

Relative run paths resolve from the calling directory. A custom store's module
path resolves relative to the config file. `runs.keep_days: null` disables
automatic retention. `cleanup` prunes only terminal Runs.

## Source keys

A `key` can be a literal value or an `env:NAME` reference. Without a `key`,
each source reads the environment variable for the variant it would use:

| Source | Environment variable |
| --- | --- |
| bing | `CLORO_API_KEY` |
| brave | `BRAVE_ANSWERS_API_KEY`; `BRAVE_API_KEY` with `results: search` |
| claude | `ANTHROPIC_API_KEY` |
| exa | `EXA_API_KEY` |
| firecrawl | `FIRECRAWL_API_KEY` |
| gemini | `GEMINI_API_KEY` |
| google | `SEARCHAPI_API_KEY`; `SERPAPI_API_KEY`, `SERPBASE_API_KEY` or `CLORO_API_KEY` for those collectors |
| grok | `XAI_API_KEY` |
| jina | `JINA_AI_API_KEY` |
| kagi | `KAGI_API_KEY` |
| keenable | `KEENABLE_API_KEY` |
| openai | `OPENAI_API_KEY` |
| openrouter | `OPENROUTER_API_KEY` |
| parallel | `PARALLEL_API_KEY` |
| perplexity | `PERPLEXITY_API_KEY` |
| specstream | `SPECSTREAM_API_KEY` |
| tavily | `TAVILY_API_KEY` |
| valyu | `VALYU_API_KEY` |
| you | `YOU_COM_API_KEY` |

Engines are collected through `engines.collector`, keyed by `engines.key`.
An engine entry such as `engines["google-ai-mode"]` can override `collector`,
`key`, `priority` and `options` for that engine. Without a key, each collector
reads its own environment variables:

| Collector | Engines | Environment variable |
| --- | --- | --- |
| `searchapi` (default) | all but `bing-ai-mode` and `meta-ai` | `SEARCHAPI_API_KEY` |
| `dataforseo` | `chatgpt`, `gemini-app`, `google-ai-mode` | `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` |
| `cloro` | `chatgpt`, `gemini-app`, `google-ai-mode`, `google-ai-overview`, `bing-ai-mode`, `meta-ai` | `CLORO_API_KEY` |

DataForSEO and Cloro take `priority: standard` (default, a queued background
task) or `live` (one synchronous call). DataForSEO needs the `locationCode` and
`languageCode` options, and Cloro needs an uppercase ISO `country` option such
as `US`; `chatgpt`, `gemini-app`, `bing-ai-mode` and `meta-ai` also take a US
`state` such as `TX` (+2 credits). Cloro charges the same base credits and
add-ons for queued and live requests. Cloro reports usage in credits, so its
`cost.reported` stays `null`. Bing AI Mode and Meta AI decline some prompts,
Meta AI most English "best X" questions; a declined prompt fails with a
non-retryable `invalid_request` and Cloro charges nothing. `chatgpt` and
`meta-ai` results carry `search_queries`, the web searches the engine reported
running, when Cloro returns them; ChatGPT leaves them out of most answers.
Cloro deletes queued results 24 hours after submission; a Run resumed later
fails with `provider_result_expired`. The shared catalog also lists a Firecrawl
collector; only the Laravel package implements it, and this package skips
engines set to it with reason `no_collector`. The `librarium-spec`
`sources.json` catalog owns these names.

## Source options

Options are directly under a source's config entry. Library calls can override
them through `{ options: { parallel: { processor: 'ultra' } } }`. Unknown
options and invalid combinations fail before calls. `sources --json` reads
the authoritative shared option catalog.

| Source | Options |
| --- | --- |
| brave | `results: answer` (default) or `search` |
| claude | `model` |
| firecrawl | `sources` (`web`, `news`), `limit` |
| gemini | `quick: grounded` (default) or `chat` |
| google | `collector: searchapi` (default), `serpapi`, `serpbase`, `cloro`; `vertical: web` or `news` (news requires serpbase or cloro) |
| grok | `search: web` (default), `x`, `both` |
| openai | `model`, `effort` |
| openrouter | `quick: grounded` (default) or `chat`, `model` |
| parallel | `quick: turbo` (default) or `search`; `processor: pro` (default) |
| perplexity | `quick: sonar-pro` (default), `search`, `agent` (Laravel package only); `deep_effort: medium` (default) or `high` |
| specstream | `speed: default` (default) or `fast`; `report_depth: standard` (default), `quick` or `deep` |
| valyu | `mode: standard` (default); `output: ["markdown", "pdf"]` (default) |
| you | `quick: answer` (default) or `research` |

`openai`, `claude`, `perplexity` and `gemini` also take `collector:
dataforseo`, which asks the same model through DataForSEO's LLM Responses
Live API with `DATAFORSEO_LOGIN` and `DATAFORSEO_PASSWORD` instead of the
provider's own key.

Exa, Jina, Kagi, Keenable and Tavily have no public source options. Variant
mapping stays inside the package; users select one flat source name.

Keenable searches its own web index and returns up to 10 results. Librarium
turns off Keenable's Cards (pages Keenable writes itself, whose URLs expire
after a day), so every citation is a real page. Each response reports its
cost, which Librarium records as the reported cost. On Keenable's default
data policy, Keenable logs the query, results, IP address and user agent with
no fixed retention period
([data privacy](https://docs.keenable.ai/data-privacy)).

Parallel processors are `lite`, `base`, `core`, `core2x`, `pro`, `ultra`,
`ultra2x`, `ultra4x`, `ultra8x`. Valyu modes are `fast`, `standard`, `heavy`,
`max`. Each has its own price estimate in the package pricing snapshot and
its own durable deadline. Valyu
PDF URLs, when returned, are bearer links; evidence must be reviewed before
sharing. A price hint is an admission estimate, never a reported charge.

SpecStream's quick variant is its Search API: `speed: default` ($5 per 1,000)
extracts an answer when it finds one, and `speed: fast` ($1 per 1,000) returns
ranked results only. When a search or report has an answer, the pages
SpecStream cites become `citations` and every page it read becomes
`search_results`; a search without an answer keeps its results as `citations`.
Its deep variant is a research report; `report_depth` picks `quick` ($0.10),
`standard` ($0.30) or `deep` ($1), each with its own durable deadline. Both
record the price SpecStream charged as `cost.reported`.

## Summary source

`summarize.source` takes precedence, then `summarize --source`, then the first
set-up source in the fixed order `openai`, `claude`, `gemini`, `openrouter`.
Without one, synthesis fails with `no_summarize_source`. No failed call
cascades. `--verify` uses the same source. A summary is a new, budgeted Run
with `summary_of` linking to its unchanged source Run.
