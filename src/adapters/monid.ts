import { abortableSleep } from '../core/http-client.js';
import type { ProviderOptions, ProviderResult } from '../types.js';
import { BaseProvider } from './base.js';

const MONID_API = 'https://api.monid.ai';
const TERMINAL = new Set([
  'COMPLETED',
  'FAILED',
  'TIMED_OUT',
  'STOPPED',
  'BLOCKED',
]);

interface WebResult {
  url: string;
  title?: string;
  text?: string;
  published_at?: string;
}

interface MonidRun {
  runId?: string;
  status?: string;
  output?: WebResult[] | { results: WebResult[] };
  providerResponse?: { httpStatus: number; error?: unknown };
}

export class MonidProvider extends BaseProvider {
  readonly id = 'monid';
  readonly tier = 'raw-search' as const;

  override get displayName(): string {
    return 'Monid';
  }

  override get envVar(): string {
    return 'MONID_API_KEY';
  }

  async execute(
    query: string,
    options: ProviderOptions,
  ): Promise<ProviderResult> {
    const start = performance.now();
    const result = (fields: Partial<ProviderResult>): ProviderResult => ({
      provider: this.id,
      tier: this.tier,
      content: '',
      citations: [],
      durationMs: Math.round(performance.now() - start),
      ...fields,
    });

    try {
      const timeout = options.timeout * 1000;
      const deadline = AbortSignal.timeout(timeout);
      const signal = options.signal
        ? AbortSignal.any([options.signal, deadline])
        : deadline;
      const headers = { Authorization: `Bearer ${this.getApiKey()}` };
      let response = await this.request<MonidRun>(`${MONID_API}/v1/run`, {
        method: 'POST',
        headers,
        body: {
          provider: 'everyinfra',
          endpoint: '/web/search',
          input: { body: { keyword: query } },
        },
        timeout,
        signal,
      });
      if (response.status === 202) {
        const { runId } = response.data;
        if (!runId)
          return result({ error: 'Monid response is missing a run ID' });

        do {
          await abortableSleep(2000, signal);
          response = await this.request<MonidRun>(
            `${MONID_API}/v1/runs/${encodeURIComponent(runId)}`,
            { headers, timeout, signal },
          );
        } while (
          response.status === 200 &&
          !TERMINAL.has(response.data.status ?? '')
        );
      }
      if (response.status !== 200)
        return result({
          error: this.formatError(response.status, response.data),
        });

      const { status, providerResponse, output } = response.data;
      if (providerResponse && providerResponse.httpStatus >= 400)
        return result({
          error: this.formatError(
            providerResponse.httpStatus,
            providerResponse.error,
          ),
        });
      if (status && status !== 'COMPLETED')
        return result({ error: `Monid run ${status}` });

      const results = Array.isArray(output) ? output : output?.results;
      if (!Array.isArray(results))
        return result({ error: 'Monid response is missing search results' });

      return result({
        content: results.length
          ? results
              .map(({ title, url, text }) =>
                [
                  `- **[${title ?? 'Untitled'}](${url})**`,
                  ...(text ? [`  ${text}`] : []),
                ].join('\n'),
              )
              .join('\n')
          : 'No results found.',
        searchResults: results.map(({ url, title, text, published_at }) => {
          const published = Date.parse(published_at ?? '');
          return {
            url,
            title,
            snippet: text,
            publishedAt: Number.isFinite(published)
              ? new Date(published).toISOString()
              : undefined,
          };
        }),
        citations: results.map(({ url, title, text }) => ({
          url,
          title,
          snippet: text,
          provider: this.id,
        })),
      });
    } catch (err) {
      return result({ error: this.formatCatchError(err) });
    }
  }
}
