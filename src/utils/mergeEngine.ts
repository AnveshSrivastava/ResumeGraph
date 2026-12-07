import type { ApiMergeConflictDescriptor, ApiMergeResolution } from '../types/api';

export function formatConflictValue(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '(Empty / Removed)';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'boolean') {
    return value ? 'true (Visible / Enabled)' : 'false (Hidden / Disabled)';
  }
  if (Array.isArray(value)) {
    if (value.every((v) => typeof v === 'string')) {
      return value.length > 0 ? value.join('\n') : '(Empty list)';
    }
    return JSON.stringify(value, null, 2);
  }
  return JSON.stringify(value, null, 2);
}

export function serializeInitialCustomInput(conflict: ApiMergeConflictDescriptor): string {
  const baseVal = conflict.targetValue ?? conflict.sourceValue ?? '';
  if (typeof baseVal === 'string') return baseVal;
  if (typeof baseVal === 'boolean') return String(baseVal);
  if (Array.isArray(baseVal) && baseVal.every((v) => typeof v === 'string')) {
    return baseVal.join('\n');
  }
  return JSON.stringify(baseVal, null, 2);
}

export function parseCustomResolutionInput(
  conflict: ApiMergeConflictDescriptor,
  rawInput: string
): { ok: true; value: unknown; error?: undefined } | { ok: false; error: string; value?: undefined } {
  switch (conflict.valueKind) {
    case 'required_string': {
      if (rawInput.trim().length === 0) {
        return { ok: false, error: 'Value cannot be empty or whitespace-only.' };
      }
      return { ok: true, value: rawInput.trim() };
    }
    case 'optional_string':
      return { ok: true, value: rawInput };
    case 'boolean': {
      const normalized = rawInput.trim().toLowerCase();
      if (normalized === 'true') return { ok: true, value: true };
      if (normalized === 'false') return { ok: true, value: false };
      return { ok: false, error: 'Enter true or false.' };
    }
    case 'string_array': {
      const items = rawInput
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      return { ok: true, value: items };
    }
    case 'ordered_id_array': {
      try {
        const trimmed = rawInput.trim();
        const parsed = trimmed.startsWith('[')
          ? JSON.parse(trimmed)
          : trimmed
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean);
        if (!Array.isArray(parsed) || !parsed.every((x) => typeof x === 'string')) {
          return { ok: false, error: 'Provide a JSON array or newline-separated ID list.' };
        }
        return { ok: true, value: parsed };
      } catch {
        return { ok: false, error: 'Invalid JSON array for ID ordering.' };
      }
    }
    case 'entity_object': {
      if (rawInput.trim() === 'null') {
        return { ok: true, value: null };
      }
      try {
        const parsed = JSON.parse(rawInput);
        return { ok: true, value: parsed };
      } catch {
        return { ok: false, error: 'Invalid JSON object (or enter "null" to delete entity).' };
      }
    }
  }
}

export function buildValidatedResolutionsPayload(
  conflicts: ApiMergeConflictDescriptor[],
  choices: Record<string, 'source' | 'target' | 'custom'>,
  customInputs: Record<string, string>
):
  | { ok: true; resolutions: ApiMergeResolution[]; error?: undefined }
  | { ok: false; error: string; resolutions?: undefined } {
  const resolutions: ApiMergeResolution[] = [];
  for (const conflict of conflicts) {
    const choice = choices[conflict.id];
    if (!choice) {
      return { ok: false, error: `Select a resolution for "${conflict.title}".` };
    }
    if (choice === 'custom') {
      const parsed = parseCustomResolutionInput(
        conflict,
        customInputs[conflict.id] ?? serializeInitialCustomInput(conflict)
      );
      if (!parsed.ok) {
        return { ok: false, error: `"${conflict.title}": ${parsed.error}` };
      }
      resolutions.push({
        conflictId: conflict.id,
        choice: 'custom',
        customValue: parsed.value,
      });
    } else {
      resolutions.push({
        conflictId: conflict.id,
        choice,
      });
    }
  }
  return { ok: true, resolutions };
}
