import { describe, it, expect } from 'vitest';
import { MASTER_RESUME_DATA } from '../data/initialData';
import type { ApiJdAnalysisDetail, ApiJdSuggestion } from '../types/api';
import { applySuggestionToDraft, evaluateSuggestionStatus } from './jdSuggestions';

function makeSuggestion(overrides: Partial<ApiJdSuggestion>): ApiJdSuggestion {
  const exp0 = MASTER_RESUME_DATA.experience[0];
  return {
    id: 'sugg-1',
    applicability: 'applicable',
    kind: 'rephrase',
    sectionKey: 'experience',
    entityId: exp0.id,
    fieldPath: 'experience.highlights[0]',
    expectedOriginalValue: exp0.bullets[0],
    proposedValue: `${exp0.bullets[0]} (JD aligned)`,
    supportingEvidence: [{ sectionKey: 'experience', entityId: exp0.id, quote: exp0.bullets[0] }],
    rationale: 'Test alignment',
    addressedRequirements: ['Go'],
    groundingStatus: 'verified_quote',
    ...overrides,
  };
}

describe('jdSuggestions — Stale, Shifted, Ambiguous Duplicate, Overlapping, Deleted & Mapping Safety', () => {
  const baseAnalysis: Pick<ApiJdAnalysisDetail, 'resumeId' | 'entityIdMap'> = {
    resumeId: 'res-1',
  };

  it('applies valid suggestion immutably without mutating original draft, and marks repeated attempt already_applied', () => {
    const sug = makeSuggestion({});
    const beforeSnapshot = JSON.stringify(MASTER_RESUME_DATA);

    const res = applySuggestionToDraft(sug, baseAnalysis, 'res-1', MASTER_RESUME_DATA);
    expect(res.ok).toBe(true);
    expect(JSON.stringify(MASTER_RESUME_DATA)).toBe(beforeSnapshot); // input untouched

    if (res.ok) {
      expect(res.updatedDraft.experience[0].bullets[0]).toBe(sug.proposedValue);
      expect(evaluateSuggestionStatus(sug, baseAnalysis, 'res-1', res.updatedDraft).kind).toBe(
        'already_applied'
      );
      const second = applySuggestionToDraft(sug, baseAnalysis, 'res-1', res.updatedDraft);
      expect(second.ok).toBe(false);
    }
  });

  it('keeps unrelated edits applicable and relocates unambiguously shifted bullets cleanly', () => {
    const exp0 = MASTER_RESUME_DATA.experience[0];
    const shiftedDraft = structuredClone(MASTER_RESUME_DATA);
    shiftedDraft.summary.text = 'Completely unrelated edit to summary';
    shiftedDraft.experience[0].bullets.unshift('New leading bullet inserted by user');

    const sug = makeSuggestion({
      fieldPath: 'experience.highlights[0]',
      expectedOriginalValue: exp0.bullets[0],
      proposedValue: 'Revised original bullet 0',
    });

    const evalRes = evaluateSuggestionStatus(sug, baseAnalysis, 'res-1', shiftedDraft);
    expect(evalRes.kind).toBe('applicable');
    expect(evalRes.resolvedBulletIndex).toBe(1);

    const applied = applySuggestionToDraft(sug, baseAnalysis, 'res-1', shiftedDraft);
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.updatedDraft.experience[0].bullets[0]).toBe('New leading bullet inserted by user');
      expect(applied.updatedDraft.experience[0].bullets[1]).toBe('Revised original bullet 0');
    }
  });

  it('marks duplicate identical bullets as ambiguous rather than modifying an uncertain bullet', () => {
    const dupDraft = structuredClone(MASTER_RESUME_DATA);
    dupDraft.experience[0].bullets = ['Repeated bullet text', 'Repeated bullet text'];

    const sug = makeSuggestion({
      fieldPath: 'experience.highlights[0]',
      expectedOriginalValue: 'Repeated bullet text',
      proposedValue: 'Updated bullet text',
    });

    expect(evaluateSuggestionStatus(sug, baseAnalysis, 'res-1', dupDraft).kind).toBe('ambiguous');
    expect(applySuggestionToDraft(sug, baseAnalysis, 'res-1', dupDraft).ok).toBe(false);
  });

  it('invalidates overlapping suggestions after the first edits the same target, and catches deleted/wrong-resume targets', () => {
    const sugA = makeSuggestion({
      id: 'sugg-a',
      proposedValue: 'Option A phrasing',
    });
    const sugB = makeSuggestion({
      id: 'sugg-b',
      proposedValue: 'Option B phrasing',
    });

    const resA = applySuggestionToDraft(sugA, baseAnalysis, 'res-1', MASTER_RESUME_DATA);
    expect(resA.ok).toBe(true);
    if (resA.ok) {
      // Overlapping suggestion targeting same field is now stale, never silently overwrites Option A
      expect(evaluateSuggestionStatus(sugB, baseAnalysis, 'res-1', resA.updatedDraft).kind).toBe(
        'stale'
      );
    }

    // Deleted entity
    const delDraft = structuredClone(MASTER_RESUME_DATA);
    delDraft.experience = [];
    expect(evaluateSuggestionStatus(sugA, baseAnalysis, 'res-1', delDraft).kind).toBe(
      'target_deleted'
    );

    // Cross-resume isolation
    expect(evaluateSuggestionStatus(sugA, baseAnalysis, 'res-other', MASTER_RESUME_DATA).kind).toBe(
      'wrong_resume'
    );
  });

  it('resolves entityIdMap cleanly when backend normalized draft IDs', () => {
    const expDraft = structuredClone(MASTER_RESUME_DATA);
    expDraft.experience[0].id = 'local-temp-exp-1';
    const mappedSug = makeSuggestion({ entityId: 'backend-uuid-1' });
    const analysisWithMap: Pick<ApiJdAnalysisDetail, 'resumeId' | 'entityIdMap'> = {
      resumeId: 'res-1',
      entityIdMap: { 'backend-uuid-1': 'local-temp-exp-1' },
    };

    const applied = applySuggestionToDraft(mappedSug, analysisWithMap, 'res-1', expDraft);
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      expect(applied.updatedDraft.experience[0].id).toBe('local-temp-exp-1');
      expect(applied.updatedDraft.experience[0].bullets[0]).toBe(mappedSug.proposedValue);
    }
  });
});
