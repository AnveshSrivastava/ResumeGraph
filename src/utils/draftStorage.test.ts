import { describe, it, expect, beforeEach } from 'vitest';
import { MASTER_RESUME_DATA } from '../data/initialData';
import {
  buildDraftStorageKey,
  clearUnsavedDraft,
  clearUserDrafts,
  loadUnsavedDraft,
  saveUnsavedDraft,
} from './draftStorage';

describe('draftStorage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('namespaces drafts strictly by userId, resumeId, and branchId without deleting legacy keys or other users', () => {
    const keyAlice = buildDraftStorageKey('user-alice', 'resume-1', 'branch-main');
    expect(keyAlice).toBe('rf_unsaved_draft:user-alice:resume-1:branch-main');

    // Legacy localStorage keys remain untouched
    window.localStorage.setItem('resumeflow_branches', JSON.stringify([{ id: 'legacy' }]));
    window.localStorage.setItem('resumeflow_has_profile', 'true');

    saveUnsavedDraft('user-alice', 'resume-1', 'branch-main', {
      ...MASTER_RESUME_DATA,
      summary: { text: 'Alice unsaved draft' },
    });
    saveUnsavedDraft('user-bob', 'resume-1', 'branch-main', {
      ...MASTER_RESUME_DATA,
      summary: { text: 'Bob unsaved draft' },
    });

    expect(loadUnsavedDraft('user-alice', 'resume-1', 'branch-main')?.resumeData.summary.text).toBe(
      'Alice unsaved draft'
    );
    expect(loadUnsavedDraft('user-bob', 'resume-1', 'branch-main')?.resumeData.summary.text).toBe(
      'Bob unsaved draft'
    );

    const removed = clearUserDrafts('user-alice');
    expect(removed).toBe(1);

    // Alice's draft cleared, Bob's draft and legacy data untouched
    expect(loadUnsavedDraft('user-alice', 'resume-1', 'branch-main')).toBeNull();
    expect(loadUnsavedDraft('user-bob', 'resume-1', 'branch-main')?.resumeData.summary.text).toBe(
      'Bob unsaved draft'
    );
    expect(window.localStorage.getItem('resumeflow_has_profile')).toBe('true');
    expect(window.localStorage.getItem('resumeflow_branches')).toContain('legacy');
  });

  it('supports single-draft removal and safely ignores corrupted JSON', () => {
    saveUnsavedDraft('user-1', 'res-1', 'br-1', MASTER_RESUME_DATA);
    clearUnsavedDraft('user-1', 'res-1', 'br-1');
    expect(loadUnsavedDraft('user-1', 'res-1', 'br-1')).toBeNull();

    const key = buildDraftStorageKey('user-1', 'res-1', 'br-1');
    window.localStorage.setItem(key, '{bad-json');
    expect(loadUnsavedDraft('user-1', 'res-1', 'br-1')).toBeNull();
  });
});
