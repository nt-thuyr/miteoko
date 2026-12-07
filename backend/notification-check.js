import {demoUser} from './store.js';

export function checkNotification(db, id, now = new Date()) {
  // Consumers of exp_events (#13) can use checked_at as the eligibility signal.
  db.prepare('UPDATE notifications SET checked_at=? WHERE id=? AND user_id=? AND checked_at IS NULL').run(now.toISOString(), id, demoUser);
  return db.prepare('SELECT id,checked_at FROM notifications WHERE id=? AND user_id=?').get(id, demoUser) ?? null;
}

