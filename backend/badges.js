import {database} from './database.js';
import {currentUser} from './user-context.js';

// One collection tile per achievement. Each tier has its own permanent award.
export const badgeDefinitions = [
  {code:'heartbeat',name:{vi:'Nhịp đập bền bỉ',ja:'続く鼓動'},metric:'streak',tiers:[
    [1,'Xác nhận thông báo lần đầu.','はじめて通知を確認する。'],
    [3,'Xác nhận thông báo 3 ngày liên tiếp.','3日連続で通知を確認する。'],
    [7,'Xác nhận thông báo 7 ngày liên tiếp.','7日連続で通知を確認する。']
  ]},
  {code:'deadline',name:{vi:'Chiến thần deadline',ja:'締切マスター'},metric:'early',tiers:[
    [5,'Hoàn thành 5 nhiệm vụ trước hạn.','締切より前にタスクを5件完了する。'],
    [20,'Hoàn thành 20 nhiệm vụ trước hạn.','締切より前にタスクを20件完了する。'],
    [50,'Hoàn thành 50 nhiệm vụ trước hạn.','締切より前にタスクを50件完了する。']
  ]},
  {code:'aura',name:{vi:'Bá khí',ja:'圧倒的なオーラ'},metric:'exp',tiers:[
    [100,'Đạt 100 EXP.','100 EXPに到達する。'],
    [500,'Đạt 500 EXP.','500 EXPに到達する。'],
    [1000,'Đạt 1.000 EXP.','1,000 EXPに到達する。']
  ]},
  {code:'hello',name:{vi:'Alo Alo',ja:'もしもし'},metric:'push',tiers:[
    [1,'Bật thông báo đẩy thành công.','プッシュ通知を有効にする。']
  ]},
  {code:'opening',name:{vi:'Khai giảng',ja:'新学期の始まり'},metric:'import',tiers:[
    [1,'Nhập thời khóa biểu từ QLĐT thành công.','学務ポータルから時間割を取り込む。']
  ]},
  {code:'journey',name:{vi:'Lưu dấu hành trình',ja:'歩みを残す'},metric:'google',tiers:[
    [1,'Liên kết tài khoản Google thành công.','Googleアカウントを連携する。']
  ]}
];

const legacyTiers={
  heartbeat_1:['first_connection','steady_rhythm','lasting_heartbeat'],
  heartbeat_2:['steady_rhythm','lasting_heartbeat'],
  heartbeat_3:['lasting_heartbeat'],
  deadline_1:['one_step_ahead','deadline_master'],
  deadline_2:['deadline_master'],
  aura_1:['sprout','overwhelming_aura'],
  aura_2:['overwhelming_aura'],
  aura_3:['overwhelming_aura']
};
const dayOf=timestamp=>Math.floor((Date.parse(timestamp)+420*60000)/86400000);

// Called inside the caller's transaction so actions and awards commit together.
export async function evaluateBadges(db,now=new Date()) {
  db=database(db);
  const user=currentUser();
  await db.prepare(`INSERT INTO badge_task_completions(task_id,user_id,completed_at,deadline)
    SELECT id,user_id,completed_at,deadline FROM tasks WHERE user_id=? AND completed_at IS NOT NULL
    ON CONFLICT(task_id) DO NOTHING`).run(user);
  const checks=await db.prepare('SELECT checked_at FROM notifications WHERE user_id=? AND checked_at IS NOT NULL ORDER BY checked_at').all(user);
  const tasks=await db.prepare('SELECT completed_at,deadline FROM badge_task_completions WHERE user_id=?').all(user);
  const {points}=await db.prepare('SELECT COALESCE(SUM(points),0) AS points FROM exp_events WHERE user_id=?').get(user);
  const checkDays=[...new Set(checks.map(row=>dayOf(row.checked_at)))].sort((a,b)=>a-b);
  let streak=0,bestStreak=0,previous=-Infinity;
  for(const day of checkDays){streak=day===previous+1?streak+1:1;bestStreak=Math.max(bestStreak,streak);previous=day;}
  const push=await db.prepare('SELECT 1 AS enabled FROM push_devices WHERE user_id=? LIMIT 1').get(user);
  const imported=await db.prepare('SELECT 1 AS imported FROM courses WHERE user_id=? AND week_starts IS NOT NULL LIMIT 1').get(user);
  const google=await db.prepare('SELECT 1 AS linked FROM google_accounts WHERE user_id=? LIMIT 1').get(user);
  const metrics={
    streak:bestStreak,
    early:tasks.filter(row=>row.deadline&&Date.parse(row.completed_at)<Date.parse(row.deadline)).length,
    exp:points,push:Number(Boolean(push)),import:Number(Boolean(imported)),google:Number(Boolean(google))
  };
  const entries=badgeDefinitions.flatMap(badge=>badge.tiers.map((_,index)=>[`${badge.code}_${index+1}`,badge.name.vi]));
  await db.prepare(`INSERT INTO badges(code,name) VALUES ${entries.map(()=>'(?,?)').join(',')}
    ON CONFLICT(code) DO UPDATE SET name=excluded.name WHERE badges.name<>excluded.name`)
    .run(...entries.flat());
  const earnedRows=await db.prepare(`SELECT b.code,ub.earned_at FROM user_badges ub
    JOIN badges b ON b.id=ub.badge_id WHERE ub.user_id=?`).all(user);
  const dates=new Map(earnedRows.map(row=>[row.code,row.earned_at]));
  // Old badges remain in the database. Copy their dates into the new tier codes.
  for(const [code,oldCodes] of Object.entries(legacyTiers)){
    if(dates.has(code))continue;
    const inherited=oldCodes.map(old=>dates.get(old)).filter(Boolean).sort()[0];
    if(!inherited)continue;
    await db.prepare(`INSERT INTO user_badges(user_id,badge_id,earned_at)
      SELECT ?,id,? FROM badges WHERE code=? ON CONFLICT(user_id,badge_id) DO NOTHING`).run(user,inherited,code);
    dates.set(code,inherited);
  }
  const timestamp=now.toISOString(),newlyEarned=[];
  for(const badge of badgeDefinitions){
    for(const [index,[target]] of badge.tiers.entries()){
      const code=`${badge.code}_${index+1}`;
      if(metrics[badge.metric]<target||dates.has(code))continue;
      const result=await db.prepare(`INSERT INTO user_badges(user_id,badge_id,earned_at)
        SELECT ?,id,? FROM badges WHERE code=? ON CONFLICT(user_id,badge_id) DO NOTHING`).run(user,timestamp,code);
      if(result.changes){dates.set(code,timestamp);if(!newlyEarned.includes(badge.code))newlyEarned.push(badge.code);}
    }
  }
  const badges=badgeDefinitions.map(badge=>{
    const tiers=badge.tiers.map(([target,vi,ja],index)=>({
      target,description:{vi,ja},earned_at:dates.get(`${badge.code}_${index+1}`)??null
    }));
    const level=tiers.filter(tier=>tier.earned_at).length;
    const next=tiers[level];
    const progress=Math.min(next?.target??tiers.at(-1).target,Math.max(metrics[badge.metric],level?tiers[level-1].target:0));
    return {code:badge.code,name:badge.name,tiers,level,progress,
      target:next?.target??tiers.at(-1).target,earned_at:level?tiers[level-1].earned_at:null};
  });
  return {badges,newlyEarned};
}
