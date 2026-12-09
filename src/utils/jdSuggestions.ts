import type { ApiJdAnalysisDetail, ApiJdSuggestion } from '../types/api';
import type { ResumeData } from '../types/resume';

export type SuggestionLiveStateKind =
  | 'applicable'
  | 'already_applied'
  | 'stale'
  | 'ambiguous'
  | 'target_deleted'
  | 'wrong_resume'
  | 'informational_gap';

export interface EvaluatedSuggestionStatus {
  kind: SuggestionLiveStateKind;
  clientEntityId?: string;
  resolvedBulletIndex?: number;
  reason?: string;
}

function normText(v: string): string {
  return v.trim().replace(/\s+/g, ' ');
}

function evaluateArrayBulletsSuggestion(
  bullets: string[],
  fieldPath: string,
  expectedOriginalValue: string | string[],
  proposedValue: string | string[]
): EvaluatedSuggestionStatus {
  if (fieldPath.endsWith('.highlights')) {
    if (!Array.isArray(expectedOriginalValue) || !Array.isArray(proposedValue)) {
      return { kind: 'stale', reason: 'Invalid bullet-list suggestion payload.' };
    }
    if (JSON.stringify(bullets) === JSON.stringify(proposedValue)) {
      return { kind: 'already_applied' };
    }
    if (JSON.stringify(bullets) === JSON.stringify(expectedOriginalValue)) {
      return { kind: 'applicable' };
    }
    return { kind: 'stale', reason: 'Bullets changed since this analysis ran.' };
  }

  const idxMatch = fieldPath.match(/\.highlights\[(\d+)\]$/);
  if (!idxMatch || typeof expectedOriginalValue !== 'string' || typeof proposedValue !== 'string') {
    return { kind: 'stale', reason: 'Unsupported field path or value shape.' };
  }

  const originalIdx = Number.parseInt(idxMatch[1], 10);
  const expNorm = normText(expectedOriginalValue);
  const propNorm = normText(proposedValue);

  const matchingIndices = bullets
    .map((b, i) => (normText(b) === expNorm ? i : -1))
    .filter((i) => i >= 0);

  const proposedIndices = bullets
    .map((b, i) => (normText(b) === propNorm ? i : -1))
    .filter((i) => i >= 0);

  // Duplicate identical bullets have uncertain identity if edited/shifted -> block rather than corrupt
  if (matchingIndices.length > 1) {
    return {
      kind: 'ambiguous',
      reason: 'Multiple identical bullets exist in this entry; identity is ambiguous.',
    };
  }

  if (originalIdx < bullets.length && normText(bullets[originalIdx]) === propNorm) {
    return { kind: 'already_applied' };
  }

  if (matchingIndices.length === 1) {
    return {
      kind: 'applicable',
      resolvedBulletIndex: matchingIndices[0],
    };
  }

  if (proposedIndices.length >= 1) {
    return { kind: 'already_applied' };
  }

  return {
    kind: 'stale',
    reason: 'Target bullet was modified or deleted since analysis.',
  };
}

export function evaluateSuggestionStatus(
  suggestion: ApiJdSuggestion,
  analysis: Pick<ApiJdAnalysisDetail, 'resumeId' | 'entityIdMap'>,
  activeResumeId: string,
  draftResume: ResumeData
): EvaluatedSuggestionStatus {
  if (suggestion.applicability === 'informational_gap') {
    return { kind: 'informational_gap' };
  }

  if (analysis.resumeId !== activeResumeId) {
    return {
      kind: 'wrong_resume',
      reason: 'Analysis belongs to another resume.',
    };
  }

  if (
    !suggestion.sectionKey ||
    !suggestion.entityId ||
    !suggestion.fieldPath ||
    suggestion.expectedOriginalValue === null ||
    suggestion.proposedValue === null
  ) {
    return { kind: 'informational_gap' };
  }

  const clientEntityId = analysis.entityIdMap?.[suggestion.entityId] ?? suggestion.entityId;

  if (suggestion.sectionKey === 'summary') {
    if (suggestion.fieldPath !== 'summary.text' || typeof suggestion.expectedOriginalValue !== 'string' || typeof suggestion.proposedValue !== 'string') {
      return { kind: 'stale', reason: 'Unsupported summary field path.' };
    }
    const current = draftResume.summary?.text ?? '';
    if (normText(current) === normText(suggestion.proposedValue)) {
      return { kind: 'already_applied', clientEntityId };
    }
    if (normText(current) === normText(suggestion.expectedOriginalValue)) {
      return { kind: 'applicable', clientEntityId };
    }
    return {
      kind: 'stale',
      clientEntityId,
      reason: 'Summary text changed since analysis (or superseded by an earlier suggestion).',
    };
  }

  const collection =
    suggestion.sectionKey === 'experience' ? draftResume.experience : draftResume.projects;
  const entity = collection.find((item) => item.id === clientEntityId);
  if (!entity) {
    return {
      kind: 'target_deleted',
      clientEntityId,
      reason: 'Target entry no longer exists in the current branch draft.',
    };
  }

  if (suggestion.fieldPath.endsWith('.description')) {
    if (typeof suggestion.expectedOriginalValue !== 'string' || typeof suggestion.proposedValue !== 'string') {
      return { kind: 'stale', clientEntityId, reason: 'Invalid description payload.' };
    }
    const current = entity.description ?? '';
    if (normText(current) === normText(suggestion.proposedValue)) {
      return { kind: 'already_applied', clientEntityId };
    }
    if (normText(current) === normText(suggestion.expectedOriginalValue)) {
      return { kind: 'applicable', clientEntityId };
    }
    return {
      kind: 'stale',
      clientEntityId,
      reason: 'Entry description changed since analysis.',
    };
  }

  const bulletEval = evaluateArrayBulletsSuggestion(
    entity.bullets,
    suggestion.fieldPath,
    suggestion.expectedOriginalValue,
    suggestion.proposedValue
  );
  return { ...bulletEval, clientEntityId };
}

/**
 * Pure, immutable application of a single verified suggestion onto `latestDraft`.
 * Re-validates applicability right against `latestDraft` before creating the updated copy.
 */
export function applySuggestionToDraft(
  suggestion: ApiJdSuggestion,
  analysis: Pick<ApiJdAnalysisDetail, 'resumeId' | 'entityIdMap'>,
  activeResumeId: string,
  latestDraft: ResumeData
):
  | { ok: true; updatedDraft: ResumeData; status?: undefined }
  | { ok: false; status: EvaluatedSuggestionStatus; updatedDraft?: undefined } {
  const status = evaluateSuggestionStatus(suggestion, analysis, activeResumeId, latestDraft);
  if (status.kind !== 'applicable') {
    return { ok: false, status };
  }

  const next = JSON.parse(JSON.stringify(latestDraft)) as ResumeData;

  if (suggestion.sectionKey === 'summary') {
    next.summary = {
      ...next.summary,
      text: suggestion.proposedValue as string,
    };
    return { ok: true, updatedDraft: next };
  }

  const targetList = suggestion.sectionKey === 'experience' ? next.experience : next.projects;
  const entity = targetList.find((item) => item.id === status.clientEntityId);
  if (!entity || !suggestion.fieldPath) {
    return { ok: false, status: { kind: 'target_deleted' } };
  }

  if (suggestion.fieldPath.endsWith('.description')) {
    entity.description = suggestion.proposedValue as string;
    return { ok: true, updatedDraft: next };
  }

  if (suggestion.fieldPath.endsWith('.highlights')) {
    entity.bullets = [...(suggestion.proposedValue as string[])];
    return { ok: true, updatedDraft: next };
  }

  if (status.resolvedBulletIndex !== undefined && status.resolvedBulletIndex < entity.bullets.length) {
    entity.bullets[status.resolvedBulletIndex] = suggestion.proposedValue as string;
    return { ok: true, updatedDraft: next };
  }

  return { ok: false, status: { kind: 'stale', reason: 'Target bullet index out of range.' } };
}
