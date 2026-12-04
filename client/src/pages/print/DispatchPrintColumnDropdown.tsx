import { clsx } from 'clsx';
import { useMemo } from 'react';
import ColumnVisibilityDropdown from '../../components/ui/ColumnVisibilityDropdown';
import {
  getSelectableDispatchColumns,
  resolveVisibleDispatchColumnIds,
  type DispatchPrintColumnId,
} from './dispatchPrintColumns';

interface Props {
  value: DispatchPrintColumnId[];
  canViewPricing: boolean;
  onChange: (ids: DispatchPrintColumnId[]) => void;
  className?: string;
}

export default function DispatchPrintColumnDropdown({ value, canViewPricing, onChange, className }: Props) {
  const options = useMemo(() => getSelectableDispatchColumns(canViewPricing), [canViewPricing]);
  return (
    <ColumnVisibilityDropdown
      value={value}
      options={options}
      onChange={(ids) => onChange(resolveVisibleDispatchColumnIds(ids, canViewPricing))}
      heading="Cột in"
      title="Chọn cột hiển thị khi in phiếu kê"
      className={clsx('min-w-[148px]', className)}
    />
  );
}
