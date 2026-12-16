import { afterEach, expect, it, vi } from 'vitest';
import { MonidProvider } from '../../src/adapters/monid.js';
import type { HttpClient } from '../../src/core/http-client.js';
import { createLibrarium } from '../../src/run-node-entry.js';

function response<T>(status: number, data: T) {
  return { status, data, statusText: '', headers: {}, durationMs: 0 };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('runs an explicitly selected search with only the Monid key', async () => {
  vi.stubEnv('MONID_API_KEY', 'test-monid-key');
  const httpClient = vi.fn<HttpClient>().mockResolvedValue(
    response(200, {
      status: 'COMPLETED',
      output: {
        results: [
          { title: 'Example', url: 'https://example.com/', text: 'A snippet' },
        ],
      },
    }),
  );
  const client = createLibrarium({
    env: { MONID_API_KEY: process.env.MONID_API_KEY },
    config: { version: 3, runs: { store: 'memory' } },
    handleKey: new Uint8Array(32).fill(1),
    httpClient,
  });
  const run = await client.research('search terms', { only: ['monid'] });
  expect(httpClient).toHaveBeenCalledExactlyOnceWith(
    'https://api.monid.ai/v1/run',
    expect.objectContaining({
      method: 'POST',
      headers: { Authorization: 'Bearer test-monid-key' },
      body: {
        provider: 'everyinfra',
        endpoint: '/web/search',
        input: { body: { keyword: 'search terms' } },
      },
    }),
  );
  expect(run.results).toMatchObject([
    {
      source: 'monid',
      status: 'done',
      citations: [{ title: 'Example', url: 'https://example.com/' }],
      search_results: [
        {
          title: 'Example',
          url: 'https://example.com/',
          snippet: 'A snippet',
          published_at: null,
        },
      ],
    },
  ]);
});

it.each([undefined, 'test-monid-key'])(
  'keeps implicit selection on existing sources with Monid key %s',
  async (key) => {
    vi.stubEnv('MONID_API_KEY', key);
    const client = createLibrarium({
      config: { version: 3, runs: { store: 'memory' } },
      env: {
        BRAVE_ANSWERS_API_KEY: 'test-brave-key',
        MONID_API_KEY: process.env.MONID_API_KEY,
      },
      handleKey: new Uint8Array(32).fill(1),
    });
    const run = await client.research('query', { dryRun: true });
    expect(run.results.map(({ source }) => source)).toEqual(['brave']);
    expect(client.sources().some(({ id }) => id === 'monid')).toBe(!!key);
  },
);

it('formats a vendor error carried by a completed Monid run', async () => {
  const provider = new MonidProvider({
    credentials: { env: { MONID_API_KEY: 'test-monid-key' } },
    httpClient: vi.fn<HttpClient>().mockResolvedValue(
      response(200, {
        status: 'COMPLETED',
        providerResponse: { httpStatus: 404, error: { message: 'No match' } },
      }),
    ),
  });
  await expect(
    provider.execute('query', { timeout: 10 }),
  ).resolves.toMatchObject({
    content: '',
    citations: [],
    error: 'API returned 404: {"message":"No match"}',
  });
});

it('polls using the submitted run ID even when a poll omits it', async () => {
  vi.useFakeTimers();
  const httpClient = vi
    .fn<HttpClient>()
    .mockResolvedValueOnce(response(202, { runId: 'run-1' }))
    .mockResolvedValueOnce(response(200, { status: 'RUNNING' }))
    .mockResolvedValueOnce(response(200, { status: 'COMPLETED', output: [] }));
  const provider = new MonidProvider({
    credentials: { env: { MONID_API_KEY: 'test-monid-key' } },
    httpClient,
  });
  const pending = provider.execute('query', { timeout: 10 });
  await vi.advanceTimersByTimeAsync(4000);
  await expect(pending).resolves.toMatchObject({
    content: 'No results found.',
    citations: [],
  });
  expect(httpClient.mock.calls.map(([url]) => url)).toEqual([
    'https://api.monid.ai/v1/run',
    'https://api.monid.ai/v1/runs/run-1',
    'https://api.monid.ai/v1/runs/run-1',
  ]);
});
