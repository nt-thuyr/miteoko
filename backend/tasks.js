import {database} from './database.js';
import { InputError } from './store.js';
import { currentUser } from './user-context.js';

export async function saveTask(db, id, body) {
  db=database(db);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new InputError('Dữ liệu nhiệm vụ không hợp lệ.');
  const { title, deadline, course_id = null, note = '' } = body;
  // Require an explicit offset so server timezone never changes a deadline.
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 200)
    throw new InputError('Nhập tên nhiệm vụ (tối đa 200 ký tự).');
  if (deadline != null && deadline !== '') {
    if (typeof deadline !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(deadline) || !Number.isFinite(Date.parse(deadline)))
      throw new InputError('Nhập hạn hoàn thành hợp lệ, kèm múi giờ.');
    const parts = deadline.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/).slice(1).map(Number);
    const [year, month, day, hour, minute, second = 0] = parts;
    const calendar = new Date(Date.UTC(year, month - 1, day));
    if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59)
      throw new InputError('Hạn hoàn thành không tồn tại.');
  }
  if (typeof note !== 'string' || note.length > 4000) throw new InputError('Ghi chú tối đa 4000 ký tự.');
  if (course_id !== null && (!Number.isSafeInteger(course_id) || !(await db.prepare('SELECT id FROM courses WHERE user_id=? AND id=?').get(currentUser(), course_id))))
    throw new InputError('Môn học không hợp lệ.');
  const args = [title.trim(), deadline ? new Date(deadline).toISOString() : '', course_id, note];
  if (id === null) return Number((await db.prepare('INSERT INTO tasks(title,deadline,course_id,note,user_id) VALUES (?,?,?,?,?)').run(...args, currentUser())).lastInsertRowid);
  return (await db.prepare('UPDATE tasks SET title=?,deadline=?,course_id=?,note=? WHERE id=? AND user_id=? AND archived_at IS NULL').run(...args, id, currentUser())).changes ? id : null;
}

export async function setTaskStatus(db,id,status) {
  db=database(db);
  if (!['pending','completed'].includes(status)) throw new InputError('Trạng thái nhiệm vụ không hợp lệ.');
  const timestamp=status==='completed'?new Date().toISOString():null;
  return (await db.prepare(`UPDATE tasks SET completed_at=CASE WHEN ? IS NULL THEN NULL
    ELSE COALESCE(completed_at,?) END WHERE id=? AND user_id=? AND archived_at IS NULL
    RETURNING id,completed_at`).get(timestamp,timestamp,id,currentUser())) ?? null;
}

