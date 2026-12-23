import {currentUser} from './user-context.js';
import {evaluateBadges} from './badges.js';
import {insertRows} from './store.js';
import {dateAfter,mondayOf} from '../frontend/course-calendar.js';

const subjects=[
  ['Mạng máy tính','Phân tích gói tin','Nộp báo cáo Wireshark'],
  ['Cấu trúc dữ liệu','Bài tập thuật toán','Ôn tập cây nhị phân'],
  ['ITSS in Japanese 2','Luyện hội thoại','Chuẩn bị hội thoại nhóm'],
  ['Thực hành Lập trình mạng','Thực hành socket','Viết TCP client'],
  ['Thiết kế ứng dụng di động','Phác thảo giao diện','Hoàn thiện prototype']
];

export async function seedDemo(tx,now=new Date()){
  const user=currentUser();
  const local=new Date(now.getTime()+420*60000);
  const today=local.toISOString().slice(0,10);
  // Each of the last six evenings earned 10 EXP. Once this week has
  // earned its branch, pair it with two qualifying weeks instead of three.
  const currentBranch=(local.getUTCDay()+6)%7>=3;
  // Each block is one tree: completed tasks and evening checks by week.
  const history=[
    [[2,1,2,1],[1,0,1,1]],
    [[2,2,2,0],[1,1,1,1]],
    [[0,3,0,1],[0,1,1,1]],
    [[2,2,2,2],[1,1,1,1]],
    [[3,0,2,1],[1,0,1,1]],
    [[1,1,0,3],[0,1,0,1]],
    [[2,0,2,2],[1,0,1,1]]
  ];
  const recent=currentBranch?[6,6]:[4,4,4];
  const workload=[...history.flatMap(([counts])=>counts),...recent];
  const firstWeek=dateAfter(mondayOf(local),-workload.length*7);
  const weeks=Array.from({length:workload.length+7},(_,i)=>dateAfter(firstWeek,7*i));
  const start=Date.parse(firstWeek+'T00:00:00+07:00')/60000;
  const courses=[];
  for(const [i,[name]] of subjects.entries()){
    const result=await tx.prepare('INSERT INTO courses(user_id,name,weekday,starts,ends,week_starts) VALUES(?,?,?,?,?,?)')
      .run(user,name,i+1,i%2?'13:30':'08:00',i%2?'15:00':'09:30',JSON.stringify(weeks));
    courses.push(Number(result.lastInsertRowid));
  }
  const daily=await tx.prepare("INSERT INTO reminders(user_id,kind,time,days,effective_minute) VALUES(?,'daily','20:00',0,?)").run(user,start);
  await insertRows(tx,'INSERT INTO reminders(user_id,kind,time,days,course_id,effective_minute,minutes_before,group_id)',
    courses.map((id,i)=>[user,'course',i%2?'13:00':'07:30',0,id,start,30,'classes']));

  // Two terms with lighter weeks, occasional late work and a final project rush.
  // 47 early tasks, 6 late tasks and 28 checks give 780 EXP and 47/50 deadlines.
  const late=new Set([5,13,24,32,42,51]);
  const tasks=[],completed=[];
  for(const [week,count] of workload.entries()){
    for(let i=0;i<count;i++){
      const index=tasks.length,course=(week+i)%courses.length;
      const day=dateAfter(weeks[week],Math.floor(i*6/count));
      const deadline=dateAfter(day,late.has(index)?-1:1)+'T15:00:00Z';
      tasks.push([user,subjects[course][1]+' · Tuần '+(week+1),deadline,courses[course]]);
      completed.push(day+'T'+(i%2?'09':'12')+':30:00Z');
    }
  }
  subjects.forEach(([, ,title],i)=>{
    const offset=i+(local.getUTCHours()>=22?1:0);
    tasks.push([user,title,dateAfter(today,offset)+'T15:00:00Z',courses[i]]);
  });
  await insertRows(tx,'INSERT INTO tasks(user_id,title,deadline,course_id)',tasks);
  const rows=await tx.prepare('SELECT id FROM tasks WHERE user_id=? ORDER BY id').all(user);
  const dates=Object.fromEntries(completed.map((date,i)=>[rows[i].id,date]));
  await tx.prepare(`UPDATE tasks SET completed_at=d.value FROM json_each(?) d
    WHERE tasks.user_id=? AND tasks.id=CAST(d.key AS INTEGER)`).run(JSON.stringify(dates),user);

  // Sporadic checks at 20:00 Vietnam time, then six consecutive days through yesterday.
  const days=[];
  history.flatMap(([,checks])=>checks).forEach((count,week)=>{
    if(count)days.push(dateAfter(weeks[week],week%5));
  });
  for(let ago=6;ago>0;ago--)days.push(dateAfter(today,-ago));
  await insertRows(tx,'INSERT INTO notifications(user_id,reminder_key,due_minute,message)',
    days.map(day=>[user,Number(daily.lastInsertRowid),Date.parse(day+'T13:00:00Z')/60000,'Đến giờ kiểm tra Teams/Slack.']));
  await tx.prepare(`UPDATE notifications SET checked_at=strftime('%Y-%m-%dT%H:%M:%fZ',
    (due_minute+2+id%17)*60,'unixepoch') WHERE user_id=? AND checked_at IS NULL`).run(user);

  // Triggers award EXP at event time. Rebuild cumulative totals after the two
  // interleaved histories have been loaded, including weeks without activity.
  await tx.prepare(`WITH totals AS (
    SELECT w.value AS monday,COALESCE(SUM(e.points),0) AS points
    FROM json_each(?) w LEFT JOIN exp_events e ON e.user_id=?
      AND date(e.earned_at,'+7 hours')<date(w.value,'+7 days')
    GROUP BY w.value
  ) INSERT OR REPLACE INTO weekly_levels(user_id,week_start,total_exp,level)
    SELECT ?,monday,points,1+CAST(points/100 AS INTEGER) FROM totals`)
    .run(JSON.stringify(weeks.slice(0,workload.length+1)),user,user);
  await evaluateBadges(tx,now);
  // The demo student imported their timetable, then switched to weekly classes.
  await tx.prepare('UPDATE courses SET week_starts=NULL WHERE user_id=?').run(user);
}

// Call in the same transaction as demo session revocation.
export async function deleteDemoAccount(tx,id){
  const retired=await tx.prepare(`SELECT id FROM users WHERE id=? AND name='Minh Anh'
    AND NOT EXISTS (SELECT 1 FROM google_accounts WHERE user_id=users.id)
    AND NOT EXISTS (SELECT 1 FROM oauth_states WHERE user_id=users.id)
    AND NOT EXISTS (SELECT 1 FROM auth_sessions WHERE user_id=users.id)`).get(id);
  if(!retired)return false;
  // Remove dependent rows first, including history updated by EXP triggers.
  for(const table of ['push_devices','badge_task_completions','user_badges','exp_events',
    'weekly_levels','notifications','tasks','reminders','courses']){
    await tx.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(id);
  }
  await tx.prepare('DELETE FROM users WHERE id=?').run(id);
  return true;
}
