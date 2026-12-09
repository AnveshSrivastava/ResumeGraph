import { describe, it, expect } from 'vitest';
import { ResumeStructurer } from './resume.structurer';
import { IAIProvider, AIStructuredResponse } from './ai.provider';

class MockAIProvider implements IAIProvider {
  public response: AIStructuredResponse = { rawContent: '{}' };
  public shouldFail = false;
  public failureError = new Error('Provider network connection failed');
  public capturedSystemPrompt = '';
  public capturedUserPrompt = '';

  async generateCompletion(systemPrompt: string, userPrompt: string): Promise<AIStructuredResponse> {
    this.capturedSystemPrompt = systemPrompt;
    this.capturedUserPrompt = userPrompt;

    if (this.shouldFail) {
      throw this.failureError;
    }
    return this.response;
  }
}

describe('ResumeStructurer Unit Tests', () => {
  const sampleValidAiJson = JSON.stringify({
    personalInfo: {
      fullName: 'Alex Rivera',
      headline: 'Full Stack Engineer',
      email: 'alex@example.com',
      phone: '+1 555-0199',
      location: 'San Francisco, CA',
    },
    summary: 'Experienced software developer.',
    links: [{ label: 'GitHub', url: 'https://github.com/alex' }],
    education: [{ institution: 'UC Berkeley', degree: 'B.S. CS' }],
    experience: [
      {
        company: 'TechCorp',
        position: 'Senior Engineer',
        highlights: ['Built ingestion pipeline'],
        technologies: ['TypeScript'],
      },
    ],
    projects: [
      {
        name: 'ResumeGraph',
        description: 'Structured resume management',
        technologies: ['TypeScript', 'Express'],
      },
    ],
    skillCategories: [{ category: 'Languages', skills: [{ name: 'TypeScript', level: 'Expert' }] }],
    certifications: [{ name: 'AWS Certified' }],
    achievements: [{ title: 'Hackathon Winner' }],
    publications: [{ title: 'Paper on Document Structuring', authors: ['Alex Rivera'] }],
    customSections: [
      {
        title: 'Open Source Contributions',
        entries: [
          {
            title: 'Drizzle Adapter',
            description: 'Added constraint helpers',
            date: '2025',
            technologies: ['TypeScript'],
            links: [{ label: 'PR', url: 'https://github.com/example/repo/pull/1' }],
          },
        ],
      },
    ],
  });

  it('1. converts valid Gemini JSON response into valid ResumeData v2 with backend UUIDs and structured schema options', async () => {
    const mockProvider = new MockAIProvider();
    let capturedOptions: unknown;
    const origGenerate = mockProvider.generateCompletion.bind(mockProvider);
    mockProvider.generateCompletion = async (sys: string, usr: string, opts?: unknown) => {
      capturedOptions = opts;
      return origGenerate(sys, usr);
    };
    mockProvider.response = { rawContent: sampleValidAiJson };

    const structurer = new ResumeStructurer(mockProvider);
    const result = await structurer.structureResumeText('Raw text content');

    expect((capturedOptions as { responseMimeType?: string; responseJsonSchema?: unknown })?.responseMimeType).toBe('application/json');
    expect((capturedOptions as { responseJsonSchema?: unknown })?.responseJsonSchema).toBeDefined();

    expect(result.schemaVersion).toBe(2);
    expect(result.personalInfo.fullName).toBe('Alex Rivera');
    expect(result.projects[0].name).toBe('ResumeGraph');
    expect(result.projects[0].id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(result.customSections[0].title).toBe('Open Source Contributions');
    expect(result.customSections[0].id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(result.customSections[0].entries[0].id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(result.skillCategories[0].skills[0].id).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it('2. normalizes Markdown-wrapped JSON (```json ... ```)', async () => {
    const mockProvider = new MockAIProvider();
    mockProvider.response = { rawContent: `\`\`\`json\n${sampleValidAiJson}\n\`\`\`` };

    const structurer = new ResumeStructurer(mockProvider);
    const result = await structurer.structureResumeText('Raw text content');

    expect(result.personalInfo.fullName).toBe('Alex Rivera');
    expect(result.projects).toHaveLength(1);
  });

  it('3. throws controlled 502 error on malformed JSON returned by AI', async () => {
    const mockProvider = new MockAIProvider();
    mockProvider.response = { rawContent: '{ unclosed json object' };

    const structurer = new ResumeStructurer(mockProvider);

    await expect(structurer.structureResumeText('Raw text')).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/AI generated malformed JSON/),
    });
  });

  it('4. throws controlled 422 error when Gemini returns structurally invalid data (missing fullName)', async () => {
    const mockProvider = new MockAIProvider();
    mockProvider.response = {
      rawContent: JSON.stringify({ personalInfo: { email: 'no-name@example.com' } }),
    };

    const structurer = new ResumeStructurer(mockProvider);

    await expect(structurer.structureResumeText('Raw text')).rejects.toMatchObject({
      statusCode: 422,
      message: 'AI output failed schema validation',
    });
  });

  it('5. applies default empty arrays when Gemini omits optional sections', async () => {
    const mockProvider = new MockAIProvider();
    mockProvider.response = {
      rawContent: JSON.stringify({ personalInfo: { fullName: 'Minimal Candidate' } }),
    };

    const structurer = new ResumeStructurer(mockProvider);
    const result = await structurer.structureResumeText('Minimal text');

    expect(result.schemaVersion).toBe(2);
    expect(result.summary).toBe('');
    expect(result.links).toEqual([]);
    expect(result.skillCategories).toEqual([]);
    expect(result.customSections).toEqual([]);
  });

  it('6. sanitizes any AI-supplied entity IDs and assigns authoritative backend UUIDs', async () => {
    const mockProvider = new MockAIProvider();
    mockProvider.response = {
      rawContent: JSON.stringify({
        schemaVersion: 99,
        personalInfo: { fullName: 'Alex Rivera' },
        projects: [{ id: 'gemini-hallucinated-id-1234', name: 'NOVA' }],
        customSections: [
          {
            id: 'bad-sec-id',
            title: 'Volunteer',
            entries: [{ id: 'bad-entry-id', title: 'Mentor' }],
          },
        ],
      }),
    };

    const structurer = new ResumeStructurer(mockProvider);
    const result = await structurer.structureResumeText('Text');

    expect(result.schemaVersion).toBe(2);
    expect(result.projects[0].id).not.toBe('gemini-hallucinated-id-1234');
    expect(result.customSections[0].id).not.toBe('bad-sec-id');
    expect(result.customSections[0].entries[0].id).not.toBe('bad-entry-id');
  });

  it('7. handles AI provider failure gracefully', async () => {
    const mockProvider = new MockAIProvider();
    mockProvider.shouldFail = true;
    mockProvider.failureError = new Error('Gemini API rate limit exceeded');

    const structurer = new ResumeStructurer(mockProvider);
    await expect(structurer.structureResumeText('Text')).rejects.toThrowError(/Gemini API rate limit exceeded/);
  });

  it('8. prompt construction contains anti-hallucination, skillCategories, and customSections instructions', async () => {
    const mockProvider = new MockAIProvider();
    mockProvider.response = { rawContent: sampleValidAiJson };

    const structurer = new ResumeStructurer(mockProvider);
    await structurer.structureResumeText('Jane Doe\nStaff Engineer');

    expect(mockProvider.capturedSystemPrompt).toContain('NEVER hallucinate, invent, extrapolate');
    expect(mockProvider.capturedSystemPrompt).toContain('skillCategories');
    expect(mockProvider.capturedSystemPrompt).toContain('customSections');
    expect(mockProvider.capturedSystemPrompt).toContain('DO NOT include any "id" fields');
    expect(mockProvider.capturedUserPrompt).toContain('Jane Doe\nStaff Engineer');
  });

  it('9. rejects empty input text with 400 Bad Request', async () => {
    const mockProvider = new MockAIProvider();
    const structurer = new ResumeStructurer(mockProvider);

    await expect(structurer.structureResumeText('   ')).rejects.toMatchObject({
      statusCode: 400,
      message: 'Resume text cannot be empty',
    });
  });
});
