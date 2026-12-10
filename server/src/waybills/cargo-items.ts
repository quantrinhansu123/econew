export interface CargoAllocation {
  code: string;
  package_count: number;
}

export interface CargoItem extends CargoAllocation {
  weight?: number;
  volume_m3?: number;
}

export function takeCargo<T extends CargoAllocation>(items: T[], count: number): CargoAllocation[] {
  const selected: CargoAllocation[] = [];
  for (const item of items) {
    if (count <= 0) break;
    const packageCount = Math.min(count, item.package_count);
    if (packageCount) selected.push({ code: item.code, package_count: packageCount });
    count -= packageCount;
  }
  return selected;
}

export function isValidCargoAllocation(
  selected: CargoAllocation[],
  remaining: CargoAllocation[],
  packageCount: number,
): boolean {
  const available = new Map(remaining.map((item) => [item.code, item.package_count]));
  return new Set(selected.map((item) => item.code)).size === selected.length
    && selected.every((item) => Number.isInteger(item.package_count)
      && item.package_count > 0 && item.package_count <= (available.get(item.code) ?? 0))
    && selected.reduce((sum, item) => sum + item.package_count, 0) === packageCount;
}

export function remainingCargo<T extends CargoAllocation>(items: T[], splits: { cargo_items?: CargoAllocation[] | null; package_count: number }[]): T[] {
  const allocated = new Map<string, number>();
  let unmapped = 0;
  for (const split of splits) {
    const cargo = takeCargo(split.cargo_items ?? [], split.package_count);
    unmapped += split.package_count - cargo.reduce((sum, item) => sum + item.package_count, 0);
    for (const item of cargo) allocated.set(item.code, (allocated.get(item.code) ?? 0) + item.package_count);
  }
  return items.flatMap((item) => {
    const available = Math.max(0, item.package_count - (allocated.get(item.code) ?? 0));
    const implicit = Math.min(unmapped, available);
    unmapped -= implicit;
    const remaining = available - implicit;
    return remaining ? [{ ...item, package_count: remaining }] : [];
  });
}

export const cargoDescription = (items: CargoAllocation[]) => items.map(({ code, package_count }) => `${code} · ${package_count} kiện`).join('\n');

export function allocatedCargoDescription(splits: { cargo_items?: CargoAllocation[] | null; package_count: number }[]): string {
  const counts = new Map<string, number>();
  for (const split of splits) {
    for (const item of takeCargo(split.cargo_items ?? [], split.package_count)) {
      counts.set(item.code, (counts.get(item.code) ?? 0) + item.package_count);
    }
  }
  return cargoDescription(Array.from(counts, ([code, package_count]) => ({ code, package_count })));
}
