import type { ApiResumeData } from '../types/api';
import type { ResumeData } from '../types/resume';

export const DRAFT_KEY_PREFIX = 'rf_unsaved_draft:';

export interface CachedDraftRecord {
  savedAt: string;
  baseCommitId?: string;
  baseSnapshot?: ApiResumeData;
  resumeData: ResumeData;
}

export interface SaveDraftOptions {
  baseCommitId?: string;
  baseSnapshot?: ApiResumeData;
  preserveExistingBase?: boolean;
}

export interface SaveDraftResult {
  saved: boolean;
  error?: 'quota_exceeded' | 'storage_unavailable' | 'write_failed';
  message?: string;
}

function getStorage(storage?: Storage): Storage | null {
  try {
    if (storage) return storage;
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const domErr = err as { name?: string; code?: number };
  return (
    domErr.name === 'QuotaExceededError' ||
    domErr.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    domErr.code === 22 ||
    domErr.code === 1014
  );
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
  storageOrOptions?: Storage | SaveDraftOptions,
  maybeStorage?: Storage
): SaveDraftResult {
  const isStorage =
    storageOrOptions &&
    typeof (storageOrOptions as Storage).getItem === 'function' &&
    typeof (storageOrOptions as Storage).setItem === 'function';

  const options: SaveDraftOptions = isStorage
    ? {}
    : ((storageOrOptions as SaveDraftOptions | undefined) ?? {});
  const store = getStorage(isStorage ? (storageOrOptions as Storage) : maybeStorage);
  if (!store) {
    return {
      saved: false,
      error: 'storage_unavailable',
      message:
        'Browser local draft storage is unavailable. Commit your changes to PostgreSQL before closing this tab.',
    };
  }

  const key = buildDraftStorageKey(userId, resumeId, branchId);
  let resolvedBaseCommitId = options.baseCommitId;
  let resolvedBaseSnapshot = options.baseSnapshot;

  if (options.preserveExistingBase !== false) {
    const existing = loadUnsavedDraft(userId, resumeId, branchId, store);
    if (existing?.baseCommitId) {
      resolvedBaseCommitId = existing.baseCommitId;
      resolvedBaseSnapshot = existing.baseSnapshot ?? resolvedBaseSnapshot;
    }
  }

  const record: CachedDraftRecord = {
    savedAt: new Date().toISOString(),
    ...(resolvedBaseCommitId ? { baseCommitId: resolvedBaseCommitId } : {}),
    ...(resolvedBaseSnapshot ? { baseSnapshot: resolvedBaseSnapshot } : {}),
    resumeData,
  };
  try {
    store.setItem(key, JSON.stringify(record));
    return { saved: true };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return {
        saved: false,
        error: 'quota_exceeded',
        message:
          'Browser storage quota exceeded; latest edits could not be cached locally. Commit your changes or free browser storage.',
      };
    }
    return {
      saved: false,
      error: 'write_failed',
      message:
        'Unable to cache unsaved draft in browser storage. Commit your changes to avoid losing work.',
    };
  }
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
  let raw: string | null = null;
  try {
    raw = store.getItem(key);
  } catch {
    return null;
  }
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
  try {
    store.removeItem(buildDraftStorageKey(userId, resumeId, branchId));
  } catch {
    // Ignore restricted storage removal failures
  }
}

export function hasAnyUserDrafts(userId: string, storage?: Storage): boolean {
  const store = getStorage(storage);
  if (!store || !userId) return false;
  const userPrefix = `${DRAFT_KEY_PREFIX}${userId}:`;
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key && key.startsWith(userPrefix)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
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
  try {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i);
      if (key && key.startsWith(userPrefix)) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      store.removeItem(key);
    }
  } catch {
    return keysToDelete.length;
  }
  return keysToDelete.length;
}
