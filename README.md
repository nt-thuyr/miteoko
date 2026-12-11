# MiteOko

Đặt lịch kiểm tra Teams và Slack theo ngày, tuần hoặc môn học. Giao diện hỗ trợ tiếng Việt và tiếng Nhật. Mọi lịch dùng UTC+7.

## Chạy local

Cần Node.js 24 trở lên. Trong thư mục project:

```sh
npm ci
npm start
```

Khi phát triển, dùng `npm run dev` thay cho `npm start` để server tự khởi động lại khi mã backend thay đổi. Nếu đang chạy `npm start`, cần dừng bằng Ctrl+C và chạy lại sau khi sửa backend; tải lại trình duyệt chỉ cập nhật giao diện.

Mở [MiteOko](http://127.0.0.1:3000). Kiểm thử bằng `npm test`. SQLite tự tạo trong `data/`.

## Đăng nhập Google và chế độ khách

Mỗi trình duyệt được cấp một phiên khách riêng. Dữ liệu khách được lưu trên server và chỉ mở được bằng cookie của trình duyệt đó. Khi đăng nhập Google lần đầu với một tài khoản chưa có dữ liệu, dữ liệu khách hiện tại được gắn với tài khoản Google. Đăng nhập cùng tài khoản ở thiết bị khác sẽ dùng chung dữ liệu. Nếu tài khoản Google đã tồn tại, dữ liệu khách ở thiết bị mới vẫn ở phiên khách và sẽ hiện lại khi đăng xuất. Xóa cookie hoặc để phiên khách hết hạn sau 180 ngày có thể khiến dữ liệu khách không truy cập được.

Để bật đăng nhập, tạo OAuth client loại **Web application** trong Google Cloud Console. Đặt `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` và `APP_ORIGIN` trong môi trường chạy server. `APP_ORIGIN` là origin công khai, ví dụ `https://example.com`, không có dấu `/` cuối. Thêm `APP_ORIGIN/api/auth/callback` vào **Authorized redirect URIs** của client. Khi chạy local, dùng `APP_ORIGIN=http://127.0.0.1:3000` và đăng ký URI tương ứng. Cấu hình OAuth consent screen theo yêu cầu của Google. Nếu thiếu cấu hình, chế độ khách vẫn hoạt động và giao diện thông báo đăng nhập chưa khả dụng.

## Triển khai trên Vercel

Kết nối project Vercel với một cơ sở dữ liệu Turso. Integration Turso cung cấp `TURSO_DATABASE_URL` và `TURSO_AUTH_TOKEN` cho môi trường Production. Có thể đặt `VAPID_SUBJECT` theo dạng `mailto:` để dùng địa chỉ liên hệ riêng khi gửi Web Push. Mặc định Web Push dùng URL production, còn kiểm tra origin dùng tên miền HTTPS của request.

Chạy `vercel deploy --prod` từ thư mục này. API tự tạo schema và giữ dữ liệu mẫu cũ trong tài khoản nội bộ riêng. Người dùng mới có dữ liệu riêng và không tải các file SQLite trên máy lên Vercel.

Cloudflare Worker trong `cloudflare/reminders/` có thể gọi `/api/reminder-tick` mỗi phút. Đặt cùng một `REMINDER_TICK_SECRET` trên Vercel Production và Cloudflare Workers. Job Vercel mỗi 15 phút vẫn chạy dự phòng. Hệ điều hành và dịch vụ đẩy có thể làm thông báo đến trễ. Bản chạy local kiểm tra mỗi 5 giây.

## Thông báo hệ thống trên máy tính

1. Mở MiteOko trên trình duyệt có hỗ trợ Web Push. Khi chạy local, dùng `http://127.0.0.1:3000`. Khi truy cập từ máy khác, dùng địa chỉ HTTPS của ứng dụng.
2. Bấm biểu tượng chuông cạnh mục **Thông báo** và chọn **Cho phép**. Nếu trình duyệt hoặc hệ điều hành đang chặn thông báo, bật lại quyền tương ứng trong phần cài đặt.
3. Tạo một lịch nhắc mới và giữ server chạy đến giờ nhắc. Bạn có thể chuyển sang tab khác để thử thông báo hệ thống.

Server tự tạo và lưu khóa Web Push trong SQLite. Khi triển khai qua HTTPS, đặt `APP_ORIGIN` bằng origin của ứng dụng và `VAPID_SUBJECT` bằng địa chỉ liên hệ dạng `mailto:`.

## Dùng trên điện thoại

Để thử trên điện thoại, dùng một địa chỉ HTTPS riêng qua reverse proxy tới cổng 3000. Đặt `APP_ORIGIN` bằng origin HTTPS (không có dấu / cuối) và `VAPID_SUBJECT` bằng địa chỉ liên hệ dạng `mailto:` khi chạy server. Giữ server hoạt động và giữ file SQLite để bảo toàn khóa gửi thông báo.

Mở địa chỉ HTTPS trên điện thoại. Trên iOS 16.4+, thêm app vào màn hình chính rồi mở từ biểu tượng. Trên Android, chọn cài ứng dụng trong trình duyệt hỗ trợ. Chạm chuông và cấp quyền để nhận Web Push sau khi đóng app.

## Huy hiệu

Trang **Tiến độ** hiển thị 10 huy hiệu, điều kiện mở khóa, tiến độ và ngày nhận. `GET /api/levels` trả thêm `badges`, gồm `code`, `name` và `description` bằng tiếng Việt/tiếng Nhật, `target`, `progress`, `earned_at` (null nếu chưa nhận). API xác nhận thông báo và hoàn thành nhiệm vụ trả thêm `new_badges` là mã các huy hiệu vừa nhận.

| Huy hiệu | Điều kiện |
| --- | --- |
| Kết nối đầu tiên | Xác nhận thông báo đầu tiên |
| Giữ nhịp | Xác nhận thông báo trong 3 ngày liên tiếp |
| Nhịp đập bền bỉ | Xác nhận thông báo trong 7 ngày liên tiếp |
| Đầu xuôi đuôi lọt | Hoàn thành nhiệm vụ đầu tiên |
| Đi trước một bước | Hoàn thành 5 nhiệm vụ trước hạn |
| Chiến thần deadline | Hoàn thành 20 nhiệm vụ trước hạn |
| 2 trong 1 | Xác nhận thông báo và hoàn thành nhiệm vụ trong cùng ngày |
| Phong độ ổn định | Có hoạt động trong 5 ngày khác nhau của cùng tuần |
| Nảy mầm | Đạt 100 EXP (cấp 2) |
| Bá khí | Đạt 1.000 EXP (cấp 11) |

Ngày tính theo UTC+7, tuần bắt đầu thứ Hai. Tiến độ chuỗi và tuần dùng thành tích tốt nhất. Mỗi nhiệm vụ được tính theo lần hoàn thành đầu tiên, lưu cả deadline tại thời điểm đó. Nhiệm vụ không có hạn hoặc hoàn thành đúng thời điểm hết hạn không tính là **trước hạn**. Tick lại, sửa deadline và dọn dữ liệu không làm tăng số nhiệm vụ đã hoàn thành cho huy hiệu.

Huy hiệu nhận một lần, được giữ lại khi mở lại nhiệm vụ hoặc EXP giảm, và không cộng thêm EXP. Dữ liệu hoàn thành cũ còn lưu được xét khi khởi tạo database hoặc tải tiến độ. Ngày nhận của huy hiệu được bổ sung từ dữ liệu cũ là thời điểm hệ thống xét và trao huy hiệu.

## Thời khóa biểu và API

Mục **Thời khóa biểu** trên trang chính hỗ trợ thêm, sửa, xóa môn học, nhóm theo thứ từ thứ Hai đến Chủ nhật. Popup thêm/sửa có nút lưu và hủy; xóa môn dùng popup xác nhận riêng, dùng chung ngôn ngữ và chế độ sáng/tối với trang hiện tại.

| API | Chức năng |
| --- | --- |
| `GET /api/courses` | Danh sách môn học theo thứ, giờ bắt đầu |
| `GET /api/courses/:id` | Chi tiết môn học |
| `POST /api/courses` | Thêm môn học |
| `PUT /api/courses/:id` | Thay thế thông tin môn học |
| `DELETE /api/courses/:id` | Xóa môn học và lịch nhắc gắn với môn học |
| `GET /api/reminders` | Danh sách lịch nhắc |
| `POST /api/reminders` | Tạo lịch nhắc |
| `PUT /api/reminders/:id` | Thay thế lịch nhắc |
| `DELETE /api/reminders/:id` | Xóa lịch nhắc |

Body môn học: `{"name":"ITSS2","weekday":1,"starts":"09:00","ends":"10:30"}`. `weekday`: 0 = Chủ nhật, 1–6 = thứ Hai–thứ Bảy. Tên sau khi bỏ khoảng trắng đầu/cuối dài 1–120 ký tự; giờ theo `HH:mm`, kết thúc sau bắt đầu trong cùng ngày.

Body lịch nhắc:

- Hằng ngày: `{"kind":"daily","time":"20:00"}`.
- Hằng tuần: `{"kind":"weekly","time":"20:00","days":[1,3,5]}`.
- Theo môn học: `{"kind":"course","time":"08:30","course_id":1}`.

Lịch theo môn lấy thứ từ thời khóa biểu; giờ nhắc là giờ người dùng chọn, không tự thay đổi theo giờ bắt đầu môn. Khi sửa thứ của môn, lịch nhắc theo thứ mới. Khi xóa môn, xóa các lịch nhắc liên quan nhưng giữ lịch sử thông báo và nhiệm vụ (bỏ liên kết môn học của nhiệm vụ).

Tạo thành công trả `201`, sửa/xóa trả `200`, kèm `{id}`; dữ liệu sai trả `400`, ID không tồn tại trả `404`, body quá lớn trả `413`, lỗi máy chủ trả `500`, kèm `{error}`. API dùng phiên khách hoặc phiên Google qua cookie. Kiểm thử gọi trực tiếp bộ xử lý HTTP để có thể chạy trong môi trường chặn mở cổng.

### Trùng giờ và sửa đồng thời

- Không cho lưu hai môn chồng giờ trong cùng ngày; giờ kết thúc của môn trước có thể bằng giờ bắt đầu của môn sau. Khi sửa, không so trùng với chính môn đang sửa.
- `GET /api/courses` và `GET /api/courses/:id` trả thêm `version`. Tạo mới trả `{id,version:1}`; mỗi lần sửa thành công tăng `version`.
- `PUT /api/courses/:id` phải kèm `version` đã đọc trong JSON. `DELETE /api/courses/:id` gửi JSON `{"version":1}` với phiên bản hiện tại.
- Nếu phiên bản đã thay đổi, trả `409` và `code: "stale"`; nếu trùng giờ, trả `409` và `code: "overlap"`. Thao tác bị từ chối không sửa dữ liệu hay xóa lịch nhắc. Tải lại trang trước khi sửa/xóa bản đã thay đổi ở tab khác.
- Database cũ tự bổ sung phiên bản khi khởi động server. Các môn trùng giờ đã tồn tại không tự bị xóa; quy tắc áp dụng khi thêm/sửa môn.
