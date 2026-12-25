# Chấm công ECO và chuyến giao HCM

## Vận hành

1. Trong Tài chính → Nhân sự, lưu hồ sơ với mã duy nhất. Nhân viên không cần tài khoản đăng nhập ECO. Danh bạ AI cập nhật sau chu kỳ làm mới. Mã chấm công gốc giữ nguyên nếu đổi mã nhân sự.
2. Nếu đã có lịch sử AI, quản lý đối chiếu đúng người và nhập mã chấm công cũ trước khi đăng ký ảnh. Mỗi hồ sơ chỉ liên kết một lần. Không dùng tên để nối dữ liệu.
3. Khi nhân viên đồng ý, chụp hoặc chọn 1–5 ảnh JPG/PNG rõ mặt. Ảnh lỗi có thể thử lại trên hồ sơ vừa lưu. Ngừng làm việc chặn ghi công, giữ lịch sử.
4. Tại mỗi bưu cục, quản trị viên vào Danh sách nhân sự → Quản lý trạm chấm công → Đăng ký máy này rồi đăng xuất quản trị. Trình duyệt lưu mã riêng của trạm. Thu hồi máy cũ trước khi chuyển máy. Chế độ trạm riêng cần tắt FACE_PUBLIC_KIOSK. Mã trạm dùng chung đã cấp trước đây vẫn cần được thay nếu đã chia sẻ.
5. Trong Bảng công, chọn tháng rồi bấm tên nhân viên. Đối chiếu giờ gốc, nhập công, tăng ca theo giờ, muộn và về sớm theo phút, nghỉ phép theo ngày. Lưu nháp không thay bản duyệt. Duyệt cập nhật nguồn công cho bảng lương khi tải lại. Chỉ số công và giờ tăng ca tham gia công thức lương. Phép, muộn, sớm để đối chiếu, không tự đặt mức trừ.
6. Bảng lương ưu tiên điều chỉnh đã nhập. Không cộng dồn công AI với công thủ công. Tháng đã chi lương và các tháng trước bị khóa duyệt để tránh đổi số dư chuyển kỳ.
7. Chuyến giao HCM có hai tab. Tìm mã bill hoặc dùng bộ lọc theo cột. Ngày lọc là ngày khởi hành dự kiến theo giờ Việt Nam. Tổng và Excel áp dụng toàn bộ kết quả đang lọc. Phải thu là cước vận đơn phân bổ theo số kiện giữa các chuyến còn hiệu lực, tối đa bằng cước của đơn, không tính COD. Phải trả là cước chuyến và chi phí. Còn phải trả chỉ gồm khoản chưa có bút toán chi.

## Triển khai

ECO và AI dùng chung PostgreSQL. Chạy migration 1845000000000 trên dự án đã có bảng employees và attendance của AI trước khi cập nhật dịch vụ AI. Chờ PostgREST nhận schema mới. Kiểm tra quyền service_role với eco_clock_directory, eco_latest_reviews và eco_clock_devices. Không đưa khóa Supabase hoặc mã quản trị vào frontend.

API ECO sử dụng ATTENDANCE_API_URL cho yêu cầu đăng ký ảnh. Mỗi phiếu đăng ký chỉ được dùng một lần trong hai phút. Máy trạm lưu mã riêng, cơ sở dữ liệu chỉ lưu giá trị băm. Khi cần quay lại bản cũ, triển khai lại mã ứng dụng trước. Giữ bảng lịch sử, liên kết và bản duyệt để đối chiếu.
