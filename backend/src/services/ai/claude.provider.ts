import Anthropic from '@anthropic-ai/sdk';
import { AIGenerationOptions, AIStructuredResponse, IAIProvider } from './ai.provider';
import { env } from '../../config/env';
import { AppError } from '../../middlewares/errorHandler';

const PLACEHOLDER_KEYS = new Set([
  'your_anthropic_api_key_here',
  'my_anthropic_api_key',
  'changeme',
]);

export function hasUsableAnthropicKey(apiKey: string | undefined): boolean {
  if (!apiKey) return false;
  const trimmed = apiKey.trim();
  if (trimmed.length === 0) return false;
  return !PLACEHOLDER_KEYS.has(trimmed.toLowerCase());
}

export class ClaudeProvider implements IAIProvider {
  public readonly providerName = 'claude';
  public readonly modelId: string;
  private client: Anthropic | null = null;
  private configured = false;

  constructor(
    apiKey: string = env.ANTHROPIC_API_KEY,
    model: string = env.ANTHROPIC_MODEL,
    private readonly defaultTimeoutMs: number = env.AI_REQUEST_TIMEOUT_MS
  ) {
    this.modelId = model;
    if (hasUsableAnthropicKey(apiKey)) {
      this.configured = true;
      this.client = new Anthropic({
        apiKey: apiKey.trim(),
        timeout: defaultTimeoutMs,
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
        'Anthropic API key is not configured.',
        503,
        undefined,
        'AI_PROVIDER_UNCONFIGURED'
      );
    }

    const overallDeadlineMs = Math.max(1000, options.timeoutMs ?? this.defaultTimeoutMs);
    const maxTokens = Math.min(4096, Math.max(256, options.maxTokens ?? 4096));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), overallDeadlineMs);

    try {
      const message = await this.client.messages.create(
        {
          model: this.modelId,
          max_tokens: maxTokens,
          temperature: 0,
          system: systemPrompt,
          messages: [
            {
              role: 'user',
              content: userPrompt,
            },
          ],
        },
        {
          timeout: overallDeadlineMs,
          signal: controller.signal,
        }
      );

      const firstContent = message.content[0];
      if (!firstContent || firstContent.type !== 'text') {
        throw new AppError(
          'Received empty or non-text response from Claude AI provider',
          502,
          undefined,
          'AI_PROVIDER_BAD_RESPONSE'
        );
      }

      return {
        rawContent: firstContent.text,
      };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (controller.signal.aborted) {
        throw new AppError(
          `Claude AI provider timed out after ${overallDeadlineMs}ms`,
          504,
          undefined,
          'AI_PROVIDER_TIMEOUT'
        );
      }
      const message = error instanceof Error ? error.message : 'Unknown Anthropic error';
      throw new AppError(
        `AI Provider Error (Claude): ${message}`,
        502,
        undefined,
        'AI_PROVIDER_ERROR'
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
