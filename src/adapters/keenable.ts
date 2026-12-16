import {
  HttpRequestAbortedError,
  HttpRequestTimeoutError,
} from '../core/http-client.js';
import type {
  Citation,
  ProviderFailureDiagnostic,
  ProviderOptions,
  ProviderResult,
  ProviderTier,
  ProviderUsage,
} from '../types.js';
import { BaseProvider } from './base.js';

const ENDPOINT = 'https://api.keenable.ai/v1/search';
const MAX_RESULTS = 10;
const SNIPPET_MAX_LENGTH = 500;

/**
 * Keenable Search (https://docs.keenable.ai/api-reference/search): ranked web
 * results from Keenable's own index. Read-only, so it uses the documented GET
 * form, which retries 429 and 5xx after Retry-After; failed calls are free.
 * Cards (pages Keenable writes itself, whose URLs expire after a day) are
 * turned off so every citation is a real, lasting page.
 */
export class KeenableSearchProvider extends BaseProvider {
  readonly id = 'keenable-search';
  readonly tier: ProviderTier = 'raw-search';

  get envVar(): string {
    return 'KEENABLE_API_KEY';
  }

  async execute(
    query: string,
    options: ProviderOptions,
  ): Promise<ProviderResult> {
    const start = performance.now();
    if (query.trim() === '')
      return this.failure(start, 'The Keenable query must not be empty.', {
        kind: 'invalid_request',
      });
    try {
      const apiKey = this.getApiKey();
      const url = `${ENDPOINT}?${new URLSearchParams({
        query,
        max_results: String(MAX_RESULTS),
        snippet_max_length: String(SNIPPET_MAX_LENGTH),
        disable_cards: 'true',
      })}`;
      const response = await this.request<unknown>(url, {
        method: 'GET',
        headers: { 'X-API-Key': apiKey },
        timeout: options.timeout * 1_000,
        signal: options.signal,
        redirect: 'manual',
      });
      if (reflects(response.data, apiKey))
        return this.failure(
          start,
          'Keenable response omitted because it reflected the configured credential.',
          { kind: 'provider' },
        );
      const data = record(response.data);
      if (response.status !== 200) {
        const code = text(data?.code);
        return this.failure(
          start,
          `Keenable rejected the request (HTTP ${response.status}${code ? `, ${code}` : ''}).`,
          diagnosticFromStatus(response.status),
        );
      }
      if (!data || !Array.isArray(data.results))
        return this.failure(start, 'Keenable returned a malformed response.', {
          kind: 'provider',
        });
      const citations: Citation[] = [];
      for (const item of data.results) {
        const result = record(item);
        const url = safeUrl(result?.url);
        if (!result || !url || citations.some((c) => c.url === url)) continue;
        // `description` is always empty; the page text is in `snippet`.
        const snippet = text(result.snippet);
        const publishedAt = text(result.published_at);
        citations.push({
          url,
          title: text(result.title) ?? url,
          provider: this.id,
          sourceKind: 'web_page',
          ...(snippet && { snippet }),
          ...(publishedAt && { publishedAt }),
        });
      }
      const cost = costFromCredits(record(data.usage)?.credits);
      const usage: ProviderUsage = {
        billableUnits: 1,
        unit: 'request',
        ...(cost && { costUsd: Number(cost), costUsdDecimal: cost }),
      };
      return {
        provider: this.id,
        tier: this.tier,
        content: citations.length
          ? citations
              .map(
                (citation, index) =>
                  `${index + 1}. [${escapeMarkdown(citation.title ?? citation.url)}](${citation.url})${
                    citation.snippet
                      ? `\n   ${escapeMarkdown(citation.snippet)}`
                      : ''
                  }`,
              )
              .join('\n')
          : 'No results found.',
        citations,
        durationMs: Math.round(performance.now() - start),
        usage,
        ...(text(data.mode) && {
          providerMeta: { 'keenable:mode': text(data.mode) },
        }),
      };
    } catch (error) {
      const missing =
        error instanceof Error && /API key not found/i.test(error.message);
      return this.failure(
        start,
        missing
          ? 'Keenable API key not found. Set KEENABLE_API_KEY.'
          : error instanceof HttpRequestTimeoutError ||
              error instanceof HttpRequestAbortedError
            ? this.formatCatchError(error)
            : 'Keenable could not complete the request.',
        missing
          ? { kind: 'authentication' }
          : error instanceof HttpRequestTimeoutError
            ? { kind: 'timeout' }
            : error instanceof HttpRequestAbortedError
              ? undefined
              : { kind: 'network' },
      );
    }
  }

  private failure(
    start: number,
    error: string,
    failureDiagnostic?: ProviderFailureDiagnostic,
  ): ProviderResult {
    return {
      provider: this.id,
      tier: this.tier,
      content: '',
      citations: [],
      durationMs: Math.round(performance.now() - start),
      error,
      ...(failureDiagnostic && { failureDiagnostic }),
    };
  }
}

/**
 * Keenable reports each call's cost in credits; one credit is $0.004
 * (https://docs.keenable.ai/pricing). Returns the exact decimal USD string.
 */
function costFromCredits(credits: unknown): string | undefined {
  if (
    typeof credits !== 'number' ||
    !Number.isFinite(credits) ||
    credits < 0 ||
    credits >= 1_000_000
  )
    return undefined;
  const [whole, fraction = ''] = credits
    .toFixed(6)
    .replace(/0+$/, '')
    .split('.');
  const scale = fraction.length + 3;
  const digits = (BigInt(whole + fraction) * 4n)
    .toString()
    .padStart(scale + 1, '0');
  return `${digits.slice(0, -scale)}.${digits.slice(-scale)}`
    .replace(/0+$/, '')
    .replace(/\.$/, '');
}

function diagnosticFromStatus(status: number): ProviderFailureDiagnostic {
  const kind: ProviderFailureDiagnostic['kind'] =
    status === 401 || status === 403
      ? 'authentication'
      : status === 402
        ? 'billing'
        : status === 429
          ? 'rate_limit'
          : status === 400 || status === 404 || status === 422
            ? 'invalid_request'
            : 'provider';
  return { kind, httpStatus: status };
}

function reflects(value: unknown, secret: string): boolean {
  if (typeof value === 'string') return value.includes(secret);
  if (Array.isArray(value)) return value.some((item) => reflects(item, secret));
  if (value && typeof value === 'object')
    return Object.values(value).some((item) => reflects(item, secret));
  return false;
}

function safeUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function escapeMarkdown(value: string): string {
  return value.replace(/([\\[\]])/g, '\\$1').replace(/\s+/g, ' ');
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
