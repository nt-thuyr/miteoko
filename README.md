# MiteOko

Đặt lịch kiểm tra Teams và Slack theo ngày, tuần hoặc môn học. Giao diện hỗ trợ tiếng Việt và tiếng Nhật. Mọi lịch dùng UTC+7.

## Chạy local

Cần Node.js 24 trở lên. Trong thư mục project:

```sh
npm ci
npm start
```

Mở [MiteOko](http://127.0.0.1:3000). Kiểm thử bằng `npm test`. SQLite tự tạo trong `data/`.

## Dùng trên điện thoại

Bản demo dùng chung một sinh viên. Để thử trên điện thoại, dùng một địa chỉ HTTPS riêng cho bản demo qua reverse proxy tới cổng 3000. Đặt `APP_ORIGIN` bằng origin HTTPS (không có dấu / cuối) và `VAPID_SUBJECT` bằng địa chỉ liên hệ dạng `mailto:` khi chạy server. Giữ server hoạt động và giữ file SQLite để bảo toàn khóa gửi thông báo.

Mở địa chỉ HTTPS trên điện thoại. Trên iOS 16.4+, thêm app vào màn hình chính rồi mở từ biểu tượng. Trên Android, chọn cài ứng dụng trong trình duyệt hỗ trợ. Chạm chuông và cấp quyền để nhận Web Push sau khi đóng app.

