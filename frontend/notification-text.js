const subjects={
  'Mạng máy tính':'コンピュータネットワーク','Thực hành Lập trình mạng':'ネットワークプログラミング実習',
  'Cấu trúc dữ liệu':'データ構造','Thiết kế ứng dụng di động':'モバイルアプリ設計','ITSS in Japanese 2':'ITSS日本語2'
};
export function subject(name,lang){return lang==='ja'?(subjects[name]??name):name;}
export function notificationText(message,lang){
  if(lang!=='ja')return message;
  const course=message.match(/^Đến giờ kiểm tra Teams\/Slack cho môn (.*)\.$/);
  if(!course&&message!=='Đến giờ kiểm tra Teams/Slack.')
    return message.replace(/^Đến giờ nhắc(?= · |$)/,'リマインダーの時間です');
  return (course?subject(course[1],lang)+'の':'')+'TeamsやSlackを確認する時間です。';
}
