import { randomUUID } from 'node:crypto';
import { getRemoteStore } from './remote-store.js';
import { dispatchDue } from './store.js';
import { recordWeek } from './levels.js';
import { deliverPush } from './push.js';

export async function runReminderJob() {
  const db = await getRemoteStore();
  const now = Date.now();
  const owner = randomUUID();
  const lease = await db.prepare(`INSERT INTO reminder_job_lease VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET owner=excluded.owner,expires_at=excluded.expires_at
    WHERE reminder_job_lease.expires_at<=?`).run(owner, now + 180_000, now);
  if (!lease.changes) return;
  try {
    await dispatchDue(db);
    await recordWeek(db);
    // Recover notifications after a missed tick or a delayed Vercel fallback.
    await deliverPush(db, undefined, 35);
  } finally {
    await db.prepare('DELETE FROM reminder_job_lease WHERE id=1 AND owner=?').run(owner);
  }
}
