import { describe, it, expect, vi } from 'vitest';
import { SessionService } from './session.service';

describe('SessionService Bounded Expired-Session Cleanup', () => {
  it('deletes only expired rows in bounded batches without touching active sessions', async () => {
    const expiredIds = ['hash-exp-1', 'hash-exp-2'];
    const limitMock = vi.fn().mockResolvedValue(expiredIds.map((idHash) => ({ idHash })));
    const whereSelectMock = vi.fn().mockReturnValue({ limit: limitMock });
    const fromMock = vi.fn().mockReturnValue({ where: whereSelectMock });
    const selectMock = vi.fn().mockReturnValue({ from: fromMock });

    const returningMock = vi.fn().mockResolvedValue(expiredIds.map((idHash) => ({ idHash })));
    const whereDeleteMock = vi.fn().mockReturnValue({ returning: returningMock });
    const deleteMock = vi.fn().mockReturnValue({ where: whereDeleteMock });

    const fakeDb = {
      select: selectMock,
      delete: deleteMock,
      insert: vi.fn(),
      update: vi.fn(),
      transaction: vi.fn(),
    } as unknown as ConstructorParameters<typeof SessionService>[0];

    const service = new SessionService(fakeDb, {
      idleTtlMs: 60_000,
      absoluteTtlMs: 300_000,
      pruneIntervalMs: 10_000,
      pruneBatchLimit: 50,
    });

    const deletedCount = await service.pruneExpiredSessions(new Date('2026-12-08T12:00:00Z'));
    expect(deletedCount).toBe(2);
    expect(limitMock).toHaveBeenCalledWith(50);

    // maybePruneExpiredSessions enforces cooldown so repeated logins don't spam DB deletes
    const first = await service.maybePruneExpiredSessions(new Date('2026-12-08T12:05:00Z'));
    expect(first).toBe(2);
    const throttled = await service.maybePruneExpiredSessions(new Date('2026-12-08T12:05:01Z'));
    expect(throttled).toBe(0);
    expect(selectMock).toHaveBeenCalledTimes(2);
  });
});
