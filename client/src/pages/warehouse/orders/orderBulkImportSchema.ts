export type OrderBulkFieldKey =
  | 'bcGui'
  | 'bcDen'
  | 'maKh'
  | 'dienThoaiKh'
  | 'nguoiGui'
  | 'diaChiGui'
  | 'nguoiNhan'
  | 'dienThoaiNhan'
  | 'diaChiNhan'
  | 'huyen'
  | 'quanHuyen'
  | 'phuongXa'
  | 'soBill'
  | 'soKien'
  | 'dichVu'
  | 'giaoHang'
  | 'ngayDi'
  | 'donGiaDonVi'
  | 'klKg'
  | 'klQuyDoi'
  | 'chieuDai'
  | 'chieuRong'
  | 'chieuCao'
  | 'm3'
  | 'nvgn'
  | 'noiDung'
  | 'ghiChu'
  | 'phuongThuc'
  | 'donGia'
  | 'cod'
  | 'giamGia'
  | 'anh1'
  | 'anh2'
  | 'anh3'
  | 'anh4'
  | 'anh5'
  | 'anh6'
  | 'anh7'
  | 'anh8'
  | 'anh9'
  | 'anh10';

export interface OrderBulkColumn {
  key: OrderBulkFieldKey;
  label: string;
  required: boolean;
  sample?: string;
}

export const ORDER_BULK_TEMPLATE_NOTES: Partial<Record<OrderBulkFieldKey, string>> = {
  bcGui: 'bắt buộc',
  bcDen: 'bắt buộc',
  maKh: 'bắt buộc',
  dienThoaiKh: 'tự nhảy theo Mã KH nếu có',
  nguoiGui: 'tự nhảy theo Mã KH',
  diaChiGui: 'tự nhảy theo Mã KH',
  nguoiNhan: 'không bắt buộc; HCM tự nhảy nếu Mã KH có dữ liệu',
  dienThoaiNhan: 'không bắt buộc; nếu nhập phải đúng định dạng SĐT',
  diaChiNhan: 'không bắt buộc',
  soBill: 'không nhập; tự nhảy theo thứ tự',
  dichVu: 'bắt buộc',
  giaoHang: 'bắt buộc',
  ngayDi: 'bắt buộc; nhập dd/mm/yyyy',
  klQuyDoi: 'dùng tính cước theo Kg; để trống sẽ lấy trọng lượng thực',
  nvgn: 'tự nhảy',
  noiDung: 'Mỗi dòng trong ô là mã | số kiện | kg | m³',
  phuongThuc: 'bắt buộc',
};

export const ORDER_BULK_COLUMNS: OrderBulkColumn[] = [
  { key: 'bcGui', label: 'BC gửi', required: true, sample: 'HAN' },
  { key: 'bcDen', label: 'BC đến', required: true, sample: 'HCM' },
  { key: 'maKh', label: 'Mã KH', required: true, sample: 'ALPHATIC' },
  { key: 'dienThoaiKh', label: 'Điện thoại KH', required: false, sample: '0901234567' },
  { key: 'nguoiGui', label: 'Người gửi', required: true, sample: 'Công ty ABC' },
  { key: 'diaChiGui', label: 'Địa chỉ gửi', required: false, sample: 'Thanh Trì, Hà Nội' },
  { key: 'nguoiNhan', label: 'Người nhận', required: false, sample: 'Nguyễn Văn A' },
  { key: 'dienThoaiNhan', label: 'ĐT người nhận', required: false, sample: '0888727897' },
  { key: 'diaChiNhan', label: 'Địa chỉ nhận', required: false, sample: '215 Nguyễn Trãi, Q.1, TP.HCM' },
  { key: 'huyen', label: 'Tỉnh/Thành', required: false, sample: 'HỒ CHÍ MINH' },
  { key: 'quanHuyen', label: 'Quận/Huyện', required: false, sample: 'Quận 1' },
  { key: 'phuongXa', label: 'Phường/Xã', required: false, sample: 'Phường Nguyễn Cư Trinh' },
  { key: 'soBill', label: 'Số bill', required: false, sample: '' },
  { key: 'soKien', label: 'Số kiện', required: false, sample: '1' },
  { key: 'dichVu', label: 'Dịch vụ', required: true, sample: 'Tiêu chuẩn 72h' },
  { key: 'giaoHang', label: 'Giao hàng', required: true, sample: 'Tận nơi' },
  { key: 'ngayDi', label: 'Ngày gửi', required: true, sample: '' },
  { key: 'donGiaDonVi', label: 'Tính cước theo', required: false, sample: 'Kg' },
  { key: 'klKg', label: 'Trọng lượng thực (kg)', required: false, sample: '50' },
  { key: 'klQuyDoi', label: 'Trọng lượng quy đổi (kg)', required: false, sample: '50' },
  { key: 'chieuDai', label: 'Dài (cm)', required: false, sample: '60' },
  { key: 'chieuRong', label: 'Rộng (cm)', required: false, sample: '40' },
  { key: 'chieuCao', label: 'Cao (cm)', required: false, sample: '25' },
  { key: 'm3', label: 'Số khối (m³)', required: false, sample: '' },
  { key: 'nvgn', label: 'NVGN', required: false, sample: 'ADMIN' },
  { key: 'noiDung', label: 'Nội dung', required: false, sample: 'Hàng mẫu' },
  { key: 'ghiChu', label: 'Ghi chú', required: false, sample: '' },
  { key: 'phuongThuc', label: 'Phương thức', required: true, sample: 'Công nợ tháng' },
  { key: 'donGia', label: 'Đơn giá', required: false, sample: '5000' },
  { key: 'cod', label: 'COD', required: false, sample: '0' },
  { key: 'giamGia', label: 'Dịch vụ cộng thêm', required: false, sample: '0' },
  { key: 'anh1', label: 'URL ảnh 1', required: false, sample: '' },
  { key: 'anh2', label: 'URL ảnh 2', required: false, sample: '' },
  { key: 'anh3', label: 'URL ảnh 3', required: false, sample: '' },
  { key: 'anh4', label: 'URL ảnh 4', required: false, sample: '' },
  { key: 'anh5', label: 'URL ảnh 5', required: false, sample: '' },
  { key: 'anh6', label: 'URL ảnh 6', required: false, sample: '' },
  { key: 'anh7', label: 'URL ảnh 7', required: false, sample: '' },
  { key: 'anh8', label: 'URL ảnh 8', required: false, sample: '' },
  { key: 'anh9', label: 'URL ảnh 9', required: false, sample: '' },
  { key: 'anh10', label: 'URL ảnh 10', required: false, sample: '' },
];

export const ORDER_BULK_INSTRUCTIONS = [
  'Mỗi dòng Excel là một bill. Trong ô Z (Nội dung), bấm Alt + Enter để thêm mặt hàng vào cùng bill.',
  'Mỗi mặt hàng theo thứ tự mã hoặc tên | số kiện | kg | m³. Xem ví dụ ở trang Vi_du_noi_dung.',
  'Có thể bỏ kg hoặc m³ cho cả danh sách. Nếu từng dòng chỉ có tên, mỗi dòng được tính là 1 kiện.',
  'Để trống ô tổng số kiện, kg, m³ khi đã khai chi tiết. Nếu điền tổng thì số liệu phải khớp.',
  'Mỗi mã hàng xuất hiện một lần, tối đa 300 mặt hàng trên một bill. Nội dung một dòng chữ dùng như mẫu cũ.',
  'Cột có dấu * là bắt buộc. Cột không có * để trống được.',
  'BC gửi / BC đến: nhập mã bưu cục (HAN, HCM, …).',
  'Mã KH*: hệ thống tự lấy người gửi và SĐT khách hàng từ hồ sơ Mã KH.',
  'Số bill: để trống, hệ thống tự sinh theo BC gửi khi nhập loạt.',
  'Ngày gửi*: bắt buộc nhập theo dd/mm/yyyy. Hệ thống giữ nguyên ngày đã nhập, không tự lùi ngày.',
  'NVGN: để trống để hệ thống tự điền.',
  'Toàn bộ thông tin nhận có thể để trống. Nếu có dữ liệu HCM trong Mã KH, hệ thống vẫn tự điền để người dùng chọn dùng hoặc sửa.',
  'Cần có ít nhất một trong: Trọng lượng thực (kg), trọng lượng quy đổi (kg), bộ Dài/Rộng/Cao (cm), hoặc Số khối (m³).',
  'Nếu tính cước theo Kg: ưu tiên Trọng lượng quy đổi; nếu để trống thì dùng Trọng lượng thực để tính cước.',
  'Nếu nhập ĐT người nhận thì phải đúng định dạng SĐT Việt Nam; có thể viết liền, cách hoặc có dấu chấm/gạch.',
  'Ảnh bill/hàng hóa: nhập tối đa 10 URL ảnh công khai vào các cột URL ảnh 1–10.',
  'Dòng mẫu được hệ thống tự bỏ qua; nhập dữ liệu thật từ dòng kế tiếp.',
];

export function orderBulkHeaderLabel(column: OrderBulkColumn) {
  return column.required ? `${column.label}*` : column.label;
}
