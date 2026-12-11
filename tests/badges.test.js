import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createClient} from '@libsql/client';
import {openStore} from '../backend/store.js';
import {database} from '../backend/database.js';
import {evaluateBadges} from '../backend/badges.js';
import {withUser} from '../backend/user-context.js';
import {makeServer} from '../backend/server.js';
import {initializeRemoteDatabase} from '../backend/remote-store.js';
import {request} from './helpers/request.js';

const inspect = (db,now=new Date()) => database(db).transaction(tx=>evaluateBadges(tx,now));
const find = (result,code) => result.badges.find(badge=>badge.code===code);
function checked(db,at,user=1) {
  db.prepare(`INSERT INTO notifications(user_id,reminder_key,due_minute,message,checked_at)
    VALUES (?,?,?,'Teams',?)`).run(user,user,Date.parse(at)/60000,at);
}
function finished(db,at,deadline='',user=1) {
  const id=Number(db.prepare("INSERT INTO tasks(user_id,title,deadline) VALUES (?,'Task',?)").run(user,deadline).lastInsertRowid);
  db.prepare('UPDATE tasks SET completed_at=? WHERE id=?').run(at,id);
  return id;
}

test('API returns all ten names, awards immediately and never duplicates under retries',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const server=makeServer(db);
  const empty=await (await request(server,'/api/levels')).json();
  assert.deepEqual(empty.badges.map(b=>b.name.vi),[
    'Kết nối đầu tiên','Giữ nhịp','Nhịp đập bền bỉ','Đầu xuôi đuôi lọt','Đi trước một bước',
    'Chiến thần deadline','2 trong 1','Phong độ ổn định','Nảy mầm','Bá khí'
  ]);
  assert.ok(empty.badges.every(b=>!b.earned_at&&b.progress===0&&b.name.ja&&b.description.ja));
  db.exec("INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES(1,1,1,'Teams')");
  const results=await Promise.all([1,2,3].map(()=>request(server,'/api/notifications/1/check','POST',{}).then(r=>r.json())));
  assert.deepEqual(results.flatMap(r=>r.new_badges),['first_connection']);
  const {id}=await (await request(server,'/api/tasks','POST',{title:'Test'})).json();
  const done=await (await request(server,'/api/tasks/'+id,'PATCH',{status:'completed'})).json();
  assert.deepEqual(done.new_badges,['first_finish','two_in_one']);
  assert.equal(done.exp_delta,10);
  const growth=await (await request(server,'/api/levels')).json();
  assert.equal(growth.badges.filter(b=>b.earned_at).length,3);
  assert.equal(growth.total_exp,20,'badges do not grant EXP');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM user_badges').get().n,3);
});

test('streak uses distinct UTC+7 days, gaps break it and old records still qualify',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  checked(db,'2026-12-01T16:59:00Z'); // December 1, UTC+7
  checked(db,'2026-12-01T17:00:00Z'); // December 2, UTC+7
  checked(db,'2026-12-01T18:00:00Z'); // Still December 2
  assert.equal(find(await inspect(db),'steady_rhythm').progress,2);
  checked(db,'2026-12-03T17:00:00Z'); // December 4, gap on December 3
  assert.equal(find(await inspect(db),'steady_rhythm').progress,2);
  for(let date=4;date<=9;date++)checked(db,`2026-12-${String(date).padStart(2,'0')}T17:00:00Z`);
  db.exec("UPDATE notifications SET archived_at='2026-12-10T00:00:00Z'");
  const result=await inspect(db,new Date('2027-01-01T00:00Z'));
  assert.ok(find(result,'lasting_heartbeat').earned_at);
  assert.equal(find(result,'lasting_heartbeat').progress,7);
});

test('deadline milestones count distinct first completions strictly before an explicit deadline',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const at='2026-12-08T03:00:00Z';
  const id=finished(db,at,'2026-12-08T04:00:00Z');
  finished(db,at,at); // Exactly at the deadline does not qualify.
  const late=finished(db,at,'2026-12-08T02:00:00Z');
  finished(db,at); // No deadline does not qualify.
  for(let i=0;i<5;i++){
    db.prepare('UPDATE tasks SET completed_at=NULL WHERE id=?').run(id);
    db.prepare('UPDATE tasks SET completed_at=? WHERE id=?').run(at,id);
  }
  db.prepare("UPDATE tasks SET deadline='2027-01-01T00:00:00Z' WHERE id=?").run(late);
  assert.equal(find(await inspect(db),'one_step_ahead').progress,1);
  for(let i=0;i<3;i++)finished(db,at,'2026-12-08T04:00:00Z');
  assert.equal(find(await inspect(db),'one_step_ahead').earned_at,null);
  finished(db,at,'2026-12-08T04:00:00Z');
  assert.ok(find(await inspect(db),'one_step_ahead').earned_at);
  for(let i=0;i<14;i++)finished(db,at,'2026-12-08T04:00:00Z');
  assert.equal(find(await inspect(db),'deadline_master').progress,19);
  finished(db,at,'2026-12-08T04:00:00Z');
  assert.ok(find(await inspect(db),'deadline_master').earned_at);
});

test('combo and five-day week use local dates and Monday boundaries',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  checked(db,'2026-12-06T16:59:00Z'); // Sunday
  finished(db,'2026-12-06T17:00:00Z'); // Monday
  assert.equal(find(await inspect(db),'two_in_one').progress,0);
  assert.equal(find(await inspect(db),'consistent_form').progress,1);
  checked(db,'2026-12-07T03:00:00Z'); // Monday again
  for(let day=8;day<=10;day++)checked(db,`2026-12-${day.toString().padStart(2,'0')}T03:00:00Z`);
  assert.equal(find(await inspect(db),'consistent_form').progress,4);
  checked(db,'2026-12-11T03:00:00Z');
  const result=await inspect(db);
  assert.ok(find(result,'consistent_form').earned_at);
  assert.ok(find(result,'two_in_one').earned_at);
});

test('EXP thresholds are exact and earned badges survive EXP loss and reopening',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const id=finished(db,'2026-12-08T03:00:00Z');
  for(const [points,code,earned] of [[99,'sprout',false],[100,'sprout',true],[999,'overwhelming_aura',false],[1000,'overwhelming_aura',true]]){
    db.prepare('UPDATE exp_events SET points=? WHERE task_id=?').run(points,id);
    assert.equal(Boolean(find(await inspect(db),code).earned_at),earned);
  }
  const before=await inspect(db);
  db.prepare('UPDATE tasks SET completed_at=NULL WHERE id=?').run(id);
  const after=await inspect(db);
  assert.equal(find(after,'overwhelming_aura').earned_at,find(before,'overwhelming_aura').earned_at);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM exp_events').get().n,0);
});

test('awards and progress stay private to each user',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  db.exec("INSERT INTO users VALUES (2,'Other')");
  checked(db,'2026-12-08T03:00:00Z');finished(db,'2026-12-08T03:00:00Z');
  await inspect(db);
  const other=await withUser(2,()=>inspect(db));
  assert.ok(other.badges.every(b=>b.progress===0&&!b.earned_at));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM user_badges WHERE user_id=2').get().n,0);
});

test('old completed data is backfilled and awards persist after restart and archiving',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'miteoko-badges-')),path=join(dir,'app.sqlite');
  let db=openStore(path);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  db.exec("DROP TRIGGER remember_first_task_completion; INSERT INTO tasks(user_id,title,deadline,completed_at,archived_at) VALUES(1,'Old task','2026-12-09T00:00:00Z','2026-12-08T03:00:00Z','2026-12-09T00:00:00Z')");
  db.close();db=openStore(path);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM badge_task_completions').get().n,1);
  const before=find(await inspect(db),'first_finish');
  db.close();db=openStore(path);
  const after=find(await inspect(db),'first_finish');
  assert.equal(after.earned_at,before.earned_at);
  assert.deepEqual((await inspect(db)).newlyEarned,[]);
});

test('Turso adapter grants the same achievements and retries remain idempotent',async t=>{
  const client=createClient({url:'file::memory:'});t.after(()=>client.close());
  const db=await initializeRemoteDatabase(client);
  const server=makeServer(db);
  const {id}=await (await request(server,'/api/tasks','POST',{title:'Remote'})).json();
  const first=await (await request(server,'/api/tasks/'+id,'PATCH',{status:'completed'})).json();
  assert.deepEqual(first.new_badges,['first_finish']);
  const second=await (await request(server,'/api/tasks/'+id,'PATCH',{status:'completed'})).json();
  assert.deepEqual(second.new_badges,[]);
  const result=await (await request(server,'/api/levels')).json();
  assert.ok(find(result,'first_finish').earned_at);
});
