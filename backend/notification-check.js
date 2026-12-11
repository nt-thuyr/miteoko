import {database} from './database.js';
import {currentUser} from './user-context.js';

export async function checkNotification(db, id, now = new Date()) {
  db=database(db);
  // Consumers of exp_events (#13) can use checked_at as the eligibility signal.
  await db.prepare('UPDATE notifications SET checked_at=? WHERE id=? AND user_id=? AND checked_at IS NULL').run(now.toISOString(), id, currentUser());
  return (await db.prepare('SELECT id,checked_at FROM notifications WHERE id=? AND user_id=?').get(id, currentUser())) ?? null;
}

