import { expect, it } from 'vitest';
import { loadRemainingPages } from './loadRemainingPages';

it('loads pages in order with at most two additional requests at a time', async () => {
  let active = 0;
  let maximum = 0;
  const items = await loadRemainingPages(6, async (page) => {
    maximum = Math.max(maximum, ++active);
    await Promise.resolve();
    active -= 1;
    return [page];
  });
  expect(items).toEqual([2, 3, 4, 5, 6]);
  expect(maximum).toBe(2);
});

it('stops requesting further pages after cancellation', async () => {
  const controller = new AbortController();
  const requested: number[] = [];
  const result = loadRemainingPages(5, async (page) => {
    requested.push(page);
    if (page === 3) controller.abort();
    return [page];
  }, controller.signal);
  await expect(result).rejects.toMatchObject({ name: 'AbortError' });
  expect(requested).toEqual([2, 3]);
});
