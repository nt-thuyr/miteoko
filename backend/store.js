import {database} from './database.js';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { currentUser } from './user-context.js';
import {courseMeetsOnDate,coursesOverlap,dateAfter,dayMs,mondayOf} from '../frontend/course-calendar.js';

export const demoUser = 1;
export const currentMinute = () => Math.floor(Date.now() / 60000);
export const demoCourses = [
  ['Mạng máy tính',1,'07:00','08:30'], ['Thực hành Lập trình mạng',2,'12:30','14:00'],
  ['Cấu trúc dữ liệu',3,'09:00','10:30'], ['Thiết kế ứng dụng di động',4,'07:00','08:30'],
  ['ITSS in Japanese 2',5,'09:00','10:30']
];

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  // Existing databases must also stop recycling deleted course IDs: stale tabs
  // must never edit/delete a different course which inherited an old ID.
  if(!/AUTOINCREMENT/i.test(db.prepare("SELECT sql FROM sqlite_master WHERE name='courses'").get().sql)) {
    db.exec('PRAGMA foreign_keys=OFF; BEGIN IMMEDIATE');
    try {
      db.exec(`CREATE TABLE courses_migrated (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users,
        name TEXT NOT NULL, weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
        starts TEXT NOT NULL, ends TEXT NOT NULL CHECK(ends > starts), UNIQUE(user_id,id)
      );
      INSERT INTO courses_migrated SELECT id,user_id,name,weekday,starts,ends FROM courses;
      DROP TABLE courses;
      ALTER TABLE courses_migrated RENAME TO courses;`);
      if(db.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Invalid course references during migration');
      db.exec('COMMIT');
    } catch(error) { db.exec('ROLLBACK');db.close();throw error; }
    db.exec('PRAGMA foreign_keys=ON');
  }
  if(!db.prepare('PRAGMA table_info(notifications)').all().some(column=>column.name==='archived_at'))
    db.exec('ALTER TABLE notifications ADD COLUMN archived_at TEXT');
  if(!db.prepare('PRAGMA table_info(tasks)').all().some(column=>column.name==='archived_at'))
    db.exec('ALTER TABLE tasks ADD COLUMN archived_at TEXT');
  if(!db.prepare('PRAGMA table_info(reminders)').all().some(column=>column.name==='label'))
    db.exec("ALTER TABLE reminders ADD COLUMN label TEXT NOT NULL DEFAULT 'Teams/Slack'");
  if(!db.prepare('PRAGMA table_info(reminders)').all().some(column=>column.name==='minutes_before'))
    db.exec('ALTER TABLE reminders ADD COLUMN minutes_before INTEGER');
  if(!db.prepare('PRAGMA table_info(reminders)').all().some(column=>column.name==='group_id'))
    db.exec("ALTER TABLE reminders ADD COLUMN group_id TEXT NOT NULL DEFAULT 'legacy'");
  if(!db.prepare('PRAGMA table_info(courses)').all().some(column=>column.name==='version'))
    db.exec('ALTER TABLE courses ADD COLUMN version INTEGER NOT NULL DEFAULT 1');
  if(!db.prepare('PRAGMA table_info(courses)').all().some(column=>column.name==='week_starts'))
    db.exec('ALTER TABLE courses ADD COLUMN week_starts TEXT');
  if(!db.prepare('PRAGMA table_info(courses)').all().some(column=>column.name==='start_date'))
    db.exec('ALTER TABLE courses ADD COLUMN start_date TEXT');
  if(!db.prepare('PRAGMA table_info(courses)').all().some(column=>column.name==='end_date'))
    db.exec('ALTER TABLE courses ADD COLUMN end_date TEXT');
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare('SELECT id FROM users WHERE id=?').get(demoUser)) {
      db.prepare('INSERT INTO users VALUES (?,?)').run(demoUser, 'Sinh viên mẫu');
      const insert = db.prepare('INSERT INTO courses(user_id,name,weekday,starts,ends) VALUES (1,?,?,?,?)');
      for (const row of demoCourses) insert.run(...row);
    }
    db.prepare('INSERT OR IGNORE INTO scheduler VALUES (1,?)').run(currentMinute()-1);
    // Credit actions saved by versions that recorded completion before awarding EXP.
    const reversed=db.prepare('DELETE FROM exp_events WHERE task_id IN (SELECT id FROM tasks WHERE completed_at IS NULL)').run();
    const credits=db.prepare(`
      INSERT INTO exp_events(user_id,task_id,notification_id,points,earned_at)
      SELECT user_id,id,NULL,CASE WHEN julianday(completed_at)>julianday(deadline) THEN 5 ELSE 10 END,completed_at FROM tasks
      WHERE completed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM exp_events WHERE task_id=tasks.id)
      UNION ALL
      SELECT user_id,NULL,id,10,checked_at FROM notifications
      WHERE checked_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM exp_events WHERE notification_id=notifications.id)
      ORDER BY 5`).run();
    if(credits.changes || reversed.changes){
      db.exec(`UPDATE weekly_levels AS w SET (total_exp,level)=(
        SELECT COALESCE(SUM(points),0),1+CAST(COALESCE(SUM(points),0)/100 AS INTEGER)
        FROM exp_events e WHERE e.user_id=w.user_id
        AND date(e.earned_at,'+7 hours')<date(w.week_start,'+7 days')
      )`);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return db;
}

export class InputError extends Error {}

function courseDateError(code,message){
  const error=new InputError(message);error.code=code;return error;
}

const validTime = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

function validateCourse(body){
  const {name,weekday,starts,ends} = body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120)
    throw new InputError('Tên môn học phải có từ 1 đến 120 ký tự.');
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6)
    throw new InputError('Chọn thứ hợp lệ trong tuần.');
  if (!validTime(starts) || !validTime(ends) || ends <= starts)
    throw new InputError('Giờ kết thúc phải sau giờ bắt đầu, theo định dạng HH:mm.');
  return {name:name.trim(),weekday,starts,ends};
}

function validateCourseDates(body,weekday,defaultStart=false){
  let start_date=body?.start_date===''?null:(body?.start_date??null);
  const end_date=body?.end_date===''?null:(body?.end_date??null);
  if(start_date===null&&(end_date!==null||defaultStart))start_date=mondayOf(new Date(Date.now()+420*60000));
  if(start_date===null&&end_date===null)return {start_date:null,end_date:null};
  const validDate=value=>{
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=new Date(value+'T00:00:00Z');
    return !Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===value;
  };
  if(!validDate(start_date)||end_date!==null&&!validDate(end_date))
    throw courseDateError('courseDateInvalid','Ngày bắt đầu hoặc ngày kết thúc không hợp lệ.');
  if(end_date!==null&&end_date<start_date)
    throw courseDateError('courseDateOrder','Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.');
  const offset=(weekday-new Date(start_date+'T00:00:00Z').getUTCDay()+7)%7;
  if(end_date!==null&&dateAfter(start_date,offset)>end_date)
    throw courseDateError('courseDateNoWeekday','Khoảng ngày này không có buổi học vào thứ đã chọn.');
  return {start_date,end_date};
}

function validateWeekStarts(weeks){
  if(!Array.isArray(weeks)||!weeks.length||weeks.length>52||weeks.some(week=>{
    if(typeof week!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(week))return true;
    const date=new Date(week+'T00:00:00Z');
    return date.getUTCDay()!==1||date.toISOString().slice(0,10)!==week;
  })) throw new InputError('Chọn các tuần học với ngày thứ Hai hợp lệ.');
  return [...new Set(weeks)].sort();
}

export function readCourseWeeks(course){
  const {week_starts,...fields}=course;
  return week_starts?{...fields,week_starts:JSON.parse(week_starts)}:fields;
}

async function checkCourseOverlap(db,course,id){
  const candidates=await db.prepare('SELECT id,name,weekday,starts,ends,week_starts,start_date,end_date FROM courses WHERE user_id=? AND weekday=? AND starts<? AND ends>? AND id!=?')
    .all(currentUser(),course.weekday,course.ends,course.starts,id??-1);
  return candidates.map(readCourseWeeks).filter(other=>coursesOverlap(course,other));
}

export async function saveCourse(db, id, body, minute=currentMinute()) {
  db=database(db);
  const course=validateCourse(body);
  const {name,weekday,starts,ends}=course;
  const datesProvided=body!=null&&('start_date' in body||'end_date' in body);
  return db.transaction(async db => {
    const previous=id===null?null:await db.prepare('SELECT weekday,version,week_starts,start_date,end_date FROM courses WHERE user_id=? AND id=?').get(currentUser(),id);
    if(id!==null&&!previous)return null;
    if(previous)checkVersion(previous,body.version);
    const preserveLegacy=previous&&!previous.start_date&&!previous.end_date&&!body?.start_date&&!body?.end_date;
    Object.assign(course,datesProvided||!previous?validateCourseDates(body,weekday,!preserveLegacy):
      validateCourseDates(previous,weekday));
    if(Object.hasOwn(body,'week_starts')){
      if(body.week_starts!==null)course.week_starts=validateWeekStarts(body.week_starts);
    }else if(previous?.week_starts)course.week_starts=JSON.parse(previous.week_starts);
    const weeks=course.week_starts?JSON.stringify(course.week_starts):null;
    if((await checkCourseOverlap(db,course,id)).length)
      throw conflict('overlap','Giờ học trùng với môn khác trong cùng ngày. Chọn khung giờ khác.');
    let saved=id;
    if(id===null){
      saved=Number((await db.prepare('INSERT INTO courses(name,weekday,starts,ends,user_id,start_date,end_date,week_starts) VALUES (?,?,?,?,?,?,?,?)')
        .run(name,weekday,starts,ends,currentUser(),course.start_date,course.end_date,weeks)).lastInsertRowid);
    }else{
      await db.prepare('UPDATE courses SET name=?,weekday=?,starts=?,ends=?,start_date=?,end_date=?,week_starts=?,version=version+1 WHERE user_id=? AND id=?')
        .run(name,weekday,starts,ends,course.start_date,course.end_date,weeks,currentUser(),id);
      if(previous.weekday!==weekday)
        await db.prepare('UPDATE reminders SET effective_minute=MAX(effective_minute,?) WHERE user_id=? AND course_id=?').run(minute,currentUser(),id);
      const reminders=await db.prepare('SELECT id,time,minutes_before FROM reminders WHERE user_id=? AND course_id=?').all(currentUser(),id);
      for(const reminder of reminders.filter(r=>r.minutes_before!==null)){
        const time=beforeClass(starts,reminder.minutes_before);
        if(time!==reminder.time && reminders.some(other=>other.id!==reminder.id &&
          (other.minutes_before===null?other.time:beforeClass(starts,other.minutes_before))===time))
          throw conflict('duplicateReminder','Lịch nhắc này đã tồn tại.');
        if(time!==reminder.time)await db.prepare('UPDATE reminders SET time=?,effective_minute=? WHERE id=?').run(time,minute,reminder.id);
      }
    }
    return saved;
  });
}

// Keep writes inside the caller's transaction and bound SQLite bind parameters.
export async function insertRows(tx,sql,rows){
  for(let i=0;i<rows.length;i+=100){
    const chunk=rows.slice(i,i+100);
    const placeholders='('+chunk[0].map(()=>'?').join(',')+')';
    await tx.prepare(sql+' VALUES '+chunk.map(()=>placeholders).join(',')).run(...chunk.flat());
  }
}

export async function importCourses(db,body){
  const entries=body?.courses;
  if(!Array.isArray(entries)||!entries.length||entries.length>60)
    throw new InputError('Chọn từ 1 đến 60 buổi học để nhập.');
  const courses=entries.map(row=>({...validateCourse(row),week_starts:validateWeekStarts(row.week_starts)}));
  return database(db).transaction(async tx=>{
    const existing=(await tx.prepare('SELECT name,weekday,starts,ends,week_starts,start_date,end_date FROM courses WHERE user_id=?')
      .all(currentUser())).map(readCourseWeeks);
    const pending=[];
    for(const course of courses){
      const {name,weekday,starts,ends,week_starts}=course;
      const overlaps=existing.filter(other=>coursesOverlap(course,other));
      if(overlaps.some(existing=>existing.name===name&&existing.starts===starts&&existing.ends===ends&&
        JSON.stringify(existing.week_starts)===JSON.stringify(week_starts))){
        continue;
      }
      if(overlaps.length)throw conflict('overlap','Giờ học trùng lịch đã có. Kiểm tra lại các buổi được chọn.');
      existing.push(course);
      pending.push([currentUser(),name,weekday,starts,ends,JSON.stringify(week_starts)]);
    }
    await insertRows(tx,'INSERT INTO courses(user_id,name,weekday,starts,ends,week_starts)',pending);
    return {added:pending.length,duplicates:courses.length-pending.length};
  });
}

function conflict(code,message){
  const error=new InputError(message);error.status=409;error.code=code;return error;
}
function checkVersion(row,version){
  if(!Number.isSafeInteger(version)||version<1)throw new InputError('Thiếu phiên bản môn học. Tải lại trang rồi thử lại.');
  if(row.version!==version)throw conflict('stale','Môn học đã thay đổi ở tab khác. Tải lại trang để xem bản mới trước khi sửa hoặc xóa.');
}

export async function deleteCourse(db, id, version) {
  db=database(db);
  return db.transaction(async db => {
    const previous=await db.prepare('SELECT version FROM courses WHERE user_id=? AND id=?').get(currentUser(),id);
    if(!previous)return 0;
    checkVersion(previous,version);
    await db.prepare('UPDATE tasks SET course_id=NULL WHERE user_id=? AND course_id=?').run(currentUser(),id);
    const deleted = (await db.prepare('DELETE FROM courses WHERE user_id=? AND id=?').run(currentUser(),id)).changes;
    return deleted;
  });
}

function reminderLabel(value=''){
  if(typeof value!=='string'||value.trim().length>80||/[\r\n]/.test(value))
    throw new InputError('Nhãn lịch nhắc tối đa 80 ký tự trên một dòng.');
  return value.trim();
}

export async function saveReminder(db, id, body, minute=currentMinute()) {
  db=database(db);
  const {kind,time,days,course_id} = body ?? {};
  if (!['daily','weekly','course'].includes(kind) || typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new InputError('Chọn loại lịch và giờ hợp lệ.');
  let mask = 0;
  if (kind === 'weekly') {
    if (!Array.isArray(days) || !days.length || days.some(d=>!Number.isInteger(d) || d<0 || d>6))
      throw new InputError('Chọn ít nhất một thứ hợp lệ.');
    for (const day of days) mask |= 1 << day;
  }
  if (kind === 'course' && !Number.isSafeInteger(course_id))
    throw new InputError('Chọn môn trong thời khóa biểu.');
  const args = [reminderLabel(body.label),kind,time,mask,kind==='course' ? course_id : null,minute];
  return db.transaction(async db => {
    if (kind === 'course' && !(await db.prepare('SELECT id FROM courses WHERE user_id=? AND id=?').get(currentUser(),course_id)))
      throw new InputError('Chọn môn trong thời khóa biểu.');
    if(id!==null && !(await db.prepare('SELECT id FROM reminders WHERE user_id=? AND id=?').get(currentUser(),id)))
      return null;
    const allDays=kind==='daily'||(kind==='weekly'&&mask===127);
    const duplicate=await db.prepare(`SELECT id FROM reminders WHERE user_id=? AND id<>? AND time=?
      AND ((kind=? AND days=? AND course_id IS ?)
        OR (?=1 AND (kind='daily' OR (kind='weekly' AND days=127))))`).get(
      currentUser(),id??-1,time,kind,mask,kind==='course'?course_id:null,allDays?1:0);
    if(duplicate)throw conflict('duplicateReminder','Lịch nhắc này đã tồn tại.');
    if (id === null)
      return Number((await db.prepare('INSERT INTO reminders(label,kind,time,days,course_id,effective_minute,user_id) VALUES (?,?,?,?,?,?,?)').run(...args,currentUser())).lastInsertRowid);
    return (await db.prepare('UPDATE reminders SET minutes_before=NULL,label=?,kind=?,time=?,days=?,course_id=?,effective_minute=? WHERE user_id=? AND id=?').run(...args,currentUser(),id)).changes ? id : null;
  });
}

function beforeClass(starts,lead){
  const [h,m]=starts.split(':').map(Number);
  const mins=(h*60+m-lead+1440)%1440;
  return [Math.floor(mins/60),mins%60].map(n=>String(n).padStart(2,'0')).join(':');
}

export async function saveTimetableReminders(db,body,minute=currentMinute(),group='legacy') {
  db=database(db);
  const {course_ids:ids,minutes_before:lead}=body??{};
  if(!Array.isArray(ids)||ids.some(id=>!Number.isSafeInteger(id))||!Number.isInteger(lead)||lead<0||lead>1439)
    throw new InputError('Chọn môn và số phút từ 0 đến 1439.');
  const label=reminderLabel(body.label);
  const selected=new Set(ids);
  const creating=group===null;
  if(creating&&!selected.size)throw new InputError('Chọn ít nhất một buổi học.');
  group??=randomUUID();
  return db.transaction(async db => {
    const courses=await db.prepare('SELECT id,starts FROM courses WHERE user_id=?').all(currentUser());
    if([...selected].some(id=>!courses.some(c=>c.id===id)))throw new InputError('Môn học không còn trong thời khóa biểu.');
    const existing=creating?[]:await db.prepare('SELECT * FROM reminders WHERE user_id=? AND minutes_before IS NOT NULL AND group_id=?').all(currentUser(),group);
    if(!creating && group!=='legacy' && !existing.length)throw conflict('stale','Cụm lịch này đã bị xóa.');
    const reminders=await db.prepare("SELECT id,course_id,time FROM reminders WHERE user_id=? AND kind='course'").all(currentUser());
    for(const c of courses.filter(c=>selected.has(c.id))){
      const old=existing.find(r=>r.course_id===c.id);
      if(reminders.some(r=>r.course_id===c.id && r.time===beforeClass(c.starts,lead) && r.id!==old?.id))
        throw conflict('duplicateReminder','Lịch nhắc này đã tồn tại.');
    }
    for(const r of existing){
      if(!selected.has(r.course_id))await db.prepare('DELETE FROM reminders WHERE id=?').run(r.id);
    }
    const pending=[];
    for(const c of courses.filter(c=>selected.has(c.id))){
      const time=beforeClass(c.starts,lead),old=existing.find(r=>r.course_id===c.id);
      if(!old)pending.push([currentUser(),'course',time,0,c.id,minute,lead,group,label]);
      else if(old.minutes_before===lead){
        if(old.label!==label)await db.prepare('UPDATE reminders SET label=? WHERE id=?').run(label,old.id);
      }else await db.prepare('UPDATE reminders SET label=?,time=?,minutes_before=?,effective_minute=? WHERE id=?').run(label,time,lead,minute,old.id);
    }
    await insertRows(db,'INSERT INTO reminders(user_id,kind,time,days,course_id,effective_minute,minutes_before,group_id,label)',pending);
    return group;
  });
}

// Giờ Việt Nam (UTC+7), kể cả khi máy chủ chạy ở múi giờ khác.
export async function dispatchDue(db, now=currentMinute()) {
  db=database(db);
  return db.transaction(async db => {
    const {last_minute:last} = await db.prepare('SELECT last_minute FROM scheduler WHERE id=1').get();
    const schedules = (await db.prepare('SELECT r.*, c.name,c.weekday,c.starts,c.week_starts,c.start_date,c.end_date FROM reminders r LEFT JOIN courses c ON r.course_id=c.id').all()).map(readCourseWeeks);
    const insert = db.prepare('INSERT OR IGNORE INTO notifications(user_id,reminder_key,due_minute,message) VALUES (?,?,?,?)');
    // Xét lại phút hiện tại để nhận cả lịch vừa lưu trong phút này.
    for (let minute=Math.max(last,now-1440); minute<=now; minute++) {
      const local = new Date((minute+420)*60000);
      const day = local.getUTCDay();
      const time = local.toISOString().slice(11,16);
      for (const r of schedules) {
        if (minute<r.effective_minute || r.time!==time) continue;
        if (r.kind==='weekly' && !(r.days & (1<<day))) continue;
        const previousDay=r.minutes_before!=null && r.time>r.starts;
        if (r.kind==='course' && (r.weekday+(previousDay?6:0))%7!==day) continue;
        if(r.kind==='course'&&!courseMeetsOnDate(r,previousDay?new Date(local.getTime()+dayMs):local))continue;
        await insert.run(r.user_id,r.id,minute,r.label==='Teams/Slack'
          ? 'Đến giờ kiểm tra Teams/Slack'+(r.name ? ' cho môn '+r.name : '')+'.'
          : (r.label||'Đến giờ nhắc')+(r.name?' · '+r.name:''));
      }
    }
    await db.prepare('UPDATE scheduler SET last_minute=? WHERE id=1').run(Math.max(last,now));
  });
}
