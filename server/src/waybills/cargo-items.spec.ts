import { remainingCargo, takeCargo } from './cargo-items';

describe('cargo remaining after loading', () => {
  const items = [{ code: 'A', package_count: 5 }, { code: 'B', package_count: 3 }];

  it('only subtracts codes that were actually loaded', () => {
    const loaded = { package_count: 2, cargo_items: [{ code: 'B', package_count: 2 }] };
    expect(remainingCargo(items, [loaded])).toEqual([{ code: 'A', package_count: 5 }, { code: 'B', package_count: 1 }]);
    expect(remainingCargo(items, [])).toEqual(items);
  });

  it('preserves identified allocations when another loading path records only a package total', () => {
    const loaded = takeCargo(items, 2);
    expect(remainingCargo(items, [{ package_count: 2, cargo_items: loaded }, { package_count: 4 }])).toEqual([{ code: 'B', package_count: 2 }]);
  });
});
