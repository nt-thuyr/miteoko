import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

export const demoUser = 1;
export const currentMinute = () => Math.floor(Date.now() / 60000);

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare('SELECT id FROM users WHERE id=?').get(demoUser)) {
      db.prepare('INSERT INTO users VALUES (?,?)').run(demoUser, 'Sinh viên mẫu');
      const insert = db.prepare('INSERT INTO courses(user_id,name,weekday,starts,ends) VALUES (1,?,?,?,?)');
      for (const row of [
        ['Mạng máy tính',1,'07:00','08:30'], ['Thực hành Lập trình mạng',2,'12:30','14:00'],
        ['Cấu trúc dữ liệu',3,'09:00','10:30'], ['Thiết kế ứng dụng di động',4,'07:00','08:30'],
        ['ITSS in Japanese 2',5,'09:00','10:30']
      ]) insert.run(...row);
    }
    db.prepare('INSERT OR IGNORE INTO scheduler VALUES (1,?)').run(currentMinute()-1);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return db;
}

export class InputError extends Error {}

export function saveReminder(db, id, body, minute=currentMinute()) {
  const {kind,time,days,course_id} = body ?? {};
  if (!['daily','weekly','course'].includes(kind) || typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw new InputError('Chọn loại lịch và giờ hợp lệ.');
  let mask = 0;
  if (kind === 'weekly') {
    if (!Array.isArray(days) || !days.length || days.some(d=>!Number.isInteger(d) || d<0 || d>6))
      throw new InputError('Chọn ít nhất một thứ hợp lệ.');
    for (const day of days) mask |= 1 << day;
  }
  if (kind === 'course' && (!Number.isSafeInteger(course_id) ||
      !db.prepare('SELECT id FROM courses WHERE user_id=? AND id=?').get(demoUser,course_id)))
    throw new InputError('Chọn môn trong thời khóa biểu.');
  const args = [kind,time,mask,kind==='course' ? course_id : null,minute];
  if (id === null)
    return Number(db.prepare('INSERT INTO reminders(kind,time,days,course_id,effective_minute,user_id) VALUES (?,?,?,?,?,?)').run(...args,demoUser).lastInsertRowid);
  return db.prepare('UPDATE reminders SET kind=?,time=?,days=?,course_id=?,effective_minute=? WHERE user_id=? AND id=?').run(...args,demoUser,id).changes ? id : null;
}

// Giờ Việt Nam (UTC+7), kể cả khi máy chủ chạy ở múi giờ khác.
export function dispatchDue(db, now=currentMinute()) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const {last_minute:last} = db.prepare('SELECT last_minute FROM scheduler WHERE id=1').get();
    const schedules = db.prepare('SELECT r.*, c.name,c.weekday FROM reminders r LEFT JOIN courses c ON r.course_id=c.id').all();
    const insert = db.prepare('INSERT OR IGNORE INTO notifications(user_id,reminder_key,due_minute,message) VALUES (?,?,?,?)');
    // Xét lại phút hiện tại để nhận cả lịch vừa lưu trong phút này.
    for (let minute=Math.max(last,now-1440); minute<=now; minute++) {
      const local = new Date((minute+420)*60000);
      const day = local.getUTCDay();
      const time = local.toISOString().slice(11,16);
      for (const r of schedules) {
        if (minute<r.effective_minute || r.time!==time) continue;
        if (r.kind==='weekly' && !(r.days & (1<<day))) continue;
        if (r.kind==='course' && r.weekday!==day) continue;
        insert.run(r.user_id,r.id,minute,'Đến giờ kiểm tra Teams/Slack'+(r.name ? ' cho môn '+r.name : '')+'.');
      }
    }
    db.prepare('UPDATE scheduler SET last_minute=? WHERE id=1').run(Math.max(last,now));
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
