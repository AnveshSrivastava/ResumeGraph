import { describe, it, expect, vi } from 'vitest';
import {
  DEFAULT_GEMINI_MODEL,
  GeminiClientLike,
  GeminiProvider,
  MAX_PROVIDER_INPUT_CHARS,
  hasUsableGeminiKey,
  sanitizeProviderErrorMessage,
} from './gemini.provider';

describe('GeminiProvider Unit & Resilience Tests', () => {
  it('detects missing, blank, and placeholder Gemini API keys without crashing', () => {
    expect(hasUsableGeminiKey(undefined)).toBe(false);
    expect(hasUsableGeminiKey('')).toBe(false);
    expect(hasUsableGeminiKey('   ')).toBe(false);
    expect(hasUsableGeminiKey('your_gemini_api_key_here')).toBe(false);
    expect(hasUsableGeminiKey('changeme')).toBe(false);
    expect(hasUsableGeminiKey('AIzaSyFakeUsableKeyForUnitTest123')).toBe(true);

    const provider = new GeminiProvider('');
    expect(provider.providerName).toBe('gemini');
    expect(provider.modelId).toBe(DEFAULT_GEMINI_MODEL);
    expect(provider.isConfigured()).toBe(false);
  });

  it('throws 503 AI_PROVIDER_UNCONFIGURED when generateCompletion is called without a usable key', async () => {
    const provider = new GeminiProvider('your_gemini_api_key_here');

    await expect(provider.generateCompletion('sys', 'user')).rejects.toMatchObject({
      statusCode: 503,
      code: 'AI_PROVIDER_UNCONFIGURED',
    });
  });

  it('passes structured JSON schema, systemInstruction, bounded retries, and omits unsupported sampling params', async () => {
    const generateContent = vi.fn().mockResolvedValueOnce({
      text: '{"ok":true}',
      candidates: [{ finishReason: 'STOP' }],
    });
    const mockClient: GeminiClientLike = {
      models: { generateContent },
    };

    const provider = new GeminiProvider('AIzaTestKey', 'gemini-3.5-flash-lite', 15000, mockClient);
    const schema = { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] };

    const result = await provider.generateCompletion('Strict system prompt', 'User input', {
      responseMimeType: 'application/json',
      responseJsonSchema: schema,
      maxTokens: 2048,
    });

    expect(result).toEqual({ rawContent: '{"ok":true}' });
    expect(generateContent).toHaveBeenCalledTimes(1);
    const callArg = generateContent.mock.calls[0][0];
    expect(callArg.model).toBe('gemini-3.5-flash-lite');
    expect(callArg.contents).toBe('User input');
    expect(callArg.config?.systemInstruction).toBe('Strict system prompt');
    expect(callArg.config?.responseMimeType).toBe('application/json');
    expect(callArg.config?.responseJsonSchema).toEqual(schema);
    expect(callArg.config?.maxOutputTokens).toBe(2048);
    expect(callArg.config?.httpOptions?.retryOptions).toEqual({
      attempts: 2,
      initialDelay: 0.3,
      maxDelay: 1.5,
    });
    expect(callArg.config?.temperature).toBeUndefined();
    expect(callArg.config?.topP).toBeUndefined();
    expect(callArg.config?.topK).toBeUndefined();
  });

  it('rejects oversized input prompts with 400 AI_INPUT_TOO_LARGE before invoking Gemini', async () => {
    const generateContent = vi.fn();
    const provider = new GeminiProvider('AIzaTestKey', 'gemini-3.5-flash-lite', 5000, {
      models: { generateContent },
    });

    const huge = 'x'.repeat(MAX_PROVIDER_INPUT_CHARS + 1);
    await expect(provider.generateCompletion('sys', huge)).rejects.toMatchObject({
      statusCode: 400,
      code: 'AI_INPUT_TOO_LARGE',
    });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('enforces overall timeout deadline, triggers AbortController, and throws 504 AI_PROVIDER_TIMEOUT', async () => {
    let observedAbort = false;
    const generateContent = vi.fn().mockImplementation(
      (params) =>
        new Promise((_resolve) => {
          params.config?.abortSignal?.addEventListener('abort', () => {
            observedAbort = true;
          });
        })
    );

    const provider = new GeminiProvider('AIzaTestKey', 'gemini-3.5-flash-lite', 1000, {
      models: { generateContent },
    });

    await expect(
      provider.generateCompletion('sys', 'user', { timeoutMs: 1000 })
    ).rejects.toMatchObject({
      statusCode: 504,
      code: 'AI_PROVIDER_TIMEOUT',
    });
    expect(observedAbort).toBe(true);
  });

  it('maps invalid API keys (401/403), rate limits (429), and unavailable models (404) cleanly', async () => {
    const authErr = Object.assign(new Error('API_KEY_INVALID for key=AIzaSecretValue123456'), {
      status: 403,
    });
    const rateErr = Object.assign(new Error('RESOURCE_EXHAUSTED quota exceeded'), { status: 429 });
    const modelErr = Object.assign(new Error('models/gemini-bad is not found'), { status: 404 });

    const generateContent = vi
      .fn()
      .mockRejectedValueOnce(authErr)
      .mockRejectedValueOnce(rateErr)
      .mockRejectedValueOnce(modelErr);

    const provider = new GeminiProvider('AIzaTestKey', 'gemini-bad', 5000, {
      models: { generateContent },
    });

    await expect(provider.generateCompletion('s', 'u')).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_PROVIDER_AUTH_ERROR',
    });
    await expect(provider.generateCompletion('s', 'u')).rejects.toMatchObject({
      statusCode: 503,
      code: 'AI_PROVIDER_RATE_LIMITED',
    });
    await expect(provider.generateCompletion('s', 'u')).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_PROVIDER_MODEL_UNAVAILABLE',
    });
  });

  it('rejects safety-blocked, MAX_TOKENS truncated, and empty Gemini responses', async () => {
    const generateContent = vi
      .fn()
      .mockResolvedValueOnce({ promptFeedback: { blockReason: 'SAFETY' } })
      .mockResolvedValueOnce({ candidates: [{ finishReason: 'SAFETY' }] })
      .mockResolvedValueOnce({ candidates: [{ finishReason: 'MAX_TOKENS' }], text: '{"partial' })
      .mockResolvedValueOnce({ candidates: [{ finishReason: 'STOP' }], text: '   ' });

    const provider = new GeminiProvider('AIzaTestKey', 'gemini-3.5-flash-lite', 5000, {
      models: { generateContent },
    });

    await expect(provider.generateCompletion('s', 'u')).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_PROVIDER_BLOCKED',
    });
    await expect(provider.generateCompletion('s', 'u')).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_PROVIDER_BLOCKED',
    });
    await expect(provider.generateCompletion('s', 'u')).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_PROVIDER_TRUNCATED',
    });
    await expect(provider.generateCompletion('s', 'u')).rejects.toMatchObject({
      statusCode: 502,
      code: 'AI_PROVIDER_BAD_RESPONSE',
    });
  });

  it('sanitizes accidental Google API keys and tokens from unexpected provider error messages', async () => {
    const raw =
      'Request to https://generativelanguage.googleapis.com?key=AIzaSySecret12345 failed with Bearer tok_987654';
    const sanitized = sanitizeProviderErrorMessage(raw);
    expect(sanitized).not.toContain('AIzaSySecret12345');
    expect(sanitized).not.toContain('tok_987654');

    const generateContent = vi.fn().mockRejectedValueOnce(new Error(raw));
    const provider = new GeminiProvider('AIzaTestKey', 'gemini-3.5-flash-lite', 5000, {
      models: { generateContent },
    });

    await expect(provider.generateCompletion('s', 'u')).rejects.toSatisfy((err: Error) => {
      return !err.message.includes('AIzaSySecret12345') && !err.message.includes('tok_987654');
    });
  });
});
