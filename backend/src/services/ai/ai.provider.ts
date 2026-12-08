export interface AIStructuredResponse {
  rawContent: string;
}

export interface AIGenerationOptions {
  timeoutMs?: number;
  maxTokens?: number;
  responseMimeType?: string;
  responseJsonSchema?: unknown;
}

export interface IAIProvider {
  readonly providerName?: string;
  readonly modelId?: string;
  isConfigured?(): boolean;
  generateCompletion(
    systemPrompt: string,
    userPrompt: string,
    options?: AIGenerationOptions
  ): Promise<AIStructuredResponse>;
}
