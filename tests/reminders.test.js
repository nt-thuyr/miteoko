import {request} from './helpers/request.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore,saveReminder,dispatchDue} from '../backend/store.js';
import {makeServer} from '../backend/server.js';

test('Ba kiểu lịch, giờ Việt Nam, khởi động lại và chống gửi trùng', async t=>{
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
  for(const rule of rules) await saveReminder(db,null,{...rule,time:'06:30'},monday-2);
  await dispatchDue(db,monday-1);
  const count=()=>db.prepare('SELECT COUNT(*) AS n FROM notifications').get().n;
  assert.equal(count(),0);
  await dispatchDue(db,monday);
  assert.equal(count(),3);
  assert.match(db.prepare('SELECT message FROM notifications WHERE reminder_key=3').get().message,/Mạng máy tính/);
  db.close();db=openStore(path);
  await dispatchDue(db,monday);
  assert.equal(count(),3);
  await dispatchDue(db,monday+1441);
  assert.equal(count(),6);
  db.prepare('DELETE FROM reminders WHERE id=1').run();
  assert.equal(count(),6);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('HTTP phục vụ frontend, TKB mẫu, CRUD và kiểm tra đầu vào',async t=>{
  const db=openStore(':memory:');
  const server=makeServer(db);
  t.after(()=>db.close());
  const api=(path,method='GET',body)=>request(server,path,method,body);
  const landing=await (await api('/')).text();
  assert.match(landing,/Tiếp tục với chế độ khách/);
  assert.match(landing,/Cài MiteOko/);
  const app=await (await api('/app.html')).text();
  assert.match(app,/Lịch đã thiết lập/);
  assert.match(app,/id="accountAvatar"/);
  assert.doesNotMatch(app,/class="install"/);
  for(const path of ['/app.js','/landing.js','/theme.js','/celebration.js','/course-calendar.js','/timetable-import.js','/landing.css','/style.css']) assert.equal((await api(path)).status,200);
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

test('Không tạo hoặc sửa thành lịch nhắc trùng',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const server=makeServer(db);
  const create=body=>request(server,'/api/reminders','POST',body);
  const daily={kind:'daily',time:'20:00'};
  const [first,second]=await Promise.all([create(daily),create(daily)]);
  assert.deepEqual([first.status,second.status].sort(),[201,409]);
  assert.equal((await (first.status===409?first:second).json()).code,'duplicateReminder');
  const dailyId=(await (first.status===201?first:second).json()).id;
  assert.equal((await create({kind:'weekly',time:'20:00',days:[0,1,2,3,4,5,6]})).status,409);
  const weekly={kind:'weekly',time:'08:00',days:[1,3]};
  assert.equal((await create(weekly)).status,201);
  assert.equal((await create({...weekly,days:[3,1,1]})).status,409);
  const different=await create({kind:'weekly',time:'08:00',days:[2]});
  assert.equal(different.status,201);
  const differentId=(await different.json()).id;
  assert.equal((await request(server,'/api/reminders/'+differentId,'PUT',{...weekly,days:[3,1]})).status,409);
  assert.equal((await request(server,'/api/reminders/'+dailyId,'PUT',daily)).status,200);
  const rows=await (await request(server,'/api/reminders')).json();
  assert.equal(rows.length,3);
  assert.deepEqual(rows.find(row=>row.id===differentId).days,[2]);
});

test('Lịch theo môn không được trùng giữa cách tạo thủ công và theo thời khóa biểu',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const server=makeServer(db);
  const manual={kind:'course',course_id:1,time:'06:30'};
  assert.equal((await request(server,'/api/reminders','POST',manual)).status,201);
  assert.equal((await request(server,'/api/reminders','POST',manual)).status,409);
  assert.equal((await request(server,'/api/timetable-reminders','POST',{course_ids:[1],minutes_before:30})).status,409);
  const relative=await request(server,'/api/timetable-reminders','POST',{course_ids:[1],minutes_before:45});
  assert.equal(relative.status,201);
  const {group_id:group}=await relative.json();
  assert.equal((await request(server,'/api/timetable-reminders/'+group,'PUT',{course_ids:[1],minutes_before:30})).status,409);
  const course=await (await request(server,'/api/courses/1')).json();
  assert.equal((await request(server,'/api/courses/1','PUT',{...course,starts:'07:15'})).status,409);
  assert.equal(db.prepare('SELECT starts FROM courses WHERE id=1').get().starts,'07:00');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM reminders').get().n,2);
});

test('Lịch theo môn lưu nguyên nhóm, đổi giờ học và gửi đúng ngày trước nửa đêm',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const server=makeServer(db);
  const put=(ids,lead)=>request(server,'/api/timetable-reminders','PUT',{course_ids:ids,minutes_before:lead});
  assert.equal((await put([1,3],45)).status,200);
  assert.equal((await put([1,999],15)).status,400);
  const list=()=>db.prepare('SELECT id,course_id,time FROM reminders ORDER BY course_id').all();
  const before=list();
  assert.deepEqual(before.map(r=>r.time),['06:15','08:15']);
  await put([1],45);
  assert.equal(list()[0].id,before[0].id);
  assert.equal(list().length,1);
  const course=(await (await request(server,'/api/courses/1')).json());
  assert.equal((await request(server,'/api/courses/1','PUT',{...course,starts:'00:15'})).status,200);
  assert.equal(list()[0].time,'23:30');
  const sunday=Date.parse('2099-01-04T23:30:00+07:00')/60000;
  assert.equal(new Date((sunday+420)*60000).getUTCDay(),0);
  db.prepare('UPDATE scheduler SET last_minute=?').run(sunday-1);
  await dispatchDue(db,sunday);await dispatchDue(db,sunday);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM notifications').get().n,1);
  assert.equal((await put([],30)).status,200);assert.equal(list().length,0);
});

test('Các cụm nhắc độc lập, một môn có thể có nhiều mốc',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const server=makeServer(db),path='/api/timetable-reminders';
  const save=(method,group,ids,lead)=>request(server,path+group,method,{course_ids:ids,minutes_before:lead});
  await save('PUT','',[3],30);
  const a=await (await save('POST','',[1,2],15)).json();
  const b=await (await save('POST','',[2],45)).json();
  assert.ok(a.group_id && b.group_id && a.group_id!==b.group_id);
  assert.equal((await save('POST','',[2],15)).status,409);
  await save('PUT','/'+a.group_id,[1],20);
  const rows=async()=>(await request(server,'/api/reminders')).json();
  assert.deepEqual((await rows()).map(r=>r.minutes_before).sort((x,y)=>x-y),[20,30,45]);
  await save('PUT','/'+a.group_id,[],0);
  assert.deepEqual((await rows()).map(r=>r.group_id).sort(),[b.group_id,'legacy'].sort());
});

test('Nhãn được sửa, cắt khoảng trắng và dùng khi gửi lời nhắc',async t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  const minute=Date.parse('2026-12-07T06:30:00+07:00')/60000;
  db.prepare('UPDATE scheduler SET last_minute=?').run(minute-1);
  const rule={kind:'daily',time:'06:30'};
  const id=await saveReminder(db,null,{...rule,label:'Học bài'},minute);
  await assert.rejects(saveReminder(db,id,{...rule,label:'a'.repeat(81)},minute));
  await saveReminder(db,id,{...rule,label:'  Ôn tiếng Nhật  '},minute);
  await dispatchDue(db,minute);
  assert.equal(db.prepare('SELECT message FROM notifications WHERE reminder_key=?').get(id).message,'Ôn tiếng Nhật');
});
