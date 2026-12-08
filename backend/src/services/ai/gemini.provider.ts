import { GoogleGenAI, GenerateContentParameters, GenerateContentResponse } from '@google/genai';
import { AIGenerationOptions, AIStructuredResponse, IAIProvider } from './ai.provider';
import { env } from '../../config/env';
import { AppError } from '../../middlewares/errorHandler';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const MAX_PROVIDER_INPUT_CHARS = 250_000;
export const MAX_PROVIDER_OUTPUT_TOKENS = 8192;

const PLACEHOLDER_KEYS = new Set([
  'your_gemini_api_key_here',
  'your_anthropic_api_key_here',
  'my_gemini_api_key',
  'changeme',
  'placeholder',
  'replace_me',
]);

const BLOCKED_FINISH_REASONS = new Set([
  'SAFETY',
  'RECITATION',
  'PROHIBITED_CONTENT',
  'BLOCKLIST',
  'SPII',
  'IMAGE_SAFETY',
]);

export interface GeminiModelsClient {
  generateContent(params: GenerateContentParameters): Promise<GenerateContentResponse>;
}

export interface GeminiClientLike {
  models: GeminiModelsClient;
}

export function hasUsableGeminiKey(apiKey: string | undefined): boolean {
  if (!apiKey) return false;
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) return false;
  return !PLACEHOLDER_KEYS.has(trimmed.toLowerCase());
}

/**
 * Redacts Google API keys, bearer tokens, and URL query key parameters from error messages
 * before returning errors or writing logs.
 */
export function sanitizeProviderErrorMessage(rawMessage: string): string {
  return rawMessage
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(x-goog-api-key["'\s:=]+)[^\s"',;]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]');
}

function extractHttpStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const candidate = error as { status?: unknown; statusCode?: unknown; code?: unknown };
  if (typeof candidate.status === 'number') return candidate.status;
  if (typeof candidate.statusCode === 'number') return candidate.statusCode;
  if (typeof candidate.code === 'number') return candidate.code;
  return undefined;
}

function isAbortOrTimeoutError(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'AbortError' ||
    /timed out|timeout|aborted/i.test(error.message)
  );
}

export class GeminiProvider implements IAIProvider {
  public readonly providerName = 'gemini';
  public readonly modelId: string;
  private client: GeminiClientLike | null = null;
  private configured = false;

  constructor(
    apiKey: string = env.GEMINI_API_KEY,
    model: string = env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    private readonly defaultTimeoutMs: number = env.AI_REQUEST_TIMEOUT_MS,
    clientOverride?: GeminiClientLike
  ) {
    this.modelId = model.trim() || DEFAULT_GEMINI_MODEL;
    if (clientOverride) {
      this.configured = true;
      this.client = clientOverride;
    } else if (hasUsableGeminiKey(apiKey)) {
      this.configured = true;
      this.client = new GoogleGenAI({
        apiKey: apiKey.trim(),
      });
    }
  }

  isConfigured(): boolean {
    return this.configured && this.client !== null;
  }

  async generateCompletion(
    systemPrompt: string,
    userPrompt: string,
    options: AIGenerationOptions = {}
  ): Promise<AIStructuredResponse> {
    if (!this.client || !this.configured) {
      throw new AppError(
        'Gemini API key is not configured.',
        503,
        undefined,
        'AI_PROVIDER_UNCONFIGURED'
      );
    }

    const totalInputChars = systemPrompt.length + userPrompt.length;
    if (totalInputChars > MAX_PROVIDER_INPUT_CHARS) {
      throw new AppError(
        `AI prompt exceeds maximum allowed size of ${MAX_PROVIDER_INPUT_CHARS} characters`,
        400,
        undefined,
        'AI_INPUT_TOO_LARGE'
      );
    }

    const overallDeadlineMs = Math.max(1000, options.timeoutMs ?? this.defaultTimeoutMs);
    const maxOutputTokens = Math.min(
      MAX_PROVIDER_OUTPUT_TOKENS,
      Math.max(512, options.maxTokens ?? MAX_PROVIDER_OUTPUT_TOKENS)
    );
    const controller = new AbortController();
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      deadlineTimer = setTimeout(() => {
        controller.abort();
        reject(
          new AppError(
            `Gemini AI provider timed out after ${overallDeadlineMs}ms`,
            504,
            undefined,
            'AI_PROVIDER_TIMEOUT'
          )
        );
      }, overallDeadlineMs);
    });

    const config: GenerateContentParameters['config'] = {
      systemInstruction: systemPrompt,
      maxOutputTokens,
      abortSignal: controller.signal,
      httpOptions: {
        timeout: overallDeadlineMs,
        // Bound internal SDK retries tightly so retries stay inside overallDeadlineMs
        retryOptions: {
          attempts: 2,
          initialDelay: 0.3,
          maxDelay: 1.5,
        },
      },
      ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
      ...(options.responseJsonSchema !== undefined
        ? { responseJsonSchema: options.responseJsonSchema }
        : {}),
    };

    try {
      const response = await Promise.race([
        this.client.models.generateContent({
          model: this.modelId,
          contents: userPrompt,
          config,
        }),
        timeoutPromise,
      ]);

      if (response.promptFeedback?.blockReason) {
        throw new AppError(
          `Gemini AI blocked prompt processing (${response.promptFeedback.blockReason}).`,
          502,
          undefined,
          'AI_PROVIDER_BLOCKED'
        );
      }

      const firstCandidate = response.candidates?.[0];
      const finishReason = firstCandidate?.finishReason;

      if (finishReason && BLOCKED_FINISH_REASONS.has(String(finishReason))) {
        throw new AppError(
          `Gemini AI response was blocked (${String(finishReason)}).`,
          502,
          undefined,
          'AI_PROVIDER_BLOCKED'
        );
      }

      if (finishReason === 'MAX_TOKENS') {
        throw new AppError(
          'Gemini AI output was truncated before completion.',
          502,
          undefined,
          'AI_PROVIDER_TRUNCATED'
        );
      }

      const text =
        typeof response.text === 'string'
          ? response.text
          : firstCandidate?.content?.parts
              ?.map((part) => (typeof part.text === 'string' ? part.text : ''))
              .join('') ?? '';

      if (!text || text.trim().length === 0) {
        throw new AppError(
          'Received empty or non-text response from Gemini AI provider',
          502,
          undefined,
          'AI_PROVIDER_BAD_RESPONSE'
        );
      }

      return {
        rawContent: text,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;

      if (isAbortOrTimeoutError(error, controller.signal)) {
        throw new AppError(
          `Gemini AI provider timed out after ${overallDeadlineMs}ms`,
          504,
          undefined,
          'AI_PROVIDER_TIMEOUT'
        );
      }

      const status = extractHttpStatus(error);
      const rawMessage = error instanceof Error ? error.message : 'Unknown Gemini error';
      const safeMessage = sanitizeProviderErrorMessage(rawMessage);

      if (
        status === 401 ||
        status === 403 ||
        /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(safeMessage)
      ) {
        throw new AppError(
          'Gemini API authentication failed; verify GEMINI_API_KEY configuration.',
          502,
          undefined,
          'AI_PROVIDER_AUTH_ERROR'
        );
      }

      if (
        status === 429 ||
        /RESOURCE_EXHAUSTED|rate limit|quota exceeded/i.test(safeMessage)
      ) {
        throw new AppError(
          'Gemini AI rate limit or quota exceeded. Please try again later.',
          503,
          undefined,
          'AI_PROVIDER_RATE_LIMITED'
        );
      }

      if (
        status === 404 ||
        /NOT_FOUND|model.*not found|is not supported/i.test(safeMessage)
      ) {
        throw new AppError(
          `Configured Gemini model "${this.modelId}" is unavailable.`,
          502,
          undefined,
          'AI_PROVIDER_MODEL_UNAVAILABLE'
        );
      }

      throw new AppError(
        `AI Provider Error (Gemini): ${safeMessage}`,
        502,
        undefined,
        'AI_PROVIDER_ERROR'
      );
    } finally {
      if (deadlineTimer !== undefined) {
        clearTimeout(deadlineTimer);
      }
    }
  }
}
