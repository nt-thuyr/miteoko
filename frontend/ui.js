const copy={
  tasks:['Nhiệm vụ và deadline','タスク・締切'],newTask:['Tạo nhiệm vụ','タスクを作成'],taskTitle:['Tên nhiệm vụ','タスク名'],deadline:['Hạn hoàn thành (UTC+7)','締切（UTC+7）'],optionalCourse:['Môn học (không bắt buộc)','科目（任意）'],note:['Ghi chú (không bắt buộc)','メモ（任意）'],none:['Không chọn','未選択'],saveTask:['Lưu nhiệm vụ','タスクを保存'],noTasks:['Chưa có nhiệm vụ.','タスクはありません。'],pending:['Chưa hoàn thành','未完了'],completed:['Đã hoàn thành','完了'],courseTime:['Giờ học','授業時間'],
  checked:['Đã kiểm tra','確認済み'],checkNotification:['Xác nhận đã kiểm tra','確認した'],
  courseOverlap:['Giờ học trùng với môn khác trong cùng ngày. Chọn khung giờ khác rồi lưu lại.','同じ曜日の他の授業と時間が重なっています。時間を変更してください。'],
  courseStale:['Môn học đã được thay đổi ở tab khác. Tải lại trang để xem bản mới trước khi sửa hoặc xóa. Nội dung hiện nhập chưa được lưu.','別のタブで科目が変更されました。ページを再読み込みして最新版を確認してください。入力中の内容はまだ保存されていません。'],

  courseNotFound:['Không tìm thấy môn học hoặc API (404). Tải lại trang; nếu vẫn lỗi, khởi động lại server rồi thử lại.','科目またはAPIが見つかりません（404）。ページを再読み込みし、解決しない場合はサーバーを再起動してください。'],
  courseForbidden:['Yêu cầu bị từ chối (403). Kiểm tra địa chỉ trang và cấu hình APP_ORIGIN của server.','リクエストが拒否されました（403）。ページのURLとサーバーのAPP_ORIGIN設定を確認してください。'],
  courseServerError:['Server không lưu được dữ liệu (500). Kiểm tra nhật ký lỗi của server rồi thử lại.','サーバーで保存できませんでした（500）。サーバーのエラーログを確認して再試行してください。'],

  timetable:['Thời khóa biểu','時間割'],timetableHint:['Quản lý môn học để đặt lịch nhắc theo thời khóa biểu. Giờ Việt Nam (UTC+7).','時間割の科目を管理して、リマインダーに使えます。ベトナム時間（UTC+7）。'],
  addCourse:['Thêm môn học','科目を追加'],editCourse:['Sửa môn học','科目を編集'],removeCourse:['Xóa môn học','科目を削除'],
  weekday:['Thứ','曜日'],starts:['Giờ bắt đầu','開始時刻'],ends:['Giờ kết thúc','終了時刻'],saveCourse:['Lưu môn học','科目を保存'],
  noCourses:['Chưa có môn học. Chọn + để thêm vào thời khóa biểu.','科目がありません。＋から追加してください。'],noClasses:['Không có môn học','授業なし'],
  courseInvalid:['Nhập tên môn học và giờ kết thúc sau giờ bắt đầu.','科目名を入力し、終了時刻を開始時刻より後にしてください。'],
  courseDelete:['Xóa môn học này? Các lịch nhắc gắn với môn học cũng sẽ bị xóa.','この科目を削除しますか？関連するリマインダーも削除されます。'],
  courseSaved:['Đã lưu môn học.','科目を保存しました。'],courseRemoved:['Đã xóa môn học và lịch nhắc liên quan.','科目と関連するリマインダーを削除しました。'],
  courseFailed:['Chưa xác nhận được thay đổi. Kiểm tra kết nối và tải lại danh sách trước khi thử lại để tránh tạo trùng.','変更を確認できませんでした。重複を避けるため、接続を確認して一覧を再読み込みしてから再試行してください。'],
  courseTooLarge:['Dữ liệu quá dài (413). Rút ngắn tên môn học rồi thử lại.','データが大きすぎます（413）。科目名を短くして再試行してください。'],

  dark:['Chế độ tối','ダークモード'],
  purpose:['MiteOko giúp bạn xây dựng thói quen kiểm tra các kênh thông tin liên lạc. Cài ứng dụng lên màn hình chính và bật thông báo theo hướng dẫn bên dưới để nhận lời nhắc của bạn.','MiteOkoは、連絡用のチャンネルを確認する習慣づくりをサポートします。以下の手順でアプリをホーム画面に追加し、通知をオンにすると、設定したリマインダーが届きます。'],
  heading:['Lịch nhắc','リマインダー'], next:['Lần nhắc tiếp theo','次のリマインダー'],saved:['Lịch đã thiết lập','設定した予定'],
  inbox:['Thông báo','お知らせ'],add:['Thêm lịch','予定を追加'],edit:['Sửa lịch','予定を編集'],remove:['Xóa lịch','予定を削除'],
  guide:['Hướng dẫn','使い方'],install:['Cài MiteOko','MiteOkoをインストール'],installSub:['Thêm ứng dụng vào màn hình chính.','ホーム画面に追加できます。'],
  enable:['Bật thông báo','通知をオンにする'],enabled:['Đã bật thông báo','通知はオンです'],cancel:['Hủy','キャンセル'],close:['Đóng','閉じる'],
  kind:['Lặp lại','繰り返し'],daily:['Hằng ngày','毎日'],weekly:['Hằng tuần','毎週'],byCourse:['Theo thời khóa biểu','時間割に合わせる'],
  days:['Ngày nhắc','曜日'],subject:['Môn học','科目'],time:['Giờ nhắc (UTC+7)','通知時刻（UTC+7）'],save:['Lưu lịch','保存'],
  noNext:['Chưa đặt giờ','未設定'],nextHint:['Chọn dấu + để đặt giờ kiểm tra Teams và Slack.','＋からTeamsやSlackの確認時刻を設定しましょう。'],
  noList:['Các lịch bạn lưu sẽ xuất hiện ở đây.','保存した予定がここに表示されます。'],noInbox:['Lời nhắc sẽ xuất hiện khi đến giờ.','設定した時刻になると、ここに通知が届きます。'],
  dayError:['Chọn ít nhất một ngày.','曜日を1つ以上選んでください。'],failed:['Không tải được dữ liệu. Hãy thử lại.','読み込みに失敗しました。もう一度お試しください。'],
  deleted:['Xóa lịch này?','この予定を削除しますか？'],installGuide:['iPhone: mở bằng Safari, chọn Chia sẻ rồi Thêm vào màn hình chính.','iPhone：Safariの共有メニューで「ホーム画面に追加」を選びます。'],
  android:['Android: mở menu trình duyệt, chọn Cài đặt ứng dụng hoặc Thêm vào màn hình chính.','Android：ブラウザのメニューで「アプリをインストール」または「ホーム画面に追加」を選びます。'],
  pushHelp:['Mở app, chạm chuông và cho phép thông báo. Trên iPhone cần iOS 16.4 trở lên và mở app từ màn hình chính.','アプリを開き、ベルをタップして通知を許可します。iPhoneではiOS 16.4以降でホーム画面から開いてください。'],
  usage:['Chạm +, chọn kiểu lặp và giờ, rồi lưu lịch.','＋をタップし、繰り返しと時刻を選んで保存します。'],
  editHelp:['Chạm bút để sửa hoặc thùng rác để xóa một lịch.','鉛筆で編集、ゴミ箱で削除できます。'],
  denied:['Thông báo bị chặn. Hãy cho phép trong cài đặt trình duyệt hoặc thiết bị.','通知がブロックされています。ブラウザまたは端末の設定で許可してください。'],
  pushFailed:['Chưa bật được thông báo. Kiểm tra kết nối rồi chạm chuông để thử lại.','通知を設定できませんでした。接続を確認してベルから再試行してください。'],
  installed:['MiteOko đã được cài đặt','MiteOkoはインストール済みです'],today:['Hôm nay','今日'],tomorrow:['Ngày mai','明日']
};
export let lang=localStorage.getItem('miteoko-lang')==='ja'?'ja':'vi';
export function setLanguage(value){lang=value;localStorage.setItem('miteoko-lang',value);document.documentElement.lang=value;}
export const t=key=>copy[key][lang==='ja'?1:0];
export const day=d=>(lang==='ja'?['日','月','火','水','木','金','土']:['CN','T2','T3','T4','T5','T6','T7'])[d];
const icons={
  moon:'M20.5 13A8.5 8.5 0 0 1 11 3.5 8.5 8.5 0 1 0 20.5 13z',
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',plus:'M12 5v14M5 12h14',help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M9 9a3 3 0 1 1 5 2.3c-1.6 1-2 1.6-2 3 M12 17h.01',
  close:'m6 6 12 12M18 6 6 18',edit:'m15 4 5 5M4 20l5-1L21 7l-5-5L4 14z',remove:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  bell:'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5z M10 20a2 2 0 0 0 4 0',phone:'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',check:'m4 12 5 5L20 6'};
export function icon(node,name,label){
  node.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+icons[name]+'"/></svg>';
  if(label){node.title=label;node.setAttribute('aria-label',label);}
}
export function element(tag,text=''){const node=document.createElement(tag);node.textContent=text;return node;}
