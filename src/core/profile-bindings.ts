import type { z } from 'zod';
import { PARALLEL_RESEARCH_PROCESSORS } from '../adapters/parallel-options.js';
import { OpaqueIdSchema } from '../contracts/common.js';
import type { Corpus, ExecutionProfile } from '../contracts/domain/index.js';
import { INTERNAL_ADAPTER_ID_SET } from '../internal-adapter-ids.js';
import { normalizedPerplexityAgentUnderlyingModel } from './perplexity-agent-target.js';
import { getBuiltinProviderDefinition } from './provider-descriptor.js';
import {
  catalogProfileKey,
  declaredExecutionProfile,
  type ExecutableProfileDeclaration,
} from './provider-profiles.js';

/**
 * The provider configuration a binding resolves against.
 *
 * This is the v1 `ProviderConfig` shape, narrowed to the two fields that decide
 * the executable strategy. `model` is deliberately top-level rather than an
 * option: `src/adapters/provider-descriptors.ts` reads `providerConfig.model`
 * for every model-configurable adapter, so that is the identifier the adapter
 * actually sends. `options` stays behind `options_schema` and is never widened
 * here.
 */
export interface ProfileBindingConfig {
  readonly model?: string;
  readonly options?: unknown;
}

/**
 * One implemented declaration binds to exactly one adapter strategy. The
 * binding turns a validated configuration into the single exact execution
 * profile that will run. Pricing is resolved separately from the reviewed
 * pricing snapshot so there is only one quote authority.
 *
 * The record itself is shallow-frozen: metadata cannot be reassigned after
 * construction, while the shared zod schema and the resolver closure are kept
 * by reference rather than recursively frozen.
 */
export interface ProfileBinding {
  readonly provider_id: string;
  readonly profile_id: string;
  readonly adapter_id: string;
  readonly binding_id: string;
  readonly options_schema: z.ZodTypeAny;
  /** Validates a top-level v1/v2 model override before adapter construction. */
  validateModel(model?: string): void;
  resolve(config?: ProfileBindingConfig): {
    readonly profile: ExecutionProfile;
  };
}

export class ProfileBindingError extends Error {}

/** A stable, path-independent diagnostic from the shared target policy. */
export class TargetSelectionError extends ProfileBindingError {
  constructor(
    readonly code:
      | 'config_model_not_configurable'
      | 'config_model_not_allowed'
      | 'config_model_invalid',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Exact reviewed models which preserve each provider's dedicated tool contract.
 *
 * These lists are intentionally small. A provider may add a model only after a
 * reviewed compatibility change; a prefix or family match would silently turn
 * an unsupported configuration into a paid request.
 */
const MODEL_OVERRIDE_ALLOWLISTS: Readonly<Record<string, ReadonlySet<string>>> =
  {
    'gemini-grounded': new Set([
      'gemini-3.8-flash',
      'gemini-2.5-flash',
      'gemini-2.5-pro',
    ]),
    'openrouter-online': new Set([
      'openai/gpt-6-luna',
      'openai/gpt-4o-mini',
      'openai/gpt-4o',
    ]),
    // Every processor Parallel lists; it delisted the -fast processors.
    'parallel-research': new Set(PARALLEL_RESEARCH_PROCESSORS),
  };

function normalizedConfiguredModel(
  model: string | undefined,
): string | undefined {
  const normalized = model?.trim();
  return normalized || undefined;
}

function executableConfiguredModel(
  adapterId: string,
  model: string | undefined,
): string | undefined {
  return adapterId === 'perplexity-deep-research'
    ? normalizedPerplexityAgentUnderlyingModel(model)
    : normalizedConfiguredModel(model);
}

/**
 * Apply the one model-selection policy shared by catalog resolution and both
 * configuration ingress paths. It deliberately validates only a selected
 * model. Omission and whitespace preserve the declared/provider-owned target.
 */
function validateConfiguredModel(
  profile: ExecutionProfile,
  adapterId: string,
  model: string | undefined,
): void {
  const configured = executableConfiguredModel(adapterId, model);
  if (!configured) return;

  // Valyu chooses its documented research preset through validated provider
  // options. A top-level model override cannot be serialized by its adapter.
  if (adapterId === 'valyu-research') {
    throw new TargetSelectionError(
      'config_model_not_configurable',
      'Valyu research presets must be selected with the mode option.',
    );
  }
  // SpecStream speed and report depth are catalog options, not models.
  if (
    adapterId === 'specstream-search' ||
    adapterId === 'specstream-research'
  ) {
    throw new TargetSelectionError(
      'config_model_not_configurable',
      'SpecStream tiers must be selected with the speed or report_depth option.',
    );
  }
  // You.com research_effort is the priced preset; the adapter sends no model.
  if (adapterId === 'you-research-background') {
    throw new TargetSelectionError(
      'config_model_not_configurable',
      'You.com research effort must be selected with the researchEffort option.',
    );
  }

  const target = profile.identity.target;
  const slot =
    target.primary.model_selection === 'configurable'
      ? target.primary
      : target.primary.kind !== 'model' &&
          target.underlying?.model_selection === 'provider_managed'
        ? target.underlying
        : undefined;
  if (!slot) {
    throw new TargetSelectionError(
      'config_model_not_configurable',
      'This provider profile does not support selecting a different model.',
    );
  }

  const parsed = OpaqueIdSchema.safeParse(configured);
  if (!parsed.success) {
    throw new TargetSelectionError(
      'config_model_invalid',
      parsed.error.issues[0]?.message ?? 'Invalid model identifier.',
    );
  }

  const allowlist = MODEL_OVERRIDE_ALLOWLISTS[adapterId];
  if (allowlist && !allowlist.has(parsed.data)) {
    throw new TargetSelectionError(
      'config_model_not_allowed',
      `The configured model is not supported by ${adapterId}; choose a reviewed compatible model.`,
    );
  }
}

interface BindingInput {
  readonly provider_id: string;
  readonly declaration: ExecutableProfileDeclaration;
  readonly adapter_id: string;
  readonly binding_id?: string;
  /** Rewrites the declared profile from validated options, when configurable. */
  readonly project?: (
    profile: ExecutionProfile,
    options: Record<string, unknown>,
  ) => ExecutionProfile;
}

function bindingOptionsSchema(adapterId: string): z.ZodTypeAny {
  const definition = getBuiltinProviderDefinition(adapterId);
  if (!definition) {
    throw new ProfileBindingError(
      `Profile binding references an unknown adapter: ${adapterId}`,
    );
  }
  return definition.optionsSchema;
}

/**
 * Project the configured target identifier into a `configurable` primary slot.
 *
 * Only a `configurable` declaration may be overridden: `fixed`,
 * `provider_managed`, and `not_applicable` targets describe what the adapter
 * does regardless of configuration, so they are returned untouched. A blank or
 * whitespace-only value resolves to the declared default, exactly as every
 * adapter's `options.model?.trim() || DEFAULT` does, and a value the contract
 * cannot carry as an identifier is rejected so the profile is reported as
 * misconfigured rather than resolved to something the adapter would not send.
 */
function configuredTargetProjection(
  profile: ExecutionProfile,
  adapterId: string,
  configuredModel: string | undefined,
): ExecutionProfile {
  validateConfiguredModel(profile, adapterId, configuredModel);
  const targetId = executableConfiguredModel(adapterId, configuredModel);
  if (!targetId) return profile;

  const target = profile.identity.target;
  const primary = target.primary;
  if (primary.model_selection === 'configurable') {
    if (targetId === primary.target_id) return profile;
    return {
      ...profile,
      identity: {
        ...profile.identity,
        target: {
          ...target,
          primary: { ...primary, target_id: targetId },
        },
      },
    };
  }

  const underlying = target.underlying;
  if (
    primary.kind === 'model' ||
    underlying?.model_selection !== 'provider_managed'
  ) {
    return profile;
  }

  return {
    ...profile,
    identity: {
      ...profile.identity,
      target: {
        ...target,
        underlying: {
          model_selection: 'configurable',
          kind: 'model',
          target_id: targetId,
        },
      },
    },
  };
}

function bind(input: BindingInput): ProfileBinding {
  const optionsSchema = bindingOptionsSchema(input.adapter_id);
  const declared = declaredExecutionProfile(
    input.provider_id,
    input.declaration,
  );
  return Object.freeze({
    provider_id: input.provider_id,
    profile_id: input.declaration.profile_id,
    adapter_id: input.adapter_id,
    binding_id:
      input.binding_id ??
      `${input.provider_id}.${input.declaration.profile_id}.${input.adapter_id}`,
    options_schema: optionsSchema,
    validateModel(model?: string) {
      validateConfiguredModel(declared, input.adapter_id, model);
    },
    resolve(config?: ProfileBindingConfig) {
      const parsed = optionsSchema.safeParse(config?.options ?? {});
      if (!parsed.success) {
        throw new ProfileBindingError(
          parsed.error.issues
            .map(
              (issue) =>
                `${issue.path.join('.') || '(root)'}: ${issue.message}`,
            )
            .join('; '),
        );
      }
      const options = (parsed.data ?? {}) as Record<string, unknown>;
      const projected = input.project
        ? input.project(declared, options)
        : declared;
      // The configured identifier is applied last so an options-driven strategy
      // change (web search off, widened corpora) never discards it.
      const profile = configuredTargetProjection(
        projected,
        input.adapter_id,
        config?.model,
      );
      return { profile };
    },
  });
}

/**
 * A chat profile whose web search is switched off is a different executable
 * strategy, not a grounded profile with a flag flipped. It resolves to a
 * distinct `model_answer / none / [] / model_only` profile.
 */
function chatWebSearchProjection(
  profile: ExecutionProfile,
  options: Record<string, unknown>,
): ExecutionProfile {
  if (options.webSearch !== false) return profile;
  const { grounding_policy: _dropped, ...rest } = profile;
  return {
    ...rest,
    result_kind: 'model_answer',
    grounding_policy: 'none',
    corpora: [],
    retrieval_method: 'model_only',
  };
}

/** Firecrawl widens its corpora only when the configuration proves it. */
function firecrawlSourcesProjection(
  profile: ExecutionProfile,
  options: Record<string, unknown>,
): ExecutionProfile {
  const sources = options.sources;
  if (!Array.isArray(sources) || sources.length === 0) return profile;
  const corpora: Corpus[] = [];
  for (const source of sources) {
    if (source === 'web' && !corpora.includes('web')) corpora.push('web');
    if (source === 'news' && !corpora.includes('news')) corpora.push('news');
  }
  return corpora.length > 0 ? { ...profile, corpora } : profile;
}

export interface AdapterProfileBinding {
  readonly adapter_id: string;
  readonly provider_id: string;
  readonly profile_id: string;
}

interface BindingSpec extends AdapterProfileBinding {
  readonly project?: BindingInput['project'];
}

function parallelResearchTargetProjection(
  profile: ExecutionProfile,
  options: Record<string, unknown>,
): ExecutionProfile {
  const processor = options.processor;
  if (typeof processor !== 'string') return profile;
  return {
    ...profile,
    identity: {
      ...profile.identity,
      target: {
        ...profile.identity.target,
        primary: {
          model_selection: 'configurable',
          kind: 'preset',
          target_id: processor,
        },
      },
    },
  };
}

/** Valyu search corpus follows the validated search type and fast-mode rules. */
function valyuSearchProjection(
  profile: ExecutionProfile,
  options: Record<string, unknown>,
): ExecutionProfile {
  const configuredSearchType = options.searchType;
  const searchType =
    options.fastMode === true && configuredSearchType !== 'news'
      ? 'web'
      : configuredSearchType;
  const corpora: Corpus[] =
    searchType === 'web'
      ? ['web']
      : searchType === 'news'
        ? ['news']
        : searchType === 'proprietary'
          ? ['specialized']
          : ['web', 'specialized'];
  return { ...profile, corpora };
}

/** Valyu research mode and search backend are exact configured strategies. */
function valyuResearchProjection(
  profile: ExecutionProfile,
  options: Record<string, unknown>,
): ExecutionProfile {
  const mode = typeof options.mode === 'string' ? options.mode : 'standard';
  const nested =
    options.search && typeof options.search === 'object'
      ? (options.search as Record<string, unknown>)
      : undefined;
  const searchType = nested?.searchType;
  const corpora: Corpus[] =
    searchType === 'web'
      ? ['web']
      : searchType === 'proprietary'
        ? ['specialized']
        : ['web', 'specialized'];
  return {
    ...profile,
    corpora,
    identity: {
      ...profile.identity,
      target: {
        ...profile.identity.target,
        primary: {
          model_selection: 'configurable',
          kind: 'preset',
          target_id: mode,
        },
      },
    },
  };
}

/** A configurable preset target set to the exact tier the adapter sends. */
function presetTarget(
  profile: ExecutionProfile,
  targetId: string,
): ExecutionProfile {
  return {
    ...profile,
    identity: {
      ...profile.identity,
      target: {
        ...profile.identity.target,
        primary: {
          model_selection: 'configurable',
          kind: 'preset',
          target_id: targetId,
        },
      },
    },
  };
}

/** SpecStream fast search never extracts an answer: it is search-only. */
function specStreamSearchProjection(
  profile: ExecutionProfile,
  options: Record<string, unknown>,
): ExecutionProfile {
  if (options.speed !== 'fast') return profile;
  const { grounding_policy: _dropped, ...rest } = profile;
  return presetTarget({ ...rest, result_kind: 'search_results' }, 'fast');
}

/** SpecStream report depth is the exact fixed-price tier the adapter sends. */
function specStreamResearchProjection(
  profile: ExecutionProfile,
  options: Record<string, unknown>,
): ExecutionProfile {
  return presetTarget(
    profile,
    typeof options.depth === 'string' ? options.depth : 'standard',
  );
}

/** You.com research_effort is the exact priced tier the adapter sends. */
function youResearchEffortProjection(
  profile: ExecutionProfile,
  options: Record<string, unknown>,
): ExecutionProfile {
  const effort =
    typeof options.researchEffort === 'string'
      ? options.researchEffort
      : 'standard';
  return {
    ...profile,
    identity: {
      ...profile.identity,
      target: {
        ...profile.identity.target,
        primary: {
          model_selection: 'configurable',
          kind: 'preset',
          target_id: effort,
        },
      },
    },
  };
}

/**
 * Every implemented declaration appears here exactly once. Missing, duplicate,
 * and orphan bindings all fail deterministically at catalog construction.
 */
export const BUILTIN_PROFILE_BINDING_SPECS: readonly BindingSpec[] = [
  {
    provider_id: 'parallel',
    profile_id: 'research',
    adapter_id: 'parallel-research',
    project: parallelResearchTargetProjection,
  },
  {
    provider_id: 'parallel',
    profile_id: 'search',
    adapter_id: 'parallel-search',
  },
  {
    provider_id: 'parallel',
    profile_id: 'turbo',
    adapter_id: 'parallel-turbo',
  },
  {
    provider_id: 'perplexity-sonar-deep',
    profile_id: 'research',
    adapter_id: 'perplexity-sonar-deep',
  },
  {
    provider_id: 'perplexity-deep-research',
    profile_id: 'research',
    adapter_id: 'perplexity-deep-research',
  },
  {
    provider_id: 'openai-research',
    profile_id: 'research',
    adapter_id: 'openai-research',
  },
  {
    provider_id: 'gemini-deep',
    profile_id: 'research',
    adapter_id: 'gemini-deep',
  },
  {
    provider_id: 'perplexity-sonar-pro',
    profile_id: 'grounded',
    adapter_id: 'perplexity-sonar-pro',
  },
  {
    provider_id: 'gemini-grounded',
    profile_id: 'grounded',
    adapter_id: 'gemini-grounded',
  },
  { provider_id: 'grok', profile_id: 'web', adapter_id: 'grok' },
  { provider_id: 'grok-x-only', profile_id: 'x', adapter_id: 'grok-x-only' },
  {
    provider_id: 'grok-combined',
    profile_id: 'combined',
    adapter_id: 'grok-combined',
  },
  {
    provider_id: 'openrouter',
    profile_id: 'grounded',
    adapter_id: 'openrouter-online',
  },
  {
    provider_id: 'brave-answers',
    profile_id: 'grounded',
    adapter_id: 'brave-answers',
  },
  {
    provider_id: 'you-research',
    profile_id: 'grounded',
    adapter_id: 'you-research',
  },
  {
    provider_id: 'you-research',
    profile_id: 'research',
    adapter_id: 'you-research-background',
    project: youResearchEffortProjection,
  },
  {
    provider_id: 'you-answer',
    profile_id: 'grounded',
    adapter_id: 'you-answer',
  },
  {
    provider_id: 'kagi-fastgpt',
    profile_id: 'grounded',
    adapter_id: 'kagi-fastgpt',
  },
  { provider_id: 'exa', profile_id: 'search', adapter_id: 'exa' },
  {
    provider_id: 'exa',
    profile_id: 'research',
    adapter_id: 'exa-research',
  },
  {
    provider_id: 'perplexity-search',
    profile_id: 'search',
    adapter_id: 'perplexity-search',
  },
  {
    provider_id: 'brave-search',
    profile_id: 'search',
    adapter_id: 'brave-search',
  },
  {
    provider_id: 'jina-search',
    profile_id: 'search',
    adapter_id: 'jina-search',
  },
  {
    provider_id: 'keenable',
    profile_id: 'search',
    adapter_id: 'keenable-search',
  },
  {
    provider_id: 'firecrawl-search',
    profile_id: 'search',
    adapter_id: 'firecrawl-search',
    project: firecrawlSourcesProjection,
  },
  { provider_id: 'searchapi', profile_id: 'search', adapter_id: 'searchapi' },
  { provider_id: 'serpapi', profile_id: 'search', adapter_id: 'serpapi' },
  {
    provider_id: 'serpbase',
    profile_id: 'search',
    adapter_id: 'serpbase-search',
  },
  {
    provider_id: 'serpbase',
    profile_id: 'news',
    adapter_id: 'serpbase-news',
  },
  {
    provider_id: 'serply',
    profile_id: 'search',
    adapter_id: 'serply-search',
  },
  { provider_id: 'tavily', profile_id: 'search', adapter_id: 'tavily' },
  {
    provider_id: 'valyu',
    profile_id: 'search',
    adapter_id: 'valyu-search',
    project: valyuSearchProjection,
  },
  {
    provider_id: 'valyu',
    profile_id: 'research',
    adapter_id: 'valyu-research',
    project: valyuResearchProjection,
  },
  {
    provider_id: 'specstream',
    profile_id: 'search',
    adapter_id: 'specstream-search',
    project: specStreamSearchProjection,
  },
  {
    provider_id: 'specstream',
    profile_id: 'research',
    adapter_id: 'specstream-research',
    project: specStreamResearchProjection,
  },
  {
    provider_id: 'searchapi-chatgpt',
    profile_id: 'surface',
    adapter_id: 'searchapi-chatgpt',
  },
  {
    provider_id: 'searchapi-gemini',
    profile_id: 'surface',
    adapter_id: 'searchapi-gemini',
  },
  {
    provider_id: 'searchapi-google-ai-mode',
    profile_id: 'surface',
    adapter_id: 'searchapi-google-ai-mode',
  },
  {
    provider_id: 'searchapi-bing-copilot',
    profile_id: 'surface',
    adapter_id: 'searchapi-bing-copilot',
  },
  {
    provider_id: 'searchapi-google-ai-overview',
    profile_id: 'surface',
    adapter_id: 'searchapi-google-ai-overview',
  },
  ...['chatgpt', 'gemini', 'google-ai-mode'].flatMap((surface) => [
    {
      provider_id: `dataforseo-${surface}`,
      profile_id: 'standard',
      adapter_id: `dataforseo-${surface}`,
    },
    {
      provider_id: `dataforseo-${surface}`,
      profile_id: 'live',
      adapter_id: `dataforseo-${surface}-live`,
    },
  ]),
  ...['chatgpt', 'claude', 'perplexity', 'gemini'].map((platform) => ({
    provider_id: `dataforseo-llm-${platform}`,
    profile_id: 'live',
    adapter_id: `dataforseo-llm-${platform}`,
  })),
  ...[
    'chatgpt',
    'gemini',
    'google-ai-mode',
    'google-ai-overview',
    'bing-ai-mode',
    'meta-ai',
  ].flatMap((surface) => [
    {
      provider_id: `cloro-${surface}`,
      profile_id: 'standard',
      adapter_id: `cloro-${surface}`,
    },
    {
      provider_id: `cloro-${surface}`,
      profile_id: 'live',
      adapter_id: `cloro-${surface}-live`,
    },
  ]),
  {
    provider_id: 'cloro-google',
    profile_id: 'search',
    adapter_id: 'cloro-google-search',
  },
  {
    provider_id: 'cloro-google',
    profile_id: 'news',
    adapter_id: 'cloro-google-news',
  },
  {
    provider_id: 'cloro-bing',
    profile_id: 'search',
    adapter_id: 'cloro-bing-search',
  },
  {
    provider_id: 'claude',
    profile_id: 'chat',
    adapter_id: 'claude',
    project: chatWebSearchProjection,
  },
  {
    provider_id: 'openai-chat',
    profile_id: 'chat',
    adapter_id: 'openai-chat',
    project: chatWebSearchProjection,
  },
  {
    provider_id: 'gemini-chat',
    profile_id: 'chat',
    adapter_id: 'gemini-chat',
    project: chatWebSearchProjection,
  },
  {
    provider_id: 'openrouter',
    profile_id: 'chat',
    adapter_id: 'openrouter-chat',
    project: chatWebSearchProjection,
  },
];

/**
 * Resolve one v1 adapter id to its exact catalog identity.
 *
 * Provider configuration is keyed by adapter id, while the v2 catalog is
 * keyed by provider/profile. Keeping this small validated bridge here avoids
 * callers accidentally treating an alias as a provider id (notably the two
 * distinct OpenRouter strategies).
 */
export function adapterProfileBinding(
  adapterId: string,
  specs: readonly AdapterProfileBinding[] = BUILTIN_PROFILE_BINDING_SPECS,
): AdapterProfileBinding | undefined {
  if (INTERNAL_ADAPTER_ID_SET.has(adapterId)) return undefined;
  const matches = specs.filter((spec) => spec.adapter_id === adapterId);
  if (matches.length > 1) {
    throw new ProfileBindingError(
      `Adapter id has more than one exact profile binding: ${adapterId}`,
    );
  }
  const match = matches[0];
  return match
    ? Object.freeze({
        adapter_id: match.adapter_id,
        provider_id: match.provider_id,
        profile_id: match.profile_id,
      })
    : undefined;
}

/** Validate and materialize the complete adapter-id binding matrix. */
export function adapterProfileBindings(
  specs: readonly AdapterProfileBinding[] = BUILTIN_PROFILE_BINDING_SPECS,
): ReadonlyMap<string, AdapterProfileBinding> {
  const bindings = new Map<string, AdapterProfileBinding>();
  for (const spec of specs) {
    if (INTERNAL_ADAPTER_ID_SET.has(spec.adapter_id)) continue;
    if (bindings.has(spec.adapter_id)) {
      throw new ProfileBindingError(
        `Adapter id has more than one exact profile binding: ${spec.adapter_id}`,
      );
    }
    bindings.set(
      spec.adapter_id,
      Object.freeze({
        adapter_id: spec.adapter_id,
        provider_id: spec.provider_id,
        profile_id: spec.profile_id,
      }),
    );
  }
  return bindings;
}

/** All exact execution bindings, including private background strategies. */
export function executionAdapterProfileBindings(
  specs: readonly AdapterProfileBinding[] = BUILTIN_PROFILE_BINDING_SPECS,
): ReadonlyMap<string, AdapterProfileBinding> {
  const bindings = new Map<string, AdapterProfileBinding>();
  for (const spec of specs) {
    if (bindings.has(spec.adapter_id)) {
      throw new ProfileBindingError(
        `Adapter id has more than one exact profile binding: ${spec.adapter_id}`,
      );
    }
    bindings.set(
      spec.adapter_id,
      Object.freeze({
        adapter_id: spec.adapter_id,
        provider_id: spec.provider_id,
        profile_id: spec.profile_id,
      }),
    );
  }
  return bindings;
}

export function buildProfileBindings(
  declarationsByKey: ReadonlyMap<string, ExecutableProfileDeclaration>,
  specs: readonly BindingSpec[] = BUILTIN_PROFILE_BINDING_SPECS,
): Map<string, ProfileBinding> {
  const bindings = new Map<string, ProfileBinding>();
  for (const spec of specs) {
    const key = catalogProfileKey(spec.provider_id, spec.profile_id);
    const declaration = declarationsByKey.get(key);
    if (!declaration) {
      throw new ProfileBindingError(
        `Profile binding has no catalog declaration: ${key}`,
      );
    }
    if (declaration.status !== 'implemented') {
      throw new ProfileBindingError(
        `Planned profile declarations must not be bound: ${key}`,
      );
    }
    if (bindings.has(key)) {
      throw new ProfileBindingError(
        `Profile declaration has more than one binding: ${key}`,
      );
    }
    bindings.set(
      key,
      bind({
        provider_id: spec.provider_id,
        declaration,
        adapter_id: spec.adapter_id,
        ...(spec.project && { project: spec.project }),
      }),
    );
  }
  return bindings;
}
