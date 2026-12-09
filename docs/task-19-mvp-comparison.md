# Task 19 — So sánh MVP

## #19 — So sánh MVP ngày 12–13/12/2026

Chưa có bản chạy hoặc mã nguồn được xác định là MVP Team A. Chưa thể đưa kết luận chọn bản triển khai. Bảng sau dùng khi có cả hai bản; không thay kết quả thực nghiệm bằng giả định.

| Kịch bản chung | Team A | Team B | Số thao tác A/B | Lỗi / bằng chứng |
|---|---|---|---|---|
| Tạo lịch hằng ngày, nhận thông báo | Chưa chạy | Chưa chạy | — | Ghi giờ dự kiến/thực nhận |
| Tạo lịch tuần, xác minh đúng thứ | Chưa chạy | Chưa chạy | — | Kiểm tra ngày không chọn |
| Chọn môn, sửa giờ gợi ý, nhận nhắc | Chưa chạy | Chưa chạy | — | Tên môn, giờ, không gửi trùng |
| Tạo deadline chỉ tên/hạn; thêm môn/ghi chú | Chưa chạy | Chưa chạy | — | Reload và sửa dữ liệu |
| Hoàn thành deadline, xác nhận thông báo hai lần | Chưa chạy | Chưa chạy | — | EXP chỉ cộng một lần |
| Kiểm tra cấp độ ở 99/100 EXP, chuyển tuần | Chưa chạy | Chưa chạy | — | Lịch sử còn sau restart |
| Điều kiện huy hiệu và chống trao trùng | Chưa chạy | Chưa chạy | — | Kèm dữ liệu đầu vào |

Dùng cùng thiết bị, trình duyệt, UTC+7 và dữ liệu đầu vào; đếm mỗi lần chạm/nhấp hoặc nhập một trường là một thao tác. Chạy mỗi kịch bản ba lần, ghi lần thành công/tổng lần, lỗi, ảnh hoặc log và phiên bản commit. Chốt bản đáp ứng các luồng bắt buộc ổn định; dùng số thao tác để so sánh khi cả hai đạt. Ghi người kiểm tra và lý do quyết định sau khi chạy đủ hai MVP.
