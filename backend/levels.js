import {database} from './database.js';
import {currentUser} from './user-context.js';
import {evaluateBadges} from './badges.js';

export async function recordWeek(db, now = new Date()) {
  db=database(db);
  const local = new Date(now.getTime() + 420 * 60000);
  local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  const week = local.toISOString().slice(0, 10);
  await db.prepare(`INSERT INTO weekly_levels(user_id,week_start,total_exp,level)
    SELECT u.id,?,COALESCE(SUM(e.points),0),1+CAST(COALESCE(SUM(e.points),0)/100 AS INTEGER)
    FROM users u LEFT JOIN exp_events e ON e.user_id=u.id GROUP BY u.id
    ON CONFLICT(user_id,week_start) DO UPDATE SET total_exp=excluded.total_exp,level=excluded.level`).run(week);
  return week;
}

export async function growth(db,now=new Date()) {
  db=database(db);
  const current_week=await recordWeek(db,now);
  const today=new Date(now.getTime()+420*60000).toISOString().slice(0,10);
  const firstDay=new Date(Date.parse(current_week)-77*86400000).toISOString().slice(0,10);
  const { total_exp } = await db.prepare('SELECT COALESCE(SUM(points),0) AS total_exp FROM exp_events WHERE user_id=?').get(currentUser());
  const weekly_levels=await db.prepare('SELECT week_start,total_exp,level FROM weekly_levels WHERE user_id=? ORDER BY week_start').all(currentUser());
  const daily=await db.prepare(`SELECT date(earned_at,'+7 hours') AS date,date(earned_at,'+7 hours','-6 days','weekday 1') AS week_start,
    (CAST(strftime('%w',earned_at,'+7 hours') AS INTEGER)+6)%7 AS day,
    SUM(points) AS points,COUNT(task_id) AS tasks,COUNT(notification_id) AS checks
    FROM exp_events WHERE user_id=? GROUP BY week_start,day`).all(currentUser());
  const weeks=new Map(weekly_levels.map(week=>[week.week_start,Object.assign(week,{
    points:0,tasks:0,checks:0,days:Array(7).fill(0)
  })]));
  for(const day of daily){
    const week=weeks.get(day.week_start);
    if(!week)continue;
    week.points+=day.points;week.tasks+=day.tasks;week.checks+=day.checks;week.days[day.day]=day.points;
  }
  const activity=daily.filter(row=>row.date>=firstDay && row.date<=today);
  const {badges,newlyEarned}=await db.transaction(tx=>evaluateBadges(tx,now));
  return { current_week, today, activity, total_exp, level: 1 + Math.floor(total_exp / 100), weekly_levels, badges, new_badges:newlyEarned };
}
