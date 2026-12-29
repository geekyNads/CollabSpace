export function idempotentShutdown(action: () => Promise<void>): () => Promise<void> {
  let shutdownPromise: Promise<void> | undefined;
  return () => {
    shutdownPromise ??= Promise.resolve().then(action);
    return shutdownPromise;
  };
}
