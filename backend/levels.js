import {demoUser} from './store.js';

export function recordWeek(db, now = new Date()) {
  const local = new Date(now.getTime() + 420 * 60000);
  local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  const week = local.toISOString().slice(0, 10);
  db.prepare(`INSERT INTO weekly_levels(user_id,week_start,total_exp,level)
    SELECT u.id,?,COALESCE(SUM(e.points),0),1+CAST(COALESCE(SUM(e.points),0)/100 AS INTEGER)
    FROM users u LEFT JOIN exp_events e ON e.user_id=u.id GROUP BY u.id
    ON CONFLICT(user_id,week_start) DO UPDATE SET total_exp=excluded.total_exp,level=excluded.level`).run(week);
}

export function growth(db) {
  recordWeek(db);
  const { total_exp } = db.prepare('SELECT COALESCE(SUM(points),0) AS total_exp FROM exp_events WHERE user_id=?').get(demoUser);
  return { total_exp, level: 1 + Math.floor(total_exp / 100), weekly_levels: db.prepare('SELECT week_start,total_exp,level FROM weekly_levels WHERE user_id=? ORDER BY week_start').all(demoUser) };
}
