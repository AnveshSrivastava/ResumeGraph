export interface AIStructuredResponse {
  rawContent: string;
}

export interface AIGenerationOptions {
  timeoutMs?: number;
  maxTokens?: number;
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
