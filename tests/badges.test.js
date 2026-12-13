import test from 'node:test';
import assert from 'node:assert/strict';
import {createClient} from '@libsql/client';
import {openStore} from '../backend/store.js';
import {database} from '../backend/database.js';
import {evaluateBadges} from '../backend/badges.js';
import {withUser} from '../backend/user-context.js';
import {makeServer} from '../backend/server.js';
import {initializeRemoteDatabase} from '../backend/remote-store.js';
import {request} from './helpers/request.js';

const inspect=(db,now=new Date())=>database(db).transaction(tx=>evaluateBadges(tx,now));
const find=(result,code)=>result.badges.find(badge=>badge.code===code);
function checked(db,at,user=1){
  db.prepare(`INSERT INTO notifications(user_id,reminder_key,due_minute,message,checked_at)
    VALUES (?,?,?,'Teams',?)`).run(user,user,Date.parse(at)/60000,at);
}
function finished(db,at,deadline='',user=1){
  const id=Number(db.prepare("INSERT INTO tasks(user_id,title,deadline) VALUES (?,'Task',?)").run(user,deadline).lastInsertRowid);
  db.prepare('UPDATE tasks SET completed_at=? WHERE id=?').run(at,id);
  return id;
}

test('API exposes six badges and awards the first heartbeat tier exactly once',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const server=makeServer(db);
  const empty=await (await request(server,'/api/levels')).json();
  assert.deepEqual(empty.badges.map(badge=>badge.name.vi),[
    'Nhịp đập bền bỉ','Chiến thần deadline','Bá khí','Alo Alo','Khai giảng','Lưu dấu hành trình'
  ]);
  assert.deepEqual(empty.badges.map(badge=>badge.tiers.length),[3,3,3,1,1,1]);
  assert.ok(empty.badges.every(badge=>badge.level===0&&badge.progress===0&&badge.name.ja));
  db.exec("INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES(1,1,1,'Teams')");
  const results=await Promise.all([1,2,3].map(()=>request(server,'/api/notifications/1/check','POST',{}).then(r=>r.json())));
  assert.deepEqual(results.flatMap(result=>result.new_badges),['heartbeat']);
  const badge=(await (await request(server,'/api/levels')).json()).badges[0];
  assert.equal(badge.level,1);
  assert.equal(badge.target,3);
  assert.ok(badge.tiers[0].earned_at);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_badges WHERE badge_id=(SELECT id FROM badges WHERE code='heartbeat_1')").get().n,1);
});

test('heartbeat uses distinct UTC+7 days and the best historical streak',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  checked(db,'2026-12-01T16:59:00Z'); // December 1 local
  checked(db,'2026-12-01T17:00:00Z'); // December 2 local
  checked(db,'2026-12-01T18:00:00Z'); // Still December 2
  assert.equal(find(await inspect(db),'heartbeat').level,1);
  checked(db,'2026-12-03T17:00:00Z'); // December 4, gap
  assert.equal(find(await inspect(db),'heartbeat').progress,2);
  for(let date=4;date<=9;date++)checked(db,`2026-12-${String(date).padStart(2,'0')}T17:00:00Z`);
  db.exec("UPDATE notifications SET archived_at='2026-12-10T00:00:00Z'");
  const result=await inspect(db);
  assert.equal(find(result,'heartbeat').level,3);
  assert.equal(find(result,'heartbeat').tiers.filter(tier=>tier.earned_at).length,3);
});

test('deadline tiers count distinct first completions strictly before deadline',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const at='2026-12-08T03:00:00Z';
  const id=finished(db,at,'2026-12-08T04:00:00Z');
  finished(db,at,at);finished(db,at,'2026-12-08T02:00:00Z');finished(db,at);
  for(let i=0;i<5;i++){
    db.prepare('UPDATE tasks SET completed_at=NULL WHERE id=?').run(id);
    db.prepare('UPDATE tasks SET completed_at=? WHERE id=?').run(at,id);
  }
  for(let i=0;i<4;i++)finished(db,at,'2026-12-08T04:00:00Z');
  const first=await inspect(db);
  assert.equal(find(first,'deadline').level,1);
  for(let i=0;i<15;i++)finished(db,at,'2026-12-08T04:00:00Z');
  assert.equal(find(await inspect(db),'deadline').level,2);
  for(let i=0;i<30;i++)finished(db,at,'2026-12-08T04:00:00Z');
  const highest=await inspect(db);
  assert.equal(find(highest,'deadline').level,3);
  db.prepare('UPDATE tasks SET completed_at=NULL WHERE id=?').run(id);
  assert.equal(find(await inspect(db),'deadline').tiers[0].earned_at,find(first,'deadline').tiers[0].earned_at);
});

test('EXP tiers remain awarded when current EXP falls',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const id=finished(db,'2026-12-08T03:00:00Z');
  for(const [points,level] of [[99,0],[100,1],[499,1],[500,2],[999,2],[1000,3]]){
    db.prepare('UPDATE exp_events SET points=? WHERE task_id=?').run(points,id);
    assert.equal(find(await inspect(db),'aura').level,level);
  }
  db.prepare('UPDATE tasks SET completed_at=NULL WHERE id=?').run(id);
  assert.equal(find(await inspect(db),'aura').level,3);
});

test('single-tier badges use existing push, import and Google account records',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  db.prepare("INSERT INTO push_devices(endpoint,user_id,subscription,lang,last_id) VALUES('https://web.push.apple.com/test',1,'{}','vi',0)").run();
  db.prepare("INSERT INTO courses(user_id,name,weekday,starts,ends,week_starts) VALUES(1,'Imported',1,'10:00','11:00','[\"2026-12-14\"]')").run();
  db.prepare("INSERT INTO google_accounts(subject,user_id) VALUES('sub',1)").run();
  const first=await inspect(db);
  assert.deepEqual(first.newlyEarned,['hello','opening','journey']);
  assert.deepEqual(['hello','opening','journey'].map(code=>find(first,code).level),[1,1,1]);
  db.exec("DELETE FROM push_devices; DELETE FROM google_accounts; DELETE FROM courses WHERE name='Imported'");
  const second=await inspect(db);
  assert.deepEqual(second.newlyEarned,[]);
  assert.deepEqual(['hello','opening','journey'].map(code=>find(second,code).level),[1,1,1]);
});

test('successful push registration awards Alo Alo immediately',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const subscription={
    endpoint:'https://web.push.apple.com/badge-test',
    keys:{p256dh:Buffer.alloc(65).toString('base64url'),auth:Buffer.alloc(16).toString('base64url')}
  };
  const server=makeServer(db);
  const first=await (await request(server,'/api/push/devices','POST',{subscription,lang:'vi'})).json();
  assert.deepEqual(first.new_badges,['hello']);
  const retry=await (await request(server,'/api/push/devices','POST',{subscription,lang:'vi'})).json();
  assert.deepEqual(retry.new_badges,[]);
  assert.equal((await (await request(server,'/api/levels')).json()).badges.find(badge=>badge.code==='hello').level,1);
});

test('previous achievement dates migrate into the corresponding new tiers',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  for(const code of ['first_connection','lasting_heartbeat','deadline_master','overwhelming_aura']){
    db.prepare('INSERT INTO badges(code,name) VALUES (?,?)').run(code,code);
    db.prepare("INSERT INTO user_badges(user_id,badge_id,earned_at) SELECT 1,id,'2026-01-01T00:00:00Z' FROM badges WHERE code=?").run(code);
  }
  const result=await inspect(db);
  assert.equal(find(result,'heartbeat').level,3);
  assert.equal(find(result,'deadline').level,2);
  assert.equal(find(result,'aura').level,3);
  assert.deepEqual(result.newlyEarned,[]);
  assert.equal(find(result,'heartbeat').tiers[2].earned_at,'2026-01-01T00:00:00Z');
});

test('awards are isolated per user and Turso retries do not duplicate them',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  db.exec("INSERT INTO users VALUES (2,'Other')");
  checked(db,'2026-12-08T03:00:00Z');
  await inspect(db);
  const other=await withUser(2,()=>inspect(db));
  assert.ok(other.badges.every(badge=>badge.level===0));
  const client=createClient({url:'file::memory:'});t.after(()=>client.close());
  const remote=await initializeRemoteDatabase(client);
  const server=makeServer(remote);
  const first=(await (await request(server,'/api/levels')).json()).badges;
  assert.equal(first.length,6);
  assert.deepEqual((await (await request(server,'/api/levels')).json()).new_badges,[]);
});
