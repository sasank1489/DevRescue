import { expect, it } from "vitest";
import { latestOnly } from "../lib/latest";

function delayed() {
  let resolve = () => {};
  const promise = new Promise<void>((release) => {
    resolve = release;
  });
  return { promise, resolve };
}

it("keeps one active request and only the newest queued refresh during a burst", async () => {
  const first = delayed();
  const started: number[] = [];
  const queue = latestOnly<number>(async (revision) => {
    started.push(revision);
    if (revision === 1) await first.promise;
  });
  for (let revision = 1; revision <= 50; revision++) queue.push(revision);
  expect(started).toEqual([1]);
  first.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(started).toEqual([1, 50]);
});

it("drops queued refreshes when the route or session closes", async () => {
  const first = delayed();
  const started: number[] = [];
  const queue = latestOnly<number>(async (revision) => {
    started.push(revision);
    await first.promise;
  });
  queue.push(1);
  queue.push(2);
  queue.close();
  queue.push(3);
  first.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(started).toEqual([1]);
});
