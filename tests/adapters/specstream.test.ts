import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { SpecStreamResearchProvider } from '../../src/adapters/specstream-research.js';
import { SpecStreamSearchProvider } from '../../src/adapters/specstream-search.js';
import type {
  HttpClient,
  HttpRequestOptions,
} from '../../src/core/http-client.js';
import { MemoryRunStore } from '../../src/core/run.js';
import { createLibrarium } from '../../src/run-core-entry.js';

// Trimmed copies of live SpecStream replies captured on 2026-12-16.
const fixture = (name: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../fixtures/providers/specstream/${name}.json`, import.meta.url),
      'utf8',
    ),
  );

const response = <T>(status: number, data: T) => ({
  status,
  statusText: status < 300 ? 'OK' : 'Error',
  headers: {},
  durationMs: 1,
  data,
});

const env = { SPECSTREAM_API_KEY: 'synthetic-key' };

function client(implementation: HttpClient) {
  const calls = vi.fn(implementation);
  return { httpClient: calls as HttpClient, calls };
}

function search(httpClient: HttpClient, speed?: 'default' | 'fast') {
  const provider = new SpecStreamSearchProvider(speed ? { speed } : {});
  provider.configure({ credentials: { env }, httpClient });
  return provider;
}

function research(
  httpClient: HttpClient,
  depth?: 'quick' | 'standard' | 'deep',
) {
  const provider = new SpecStreamResearchProvider(depth ? { depth } : {});
  provider.configure({ credentials: { env }, httpClient });
  return provider;
}

const WIKIPEDIA = 'https://en.wikipedia.org/wiki/Patrick_Collison';
const HTX =
  'https://www.htx.com/en-in/news/sam-altman-in-conversation-with-stripe-ceo-the-era-where-ide-08i9Vp1G/';
const CNBC =
  'https://www.cnbc.com/2025/02/04/stripe-closes-1point1-billion-bridge-deal-prepares-for-stablecoin-push-.html';
const CLAY = 'https://www.clay.com/dossier/stripe-ceo';
const FORTUNE =
  'https://fortune.com/2026/08/04/stripe-ceo-patrick-collison-double-ivy-league-dropout-now-billonaire-tells-gen-z-no-need-to-rush-school/';

const completedReport = {
  data: {
    id: 'rr_3086314730dcbf7de33a19d3',
    status: 'completed',
    stage: 'done',
    depth: 'deep',
    created_at: '2026-12-16T01:47:45.399421Z',
    completed_at: '2026-12-16T01:52:45.399421Z',
    report: {
      title: 'Retail CBDCs',
      format: 'markdown',
      content: 'The Bahamas launched the Sand Dollar in 2020 [1]. Nigeria [2].',
      citations: [
        {
          n: 1,
          url: 'https://example.com/sand-dollar',
          title: 'Sand Dollar',
          read_at: '2026-12-16T01:48:00Z',
          excerpt: 'launched in October 2020',
          start: 0,
          end: 48,
          supported: true,
        },
        {
          n: 2,
          url: 'https://example.com/enaira',
          title: 'eNaira',
          excerpt: 'Nigeria launched the eNaira',
          start: 49,
          end: 60,
          supported: true,
        },
        {
          n: 3,
          url: 'https://example.com/sand-dollar',
          title: 'Sand Dollar',
          excerpt: 'a second sentence citing the same page',
          start: 61,
          end: 70,
          supported: true,
        },
      ],
      sources: [
        {
          n: 1,
          url: 'https://example.com/sand-dollar',
          title: 'Sand Dollar',
          cited: true,
        },
        {
          n: 2,
          url: 'https://example.com/enaira',
          title: 'eNaira',
          cited: true,
        },
        {
          n: 3,
          url: 'https://example.com/unused',
          title: 'Unused',
          cited: false,
        },
      ],
    },
    usage: { searches: 7, pages_read: 8, charged_usd: 0.3 },
  },
};

describe('SpecStream Search', () => {
  it('cites the pages backing an answer and keeps every page as a search result', async () => {
    const transport = client(async () =>
      response(200, fixture('search-default')),
    );
    const result = await search(transport.httpClient).execute(
      'Who is the CEO of Stripe?',
      { timeout: 10 },
    );
    const [url, options] = transport.calls.mock.calls[0] as [
      string,
      HttpRequestOptions,
    ];
    expect(url).toBe('https://api.specstream.ai/v1/web-search');
    expect(options).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer synthetic-key' },
      body: { q: 'Who is the CEO of Stripe?', speed: 'default' },
      retry: { mode: 'idempotent' },
    });
    expect(result.error).toBeUndefined();
    // answer.sources, in its order; fortune is marked cited but does not back
    // the answer, so it is only a search result.
    expect(result.citations.map((citation) => citation.url)).toEqual([
      HTX,
      CNBC,
      WIKIPEDIA,
      CLAY,
    ]);
    expect(result.citations[2]).toMatchObject({
      title: 'Patrick Collison - Wikipedia',
      publisher: 'en.wikipedia.org',
    });
    expect(result.searchResults?.map((item) => item.url)).toEqual([
      WIKIPEDIA,
      CLAY,
      HTX,
      FORTUNE,
      CNBC,
    ]);
    expect(result.searchResults?.[3]).toMatchObject({
      publishedAt: '2026-08-04T00:00:00.000Z',
    });
    expect(result.content).toMatch(
      /^Stripe CEO Patrick Collison\n\n## Sources/,
    );
    expect(result.usage).toEqual({ costUsd: 0.005, costUsdDecimal: '0.005' });
  });

  it('falls back to pages marked cited when the answer lists no sources', async () => {
    const data = fixture('search-default');
    delete data.data.answer.sources;
    const result = await search(
      client(async () => response(200, data)).httpClient,
    ).execute('q', { timeout: 10 });
    expect(result.citations.map((citation) => citation.url)).toEqual([
      WIKIPEDIA,
      HTX,
      FORTUNE,
    ]);
    expect(result.searchResults).toHaveLength(5);
  });

  it('treats a search without an answer as search-only', async () => {
    const transport = client(async () => response(200, fixture('search-fast')));
    const result = await search(transport.httpClient, 'fast').execute('q', {
      timeout: 10,
    });
    expect(transport.calls.mock.calls[0]?.[1]?.body).toEqual({
      q: 'q',
      speed: 'fast',
    });
    expect(result.citations).toHaveLength(3);
    expect(result.searchResults).toBeUndefined();
    expect(result.content).toContain(
      "### [CEO Patrick Collison's email to Stripe employees]",
    );
    expect(result.usage).toEqual({ costUsd: 0.001, costUsdDecimal: '0.001' });
  });

  it('fails without a reported cost when SpecStream refuses the call', async () => {
    const result = await search(
      client(async () =>
        response(402, { error: { code: 'insufficient_balance' } }),
      ).httpClient,
    ).execute('q', { timeout: 10 });
    expect(result.error).toContain('API returned 402');
    expect(result.error).toContain('insufficient_balance');
    expect(result.usage).toBeUndefined();
  });
});

describe('SpecStream Research', () => {
  it('submits the report depth with an idempotency key from the attempt', async () => {
    const transport = client(async () =>
      response(202, fixture('research-start')),
    );
    const handle = await research(transport.httpClient, 'deep').submit('q', {
      timeout: 10,
      submissionId: 'attempt-1',
    });
    expect(transport.calls).toHaveBeenCalledWith(
      'https://api.specstream.ai/v1/research',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Bearer synthetic-key' },
        body: { input: 'q', depth: 'deep' },
        retry: expect.objectContaining({
          mode: 'idempotent',
          idempotencyKey: 'librarium-attempt-1',
        }),
      }),
    );
    expect(handle).toMatchObject({
      taskId: 'rr_3086314730dcbf7de33a19d3',
      status: 'pending',
      providerStatus: 'queued',
      submittedAt: Date.parse('2026-12-16T01:47:45.399421Z'),
    });
  });

  it('defaults the report depth to standard', async () => {
    const transport = client(async () =>
      response(202, fixture('research-start')),
    );
    await research(transport.httpClient).submit('q', { timeout: 10 });
    expect(transport.calls.mock.calls[0]?.[1]?.body).toEqual({
      input: 'q',
      depth: 'standard',
    });
  });

  it('resumes a serialized handle and maps the completed report', async () => {
    const submitted = await research(
      client(async () => response(202, fixture('research-start'))).httpClient,
    ).submit('q', { timeout: 10 });
    const handle = JSON.parse(JSON.stringify(submitted));
    const transport = client(async () => response(200, completedReport));
    const resumed = research(transport.httpClient, 'deep');
    await expect(resumed.poll(handle)).resolves.toEqual({
      status: 'completed',
      rawStatus: 'completed',
    });
    const result = await resumed.retrieve(handle);
    expect(transport.calls.mock.calls[0]?.[0]).toBe(
      'https://api.specstream.ai/v1/research/rr_3086314730dcbf7de33a19d3',
    );
    expect(result.error).toBeUndefined();
    expect(result.content).toBe(completedReport.data.report.content);
    expect(result.citations.map((citation) => citation.url)).toEqual([
      'https://example.com/sand-dollar',
      'https://example.com/enaira',
    ]);
    expect(result.citations[0]).toMatchObject({
      snippet: 'launched in October 2020',
    });
    expect(result.searchResults?.map((item) => item.url)).toEqual([
      'https://example.com/sand-dollar',
      'https://example.com/enaira',
      'https://example.com/unused',
    ]);
    expect(result.usage).toEqual({ costUsd: 0.3, costUsdDecimal: '0.3' });
    expect(result.durationMs).toBe(300_000);
  });

  it('maps a failed report to an error with its code, message and zero cost', async () => {
    const provider = research(
      client(async () => response(200, fixture('research-failed'))).httpClient,
    );
    const handle = {
      provider: 'specstream-research',
      taskId: 'rr_3086314730dcbf7de33a19d3',
      query: 'q',
      submittedAt: 0,
      status: 'pending' as const,
    };
    const polled = await provider.poll(handle);
    expect(polled).toMatchObject({
      status: 'failed',
      rawStatus: 'failed',
      failureDiagnostic: { kind: 'provider' },
      usage: { costUsd: 0, costUsdDecimal: '0' },
    });
    expect(polled.message).toBe(
      'SpecStream research failed (internal_error): ModelError',
    );
    const retrieved = await provider.retrieve(handle);
    expect(retrieved.error).toBe(
      'SpecStream research failed (internal_error): ModelError',
    );
    expect(retrieved.usage).toEqual({ costUsd: 0, costUsdDecimal: '0' });
  });

  it('fails closed when polling returns another report', async () => {
    const other = structuredClone(completedReport);
    other.data.id = 'rr_other';
    const provider = research(
      client(async () => response(200, other)).httpClient,
    );
    await expect(
      provider.poll({
        provider: 'specstream-research',
        taskId: 'rr_3086314730dcbf7de33a19d3',
        query: 'q',
        submittedAt: 0,
        status: 'pending',
      }),
    ).rejects.toThrow('identity changed');
  });
});

describe('SpecStream through the public Run', () => {
  it('sends speed to search and records the exact reported cost', async () => {
    const bodies: unknown[] = [];
    const librarium = createLibrarium({
      env,
      httpClient: async (_url, options) => {
        bodies.push(options?.body);
        return response(200, fixture('search-fast')) as never;
      },
    });
    const run = await librarium.research('Who is the CEO of Stripe?', {
      only: ['specstream'],
      options: { specstream: { speed: 'fast', report_depth: 'deep' } },
    });
    expect(bodies).toEqual([{ q: 'Who is the CEO of Stripe?', speed: 'fast' }]);
    const [result] = run.results;
    expect(result.status).toBe('done');
    expect(result.citations).toHaveLength(3);
    expect(result.search_results).toBeUndefined();
    expect(result.cost).toMatchObject({
      estimated: '0.001',
      reported: '0.001',
    });
  });

  it('keeps an answered search answer, citations and search results', async () => {
    const librarium = createLibrarium({
      env,
      httpClient: async () => response(200, fixture('search-default')) as never,
    });
    const run = await librarium.research('Who is the CEO of Stripe?', {
      only: ['specstream'],
    });
    const [result] = run.results;
    expect(result.answer).toContain('Stripe CEO Patrick Collison');
    expect(result.citations.map((citation) => citation.url)).toEqual([
      HTX,
      CNBC,
      WIKIPEDIA,
      CLAY,
    ]);
    expect(result.search_results).toHaveLength(5);
    expect(result.cost).toMatchObject({
      estimated: '0.005',
      reported: '0.005',
    });
  });

  it('budgets each report depth from the pricing snapshot', async () => {
    const librarium = createLibrarium({ env });
    for (const [depth, estimated] of [
      ['quick', '0.1'],
      ['standard', '0.3'],
      ['deep', '1'],
    ] as const) {
      const plan = await librarium.research('q', {
        depth: 'deep',
        only: ['specstream'],
        options: { specstream: { report_depth: depth } },
        dryRun: true,
      });
      expect(plan.cost.estimated).toBe(estimated);
    }
    const capped = await librarium.research('q', {
      depth: 'deep',
      only: ['specstream'],
      options: { specstream: { report_depth: 'deep' } },
      maxCost: '0.5',
      dryRun: true,
    });
    expect(capped.skipped).toEqual([
      { source: 'specstream', reason: 'over_budget' },
    ]);
  });

  it('resumes a stored report from its durable handle', async () => {
    const store = new MemoryRunStore();
    const handleKey = new Uint8Array(32).fill(3);
    const bodies: unknown[] = [];
    const first = createLibrarium({
      store,
      handleKey,
      env,
      httpClient: async (_url, options) => {
        if (options?.method === 'POST') {
          bodies.push(options.body);
          return response(202, fixture('research-start')) as never;
        }
        return response(200, {
          data: { ...fixture('research-start').data, status: 'running' },
        }) as never;
      },
    });
    const run = await first.research('q', {
      depth: 'deep',
      only: ['specstream'],
      options: { specstream: { report_depth: 'deep' } },
      wait: false,
    });
    await expect
      .poll(async () => (await store.get(run.id))?.state.handles)
      .toHaveProperty('specstream');
    expect(bodies).toEqual([{ input: 'q', depth: 'deep' }]);
    const urls: string[] = [];
    const second = createLibrarium({
      store,
      handleKey,
      env,
      httpClient: async (url) => {
        urls.push(url);
        return response(200, completedReport) as never;
      },
    });
    const done = await second.get(run.id, { wait: true });
    expect(
      urls.every((url) => url.endsWith('/rr_3086314730dcbf7de33a19d3')),
    ).toBe(true);
    const [result] = done?.results ?? [];
    expect(result).toMatchObject({
      status: 'done',
      answer: completedReport.data.report.content,
      cost: { estimated: '1', reported: '0.3' },
    });
    expect(result.citations).toHaveLength(2);
    expect(result.search_results).toHaveLength(3);
  });
});
