import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {openStore, currentMinute} from '../backend/store.js';
import {growth} from '../backend/levels.js';
import {withUser} from '../backend/user-context.js';

const userId=Number(process.argv[2]);
if(!Number.isSafeInteger(userId)||userId<1){
  console.error('Usage: node scripts/seed-mock-account.js <google-user-id> [db-path]');
  process.exit(1);
}
const path=process.argv[3]??fileURLToPath(new URL('../data/app.sqlite',import.meta.url));
const db=openStore(resolve(path));
const account=db.prepare('SELECT u.name FROM users u JOIN google_accounts g ON g.user_id=u.id WHERE u.id=?').get(userId);
if(!account){
  db.close();
  throw new Error('The requested user is not linked to a Google account.');
}

const local=new Date(Date.now()+420*60000);
const at=(offset,hour,minute=0)=>new Date(
  Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate()+offset,hour,minute)-420*60000
).toISOString();
const seedKey='account-gallery-demo-v1';
db.exec('CREATE TABLE IF NOT EXISTS mock_seed_runs (user_id INTEGER NOT NULL, seed_key TEXT NOT NULL, seeded_at TEXT NOT NULL, PRIMARY KEY(user_id,seed_key))');
if(db.prepare('SELECT 1 FROM mock_seed_runs WHERE user_id=? AND seed_key=?').get(userId,seedKey)){
  console.log('Mock data already seeded for Google user '+userId+'.');
  db.close();
  process.exit(0);
}

db.exec('BEGIN IMMEDIATE');
try{
  const courseInsert=db.prepare('INSERT INTO courses(user_id,name,weekday,starts,ends) VALUES (?,?,?,?,?)');
  const courses=[
    ['Thiết kế giao diện',1,'08:00','09:30'],
    ['Cấu trúc dữ liệu',2,'10:00','11:30'],
    ['Tiếng Nhật',4,'13:00','14:30'],
    ['Dự án nhóm',5,'09:00','10:30']
  ].map(row=>({id:Number(courseInsert.run(userId,...row).lastInsertRowid),starts:row[2]}));
  const reminderInsert=db.prepare('INSERT INTO reminders(user_id,kind,time,days,course_id,effective_minute) VALUES (?,?,?,?,?,?)');
  const effective=currentMinute()-1;
  const dailyMorning=Number(reminderInsert.run(userId,'daily','08:00',0,null,effective).lastInsertRowid);
  const dailyEvening=Number(reminderInsert.run(userId,'daily','20:00',0,null,effective).lastInsertRowid);
  reminderInsert.run(userId,'weekly','18:00',(1<<1)|(1<<3),null,effective);
  for(const course of courses){
    const [h,m]=course.starts.split(':').map(Number);
    const before=h*60+m-15;
    const time=[Math.floor(before/60),before%60].map(n=>String(n).padStart(2,'0')).join(':');
    reminderInsert.run(userId,'course',time,0,course.id,effective);
  }

  const taskInsert=db.prepare('INSERT INTO tasks(user_id,title,deadline,course_id,note) VALUES (?,?,?,?,?)');
  const completeTask=db.prepare('UPDATE tasks SET completed_at=? WHERE id=? AND user_id=?');
  const completed=[
    ['Lập dàn ý báo cáo',-11],['Đọc tài liệu môn học',-10],
    ['Ôn tập cấu trúc dữ liệu',-9],['Chuẩn bị slide nhóm',-8],
    ['Gửi bản nháp',-7],['Hoàn thành bài tập tuần',-4],
    ['Tóm tắt bài giảng',-3],['Kiểm tra lịch học',-2],
    ['Chỉnh sửa bài thuyết trình',-1]
  ];
  completed.forEach(([title,offset],index)=>{
    const courseId=courses[index%courses.length].id;
    const id=Number(taskInsert.run(userId,title,at(offset+1,23,0),courseId,'').lastInsertRowid);
    completeTask.run(at(offset,16,0),id,userId);
  });
  const pending=[
    ['Nộp báo cáo cuối kỳ',0,courses[0].id],
    ['Ôn chương 4',1,courses[1].id],
    ['Chuẩn bị thuyết trình',2,courses[3].id],
    ['Làm bài tập thực hành',4,courses[0].id],
    ['Đọc tài liệu tiếng Nhật',6,courses[2].id],
    ['Phản hồi nhóm dự án',-1,courses[3].id]
  ];
  for(const [title,offset,courseId] of pending)
    taskInsert.run(userId,title,at(offset,22,0),courseId,'');

  const notificationInsert=db.prepare('INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES (?,?,?,?)');
  const check=db.prepare('UPDATE notifications SET checked_at=? WHERE id=? AND user_id=?');
  for(const offset of [-6,-5,-4,-3,-2]){
    const id=Number(notificationInsert.run(userId,dailyEvening,Math.floor(Date.parse(at(offset,20,0))/60000),'Đến giờ kiểm tra Teams/Slack.').lastInsertRowid);
    check.run(at(offset,20,12),id,userId);
  }
  notificationInsert.run(userId,dailyMorning,Math.floor(Date.parse(at(-1,8,0))/60000),'Đến giờ kiểm tra Teams/Slack.');
  db.prepare('INSERT INTO mock_seed_runs(user_id,seed_key,seeded_at) VALUES (?,?,?)').run(userId,seedKey,new Date().toISOString());
  db.exec('COMMIT');
}catch(error){
  db.exec('ROLLBACK');
  db.close();
  throw error;
}

const result=await withUser(userId,()=>growth(db));
console.log(JSON.stringify({
  userId,name:account.name,courses:4,reminders:7,tasks:15,notifications:6,
  exp:result.total_exp,level:result.level,badges:result.badges.filter(badge=>badge.earned_at).length
}));
db.close();
