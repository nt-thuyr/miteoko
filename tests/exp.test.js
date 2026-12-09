import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openStore} from '../backend/store.js';
import {makeServer} from '../backend/server.js';
import {request} from './helpers/request.js';

test('Hai thao tác qua API cộng đúng 20 EXP kể cả khi gửi lại và mở lại nhiệm vụ',async t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  const server=makeServer(db);
  db.exec("INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES(1,1,1,'Teams')");
  const {id}=await (await request(server,'/api/tasks','POST',{title:'Báo cáo'})).json();
  const path='/api/tasks/'+id;
  const read=await (await request(server,path)).json();
  assert.equal((await request(server,path,'PUT',read)).status,200);
  for(const [status,points] of [['completed',10],['completed',10],['pending',0],['pending',0],['completed',10]]){
    assert.equal((await request(server,path,'PATCH',{status})).status,200);
    const snapshot=await (await request(server,'/api/levels')).json();
    assert.equal(snapshot.total_exp,points);
    assert.equal(snapshot.weekly_levels.at(-1).total_exp,points);
  }
  assert.equal((await request(server,path,'PATCH',{status:'other'})).status,400);
  for(let attempt=0;attempt<2;attempt++)
    assert.equal((await request(server,'/api/notifications/1/check','POST',{})).status,200);
  const growth=await (await request(server,'/api/levels')).json();
  assert.equal(growth.total_exp,20);
  assert.equal(growth.weekly_levels.at(-1).total_exp,20);
});

test('Khởi động lại bù điểm lịch sử đúng tuần và đúng một lần',t=>{
  const dir=mkdtempSync(join(tmpdir(),'miteoko-exp-')),path=join(dir,'app.sqlite');
  let db=openStore(path);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  db.exec(`INSERT INTO tasks(user_id,title,deadline,completed_at) VALUES
    (1,'Bài tập','2026-12-06','2026-12-06T16:59:00Z');
    INSERT INTO notifications(user_id,reminder_key,due_minute,message,checked_at)
    VALUES(1,1,1,'Teams','2026-12-06T17:00:00Z');
    INSERT INTO weekly_levels VALUES(1,'2026-12-14',0,1)`);
  for(let attempt=0;attempt<2;attempt++){
    db.close();db=openStore(path);
    assert.deepEqual(db.prepare('SELECT total_exp FROM weekly_levels ORDER BY week_start').all().map(w=>w.total_exp),[5,15,15]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM exp_events').get().n,2);
  }
});

test('Điểm đúng hạn, muộn và nhật ký hoạt động theo ngày Việt Nam',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const server=makeServer(db);
  const at='2026-12-07T17:00:00.000Z';
  const insert=db.prepare("INSERT INTO tasks(user_id,title,deadline) VALUES(1,'Bài',?)");
  for(const [deadline,points] of [[at,10],['2026-12-07T16:59:59.999Z',5],['',10]]){
    const id=Number(insert.run(deadline).lastInsertRowid);
    db.prepare('UPDATE tasks SET completed_at=? WHERE id=?').run(at,id);
    assert.equal(db.prepare('SELECT points FROM exp_events WHERE task_id=?').get(id).points,points);
  }
  const getWeek=async()=>(await (await request(server,'/api/levels')).json()).weekly_levels.find(w=>w.week_start==='2026-12-07');
  const week=await getWeek();
  assert.equal(week.tasks,3);assert.deepEqual(week.days,[0,25,0,0,0,0,0]);
  const undo=await (await request(server,'/api/tasks/2','PATCH',{status:'pending'})).json();
  assert.equal(undo.exp_delta,-5);assert.equal((await getWeek()).points,20);
  await request(server,'/api/tasks/completed','DELETE');assert.equal((await getWeek()).tasks,2);
});
