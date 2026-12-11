import {database} from './database.js';
import {currentUser} from './user-context.js';

// Stable codes identify achievements independently of their translated names.
export const badgeDefinitions = [
  ['first_connection', 'Kết nối đầu tiên', 'はじめてのつながり', 'Xác nhận thông báo đầu tiên.', 'はじめて通知を確認する。', 1, 'checks'],
  ['steady_rhythm', 'Giữ nhịp', 'リズムを刻む', 'Xác nhận thông báo mỗi ngày trong 3 ngày liên tiếp.', '3日連続で毎日1件以上の通知を確認する。', 3, 'streak'],
  ['lasting_heartbeat', 'Nhịp đập bền bỉ', '続く鼓動', 'Xác nhận thông báo mỗi ngày trong 7 ngày liên tiếp.', '7日連続で毎日1件以上の通知を確認する。', 7, 'streak'],
  ['first_finish', 'Đầu xuôi đuôi lọt', '幸先のよいスタート', 'Hoàn thành nhiệm vụ đầu tiên.', 'はじめてタスクを完了する。', 1, 'tasks'],
  ['one_step_ahead', 'Đi trước một bước', '一歩先へ', 'Hoàn thành 5 nhiệm vụ trước hạn.', '締切より前にタスクを5件完了する。', 5, 'early'],
  ['deadline_master', 'Chiến thần deadline', '締切マスター', 'Hoàn thành 20 nhiệm vụ trước hạn.', '締切より前にタスクを20件完了する。', 20, 'early'],
  ['two_in_one', '2 trong 1', '一石二鳥', 'Xác nhận thông báo và hoàn thành nhiệm vụ trong cùng một ngày.', '同じ日に通知の確認とタスクの完了を行う。', 1, 'combo'],
  ['consistent_form', 'Phong độ ổn định', '安定したペース', 'Có hoạt động trong 5 ngày khác nhau của cùng một tuần.', '同じ週の5日間に通知の確認またはタスクの完了を行う。', 5, 'week'],
  ['sprout', 'Nảy mầm', '芽生え', 'Đạt 100 EXP, tương ứng cấp 2.', '累計100 EXPに到達する（レベル2）。', 100, 'exp'],
  ['overwhelming_aura', 'Bá khí', '圧倒的なオーラ', 'Đạt 1.000 EXP, tương ứng cấp 11.', '累計1,000 EXPに到達する（レベル11）。', 1000, 'exp']
].map(([code,vi,ja,descriptionVi,descriptionJa,target,metric]) => ({
  code, name:{vi,ja}, description:{vi:descriptionVi,ja:descriptionJa}, target, metric
}));

const dayOf = timestamp => Math.floor((Date.parse(timestamp) + 420 * 60000) / 86400000);
const weekOf = day => day - ((day + 3) % 7 + 7) % 7;

// Called inside the caller's transaction so an action and its awards commit together.
// Archived records remain eligible. First completions survive reopening and deadline edits.
export async function evaluateBadges(db, now = new Date()) {
  db=database(db);
  const user=currentUser();
  await db.prepare(`INSERT INTO badge_task_completions(task_id,user_id,completed_at,deadline)
    SELECT id,user_id,completed_at,deadline FROM tasks WHERE user_id=? AND completed_at IS NOT NULL
    ON CONFLICT(task_id) DO NOTHING`).run(user);
  const checks=await db.prepare('SELECT checked_at FROM notifications WHERE user_id=? AND checked_at IS NOT NULL ORDER BY checked_at').all(user);
  const tasks=await db.prepare('SELECT completed_at,deadline FROM badge_task_completions WHERE user_id=?').all(user);
  const {points}=await db.prepare('SELECT COALESCE(SUM(points),0) AS points FROM exp_events WHERE user_id=?').get(user);
  const checkDays=new Set(checks.map(row=>dayOf(row.checked_at)));
  const taskDays=new Set(tasks.map(row=>dayOf(row.completed_at)));
  let streak=0,bestStreak=0,previous=-Infinity;
  for(const day of [...checkDays].sort((a,b)=>a-b)) {
    streak=day===previous+1?streak+1:1;
    bestStreak=Math.max(bestStreak,streak);previous=day;
  }
  const weeks=new Map();
  for(const day of new Set([...checkDays,...taskDays])) {
    const week=weekOf(day);weeks.set(week,(weeks.get(week)??0)+1);
  }
  const metrics={
    checks:checks.length, tasks:tasks.length, streak:bestStreak,
    early:tasks.filter(row=>row.deadline && Date.parse(row.completed_at)<Date.parse(row.deadline)).length,
    combo:[...taskDays].some(day=>checkDays.has(day))?1:0,
    week:Math.max(0,...weeks.values()), exp:points
  };
  const timestamp=now.toISOString();
  const newlyEarned=[];
  await db.prepare(`INSERT INTO badges(code,name) VALUES ${badgeDefinitions.map(()=>'(?,?)').join(',')}
    ON CONFLICT(code) DO UPDATE SET name=excluded.name WHERE badges.name<>excluded.name`)
    .run(...badgeDefinitions.flatMap(badge=>[badge.code,badge.name.vi]));
  for(const badge of badgeDefinitions) {
    if(metrics[badge.metric]<badge.target)continue;
    const result=await db.prepare(`INSERT INTO user_badges(user_id,badge_id,earned_at)
      SELECT ?,id,? FROM badges WHERE code=? ON CONFLICT(user_id,badge_id) DO NOTHING`).run(user,timestamp,badge.code);
    if(result.changes)newlyEarned.push(badge.code);
  }
  const earned=await db.prepare(`SELECT b.code,ub.earned_at FROM user_badges ub
    JOIN badges b ON b.id=ub.badge_id WHERE ub.user_id=?`).all(user);
  const dates=new Map(earned.map(row=>[row.code,row.earned_at]));
  const badges=badgeDefinitions.map(({metric,...badge})=>({
    ...badge, progress:dates.has(badge.code)?badge.target:Math.min(badge.target,metrics[metric]),
    earned_at:dates.get(badge.code)??null
  }));
  return {badges,newlyEarned};
}
