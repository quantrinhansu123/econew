# Chấm công ECO và chuyến giao HCM

## Vận hành

1. Trong Tài chính → Nhân sự, chọn bưu cục để xem mã dự kiến. Khi lưu, hệ thống cấp số tiếp theo của Hà Nội (HN001…) hoặc TP.HCM (HCM001…). Nếu có người lưu trước, xem mã chính thức ở thông báo sau khi lưu. Nghỉ việc và đi làm lại vẫn giữ mã. Chuyển bưu cục cần xác nhận cấp mã mới, vẫn giữ lịch sử công và lương. Nhân viên không cần tài khoản đăng nhập ECO. Danh bạ AI cập nhật sau chu kỳ làm mới.
2. Nếu đã có lịch sử AI, quản lý đối chiếu đúng người và nhập mã chấm công cũ trước khi đăng ký ảnh. Mỗi hồ sơ chỉ liên kết một lần. Không dùng tên để nối dữ liệu.
3. Khi nhân viên đồng ý, chụp hoặc chọn 1–5 ảnh JPG/PNG rõ mặt. Ảnh lỗi có thể thử lại trên hồ sơ vừa lưu. Ngừng làm việc chặn ghi công, giữ lịch sử.
4. Tại mỗi bưu cục, quản trị viên vào Danh sách nhân sự → Quản lý trạm chấm công → Đăng ký máy này rồi đăng xuất quản trị. Trình duyệt lưu mã riêng của trạm. Thu hồi máy cũ trước khi chuyển máy. Chế độ trạm riêng cần tắt FACE_PUBLIC_KIOSK. Mã trạm dùng chung đã cấp trước đây vẫn cần được thay nếu đã chia sẻ.
5. Trong Bảng công, chọn tháng rồi bấm tên nhân viên. Đối chiếu giờ gốc, nhập công, tăng ca theo giờ, muộn và về sớm theo phút, nghỉ phép theo ngày. Lưu nháp không thay bản duyệt. Duyệt cập nhật nguồn công cho bảng lương khi tải lại. Chỉ số công và giờ tăng ca tham gia công thức lương. Phép, muộn, sớm để đối chiếu, không tự đặt mức trừ.
6. Bảng lương ưu tiên điều chỉnh đã nhập. Không cộng dồn công AI với công thủ công. Tháng đã chi lương và các tháng trước bị khóa duyệt để tránh đổi số dư chuyển kỳ.
7. Chuyến giao HCM có hai tab. Tìm mã bill hoặc dùng bộ lọc theo cột. Ngày lọc là ngày khởi hành dự kiến theo giờ Việt Nam. Tổng và Excel áp dụng toàn bộ kết quả đang lọc. Phải thu là cước vận đơn phân bổ theo số kiện giữa các chuyến còn hiệu lực, tối đa bằng cước của đơn, không tính COD. Phải trả là cước chuyến và chi phí. Còn phải trả chỉ gồm khoản chưa có bút toán chi.

## Tiền lái xe thu khi giao hàng

Kế toán, quản lý và giám đốc xem được cột **Lái xe phải thu** và **Xác nhận COD** sau cột NCC. Số tiền phải thu gồm tiền thu hộ và cước người nhận thanh toán. Ví dụ bill thu hộ 70.000.000 đ và cước đầu nhận 2.000.000 đ thì lái xe phải thu 72.000.000 đ. Cột **Phải thu cước** vẫn tính riêng theo quyền xem doanh thu.

- Xác nhận hoặc hủy tại **Xác nhận thu COD & sổ quỹ**, sau đó bấm làm mới trên trang chuyến. Ví dụ kế toán xác nhận bill 1 triệu trong chuyến phải thu 3 triệu thì cột hiện **Đã xác nhận một phần** với số tiền 1.000.000 đ / 3.000.000 đ.
- Khi bill đi nhiều chuyến, số tiền trên từng chuyến là phần phân bổ theo số kiện đã xếp còn hiệu lực ở HCM. Xác nhận vẫn theo cả bill. Việc sửa số kiện hoặc gỡ bill khỏi chuyến có thể thay đổi phân bổ. Lọc danh sách không thay đổi tỷ lệ.
- **Cần đối chiếu** cảnh báo khi tiền đã xác nhận của bill âm hoặc cao hơn số phải thu. Bảng này chỉ tổng hợp, không phát sinh phiếu thu.

## Nhập nhiều mặt hàng bằng Excel

Vào **Nhập đơn mới → Nhập loạt Excel → Tải mẫu Excel**. Mỗi hàng Excel ứng với một bill. Trong ô Z **Nội dung**, nhập từng mặt hàng trên một dòng theo thứ tự mã hoặc tên, số kiện, tổng kg và tổng m³ của mặt hàng. Cách nhập dưới đây tạo 6 kiện, 300 kg và 1,5 m³.

```text
Áo | 2 | 100 | 0,5
Quần | 3 | 150 | 0,8
Túi | 1 | 50 | 0,2
```

Có thể sao chép ô A2 từ trang **Vi_du_noi_dung** của file mẫu. Không nhập lại tổng khi đã ghi đủ từng mặt hàng. Nếu khai tổng thì phải khớp. Có thể để trống kg hoặc m³ cho toàn bộ danh sách và nhập ở mức bill. Trọng lượng quy đổi vẫn được ưu tiên khi tính cước theo kg. Bấm số mặt hàng ở màn hình xem trước để kiểm tra chi tiết trước khi nhập.

## Triển khai

ECO và AI dùng chung PostgreSQL. Chạy migration 1845000000000 trên dự án đã có bảng employees và attendance của AI trước khi cập nhật dịch vụ AI. Chờ PostgREST nhận schema mới. Kiểm tra quyền service_role với eco_clock_directory, eco_latest_reviews và eco_clock_devices. Không đưa khóa Supabase hoặc mã quản trị vào frontend.

Trước khi cập nhật API cấp mã, chạy migration 1846000000000 trong giao dịch sau khi kiểm tra mọi hồ sơ có bưu cục HAN, HN hoặc HCM. Hồ sơ cũ được đánh số riêng từng bưu cục theo created_at rồi id, gồm cả người đã nghỉ. Tra mã cũ và mới trong staff_code_history theo staff_member_id. Giữ nguyên mã định danh nội bộ của hồ sơ đã liên kết khuôn mặt.

API ECO sử dụng ATTENDANCE_API_URL cho yêu cầu đăng ký ảnh. Mỗi phiếu đăng ký chỉ được dùng một lần trong hai phút. Máy trạm lưu mã riêng, cơ sở dữ liệu chỉ lưu giá trị băm. Khi cần quay lại bản cũ, triển khai lại mã ứng dụng trước. Giữ bảng lịch sử, liên kết và bản duyệt để đối chiếu.
