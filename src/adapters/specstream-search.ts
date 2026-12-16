import type {
  Citation,
  ProviderOptions,
  ProviderResult,
  ProviderTier,
  SearchResultItem,
} from '../types.js';
import { BaseProvider } from './base.js';
import {
  type SpecStreamSearchOptions,
  safeHttpUrl,
  specStreamUsage,
} from './specstream-options.js';

interface SpecStreamSource {
  url?: string;
  title?: string;
  site?: string;
  snippet?: string;
  cited?: boolean;
  published?: string;
}

interface SpecStreamSearchData {
  id?: string;
  request_id?: string;
  kind?: string;
  answer?: {
    value?: unknown;
    page?: string;
    sources?: unknown[];
    seen_at?: string;
  } | null;
  sources?: SpecStreamSource[];
  took_ms?: number;
  price_usd?: unknown;
}

type Page = SpecStreamSource & { url: string };

function timestamp(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

/** The answer text, when SpecStream extracted one. */
function answerText(
  answer: SpecStreamSearchData['answer'],
): string | undefined {
  const value = answer?.value;
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return undefined;
}

/**
 * SpecStream Search API (`POST /v1/web-search`). With an answer, the pages
 * backing it are the citations and every returned page is a search result;
 * without one (always for `speed: fast`) the results are the citations.
 */
export class SpecStreamSearchProvider extends BaseProvider {
  readonly id = 'specstream-search';
  readonly tier: ProviderTier = 'ai-grounded';
  readonly options: SpecStreamSearchOptions;

  constructor(options: SpecStreamSearchOptions = {}) {
    super();
    this.options = options;
  }

  async execute(
    query: string,
    options: ProviderOptions,
  ): Promise<ProviderResult> {
    const start = performance.now();
    try {
      const response = await this.request<{ data?: SpecStreamSearchData }>(
        'https://api.specstream.ai/v1/web-search',
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.getApiKey()}` },
          body: { q: query, speed: this.options.speed ?? 'default' },
          timeout: options.timeout * 1_000,
          signal: options.signal,
          redirect: 'manual',
          // 503 (rate limit or busy) is retryable. One fresh key per call
          // means a retry never charges twice: an answered key returns 409.
          retry: {
            mode: 'idempotent',
            idempotencyKey: `librarium-${crypto.randomUUID()}`,
          },
        },
      );
      const durationMs = Math.round(performance.now() - start);
      const data = response.data?.data;
      if (response.status !== 200 || !data || typeof data !== 'object') {
        return this.failure(
          durationMs,
          this.formatError(response.status, response.data),
        );
      }
      const pages = (Array.isArray(data.sources) ? data.sources : []).filter(
        (source): source is Page => safeHttpUrl(source?.url),
      );
      const answer = answerText(data.answer);
      const usage = specStreamUsage(data.price_usd);
      return {
        provider: this.id,
        tier: this.tier,
        content: answer
          ? this.answerContent(answer, this.cited(data, pages))
          : this.listContent(pages),
        citations: (answer ? this.cited(data, pages) : pages).map((page) =>
          this.citation(page),
        ),
        ...(answer && {
          searchResults: pages.map(
            (page): SearchResultItem => ({
              url: page.url,
              ...(page.title && { title: page.title }),
              ...(page.snippet && { snippet: page.snippet }),
              ...(timestamp(page.published) && {
                publishedAt: timestamp(page.published),
              }),
            }),
          ),
        }),
        durationMs,
        ...(usage && { usage }),
        providerMeta: {
          'specstream:speed': this.options.speed ?? 'default',
          ...(typeof data.id === 'string' && { 'specstream:id': data.id }),
          ...(typeof data.kind === 'string' && {
            'specstream:kind': data.kind,
          }),
        },
      };
    } catch (error) {
      return this.failure(
        Math.round(performance.now() - start),
        this.formatCatchError(error),
      );
    }
  }

  async test(): Promise<{ ok: boolean; error?: string }> {
    // Every search is paid. Validate the credential without a request.
    try {
      this.getApiKey();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: this.formatCatchError(error) };
    }
  }

  /** The pages backing the answer: `answer.sources`, else `cited` pages. */
  private cited(data: SpecStreamSearchData, pages: Page[]): Page[] {
    const urls = (
      Array.isArray(data.answer?.sources) ? data.answer.sources : []
    ).filter(safeHttpUrl);
    if (urls.length === 0) return pages.filter((page) => page.cited === true);
    const byUrl = new Map(pages.map((page) => [page.url, page]));
    return [...new Set(urls)].map((url) => byUrl.get(url) ?? { url });
  }

  private citation(page: Page): Citation {
    return {
      url: page.url,
      ...(page.title && { title: page.title }),
      ...(page.snippet && { snippet: page.snippet.slice(0, 500) }),
      provider: this.id,
      sourceKind: 'web_page',
      ...(page.site && { publisher: page.site }),
      ...(timestamp(page.published) && {
        publishedAt: timestamp(page.published),
      }),
    };
  }

  private answerContent(answer: string, cited: Page[]): string {
    return [
      answer,
      ...(cited.length > 0
        ? [
            '## Sources',
            cited
              .map((page) => `- [${page.title || page.url}](${page.url})`)
              .join('\n'),
          ]
        : []),
    ].join('\n\n');
  }

  private listContent(pages: Page[]): string {
    if (pages.length === 0) return 'No results found.';
    return pages
      .map((page) =>
        [`### [${page.title || page.url}](${page.url})`, page.snippet ?? '']
          .filter(Boolean)
          .join('\n\n'),
      )
      .join('\n\n');
  }

  private failure(durationMs: number, error: string): ProviderResult {
    return {
      provider: this.id,
      tier: this.tier,
      content: '',
      citations: [],
      durationMs,
      error,
    };
  }
}
