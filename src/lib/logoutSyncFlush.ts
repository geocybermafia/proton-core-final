export interface FlushableSyncService {
  flushAll(userId?: string, options?: { force?: boolean }): Promise<void>;
}

export interface LogoutFlushResult {
  timedOut: boolean;
  completed: boolean;
  errors: unknown[];
}

export const DEFAULT_LOGOUT_FLUSH_TIMEOUT_MS = 4000;

/**
 * Flushes pending sync mutations for the signing-out user before clearing auth state.
 * Bounds waiting time so logout can never hang indefinitely, and never deletes
 * pending mutations if a flush fails or times out.
 */
export async function flushPendingMutationsBeforeLogout(
  userId: string | null | undefined,
  services: FlushableSyncService[],
  timeoutMs: number = DEFAULT_LOGOUT_FLUSH_TIMEOUT_MS
): Promise<LogoutFlushResult> {
  if (!userId || services.length === 0) {
    return { timedOut: false, completed: true, errors: [] };
  }

  const errors: unknown[] = [];
  const flushPromise = Promise.all(
    services.map(service =>
      Promise.resolve()
        .then(() => service.flushAll(userId, { force: true }))
        .catch(err => {
          errors.push(err);
        })
    )
  ).then(() => ({ timedOut: false, completed: true, errors }));

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<LogoutFlushResult>(resolve => {
    timeoutId = setTimeout(() => {
      resolve({ timedOut: true, completed: false, errors });
    }, Math.max(0, timeoutMs));
  });

  try {
    return await Promise.race([flushPromise, timeoutPromise]);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}
