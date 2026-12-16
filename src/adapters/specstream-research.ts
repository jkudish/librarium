import { OpaqueIdSchema } from '../contracts/common.js';
import {
  diagnosticForSubmissionError,
  diagnosticForSubmissionHttpStatus,
  UnsafeToRetrySubmissionError,
} from '../core/errors.js';
import type {
  AsyncPollResult,
  AsyncTaskHandle,
  Citation,
  ProviderFailureDiagnostic,
  ProviderOptions,
  ProviderResult,
  ProviderTier,
  ProviderUsage,
  SearchResultItem,
} from '../types.js';
import { BackgroundBaseProvider } from './base.js';
import {
  type SpecStreamResearchOptions,
  safeHttpUrl,
  specStreamUsage,
} from './specstream-options.js';

interface SpecStreamReportPage {
  n?: number;
  url?: string;
  title?: string;
  read_at?: string;
  excerpt?: string;
  cited?: boolean;
}

interface SpecStreamReport {
  id?: string;
  status?: string;
  depth?: string;
  created_at?: string;
  completed_at?: string;
  report?: {
    title?: string;
    format?: string;
    content?: unknown;
    citations?: SpecStreamReportPage[];
    sources?: SpecStreamReportPage[];
  } | null;
  usage?: { charged_usd?: unknown } | null;
  error?: { code?: unknown; message?: unknown } | null;
}

type Page = SpecStreamReportPage & { url: string };

const REPORTS_URL = 'https://api.specstream.ai/v1/research';
const SUBMISSION_FAILED =
  'SpecStream submission failed before a valid research report id was returned.';
const STATUS_MAP: Record<string, AsyncTaskHandle['status']> = {
  queued: 'pending',
  running: 'running',
  completed: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
  payment_required: 'failed',
};

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, 300)
    : undefined;
}

/** The report's terminal failure with SpecStream's code and message. */
function failureMessage(data: SpecStreamReport): string {
  const code = text(data.error?.code);
  const message = text(data.error?.message);
  if (data.status === 'payment_required')
    return `SpecStream research needs payment (${code ?? 'payment_required'})${message ? `: ${message}` : '.'}`;
  return `SpecStream research failed (${code ?? 'unknown_error'})${message ? `: ${message}` : '.'}`;
}

function failureDiagnostic(data: SpecStreamReport): ProviderFailureDiagnostic {
  return { kind: data.status === 'payment_required' ? 'billing' : 'provider' };
}

/** SpecStream research reports: `POST /v1/research`, then read until done. */
export class SpecStreamResearchProvider extends BackgroundBaseProvider {
  readonly id = 'specstream-research';
  readonly tier: ProviderTier = 'deep-research';
  readonly options: SpecStreamResearchOptions;

  constructor(options: SpecStreamResearchOptions = {}) {
    super();
    this.options = options;
  }

  async execute(
    query: string,
    options: ProviderOptions,
  ): Promise<ProviderResult> {
    const start = performance.now();
    try {
      const handle = await this.submit(query, options);
      let observed: AsyncPollResult = {
        status: handle.status,
        ...(handle.lastPollError && { message: handle.lastPollError }),
        ...(handle.usage && { usage: handle.usage }),
      };
      const deadline = Date.now() + options.timeout * 1_000;
      while (
        !['completed', 'failed', 'cancelled'].includes(observed.status) &&
        Date.now() < deadline
      ) {
        if (options.signal?.aborted) throw new Error('Request aborted');
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        observed = await this.poll(handle);
      }
      if (observed.status === 'completed') return this.retrieve(handle);
      return this.failure(
        Math.round(performance.now() - start),
        observed.status === 'cancelled'
          ? 'SpecStream research report was cancelled.'
          : observed.status === 'failed'
            ? observed.message || 'SpecStream research report failed.'
            : 'SpecStream research report exceeded the local timeout and may still be running remotely.',
        observed.usage,
        observed.failureDiagnostic,
      );
    } catch (error) {
      return this.failure(
        Math.round(performance.now() - start),
        this.formatCatchError(error),
      );
    }
  }

  async submit(
    query: string,
    options: ProviderOptions,
  ): Promise<AsyncTaskHandle> {
    if (query.length > 15_000) {
      throw new UnsafeToRetrySubmissionError(
        'SpecStream research questions cannot exceed 15000 characters.',
        { kind: 'invalid_request' },
      );
    }
    let response;
    try {
      response = await this.request<{ data?: SpecStreamReport }>(REPORTS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.getApiKey()}` },
        body: { input: query, depth: this.options.depth ?? 'standard' },
        timeout: Math.min(options.timeout * 1_000, 60_000),
        signal: options.signal,
        redirect: 'manual',
        // The same key and body return the same report, so a retry after a
        // dropped response adopts the first report instead of paying twice.
        retry: {
          mode: 'idempotent',
          idempotencyKey: `librarium-${options.submissionId ?? crypto.randomUUID()}`,
        },
      });
    } catch (error) {
      throw new UnsafeToRetrySubmissionError(
        SUBMISSION_FAILED,
        diagnosticForSubmissionError(error, options.signal),
      );
    }
    const data = response.data?.data;
    const id = OpaqueIdSchema.safeParse(data?.id);
    if ((response.status !== 200 && response.status !== 202) || !id.success) {
      throw new UnsafeToRetrySubmissionError(
        response.status === 200 || response.status === 202
          ? SUBMISSION_FAILED
          : this.formatError(response.status, response.data),
        diagnosticForSubmissionHttpStatus(response.status),
      );
    }
    const status = data?.status ? STATUS_MAP[data.status] : undefined;
    const created = data?.created_at ? Date.parse(data.created_at) : Number.NaN;
    const usage = specStreamUsage(data?.usage?.charged_usd);
    return {
      provider: this.id,
      taskId: id.data,
      query,
      submittedAt: Number.isFinite(created) ? created : Date.now(),
      status: status ?? 'pending',
      providerStatus: data?.status || 'unknown',
      ...(!status && {
        lastPollError: 'SpecStream returned an unknown report status.',
      }),
      ...(status === 'failed' && {
        lastPollError: failureMessage(data as SpecStreamReport),
        failureDiagnostic: failureDiagnostic(data as SpecStreamReport),
      }),
      ...(usage && { usage }),
    };
  }

  async poll(handle: AsyncTaskHandle): Promise<AsyncPollResult> {
    const data = await this.report(handle.taskId);
    const status = data.status ? STATUS_MAP[data.status] : undefined;
    if (!status) {
      return {
        status: 'failed',
        rawStatus: data.status || 'unknown',
        message: 'SpecStream returned an unknown report status.',
        failureDiagnostic: { kind: 'provider' },
      };
    }
    const usage = specStreamUsage(data.usage?.charged_usd);
    return {
      status,
      rawStatus: data.status,
      ...(status === 'failed' && {
        message: failureMessage(data),
        failureDiagnostic: failureDiagnostic(data),
      }),
      ...((status === 'failed' || status === 'cancelled') &&
        usage && { usage }),
    };
  }

  async retrieve(handle: AsyncTaskHandle): Promise<ProviderResult> {
    const start = performance.now();
    try {
      const data = await this.report(handle.taskId);
      const usage = specStreamUsage(data.usage?.charged_usd);
      if (data.status !== 'completed') {
        return this.failure(
          Math.round(performance.now() - start),
          data.status === 'failed' || data.status === 'payment_required'
            ? failureMessage(data)
            : `SpecStream research report is not completed (status: ${data.status || 'unknown'}).`,
          usage,
        );
      }
      const report = data.report;
      if (!report || typeof report.content !== 'string') {
        return this.failure(
          Math.round(performance.now() - start),
          'SpecStream returned a completed report without Markdown content.',
          usage,
        );
      }
      const sources = (report.sources ?? []).filter((page): page is Page =>
        safeHttpUrl(page?.url),
      );
      // One citation per cited sentence: keep each page once, first kept.
      const cited = (
        report.citations?.length
          ? report.citations
          : sources.filter((page) => page.cited === true)
      ).filter(
        (page, index, all): page is Page =>
          safeHttpUrl(page?.url) &&
          all.findIndex((other) => other?.url === page.url) === index,
      );
      const created = data.created_at ? Date.parse(data.created_at) : NaN;
      const completed = data.completed_at ? Date.parse(data.completed_at) : NaN;
      return {
        provider: this.id,
        tier: this.tier,
        content: report.content,
        citations: cited.map((page) => this.citation(page)),
        searchResults: sources.map(
          (page): SearchResultItem => ({
            url: page.url,
            ...(page.title && { title: page.title }),
          }),
        ),
        durationMs:
          Number.isFinite(created) &&
          Number.isFinite(completed) &&
          completed >= created
            ? completed - created
            : Math.round(performance.now() - start),
        ...(usage && { usage }),
        providerMeta: {
          'specstream:report_id': handle.taskId,
          'specstream:depth': data.depth || this.options.depth || 'standard',
          ...(report.title && { 'specstream:title': report.title }),
        },
      };
    } catch (error) {
      return this.failure(
        Math.round(performance.now() - start),
        this.formatCatchError(error),
      );
    }
  }

  async cancel(handle: AsyncTaskHandle): Promise<AsyncPollResult> {
    const response = await this.request<{ data?: SpecStreamReport }>(
      `${REPORTS_URL}/${encodeURIComponent(handle.taskId)}/cancel`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.getApiKey()}` },
        timeout: 15_000,
        redirect: 'manual',
      },
    );
    const data = response.data?.data;
    if (
      response.status < 200 ||
      response.status > 299 ||
      (data?.id !== undefined && data.id !== handle.taskId)
    ) {
      throw new Error(`Cancel returned HTTP ${response.status}`);
    }
    const status = data?.status ? STATUS_MAP[data.status] : undefined;
    // A report that finished first keeps its terminal state.
    return status && status !== 'pending' && status !== 'running'
      ? { status, rawStatus: data?.status }
      : { status: 'cancelled', rawStatus: data?.status || 'cancelled' };
  }

  async test(): Promise<{ ok: boolean; error?: string }> {
    // A report is paid. Validate only credential presence without a call.
    try {
      this.getApiKey();
      return { ok: true };
    } catch (error) {
      return { ok: false, error: this.formatCatchError(error) };
    }
  }

  private async report(taskId: string): Promise<SpecStreamReport> {
    const response = await this.request<{ data?: SpecStreamReport }>(
      `${REPORTS_URL}/${encodeURIComponent(taskId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${this.getApiKey()}` },
        timeout: 30_000,
        redirect: 'manual',
      },
    );
    if (response.status !== 200) {
      throw new Error(`Report returned HTTP ${response.status}`);
    }
    const data = response.data?.data;
    if (!data || data.id !== taskId) {
      throw new Error('SpecStream report identity changed during polling.');
    }
    return data;
  }

  private citation(page: Page): Citation {
    return {
      url: page.url,
      ...(page.title && { title: page.title }),
      ...(page.excerpt && { snippet: page.excerpt.slice(0, 500) }),
      provider: this.id,
      sourceKind: 'web_page',
    };
  }

  private failure(
    durationMs: number,
    error: string,
    usage?: ProviderUsage,
    failureDiagnostic?: ProviderFailureDiagnostic,
  ): ProviderResult {
    return {
      provider: this.id,
      tier: this.tier,
      content: '',
      citations: [],
      durationMs,
      error,
      ...(usage && { usage }),
      ...(failureDiagnostic && { failureDiagnostic }),
    };
  }
}
