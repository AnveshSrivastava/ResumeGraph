import type { ResumeData } from '../types/resume';

export const DRAFT_KEY_PREFIX = 'rf_unsaved_draft:';

export interface CachedDraftRecord {
  savedAt: string;
  resumeData: ResumeData;
}

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

export function buildDraftStorageKey(
  userId: string,
  resumeId: string,
  branchId: string
): string {
  if (!userId || !resumeId || !branchId) {
    throw new Error('userId, resumeId, and branchId are required for draft caching');
  }
  return `${DRAFT_KEY_PREFIX}${userId}:${resumeId}:${branchId}`;
}

export function saveUnsavedDraft(
  userId: string,
  resumeId: string,
  branchId: string,
  resumeData: ResumeData,
  storage?: Storage
): void {
  const store = getStorage(storage);
  if (!store) return;

  const key = buildDraftStorageKey(userId, resumeId, branchId);
  const record: CachedDraftRecord = {
    savedAt: new Date().toISOString(),
    resumeData,
  };
  store.setItem(key, JSON.stringify(record));
}

export function loadUnsavedDraft(
  userId: string,
  resumeId: string,
  branchId: string,
  storage?: Storage
): CachedDraftRecord | null {
  const store = getStorage(storage);
  if (!store) return null;

  const key = buildDraftStorageKey(userId, resumeId, branchId);
  const raw = store.getItem(key);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Partial<CachedDraftRecord>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.savedAt === 'string' &&
      parsed.resumeData &&
      typeof parsed.resumeData === 'object'
    ) {
      return parsed as CachedDraftRecord;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearUnsavedDraft(
  userId: string,
  resumeId: string,
  branchId: string,
  storage?: Storage
): void {
  const store = getStorage(storage);
  if (!store) return;
  store.removeItem(buildDraftStorageKey(userId, resumeId, branchId));
}

/**
 * Removes ONLY unsaved draft keys belonging to `userId`.
 * Leaves other users' drafts and legacy localStorage keys untouched.
 */
export function clearUserDrafts(userId: string, storage?: Storage): number {
  const store = getStorage(storage);
  if (!store || !userId) return 0;

  const userPrefix = `${DRAFT_KEY_PREFIX}${userId}:`;
  const keysToDelete: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key && key.startsWith(userPrefix)) {
      keysToDelete.push(key);
    }
  }

  for (const key of keysToDelete) {
    store.removeItem(key);
  }

  return keysToDelete.length;
}
