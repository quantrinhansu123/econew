export async function loadRemainingPages<T>(
  totalPages: number,
  loadPage: (page: number) => Promise<T[]>,
  signal?: AbortSignal,
): Promise<T[]> {
  const items: T[] = [];
  for (let page = 2; page <= totalPages; page += 2) {
    if (signal?.aborted) throw new DOMException('Request aborted', 'AbortError');
    const requests = [loadPage(page)];
    if (page < totalPages) requests.push(loadPage(page + 1));
    for (const batch of await Promise.all(requests)) items.push(...batch);
  }
  return items;
}
