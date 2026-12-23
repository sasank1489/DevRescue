// Each resource has at most one running request and one queued revision.
export function latestOnly<T>(run: (value: T) => Promise<void>) {
  let pending: { value: T } | undefined;
  let running = false;
  let closed = false;
  async function drain() {
    running = true;
    try {
      while (!closed && pending) {
        const { value } = pending;
        pending = undefined;
        await run(value);
      }
    } finally {
      running = false;
    }
  }
  return {
    push(value: T) {
      if (closed) return;
      pending = { value };
      if (!running) void drain();
    },
    close() {
      closed = true;
      pending = undefined;
    },
  };
}
