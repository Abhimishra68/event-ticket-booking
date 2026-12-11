import { ConflictError } from '../../src/errors/app-error';
import { withDeadlockRetry } from '../../src/lib/tx-retry';

describe('TC93 – Bounded Deadlock & Serialization Retry Helper', () => {
  it('retries transient PostgreSQL deadlock/serialization errors up to maxAttempts and succeeds cleanly', async () => {
    let attempts = 0;
    const operation = jest.fn(async () => {
      attempts += 1;
      if (attempts < 3) {
        const deadlockErr = Object.assign(new Error('deadlock detected'), { code: '40P01' });
        throw deadlockErr;
      }
      return { ok: true };
    });

    const result = await withDeadlockRetry(operation, { maxAttempts: 3, baseDelayMs: 1 });

    expect(result).toEqual({ ok: true });
    expect(operation).toHaveBeenCalledTimes(3);
  });

  it('does not retry non-deadlock domain errors and stops after bounded maxAttempts on persistent deadlocks', async () => {
    const conflictOp = jest.fn(async () => {
      throw new ConflictError('Not enough seats');
    });

    await expect(withDeadlockRetry(conflictOp, { maxAttempts: 3, baseDelayMs: 1 })).rejects.toThrow(
      ConflictError,
    );
    expect(conflictOp).toHaveBeenCalledTimes(1);

    const persistentDeadlock = jest.fn(async () => {
      throw Object.assign(new Error('Transaction failed due to a write conflict'), {
        code: 'P2034',
      });
    });

    await expect(
      withDeadlockRetry(persistentDeadlock, { maxAttempts: 3, baseDelayMs: 1 }),
    ).rejects.toThrow(/write conflict/i);
    expect(persistentDeadlock).toHaveBeenCalledTimes(3);
  });
});
