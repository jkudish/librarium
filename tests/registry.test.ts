import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Provider,
  ProviderOptions,
  ProviderResult,
} from '../src/types.js';

// We need to re-import the module fresh for each test to avoid
// shared state between tests. We use dynamic imports and module invalidation.

// Create a minimal mock provider for testing
function createMockProvider(
  id: string,
  tier: 'deep-research' | 'ai-grounded' | 'raw-search' = 'raw-search',
): Provider {
  return {
    id,
    displayName: `Mock ${id}`,
    tier,
    execution: 'inline',
    envVar: `MOCK_${id.toUpperCase().replace(/-/g, '_')}_KEY`,
    execute: async (
      _query: string,
      _options: ProviderOptions,
    ): Promise<ProviderResult> => ({
      provider: id,
      tier,
      content: 'mock content',
      citations: [],
      durationMs: 100,
    }),
  };
}

describe('registry', () => {
  // We need to isolate the module state between tests
  let registerProvider: typeof import('../src/adapters/index.js').registerProvider;
  let getProvider: typeof import('../src/adapters/index.js').getProvider;
  let getAllProviders: typeof import('../src/adapters/index.js').getAllProviders;
  let getProvidersByTier: typeof import('../src/adapters/index.js').getProvidersByTier;
  let getProviderMeta: typeof import('../src/adapters/index.js').getProviderMeta;
  let initializeProviders: typeof import('../src/adapters/index.js').initializeProviders;

  beforeEach(async () => {
    // Use dynamic import with cache busting by resetting module state
    // Since the Map is module-level, we import fresh
    vi.resetModules();
    const mod = await import('../src/adapters/index.js');
    registerProvider = mod.registerProvider;
    getProvider = mod.getProvider;
    getAllProviders = mod.getAllProviders;
    getProvidersByTier = mod.getProvidersByTier;
    getProviderMeta = mod.getProviderMeta;
    initializeProviders = mod.initializeProviders;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registerProvider adds to registry', () => {
    const provider = createMockProvider('test-provider');
    registerProvider(provider);
    expect(getProvider('test-provider')).toBe(provider);
  });

  it('rejects an incomplete background provider at runtime', () => {
    const provider = {
      ...createMockProvider('incomplete-background', 'deep-research'),
      execution: 'background',
      submit: async () => ({
        provider: 'incomplete-background',
        taskId: 'task',
        query: 'query',
        submittedAt: Date.now(),
        status: 'pending',
      }),
    } as unknown as Provider;

    expect(() => registerProvider(provider)).toThrow(
      'must define submit, poll, and retrieve',
    );
  });

  it('rejects lifecycle hooks on an inline provider at runtime', () => {
    const provider = {
      ...createMockProvider('invalid-inline'),
      submit: async () => ({
        provider: 'invalid-inline',
        taskId: 'task',
        query: 'query',
        submittedAt: Date.now(),
        status: 'pending',
      }),
    } as unknown as Provider;

    expect(() => registerProvider(provider)).toThrow(
      'cannot define submit, poll, or retrieve',
    );
  });

  it('rejects a provider without execute at runtime', () => {
    const provider = {
      id: 'missing-execute',
      displayName: 'Missing Execute',
      tier: 'raw-search',
      execution: 'inline',
      envVar: '',
      requiresApiKey: false,
    } as unknown as Provider;

    expect(() => registerProvider(provider)).toThrow('must define execute');
  });

  it('getProvider returns registered provider', () => {
    const provider = createMockProvider('my-provider');
    registerProvider(provider);
    const result = getProvider('my-provider');
    expect(result).toBeDefined();
    expect(result!.id).toBe('my-provider');
  });

  it('getProvider returns undefined for unknown', () => {
    expect(getProvider('nonexistent-provider')).toBeUndefined();
  });

  it('getAllProviders returns all registered', () => {
    registerProvider(createMockProvider('provider-a'));
    registerProvider(createMockProvider('provider-b'));
    registerProvider(createMockProvider('provider-c'));
    const all = getAllProviders();
    expect(all).toHaveLength(3);
    const ids = all.map((p) => p.id);
    expect(ids).toContain('provider-a');
    expect(ids).toContain('provider-b');
    expect(ids).toContain('provider-c');
  });

  it('getProvidersByTier filters correctly', () => {
    registerProvider(createMockProvider('deep-1', 'deep-research'));
    registerProvider(createMockProvider('ai-1', 'ai-grounded'));
    registerProvider(createMockProvider('raw-1', 'raw-search'));
    registerProvider(createMockProvider('raw-2', 'raw-search'));

    const deepProviders = getProvidersByTier('deep-research');
    expect(deepProviders).toHaveLength(1);
    expect(deepProviders[0].id).toBe('deep-1');

    const rawProviders = getProvidersByTier('raw-search');
    expect(rawProviders).toHaveLength(2);
  });

  it('getProviderMeta returns correct metadata', () => {
    registerProvider(createMockProvider('test-meta', 'ai-grounded'));

    const config = {
      'test-meta': {
        apiKey: 'literal-key',
        enabled: true,
      },
    };

    const meta = getProviderMeta(config);
    expect(meta).toHaveLength(1);
    expect(meta[0].id).toBe('test-meta');
    expect(meta[0].tier).toBe('ai-grounded');
    expect(meta[0].source).toBe('builtin');
    expect(meta[0].enabled).toBe(true);
    expect(meta[0].hasApiKey).toBe(true);
  });

  it('initializeProviders registers all active providers', async () => {
    await initializeProviders();
    const all = getAllProviders();
    expect(all).toHaveLength(67);

    const ids = all.map((p) => p.id);
    expect(ids).toContain('perplexity-sonar-deep');
    expect(ids).toContain('perplexity-deep-research');
    expect(ids).toContain('openai-research');
    expect(ids).not.toContain('openai-deep');
    expect(ids).not.toContain('openai-deep-o3');
    expect(ids).toContain('gemini-deep');
    expect(ids).toContain('gemini-grounded');
    expect(ids).toContain('grok');
    expect(ids).toContain('grok-x-only');
    expect(ids).toContain('grok-combined');
    expect(ids).toContain('openrouter-online');
    expect(ids).toContain('perplexity-sonar-pro');
    expect(ids).toContain('brave-answers');
    expect(ids).toContain('exa');
    expect(ids).toContain('you-research');
    expect(ids).toContain('you-answer');
    expect(ids).toContain('kagi-fastgpt');
    expect(ids).toContain('perplexity-search');
    expect(ids).toContain('brave-search');
    expect(ids).toContain('jina-search');
    expect(ids).toContain('firecrawl-search');
    expect(ids).toContain('searchapi');
    expect(ids).toContain('serpapi');
    expect(ids).toContain('serpbase-search');
    expect(ids).toContain('serpbase-news');
    expect(ids).toContain('serply-search');
    expect(ids).toContain('keenable-search');
    expect(ids).toContain('tavily');
    expect(ids).toContain('claude');
    expect(ids).toContain('openai-chat');
    expect(ids).toContain('gemini-chat');
    expect(ids).toContain('openrouter-chat');
    expect(ids).toContain('searchapi-chatgpt');
    expect(ids).toContain('searchapi-gemini');
    expect(ids).not.toContain('searchapi-perplexity');
    expect(ids).toContain('searchapi-google-ai-mode');
    expect(ids).toContain('searchapi-bing-copilot');
    expect(ids).toContain('searchapi-google-ai-overview');
    expect(ids).toContain('parallel-research');
    expect(ids).not.toContain('parallel-chat');
    expect(ids).toContain('parallel-search');
    expect(ids).toContain('valyu-search');
    expect(ids).toContain('valyu-research');
    expect(ids).toContain('dataforseo-chatgpt');
    expect(ids).toContain('dataforseo-chatgpt-live');
    expect(ids).toContain('dataforseo-gemini');
    expect(ids).toContain('dataforseo-gemini-live');
    expect(ids).toContain('dataforseo-google-ai-mode');
    expect(ids).toContain('dataforseo-google-ai-mode-live');
    expect(ids).toContain('dataforseo-llm-chatgpt');
    expect(ids).toContain('dataforseo-llm-claude');
    expect(ids).toContain('dataforseo-llm-perplexity');
    expect(ids).toContain('dataforseo-llm-gemini');
    expect(ids).toContain('cloro-chatgpt');
    expect(ids).toContain('cloro-chatgpt-live');
    expect(ids).toContain('cloro-gemini');
    expect(ids).toContain('cloro-gemini-live');
    expect(ids).toContain('cloro-google-ai-mode');
    expect(ids).toContain('cloro-google-ai-mode-live');
    expect(ids).toContain('cloro-google-ai-overview');
    expect(ids).toContain('cloro-google-ai-overview-live');
    expect(ids).toContain('cloro-bing-ai-mode');
    expect(ids).toContain('cloro-bing-ai-mode-live');
    expect(ids).toContain('cloro-google-search');
    expect(ids).toContain('cloro-google-news');
    expect(ids).toContain('cloro-meta-ai');
    expect(ids).toContain('cloro-meta-ai-live');
    expect(ids).toContain('cloro-bing-search');
  });

  it('marks only providers with a complete task lifecycle as background', async () => {
    await initializeProviders();

    const background = getAllProviders()
      .filter((provider) => provider.execution === 'background')
      .map((provider) => provider.id)
      .sort();

    expect(background).toEqual([
      'cloro-bing-ai-mode',
      'cloro-chatgpt',
      'cloro-gemini',
      'cloro-google-ai-mode',
      'cloro-google-ai-overview',
      'cloro-meta-ai',
      'dataforseo-chatgpt',
      'dataforseo-gemini',
      'dataforseo-google-ai-mode',
      'gemini-deep',
      'openai-research',
      'parallel-research',
      'perplexity-deep-research',
      'perplexity-sonar-deep',
      'specstream-research',
      'valyu-research',
    ]);
    expect(
      getAllProviders().filter((provider) => provider.execution === 'inline'),
    ).toHaveLength(51);
  });

  it('injects credentials into every background built-in', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'unauthorized' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await initializeProviders({
      credentials: {
        env: {
          GEMINI_API_KEY: 'gemini-sentinel',
          OPENAI_API_KEY: 'openai-sentinel',
          PERPLEXITY_API_KEY: 'perplexity-sentinel',
        },
      },
    });

    const expectedHeaders: Record<string, [string, string]> = {
      'gemini-deep': ['x-goog-api-key', 'gemini-sentinel'],
      'openai-research': ['authorization', 'Bearer openai-sentinel'],
      'perplexity-deep-research': [
        'authorization',
        'Bearer perplexity-sentinel',
      ],
      'perplexity-sonar-deep': ['authorization', 'Bearer perplexity-sentinel'],
    };

    for (const [id, [header, expected]] of Object.entries(expectedHeaders)) {
      fetchMock.mockClear();
      const provider = getProvider(id);
      expect(provider?.execution).toBe('background');
      if (provider?.execution !== 'background') continue;

      await provider.submit('credential check', { timeout: 1 }).catch(() => {});

      expect(fetchMock).toHaveBeenCalledOnce();
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      expect(new Headers(init.headers).get(header)).toBe(expected);
    }
  });

  it('registers llm-tier providers with the llm tier', async () => {
    await initializeProviders();
    for (const id of [
      'claude',
      'openai-chat',
      'gemini-chat',
      'openrouter-chat',
    ]) {
      expect(getProvider(id)?.tier).toBe('llm');
    }
    expect(getProvider('gemini-chat')).toMatchObject({
      model: 'gemini-3.8-flash',
    });
    expect(getProvider('claude')).toMatchObject({
      model: 'claude-sonnet-5-5',
      maxTokens: 64000,
      thinking: 'adaptive',
      effort: 'high',
    });
    expect(getProvider('openrouter-chat')).toMatchObject({
      model: 'openai/gpt-6-luna',
    });
  });

  it('applies model config override to llm-tier providers', async () => {
    await initializeProviders({
      providers: {
        claude: { model: 'claude-opus-4-8' },
        'openai-chat': { model: 'gpt-4o' },
        'gemini-chat': { model: 'gemini-2.0-flash' },
        'openrouter-chat': { model: 'anthropic/claude-3.5-haiku' },
        grok: { model: 'grok-4.3' },
      },
    });
    expect((getProvider('claude') as { model?: string }).model).toBe(
      'claude-opus-4-8',
    );
    expect((getProvider('openai-chat') as { model?: string }).model).toBe(
      'gpt-4o',
    );
    expect((getProvider('gemini-chat') as { model?: string }).model).toBe(
      'gemini-2.0-flash',
    );
    expect((getProvider('openrouter-chat') as { model?: string }).model).toBe(
      'anthropic/claude-3.5-haiku',
    );
    expect((getProvider('grok') as { model?: string }).model).toBe('grok-4.3');
  });

  it('applies Claude response-control options', async () => {
    await initializeProviders({
      providers: {
        claude: {
          options: {
            maxTokens: 24000,
            thinking: 'between_tools',
            effort: 'low',
          },
        },
      },
    });
    expect(getProvider('claude')).toMatchObject({
      maxTokens: 24000,
      thinking: 'between_tools',
      effort: 'low',
    });
  });

  it('enables llm web search by default and allows global/provider overrides', async () => {
    await initializeProviders();
    expect((getProvider('claude') as { webSearch?: boolean }).webSearch).toBe(
      true,
    );
    expect(
      (getProvider('openai-chat') as { webSearch?: boolean }).webSearch,
    ).toBe(true);

    await initializeProviders({
      defaults: {
        outputDir: './agents/librarium',
        maxParallel: 6,
        timeout: 30,
        asyncTimeout: 1800,
        asyncPollInterval: 10,
        mode: 'mixed',
        llmWebSearch: false,
      },
      providers: {
        'openai-chat': { options: { webSearch: true } },
      },
    });
    expect((getProvider('claude') as { webSearch?: boolean }).webSearch).toBe(
      false,
    );
    expect(
      (getProvider('openai-chat') as { webSearch?: boolean }).webSearch,
    ).toBe(true);
  });

  it('initializeProviders applies gemini model config override', async () => {
    await initializeProviders({
      providers: {
        'gemini-deep': {
          model: 'gemini-2.5-pro',
        },
      },
    });

    const gemini = getProvider('gemini-deep');
    expect(gemini).toBeDefined();
    expect((gemini as { model?: string }).model).toBe('gemini-2.5-pro');
  });

  it('skips unsupported target overrides before adapter factory work or fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const pastedSecret = 'sk-live-do-not-log';
    const result = await initializeProviders({
      providers: {
        'gemini-grounded': { model: pastedSecret },
        'openrouter-online': { model: 'openai/gpt-4o' },
      },
    });

    expect(result.warnings).toContainEqual(
      expect.stringContaining('Skipping gemini-grounded'),
    );
    expect(getProvider('gemini-grounded')).toBeUndefined();
    expect(getProvider('openrouter-online')).toBeDefined();
    expect(result.warnings.join('\n')).not.toContain(pastedSecret);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports configured target selection without claiming an observed model', async () => {
    await initializeProviders({
      providers: {
        'perplexity-deep-research': { model: 'openai/gpt-5.6-sol' },
      },
    });
    const meta = getProviderMeta({
      'perplexity-deep-research': {
        enabled: true,
        model: 'openai/gpt-5.6-sol',
      },
    }).find((provider) => provider.id === 'perplexity-deep-research');
    expect(meta?.target).toEqual({
      primary: {
        model_selection: 'fixed',
        kind: 'preset',
        target_id: 'medium',
      },
      underlying: {
        model_selection: 'configurable',
        kind: 'model',
        target_id: 'openai/gpt-5.6-sol',
      },
    });
  });

  it('applies OpenAI research model and research options config', async () => {
    await initializeProviders({
      providers: {
        'openai-research': {
          model: 'gpt-5.6-sol-custom',
          options: { maxToolCalls: 4, returnTokenBudget: 'unlimited' },
        },
      },
    });
    expect(getProvider('openai-research')).toMatchObject({
      id: 'openai-research',
      model: 'gpt-5.6-sol-custom',
      maxToolCalls: 4,
      returnTokenBudget: 'unlimited',
    });
  });

  it('getProvider does not resolve retired provider ids', async () => {
    await initializeProviders();
    expect(getProvider('perplexity-sonar')).toBeUndefined();
    expect(getProvider('perplexity-deep')).toBeUndefined();
    expect(getProvider('openai-deep')).toBeUndefined();
    expect(getProvider('openai-deep-o3')).toBeUndefined();
  });
});
