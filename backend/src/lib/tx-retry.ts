export interface DeadlockRetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
}

function isTransientDeadlockError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const record = error as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
  const code = typeof record.code === 'string' ? record.code : undefined;
  const metaCode = typeof record.meta?.code === 'string' ? record.meta.code : undefined;

  if (
    code === 'P2034' ||
    code === '40P01' ||
    code === '40001' ||
    metaCode === '40P01' ||
    metaCode === '40001'
  ) {
    return true;
  }

  return (
    typeof record.message === 'string' &&
    /deadlock detected|write conflict|could not serialize access/i.test(record.message)
  );
}

/**
 * Executes a transactional operation with bounded retries on transient PostgreSQL
 * deadlock (40P01) or serialization/write-conflict (40001 / P2034) errors.
 */
export async function withDeadlockRetry<T>(
  operation: () => Promise<T>,
  options: DeadlockRetryOptions = {},
): Promise<T> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 20);

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isTransientDeadlockError(error)) {
        throw error;
      }

      const delayMs = baseDelayMs * attempt;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }

  throw new Error('Exhausted deadlock retries');
}
