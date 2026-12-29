import {
  AlertTriangle,
  BadgeDollarSign,
  BarChart3,
  Building2,
  Calculator,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CreditCard,
  DatabaseBackup,
  FileSearch,
  FileText,
  Fuel,
  IdCard,
  MapPin,
  PackagePlus,
  PackageSearch,
  Printer,
  Route,
  Search,
  Settings,
  TruckIcon,
  Users,
  Warehouse,
  Receipt,
  ScanBarcode,
  Wallet,
} from 'lucide-react';
import type { ModuleCardProps } from '../components/ui/ModuleCard';
import { getHrmUrl } from '../lib/hrmLink';

const WAREHOUSE_STAFF = 1;
const PACKER = 2;
const DRIVER = 4;
const DISPATCHER = 8;
const ACCOUNTANT = 16;
const MANAGER = 32;
const DIRECTOR = 64;
const TREASURER = 128;

const WAREHOUSE_ROLES = WAREHOUSE_STAFF | PACKER;
const DELIVERY_ROLES = DRIVER | DISPATCHER;
const MANAGER_ROLES = MANAGER | DIRECTOR;

export type ModuleCardItem = Omit<ModuleCardProps, 'path'> & {
  path: string;
  requiredRoleMask?: number;
  directorOnly?: boolean;
  isHidden?: boolean;
  isPrint?: boolean;
};

export type ModuleGroup = {
  id: string;
  path: string;
  section: string;
  requiredRoleMask?: number;
  items: ModuleCardItem[];
};

export const moduleGroups: ModuleGroup[] = [
  {
    id: 'warehouse',
    path: '/warehouse',
    section: 'Quản lý kho & bưu cục',
    requiredRoleMask: WAREHOUSE_ROLES | DISPATCHER,
    items: [
      { icon: Warehouse, title: 'Danh sách đơn', description: 'Xem toàn bộ vận đơn theo ngày và mã bill.', colorScheme: 'blue', path: '/warehouse/orders', requiredRoleMask: WAREHOUSE_ROLES },
      { icon: Warehouse, title: 'Đơn tồn', description: 'Theo dõi vận đơn tồn kho chưa phân đủ kiện lên xe.', colorScheme: 'slate', path: '/warehouse/inventory', requiredRoleMask: DISPATCHER | MANAGER_ROLES },
      { icon: Building2, title: 'Danh sách Bưu cục', description: 'Tra cứu danh sách bưu cục HAN, HCM và thông tin vận hành.', colorScheme: 'blue', path: '/warehouse/hubs', requiredRoleMask: WAREHOUSE_ROLES },
      { icon: AlertTriangle, title: 'Tất cả chuyến xe', description: 'Theo dõi toàn bộ chuyến xe, lịch sử, ngày đến, BKS và tài xế.', colorScheme: 'orange', path: '/warehouse/incoming', requiredRoleMask: WAREHOUSE_ROLES },
      { icon: AlertTriangle, title: 'Xe đang đến', description: 'Chỉ hiện xe đang trên đường đến bưu cục hiện tại; xe đã đến sẽ tự ẩn.', colorScheme: 'orange', path: '/warehouse/incoming_hcm', requiredRoleMask: WAREHOUSE_ROLES },
      { icon: FileText, title: 'Chi tiết bảng kê', description: 'Xem danh sách bảng kê và mở bảng phát hàng ECO.', colorScheme: 'slate', path: '/warehouse/manifests', requiredRoleMask: WAREHOUSE_ROLES },
    ],
  },
  {
    id: 'orders',
    path: '/orders',
    section: 'Quản lý Đơn hàng',
    requiredRoleMask: WAREHOUSE_ROLES | ACCOUNTANT | MANAGER_ROLES,
    items: [
      { icon: PackagePlus, title: 'Nhập đơn mới', description: 'Tạo vận đơn và ghi nhận thông tin gửi hàng.', colorScheme: 'green', path: '/orders/new', requiredRoleMask: WAREHOUSE_STAFF | MANAGER_ROLES },
      { icon: Users, title: 'Danh sách Khách hàng', description: 'Tra cứu mã KH và thông tin người gửi từ vận đơn.', colorScheme: 'emerald', path: '/orders/customers', requiredRoleMask: WAREHOUSE_ROLES | MANAGER_ROLES },
      { icon: Warehouse, title: 'Danh sách đơn', description: 'Xem toàn bộ vận đơn theo ngày và mã bill.', colorScheme: 'blue', path: '/warehouse/orders', requiredRoleMask: WAREHOUSE_ROLES | ACCOUNTANT | MANAGER_ROLES },
      { icon: FileSearch, title: 'Tìm kiếm vận đơn', description: 'Tra cứu vận đơn theo mã, trạng thái và bưu cục.', colorScheme: 'slate', path: '/search/waybills' },
    ],
  },
  {
    id: 'delivery',
    path: '/delivery',
    section: 'Quản lý giao hàng',
    requiredRoleMask: WAREHOUSE_ROLES | DELIVERY_ROLES | MANAGER_ROLES,
    items: [
      { icon: ScanBarcode, title: 'Báo phát', description: 'Chụp phiếu có chữ ký, nhận diện mã và cập nhật giao thành công.', colorScheme: 'green', path: '/delivery/proof', requiredRoleMask: WAREHOUSE_ROLES | DELIVERY_ROLES | MANAGER_ROLES },
    ],
  },
  {
    id: 'trips',
    path: '/trips',
    section: 'Quản lý xe vận tải',
    requiredRoleMask: DISPATCHER,
    items: [
      { icon: TruckIcon, title: 'Bảng kê đơn đã đi', description: 'Theo dõi chuyến đã khởi hành/đã đến, in bảng kê và mở chi phí chuyến.', colorScheme: 'blue', path: '/trips/list', requiredRoleMask: DISPATCHER },
      { icon: Fuel, title: 'Chi phí phát sinh chuyến', description: 'Ghi nhận dầu và chi phí dọc đường.', colorScheme: 'orange', path: '/trips/expenses', requiredRoleMask: DISPATCHER },
      { icon: BadgeDollarSign, title: 'Lãi/lỗ tạm tính chuyến', description: 'Theo dõi hiệu quả chi phí chuyến xe.', colorScheme: 'purple', path: '/trips/profit', requiredRoleMask: MANAGER, isHidden: true },
      { icon: TruckIcon, title: 'Quản lý xe đường trục', description: 'Quản lý phương tiện chạy tuyến đường trục và trạng thái khai thác.', colorScheme: 'cyan', path: '/trips/trunk-vehicles', requiredRoleMask: DISPATCHER },
      { icon: TruckIcon, title: 'Xe nội bộ + tài xế', description: 'Danh sách xe HAN/HCM; tài xế được chọn riêng theo từng chuyến.', colorScheme: 'cyan', path: '/trucks', requiredRoleMask: DISPATCHER },
    ],
  },
  {
    id: 'search',
    path: '/search',
    section: 'Tìm kiếm chuyên sâu',
    items: [
      { icon: Search, title: 'Tìm kiếm tổng hợp', description: 'Nhập hoặc quét mã để mở đúng vận đơn, bảng kê và dữ liệu liên quan.', colorScheme: 'blue', path: '/search/general' },
      { icon: PackageSearch, title: 'Kết quả tìm kiếm — vận đơn', description: 'Xem kết quả tìm kiếm theo vận đơn.', colorScheme: 'green', path: '/search/waybills' },
      { icon: FileSearch, title: 'Kết quả tìm kiếm — chuyến xe', description: 'Xem kết quả tìm kiếm theo chuyến xe.', colorScheme: 'teal', path: '/search/trips' },
    ],
  },
  {
    id: 'fleet',
    path: '/fleet',
    section: 'Danh mục xe',
    requiredRoleMask: DISPATCHER | MANAGER_ROLES,
    items: [
      { icon: TruckIcon, title: 'BKS xe đối tác', description: 'Quản lý BKS gắn NCC; tài xế nhập riêng theo từng chuyến.', colorScheme: 'cyan', path: '/fleet/vehicles', requiredRoleMask: DISPATCHER | MANAGER_ROLES },
      { icon: TruckIcon, title: 'Xe nội bộ theo bưu cục', description: 'Danh mục BKS xe công ty, gán bưu cục hoạt động và chọn khi tạo chuyến.', colorScheme: 'teal', path: '/fleet/internal-vehicles', requiredRoleMask: DISPATCHER | MANAGER_ROLES },
      { icon: Fuel, title: 'Chi phí xe', description: 'Theo dõi ngày, BKS, loại chi phí, số tiền và trạng thái.', colorScheme: 'amber', path: '/fleet/vehicle-costs', requiredRoleMask: DISPATCHER | MANAGER_ROLES },
    ],
  },
  {
    id: 'transport-extended',
    path: '/transport',
    section: 'Vận tải mở rộng',
    requiredRoleMask: DISPATCHER | MANAGER_ROLES,
    items: [
      { icon: Route, title: 'Vận tải Bắc Nam', description: 'Quản lý bill, doanh thu, chi phí và lợi nhuận cuối.', colorScheme: 'blue', path: '/transport/north-south', requiredRoleMask: DISPATCHER | MANAGER_ROLES },
      { icon: PackageSearch, title: 'Chành', description: 'Quản lý chành theo tỉnh, công ty, mặt hàng, nhà xe và bill.', colorScheme: 'teal', path: '/transport/chanh', requiredRoleMask: DISPATCHER | MANAGER_ROLES },
    ],
  },
  {
    id: 'customer-directory',
    path: '/customers',
    section: 'Khách hàng',
    requiredRoleMask: WAREHOUSE_ROLES | ACCOUNTANT | MANAGER_ROLES,
    items: [
      { icon: Users, title: 'Khách hàng', description: 'Quản lý họ tên, SĐT, địa chỉ và mã khách hàng.', colorScheme: 'emerald', path: '/customers/directory', requiredRoleMask: WAREHOUSE_ROLES | ACCOUNTANT | MANAGER_ROLES },
    ],
  },
  {
    id: 'hr',
    path: '/hr',
    section: 'Nhân sự',
    requiredRoleMask: MANAGER_ROLES,
    items: [
      {
        icon: Clock,
        title: 'Cổng Chấm công Online & Wi-Fi (HRM)',
        description: 'Mở hệ thống HRM riêng để chấm công online, chụp ảnh và kiểm tra Wi-Fi văn phòng.',
        colorScheme: 'blue',
        path: getHrmUrl('/cham-cong-online'),
      },
      {
        icon: IdCard,
        title: 'Quản trị Nhân sự & Bảng công (HRM)',
        description: 'Mở bảng công tổng hợp, lịch sử chấm công, đăng ký ca và cài đặt Wi-Fi trên HRM.',
        colorScheme: 'emerald',
        path: getHrmUrl('/bang-cong-preview'),
        requiredRoleMask: MANAGER_ROLES,
      },
      {
        icon: Users,
        title: 'Danh sách nhân sự',
        description: 'Xem danh sách nhân viên từ hệ thống users.',
        colorScheme: 'blue',
        path: '/hr/staff',
        requiredRoleMask: MANAGER_ROLES,
      },
      {
        icon: Clock,
        title: 'Chấm công',
        description: 'Check-in/check-out bằng mạng văn phòng hoặc vị trí GPS.',
        colorScheme: 'teal',
        path: '/hr/attendance',
      },
      {
        icon: MapPin,
        title: 'Quản lý điểm chấm công',
        description: 'Đăng ký mạng văn phòng, điểm GPS và xem lịch sử chấm công.',
        colorScheme: 'purple',
        path: '/hr/attendance-admin',
        requiredRoleMask: MANAGER_ROLES,
      },
    ],
  },
  {
    id: 'finance',
    path: '/finance',
    section: 'Tài chính kế toán',
    requiredRoleMask: ACCOUNTANT | DIRECTOR | TREASURER,
    items: [
      { icon: ClipboardCheck, title: 'Đề nghị thanh toán', description: 'Lập, theo dõi đề nghị thanh toán và duyệt chi theo quỹ.', colorScheme: 'emerald', path: '/finance/payment-requests' },
      { icon: ClipboardCheck, title: 'Phê duyệt chi phí xe nội bộ', description: 'Duyệt chi phí phát sinh cho xe công ty.', colorScheme: 'blue', path: '/finance/approve/internal', requiredRoleMask: ACCOUNTANT },
      { icon: CreditCard, title: 'Phê duyệt chi phí NCC', description: 'Duyệt chi phí nhà cung cấp vận tải.', colorScheme: 'purple', path: '/finance/approve/vendor', requiredRoleMask: ACCOUNTANT },
      { icon: Building2, title: 'Công nợ & Thanh toán NCC', description: 'Bảng kê chuyến, phiếu chi và sổ cái dư nợ nhà xe.', colorScheme: 'pink', path: '/finance/vendor-debt', requiredRoleMask: ACCOUNTANT },
      { icon: Receipt, title: 'Sổ phải trả NCC & Lãi/lỗ xe', description: 'Theo dõi chi NCC, phải thu và lãi/lỗ từng chuyến đã khởi hành.', colorScheme: 'pink', path: '/finance/vendor-trip-ledger', requiredRoleMask: ACCOUNTANT },
      { icon: Calculator, title: 'Xác nhận thu COD & sổ quỹ', description: 'Xác nhận tiền phải thu khi phát và tự động đối trừ công nợ khách hàng.', colorScheme: 'amber', path: '/finance/hub-reconciliation', requiredRoleMask: ACCOUNTANT },
      { icon: Receipt, title: 'Phiếu thu chi', description: 'Lập thu chi hằng ngày theo sổ quỹ, NCC và loại chi phí.', colorScheme: 'teal', path: '/finance/cash-vouchers', requiredRoleMask: ACCOUNTANT | MANAGER_ROLES },
      { icon: Wallet, title: 'Số quỹ', description: 'Theo dõi số dư quỹ tiền mặt theo mã quỹ và bưu cục.', colorScheme: 'emerald', path: '/finance/fund-balances', requiredRoleMask: ACCOUNTANT | MANAGER_ROLES },
      { icon: ClipboardList, title: 'Nhật ký thu chi', description: 'Nhập và theo dõi toàn bộ thu chi theo quỹ, NCC và phân loại.', colorScheme: 'slate', path: '/finance/cash-journal', requiredRoleMask: ACCOUNTANT | MANAGER_ROLES },
      { icon: ClipboardList, title: 'Danh mục loại chi phí', description: 'Tạo và quản lý danh sách loại chi phí dùng chung cho toàn hệ thống.', colorScheme: 'purple', path: '/finance/expense-categories', requiredRoleMask: ACCOUNTANT | MANAGER_ROLES },
      { icon: BarChart3, title: 'Dashboard thu chi', description: 'Tổng quan dòng tiền thu bill, chi bill và chi NCC.', colorScheme: 'blue', path: '/finance/cashflow-dashboard', requiredRoleMask: ACCOUNTANT | MANAGER_ROLES },
      { icon: Users, title: 'Tổng danh sách nhân sự nội bộ', description: 'Nhập hồ sơ, bộ phận, bưu cục, lương cơ bản và các khoản phụ cấp.', colorScheme: 'blue', path: '/finance/staff', requiredRoleMask: ACCOUNTANT },
      { icon: Clock, title: 'Bảng chấm công', description: 'Chấm ngày công và giờ tăng ca theo từng ngày trong tháng.', colorScheme: 'teal', path: '/finance/attendance', requiredRoleMask: ACCOUNTANT },
      { icon: Receipt, title: 'Theo dõi tiền tạm ứng lương', description: 'Nhập, chỉnh sửa và kiểm tra lịch sử tạm ứng theo nhân sự.', colorScheme: 'amber', path: '/finance/salary-advances', requiredRoleMask: ACCOUNTANT | DIRECTOR },
      { icon: BadgeDollarSign, title: 'Tính lương theo ngày công', description: 'Tính lương cơ bản theo ngày công, phụ cấp và giờ tăng ca.', colorScheme: 'emerald', path: '/finance/payroll', requiredRoleMask: DIRECTOR, directorOnly: true },
    ],
  },
  {
    id: 'dashboard',
    path: '/dashboard',
    section: 'Dashboard ban giám đốc',
    requiredRoleMask: MANAGER_ROLES,
    items: [
      { icon: BarChart3, title: 'Dashboard KPI toàn công ty', description: 'Theo dõi KPI vận hành và doanh thu.', colorScheme: 'blue', path: '/dashboard/kpi', requiredRoleMask: MANAGER, isHidden: true },
      { icon: AlertTriangle, title: 'Giám sát giao hàng quá hạn', description: 'Cảnh báo đơn quá SLA giao hàng.', colorScheme: 'orange', path: '/dashboard/overdue', requiredRoleMask: MANAGER_ROLES },
      { icon: BadgeDollarSign, title: 'Báo cáo doanh thu theo khách hàng', description: 'Phân tích doanh thu theo khách hàng.', colorScheme: 'green', path: '/reports/revenue', requiredRoleMask: MANAGER_ROLES },
      { icon: Users, title: 'Quản trị nhân sự & phân quyền', description: 'Quản lý người dùng và role bitmask.', colorScheme: 'purple', path: '/admin/users', requiredRoleMask: DIRECTOR },
    ],
  },
  {
    id: 'shared',
    path: '/admin',
    section: 'Dùng chung',
    items: [
      { icon: ClipboardCheck, title: 'Đề nghị thanh toán', description: 'Lập và theo dõi đề nghị thanh toán.', colorScheme: 'emerald', path: '/finance/payment-requests' },
      { icon: Building2, title: 'Quản lý bưu cục', description: 'Quản lý bưu cục HAN, HCM và thông tin liên quan.', colorScheme: 'blue', path: '/admin/hubs', requiredRoleMask: DIRECTOR },
      { icon: TruckIcon, title: 'Xe nội bộ + tài xế', description: 'Quản lý xe nội bộ HAN/HCM; không gán cố định tài xế vào xe.', colorScheme: 'teal', path: '/admin/trucks', requiredRoleMask: DIRECTOR },
      { icon: Route, title: 'Danh mục tuyến giao', description: 'Mã tuyến dùng khi gán vận đơn và in tồn kho.', colorScheme: 'cyan', path: '/admin/routes', requiredRoleMask: DISPATCHER | MANAGER_ROLES },
      { icon: Settings, title: 'Nhà cung cấp (NCC)', description: 'Quản lý toàn bộ NCC đường trục, nội thành và công nợ phải trả.', colorScheme: 'purple', path: '/admin/vendors', requiredRoleMask: MANAGER_ROLES },
      { icon: TruckIcon, title: 'Nhà xe', description: 'Gán BKS theo khu vực và chọn từ danh sách NCC.', colorScheme: 'cyan', path: '/admin/carriers', requiredRoleMask: MANAGER_ROLES },
      { icon: DatabaseBackup, title: 'Backup dữ liệu', description: 'Chọn bảng public Supabase để tải JSON hoặc đẩy lên khôi phục.', colorScheme: 'orange', path: '/admin/backup', requiredRoleMask: DIRECTOR, directorOnly: true },
      { icon: Settings, title: 'Tri thức Bot Zalo', description: 'Thêm, sửa, bật/tắt nội dung tri thức bot econew dùng để trả lời câu hỏi thông tin dự án.', colorScheme: 'emerald', path: '/admin/bot-knowledge', requiredRoleMask: MANAGER_ROLES },
      { icon: Printer, title: 'In phiếu giao nhận', description: 'Template in phiếu giao nhận riêng.', colorScheme: 'orange', path: '/print/waybill/:id', isPrint: true },
      { icon: IdCard, title: 'Hồ sơ & cài đặt cá nhân', description: 'Quản lý hồ sơ và tuỳ chọn cá nhân.', colorScheme: 'green', path: '/profile' },
    ],
  },
];

export const getVisibleItems = (group: ModuleGroup, roleMask: number): ModuleCardItem[] => {
  const isManagerPlus = (roleMask & MANAGER_ROLES) !== 0;

  return group.items.filter((item) => {
    if (item.directorOnly && (roleMask & DIRECTOR) === 0) {
      return false;
    }

    if (item.isHidden && !isManagerPlus) {
      return false;
    }

    // MANAGER/DIRECTOR: xem toàn bộ module (trừ mục ẩn đã lọc ở trên)
    if (isManagerPlus) {
      return true;
    }

    return !item.requiredRoleMask || (roleMask & item.requiredRoleMask) !== 0;
  });
};

export const moduleData: Record<string, ModuleGroup[]> = moduleGroups.reduce<Record<string, ModuleGroup[]>>(
  (data, group) => ({
    ...data,
    [group.path]: [group],
  }),
  {},
);

export const moduleRoutes = moduleGroups.map((group) => group.path);

export const getModulePathForRoute = (routePath: string): string | undefined => {
  const matchedGroup = moduleGroups.find((group) =>
    group.path === routePath || group.items.some((item) => item.path === routePath),
  );

  return matchedGroup?.path;
};
