import { describe, expect, it, vi } from 'vitest';
import { KeenableSearchProvider } from '../../src/adapters/keenable.js';
import type { HttpClient, HttpResponse } from '../../src/core/http-client.js';
import { MemoryRunStore } from '../../src/core/run.js';
import { SOURCE_CATALOG } from '../../src/core/source-catalog.js';
import { createLibrarium } from '../../src/run-core-entry.js';

// Shapes follow https://docs.keenable.ai/api-reference/search and
// https://docs.keenable.ai/errors (retrieved 2026-12-16).
const KEY = 'keenable-test-key';
const URL_FOR = (query: string) =>
  `https://api.keenable.ai/v1/search?${new URLSearchParams({
    query,
    max_results: '10',
    snippet_max_length: '500',
    disable_cards: 'true',
  })}`;

function response<T>(data: T, status = 200): HttpResponse<T> {
  return { status, statusText: 'OK', data, headers: {}, durationMs: 1 };
}

function transport(...responses: HttpResponse<unknown>[]) {
  const calls: { url: string; options: Record<string, unknown> }[] = [];
  const client = vi.fn(async (url: string, options: unknown) => {
    calls.push({ url, options: options as Record<string, unknown> });
    return responses.shift() ?? response({ error: 'unexpected call' }, 500);
  }) as unknown as HttpClient;
  return { client, calls };
}

const result = (url: string, title: string, snippet?: string) => ({
  title,
  url,
  description: '',
  ...(snippet && { snippet }),
  published_at: '2026-10-30T00:00:00Z',
  acquired_at: '2026-11-03T08:57:22Z',
});

const body = (results: unknown[], credits?: number) => ({
  query: 'q',
  mode: 'pro',
  results,
  ...(credits !== undefined && { usage: { credits } }),
});

const provider = (client: HttpClient) =>
  new KeenableSearchProvider({
    credentials: { env: { KEENABLE_API_KEY: KEY } },
    httpClient: client,
  });

describe('Keenable Search', () => {
  it('sends one GET with the key header and cards turned off', async () => {
    const { client, calls } = transport(response(body([])));
    await provider(client).execute('post-training quantization', {
      timeout: 7,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(URL_FOR('post-training quantization'));
    expect(calls[0].options).toMatchObject({
      method: 'GET',
      headers: { 'X-API-Key': KEY },
      timeout: 7_000,
      redirect: 'manual',
    });
    // GET keeps the client's default safe retry, which honors Retry-After.
    expect(calls[0].options.retry).toBeUndefined();
  });

  it('cites snippet (not the always-empty description) and reports cost from credits', async () => {
    const { client } = transport(
      response(
        body(
          [
            result('https://a.example/x', 'A [draft]', 'first page text'),
            result('https://a.example/x', 'A duplicate', 'dup'),
            result('ftp://b.example/', 'Not http'),
            { title: 'No url' },
            result('https://c.example/', 'C'),
          ],
          3,
        ),
      ),
    );
    const mapped = await provider(client).execute('q', { timeout: 5 });
    expect(mapped.error).toBeUndefined();
    expect(mapped.citations).toEqual([
      {
        url: 'https://a.example/x',
        title: 'A [draft]',
        snippet: 'first page text',
        publishedAt: '2026-10-30T00:00:00Z',
        provider: 'keenable-search',
        sourceKind: 'web_page',
      },
      {
        url: 'https://c.example/',
        title: 'C',
        publishedAt: '2026-10-30T00:00:00Z',
        provider: 'keenable-search',
        sourceKind: 'web_page',
      },
    ]);
    expect(mapped.content).toBe(
      '1. [A \\[draft\\]](https://a.example/x)\n   first page text\n2. [C](https://c.example/)',
    );
    expect(mapped.usage).toEqual({
      billableUnits: 1,
      unit: 'request',
      costUsd: 0.012,
      costUsdDecimal: '0.012',
    });
    expect(mapped.providerMeta).toEqual({ 'keenable:mode': 'pro' });
  });

  it('reports no cost when usage is missing and says so when nothing matched', async () => {
    const { client } = transport(response(body([])));
    const mapped = await provider(client).execute('q', { timeout: 5 });
    expect(mapped.error).toBeUndefined();
    expect(mapped.content).toBe('No results found.');
    expect(mapped.usage).toEqual({ billableUnits: 1, unit: 'request' });
  });

  it.each([
    [9, '0.036'],
    [0.25, '0.001'],
    [0, '0'],
  ])('converts %s credits to an exact $%s', async (credits, cost) => {
    const { client } = transport(response(body([], credits)));
    const mapped = await provider(client).execute('q', { timeout: 5 });
    expect(mapped.usage?.costUsdDecimal).toBe(cost);
  });

  it.each([
    [401, 'invalid_api_key', 'authentication'],
    [402, 'insufficient_credits', 'billing'],
    [429, 'rate_limited', 'rate_limit'],
    [400, 'invalid_parameter', 'invalid_request'],
    [503, 'unavailable', 'provider'],
  ] as const)('maps HTTP %i to a %s failure', async (status, code, kind) => {
    const { client } = transport(
      response({ error: 'x', code, retryable: false }, status),
    );
    const mapped = await provider(client).execute('q', { timeout: 5 });
    expect(mapped.error).toBe(
      `Keenable rejected the request (HTTP ${status}, ${code}).`,
    );
    expect(mapped.failureDiagnostic).toEqual({ kind, httpStatus: status });
    expect(mapped.citations).toEqual([]);
  });

  it('rejects malformed bodies and responses that echo the key', async () => {
    const malformed = await provider(
      transport(response({ results: 'nope' })).client,
    ).execute('q', { timeout: 5 });
    expect(malformed.error).toBe('Keenable returned a malformed response.');

    const echoed = await provider(
      transport(response(body([result('https://a.example/', KEY)]))).client,
    ).execute('q', { timeout: 5 });
    expect(echoed.error).toMatch(/reflected the configured credential/);
    expect(JSON.stringify(echoed)).not.toContain(KEY);
  });

  it('fails without a key or a query and makes no call', async () => {
    const { client, calls } = transport();
    const missing = await new KeenableSearchProvider({
      credentials: { env: {} },
      httpClient: client,
    }).execute('q', { timeout: 5 });
    expect(missing.error).toBe(
      'Keenable API key not found. Set KEENABLE_API_KEY.',
    );
    expect(missing.failureDiagnostic?.kind).toBe('authentication');
    const empty = await provider(client).execute('  ', { timeout: 5 });
    expect(empty.failureDiagnostic?.kind).toBe('invalid_request');
    expect(calls).toHaveLength(0);
  });

  it('runs as the keenable source once the spec lists it', async () => {
    // librarium-spec lists keenable from 1.4.0; inject the same entry on older specs.
    const injected = !SOURCE_CATALOG.some((source) => source.id === 'keenable');
    if (injected)
      (SOURCE_CATALOG as unknown as Record<string, unknown>[]).push({
        id: 'keenable',
        name: 'Keenable',
        kind: 'research',
        docs: 'https://docs.keenable.ai/api-reference/search',
        variants: {
          quick: {
            js: 'keenable/search',
            php: 'keenable-search',
            env: 'KEENABLE_API_KEY',
          },
        },
        options: {},
        php_credential: 'services.keenable.key',
      });
    expect(
      SOURCE_CATALOG.find((source) => source.id === 'keenable')?.variants.quick,
    ).toEqual({
      js: 'keenable/search',
      php: 'keenable-search',
      env: 'KEENABLE_API_KEY',
    });
    try {
      const { client, calls } = transport(
        response(body([result('https://a.example/', 'A')], 1)),
      );
      const store = new MemoryRunStore();
      const run = await createLibrarium({
        store,
        env: { KEENABLE_API_KEY: KEY },
        httpClient: client,
      }).research('q', { only: ['keenable'] });
      expect(calls[0].url).toBe(URL_FOR('q'));
      expect(run.results[0]).toMatchObject({
        source: 'keenable',
        status: 'done',
        answer: null,
        citations: [{ url: 'https://a.example/', title: 'A' }],
        cost: { reported: '0.004' },
      });
      expect(JSON.stringify(await store.get(run.id))).not.toContain(KEY);
    } finally {
      if (injected) (SOURCE_CATALOG as unknown[]).pop();
    }
  });
});
