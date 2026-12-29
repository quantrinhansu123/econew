export type BotEndpoint = {
  method: 'GET';
  path: string;
  description: string;
  params: string[];
};

/**
 * Danh sach endpoint GET an toan cho bot Zalo (chi doc, khong gom tai chinh/luong/cham cong).
 * Dung chung cho guard x-api-key va endpoint /api/v1/bot/catalog.
 * Path tinh tu sau /api/v1, co the co tham so :id.
 */
export const BOT_ENDPOINTS: BotEndpoint[] = [
  {
    method: 'GET',
    path: '/waybills',
    description: 'Tim kiem van don theo ma van don, ten/SDT nguoi gui/nhan, ma khach hang, noi dung, ghi chu, trang thai, buu cuc, ngay.',
    params: ['keyword', 'ma_kh', 'status', 'origin_hub_id', 'dest_hub_id', 'current_hub_id', 'hub_id', 'priority', 'payment_type', 'route_code', 'from_date', 'to_date', 'sent_from', 'sent_to', 'noi_den', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/waybills/inventory',
    description: 'Danh sach don ton kho (chua dong xep/chua hoan tat) theo tu khoa, buu cuc, trang thai, ngay.',
    params: ['keyword', 'hub_id', 'status', 'priority', 'payment_type', 'noi_den', 'from_date', 'to_date', 'received_from', 'received_to', 'only_incomplete_split', 'list_scope', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/waybills/incoming',
    description: 'Danh sach don hang den (incoming) theo tu khoa, buu cuc, trang thai, ngay.',
    params: ['keyword', 'hub_id', 'status', 'origin_hub_id', 'dest_hub_id', 'from_date', 'to_date', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/waybills/overdue',
    description: 'Danh sach van don giao qua han (overdue) theo tu khoa, buu cuc, trang thai, ngay.',
    params: ['keyword', 'hub_id', 'status', 'origin_hub_id', 'dest_hub_id', 'from_date', 'to_date', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/waybills/delivery-tasks',
    description: 'Danh sach nhiem vu giao hang (don can giao) theo tu khoa, trang thai, buu cuc, ngay.',
    params: ['keyword', 'hub_id', 'status', 'origin_hub_id', 'dest_hub_id', 'from_date', 'to_date', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/waybills/load-planning/board',
    description: 'Bang xep hang len xe / dong xep theo chuyen, buu cuc, xe, NCC, trang thai xep.',
    params: ['keyword', 'origin_hub_id', 'dest_hub_id', 'truck_id', 'load_status', 'date_from', 'date_to', 'ten_cty', 'vendor_id', 'limit'],
  },
  {
    method: 'GET',
    path: '/trips',
    description: 'Danh sach chuyen xe theo tu khoa (bien so, ma bang ke, buu cuc), trang thai, xe, buu cuc, ngay khoi hanh.',
    params: ['keyword', 'status', 'truck_id', 'start_hub_id', 'end_hub_id', 'departure_from', 'departure_to', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/trucks',
    description: 'Danh muc xe van tai theo tu khoa, bien so, trang thai, loai xe, tai xe, NCC, hinh thuc so huu, buu cuc.',
    params: ['keyword', 'status', 'loai_xe', 'driver_id', 'vendor_id', 'ownership_type', 'hub_id', 'hub_codes', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/vehicle-directory',
    description: 'Danh muc phuong tien/doi xe doi tac theo tu khoa bien so hoac ten.',
    params: ['q', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/hubs',
    description: 'Danh sach buu cuc theo tu khoa, ten/ma, tinh, quan/huyen, loai, trang thai.',
    params: ['keyword', 'status', 'province', 'district', 'type', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/customers',
    description: 'Danh sach khach hang theo tu khoa ten/ma khach hang, trang thai tam dung.',
    params: ['keyword', 'is_suspended', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/customer-directory',
    description: 'Danh ba khach hang theo tu khoa ten/so dien thoai/ma khach hang.',
    params: ['q', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/vendors',
    description: 'Danh sach nha cung cap (NCC) theo tu khoa, trang thai, loai dich vu, tinh, loai hop dong.',
    params: ['keyword', 'status', 'service_type', 'province', 'contract_type', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/orders',
    description: 'Danh sach don hang theo tu khoa, phan trang.',
    params: ['keyword', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/warehouses',
    description: 'Danh sach kho theo tu khoa, phan trang.',
    params: ['q', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/north-south-shipments',
    description: 'Danh sach van chuyen Bac - Nam theo tu khoa, phan trang.',
    params: ['q', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/chanh-shipments',
    description: 'Danh sach chanh theo tu khoa, phan trang.',
    params: ['q', 'page', 'limit'],
  },
  {
    method: 'GET',
    path: '/carrier-directory',
    description: 'Danh ba nha xe / doi tac van tai theo tu khoa, phan trang.',
    params: ['q', 'page', 'limit'],
  },
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function routePattern(path: string): RegExp {
  const source = path
    .split('/')
    .map((part) => (part.startsWith(':') ? '[^/]+' : escapeRegExp(part)))
    .join('/');
  return new RegExp(`^${source}/?$`, 'i');
}

export function findBotEndpoint(method: string, relativePath: string): BotEndpoint | null {
  if (!['GET', 'HEAD'].includes(String(method).toUpperCase())) return null;
  const path = `/${String(relativePath || '').replace(/^\/+/, '').replace(/\/+$/, '')}`;
  return BOT_ENDPOINTS.find((endpoint) => routePattern(endpoint.path).test(path)) ?? null;
}
