import { describe, it, expect } from 'vitest';
import {
  calendarDateSchema,
  createApplicationRequestSchema,
  isSafeHttpJobUrl,
  isValidCalendarDate,
  transitionApplicationRequestSchema,
  updateApplicationRequestSchema,
} from '../schemas/application.schema';
import {
  computeEffectiveStageHistory,
  evaluateJdAnalysisCompatibilityWithCommit,
} from './application.service';
import type { ApplicationEventSelect } from '../db/schema';

function makeEventRow(
  overrides: Partial<ApplicationEventSelect> & Pick<ApplicationEventSelect, 'id' | 'sequenceNumber' | 'eventType' | 'toStatus'>
): ApplicationEventSelect {
  return {
    resumeId: '00000000-0000-4000-8000-000000000001',
    applicationId: '00000000-0000-4000-8000-000000000002',
    applicationVersion: overrides.sequenceNumber,
    fromStatus: null,
    eventDate: '2026-03-01',
    note: '',
    isCorrection: false,
    correctsEventId: null,
    createdAt: new Date('2026-03-01T12:00:00.000Z'),
    ...overrides,
  };
}

describe('Phase 8 Application Schema & Service Unit Tests', () => {
  describe('Calendar Date & URL Validation', () => {
    it('validates real Gregorian calendar dates including leap years', () => {
      expect(isValidCalendarDate('2024-02-29')).toBe(true);
      expect(isValidCalendarDate('2025-02-29')).toBe(false);
      expect(isValidCalendarDate('2026-02-30')).toBe(false);
      expect(isValidCalendarDate('2026-04-31')).toBe(false);
      expect(isValidCalendarDate('2026-13-01')).toBe(false);
      expect(calendarDateSchema.safeParse('2026-06-15').success).toBe(true);
      expect(calendarDateSchema.safeParse('2026-02-30').success).toBe(false);
    });

    it('accepts safe http/https URLs and rejects unsafe schemes or oversized URLs', () => {
      expect(isSafeHttpJobUrl('https://jobs.example.com/roles/123')).toBe(true);
      expect(isSafeHttpJobUrl('http://careers.localhost/dev')).toBe(true);
      expect(isSafeHttpJobUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeHttpJobUrl('data:text/html,hi')).toBe(false);
      expect(isSafeHttpJobUrl('not a url')).toBe(false);
      expect(isSafeHttpJobUrl(`https://example.com/${'a'.repeat(2050)}`)).toBe(false);
    });

    it('rejects oversized text fields, forbidden create statuses, and strict patch provenance tampering', () => {
      expect(
        createApplicationRequestSchema.safeParse({
          company: 'Acme',
          jobTitle: 'Staff Engineer',
          status: 'interview',
        }).success
      ).toBe(false);

      expect(
        createApplicationRequestSchema.safeParse({
          company: 'Acme',
          jobTitle: 'Staff Engineer',
          status: 'saved',
          appliedDate: '2026-03-01',
        }).success
      ).toBe(false);

      expect(
        createApplicationRequestSchema.safeParse({
          company: 'x'.repeat(256),
          jobTitle: 'Staff Engineer',
        }).success
      ).toBe(false);

      expect(
        updateApplicationRequestSchema.safeParse({
          expectedVersion: 1,
          submittedAt: '2026-01-01T00:00:00Z',
        }).success
      ).toBe(false);

      expect(
        transitionApplicationRequestSchema.safeParse({
          expectedVersion: 2,
          toStatus: 'applied',
          isCorrection: true,
          note: 'ok', // missing correctsEventId and too short
        }).success
      ).toBe(false);
    });
  });

  describe('Effective Stage History & Correction Filtering', () => {
    it('excludes an accidental offer superseded by a stage_correction from effective reached statuses', () => {
      const e1 = makeEventRow({
        id: '11111111-1111-4111-8111-111111111111',
        sequenceNumber: 1,
        eventType: 'created',
        fromStatus: null,
        toStatus: 'applied',
      });
      const e2 = makeEventRow({
        id: '22222222-2222-4222-8222-222222222222',
        sequenceNumber: 2,
        eventType: 'stage_transition',
        fromStatus: 'applied',
        toStatus: 'screening',
      });
      const e3 = makeEventRow({
        id: '33333333-3333-4333-8333-333333333333',
        sequenceNumber: 3,
        eventType: 'stage_transition',
        fromStatus: 'screening',
        toStatus: 'offer', // accidental click
      });
      const e4 = makeEventRow({
        id: '44444444-4444-4444-8444-444444444444',
        sequenceNumber: 4,
        eventType: 'stage_correction',
        fromStatus: 'offer',
        toStatus: 'screening',
        note: 'Accidental offer click; actually awaiting recruiter verdict',
        isCorrection: true,
        correctsEventId: e3.id,
      });
      const e5 = makeEventRow({
        id: '55555555-5555-4555-8555-555555555555',
        sequenceNumber: 5,
        eventType: 'stage_transition',
        fromStatus: 'screening',
        toStatus: 'rejected',
      });

      const computed = computeEffectiveStageHistory([e5, e2, e4, e1, e3]);
      expect(computed.events.map((e) => e.sequenceNumber)).toEqual([1, 2, 3, 4, 5]);
      expect(computed.events[2].supersededByEventId).toBe(e4.id);
      expect(computed.effectiveEvents.map((e) => e.id)).toEqual([e1.id, e2.id, e4.id, e5.id]);
      expect(computed.effectiveReachedStatuses).toEqual(['applied', 'screening', 'rejected']);
      expect(computed.effectiveReachedStatuses).not.toContain('offer');
    });
  });

  describe('Conservative JD Analysis Compatibility', () => {
    it('allows only exact commit match or exact evaluatedSnapshotHash equality', () => {
      const commit = { id: 'c1', snapshotHash: 'abc123' };

      expect(
        evaluateJdAnalysisCompatibilityWithCommit(commit, {
          targetType: 'commit',
          commitId: 'c1',
          evaluatedSnapshotHash: 'abc123',
        })
      ).toEqual({ compatible: true, reason: 'exact_commit_match' });

      expect(
        evaluateJdAnalysisCompatibilityWithCommit(commit, {
          targetType: 'commit',
          commitId: 'c-other-restored',
          evaluatedSnapshotHash: 'abc123',
        })
      ).toEqual({ compatible: true, reason: 'exact_snapshot_hash_match' });

      expect(
        evaluateJdAnalysisCompatibilityWithCommit(commit, {
          targetType: 'draft',
          commitId: null,
          evaluatedSnapshotHash: 'abc123',
        })
      ).toEqual({ compatible: true, reason: 'exact_snapshot_hash_match' });

      // Different commit or draft hash (including temp-ID mismatch) must be strictly rejected
      expect(
        evaluateJdAnalysisCompatibilityWithCommit(commit, {
          targetType: 'draft',
          commitId: null,
          evaluatedSnapshotHash: 'different-hash-because-temp-ids-changed',
        })
      ).toEqual({ compatible: false, reason: 'snapshot_hash_mismatch' });

      expect(
        evaluateJdAnalysisCompatibilityWithCommit(commit, {
          targetType: 'commit',
          commitId: 'c0',
          evaluatedSnapshotHash: 'old-hash',
        })
      ).toEqual({ compatible: false, reason: 'snapshot_hash_mismatch' });
    });
  });
});
