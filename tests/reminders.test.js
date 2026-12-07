import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore,saveReminder,dispatchDue} from '../backend/store.js';
import {makeServer} from '../backend/server.js';

test('Ba kiểu lịch, giờ Việt Nam, khởi động lại và chống gửi trùng', t=>{
  const dir=mkdtempSync(join(tmpdir(),'yth-'));
  const path=join(dir,'app.sqlite');
  let db=openStore(path);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  const monday=Date.parse('2026-12-07T06:30:00+07:00')/60000;
  db.prepare('UPDATE scheduler SET last_minute=?').run(monday-2);
  const rules=[
    {kind:'daily'}, {kind:'weekly',days:[1,3]}, {kind:'course',course_id:1},
    {kind:'weekly',days:[2]}, {kind:'course',course_id:2}
  ];
  for(const rule of rules) saveReminder(db,null,{...rule,time:'06:30'},monday-2);
  dispatchDue(db,monday-1);
  const count=()=>db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n;
  assert.equal(count(),0);
  dispatchDue(db,monday);
  assert.equal(count(),3);
  assert.match(db.prepare('SELECT message FROM notifications WHERE reminder_key=3').get().message,/Mạng máy tính/);
  db.close();db=openStore(path);
  dispatchDue(db,monday);
  assert.equal(count(),3);
  dispatchDue(db,monday+1441);
  assert.equal(count(),6);
  db.prepare('DELETE FROM reminders WHERE id=1').run();
  assert.equal(count(),6);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('HTTP phục vụ frontend, TKB mẫu, CRUD và kiểm tra đầu vào',async t=>{
  const db=openStore(':memory:');
  const server=makeServer(db);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const base='http://127.0.0.1:'+server.address().port;
  const api=(path,method='GET',body)=>fetch(base+path,{method,body:JSON.stringify(body)});
  assert.match(await (await api('/')).text(),/Lịch đã thiết lập/);
  for(const path of ['/app.js','/style.css']) assert.equal((await api(path)).status,200);
  assert.equal((await (await api('/api/courses')).json()).length,5);
  const path='/api/reminders';
  for(const body of [{kind:'weekly',time:'09:00',days:[]},{kind:'invalid',time:'12:00'},
    {kind:'course',time:'09:00',course_id:999},{kind:'daily',time:'24:00'}])
    assert.equal((await api(path,'POST',body)).status,400);
  const result=await api(path,'POST',{kind:'daily',time:'20:00'});
  assert.equal(result.status,201);
  const {id}=await result.json();
  assert.equal((await api(path+'/'+id,'PUT',{kind:'weekly',time:'08:45',days:[1,5]})).status,200);
  assert.deepEqual(await (await api(path)).json(),[{id,kind:'weekly',time:'08:45',days:[1,5],course_id:null}]);
  assert.equal((await api(path+'/'+id,'DELETE')).status,200);
  assert.equal((await api(path+'/'+id,'DELETE')).status,404);
  assert.deepEqual(await (await api(path)).json(),[]);
  assert.deepEqual(await (await api('/api/notifications')).json(),[]);
});
