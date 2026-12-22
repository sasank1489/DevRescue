"use client";

import { useRef, useState } from "react";

export function useAction(refresh: () => void) {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>();
  async function run(action: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError(undefined);
    try {
      await action();
    } catch (error) {
      setError(error);
    } finally {
      refresh();
      lock.current = false;
      setPending(false);
    }
  }
  return { run, pending, error };
}

export function usePage<T extends string | number>() {
  const [pages, setPages] = useState<T[]>([]);
  return {
    current: pages.at(-1) ?? null,
    previous: pages.length ? () => setPages((items) => items.slice(0, -1)) : undefined,
    next: (cursor: T | null | undefined) =>
      cursor == null ? undefined : () => setPages((items) => [...items, cursor]),
  };
}
