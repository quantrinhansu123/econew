export type TripStatus = 'PLANNED' | 'IN_TRANSIT' | 'ARRIVED' | 'COMPLETED' | 'CANCELLED' | string;
export type PaymentType = 'PP' | 'CC' | 'COD' | string;

export interface HubSummary { id?: string | number | null; code?: string | null; name?: string | null; address?: string | null; transit_days?: number | null; }
export interface VendorSummary { id?: string | number | null; code?: string | null; name?: string | null; payable_balance?: number | string | null; }
export interface TruckSummary { id?: string | number | null; license_plate?: string | null; bks?: string | null; nha_xe?: string | null; ten_lai_xe?: string | null; loai_xe?: string | null; ownership_type?: 'INTERNAL' | 'VENDOR' | string | null; phone?: string | null; status?: string | null; payload?: number | null; fuel_consumption_limit?: number | null; vendor?: VendorSummary | null; vendor_id?: string | number | null; driver?: { id?: string | number | null; name?: string | null; full_name?: string | null; phone?: string | null } | null; }
export interface ManifestSummary { id?: string | number | null; manifest_code?: string | null; seal_code?: string | null; status?: string | null; origin_hub_id?: string | number | null; dest_hub_id?: string | number | null; origin_hub?: HubSummary | null; dest_hub?: HubSummary | null; }

export interface WaybillSummary {
  allocated_cod?: number | null;
  allocated_collect?: number | null;
  id?: string | number;
  loading_position?: number | string | null;
  package_count?: number | string | null;
  waybill_code?: string | null;
  sender_info?: string | null;
  receiver_info?: string | null;
  noi_dung?: string | null;
  bill_cargo_description?: string | null;
  loaded_cargo_description?: string | null;
  dispatch_fields?: Record<string, string | number | null | undefined> | null;
  order_total_packages?: number | string | null;
  weight?: number | string | null;
  length?: number | string | null;
  width?: number | string | null;
  height?: number | string | null;
  volumetric_weight?: number | string | null;
  payment_type?: PaymentType | null;
  current_state?: string | null;
  cost_amount?: number | string | null;
  origin_hub_id?: string | number | null;
  dest_hub_id?: string | number | null;
}

export interface ManifestDetail extends ManifestSummary {
  note?: string | null;
  waybills?: WaybillSummary[];
  manifest_waybills?: Array<{ waybill_id?: string | number | null; loading_position?: number | string | null; dispatch_fields?: Record<string, string | number | null | undefined> | null; waybill?: WaybillSummary | null }>;
}

export interface Trip {
  id: string | number;
  truck_id?: string | number | null;
  manual_license_plate?: string | null;
  manifest_id?: string | number | null;
  start_hub_id?: string | number | null;
  end_hub_id?: string | number | null;
  departure_time?: string | null;
  arrival_time?: string | null;
  expected_arrival_time?: string | null;
  actual_total_weight?: number | null;
  actual_total_volume?: number | null;
  driver_name?: string | null;
  driver_phone?: string | null;
  status?: TripStatus | null;
  fuel_actual?: number | null;
  fuel_cost?: number | string | null;
  other_costs?: number | string | null;
  trip_cost?: number | string | null;
  vendor_id?: string | number | null;
  vendor?: VendorSummary | null;
  truck?: TruckSummary | null;
  manifest?: ManifestSummary | null;
  start_hub?: HubSummary | null;
  end_hub?: HubSummary | null;
  created_at?: string | null;
  route_label?: string | null;
  delivery_summary?: {
    total_waybills: number;
    processed_waybills: number;
    delivered_waybills: number;
    pending_delivery_waybills: number;
    completed_waybills: number;
  } | null;
  route_stops?: Array<{
    hub_id: string | number;
    hub_code?: string | null;
    hub_name?: string | null;
    expected_arrival_at?: string | null;
    transit_days?: number | null;
  }>;
}

export interface ListResponse<T> {
  data?: T[];
  items?: T[];
  trips?: T[];
  hubs?: T[];
  trucks?: T[];
  manifests?: T[];
  total?: number;
  meta?: { total?: number; page?: number; limit?: number; totalPages?: number; total_pages?: number };
}

export interface TripFilters {
  keyword: string;
  status: string[];
  start_hub_id: string[];
  end_hub_id: string[];
  departure_from: string;
  departure_to: string;
  page: number;
  limit: number;
}

export interface WaybillFilters {
  keyword: string;
  current_state: string[];
  origin_hub_id: string[];
  dest_hub_id: string[];
  payment_type: string[];
  page: number;
  limit: number;
}

export interface FilterOption { value: string; label: string; }
export type TripAction = 'start' | 'arrive' | 'complete' | 'cancel';

export interface TripCreateHubSummary {
  id: string | number;
  code?: string | null;
  name?: string | null;
  address?: string | null;
  status?: string | null;
  transit_days?: number | null;
}

export interface TripCreateTruckSummary {
  id: string | number;
  license_plate?: string | null;
  bks?: string | null;
  nha_xe?: string | null;
  ownership_type?: 'INTERNAL' | 'VENDOR' | string | null;
  hub_id?: string | number | null;
  hub?: HubSummary | null;
  payload?: number | null;
  status?: string | null;
  fuel_consumption_limit?: number | null;
  vendor?: VendorSummary | null;
  vendor_id?: string | number | null;
  warning?: string | null;
  warnings?: string[] | null;
}

export interface TripCreateDriverSummary {
  id: string | number;
  full_name?: string | null;
  name?: string | null;
  username?: string | null;
  phone?: string | null;
}

export interface TripCreateManifestSummary {
  id: string | number;
  manifest_code?: string | null;
  seal_code?: string | null;
  origin_hub_id?: string | number | null;
  dest_hub_id?: string | number | null;
  status?: string | null;
  warning?: string | null;
  warnings?: string[] | null;
  origin_hub?: TripCreateHubSummary | null;
  dest_hub?: TripCreateHubSummary | null;
}

export interface TripCreateFormState {
  transport_mode: 'INTERNAL' | 'VENDOR';
  truck_id: string;
  manifest_id: string;
  start_hub_id: string;
  end_hub_id: string;
  departure_time: string;
  arrival_time: string;
  trip_cost: string;
  driver_user_id: string;
  driver_name: string;
  driver_phone: string;
}

export type TripCreatePayload = {
  truck_id: number | string;
  manifest_id?: number | string;
  start_hub_id: number | string;
  end_hub_id: number | string;
  departure_time: string;
  arrival_time?: string;
  trip_cost?: number;
  other_costs?: number;
  driver_name?: string;
  driver_phone?: string;
};

export type TripCreateFieldErrors = Partial<Record<keyof TripCreateFormState, string>>;

export interface TripExpense {
  id: string | number;
  trip_id: string | number;
  category?: string | null;
  amount?: number | string | null;
  description?: string | null;
  hub_id?: string | number | null;
  vendor_id?: string | number | null;
  vendor?: VendorSummary | null;
  fund_id?: string | number | null;
  fund?: { id?: string | number | null; code?: string | null; name?: string | null; hub?: HubSummary | null } | null;
  receipt_urls?: string[] | null;
  created_at?: string | null;
  [key: string]: unknown;
}

export interface LoadingSequenceItem {
  waybill_id: string | number;
  loading_position?: number | null;
  loaded_at?: string | null;
  waybill?: WaybillSummary & {
    noi_den?: string | null;
    receiver_address?: string | null;
    receiver_phone?: string | null;
    the_tich_m3?: number | null;
    cod_amount?: number | string | null;
  };
}

export interface LoadingSequenceResponse {
  trip: Trip & { truck?: TruckSummary | null };
  items: LoadingSequenceItem[];
  totals: {
    planned_weight: number;
    planned_volume: number;
    actual_weight?: number | null;
    actual_volume?: number | null;
  };
}

export interface ExpectedArrivalTrip extends Trip {
  waybill_count?: number;
  planned_total_weight?: number;
  planned_total_volume?: number;
  license_plate?: string | null;
}

export const EXPENSE_CATEGORY_LABELS: Record<string, string> = {
  HCM_WAREHOUSE: 'Chi kho HCM',
  WAREHOUSE: 'Kho / bưu cục',
  EN_ROUTE_DROP: 'Thả hàng dọc đường',
  FUEL: 'Nhiên liệu',
  TOLL: 'Cầu đường',
  LOADING_UNLOADING: 'Bốc xếp',
  PARKING: 'Bến bãi / gửi xe',
  REPAIR: 'Sửa chữa',
  DRIVER_ALLOWANCE: 'Phụ cấp tài xế',
  OTHER: 'Khác',
};

export interface TripExpenseListResponse {
  data?: TripExpense[];
  items?: TripExpense[];
  expenses?: TripExpense[];
  total?: number;
  meta?: { total?: number; page?: number; limit?: number; totalPages?: number; total_pages?: number };
}

export interface TripExpenseFilters {
  keyword: string;
  approval_status: string[];
  trip_type: string[];
  date_range: string[];
  page: number;
  limit: number;
}

export interface TripApprovalStatus {
  trip_id?: string | number;
  status?: string | null;
  type?: 'internal' | 'vendor' | string;
  [key: string]: unknown;
}

export type TripCostApprovalType = 'internal' | 'vendor';
