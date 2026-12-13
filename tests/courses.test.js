import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request} from './helpers/request.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore,saveCourse,saveReminder,saveTimetableReminders,dispatchDue} from '../backend/store.js';
import {makeServer} from '../backend/server.js';
import {parseTimetable} from '../frontend/timetable-import.js';

test('Course HTTP CRUD, validation, ownership and dependent data',async t=>{
  const db=openStore(':memory:');const server=makeServer(db);
  t.after(()=>db.close());
  const api=(path,method='GET',body)=>request(server,'/api/'+path,method,body);
  const valid={name:'  Toán  ',weekday:0,starts:'09:00',ends:'10:00'};
  for(const patch of [{name:''},{name:' '.repeat(3)},{name:'a'.repeat(121)},{weekday:7},{weekday:'1'},{starts:'9:00'},{ends:'09:00'},{ends:'08:00'},{ends:'24:00'}])
    assert.equal((await api('courses','POST',{...valid,...patch})).status,400);
  for(const body of [null,[],42])assert.equal((await api('courses','POST',body)).status,400);
  const created=await api('courses','POST',valid);assert.equal(created.status,201);const {id}=await created.json();
  assert.equal((await (await api('courses/'+id)).json()).name,'Toán');
  const reminder=await saveReminder(db,null,{kind:'course',time:'08:30',course_id:id});
  db.prepare("INSERT INTO tasks(user_id,title,deadline,course_id) VALUES (1,'Bài tập','2026-12-10',?)").run(id);
  assert.equal((await api('courses/'+id,'PUT',{...valid,weekday:1,version:1})).status,200);
  assert.equal(db.prepare('SELECT weekday FROM courses WHERE id=?').get(id).weekday,1);
  db.prepare("INSERT INTO users VALUES (2,'Other')").run();
  db.prepare("INSERT INTO courses(id,user_id,name,weekday,starts,ends) VALUES (100,2,'Private',1,'08:00','09:00')").run();
  for(const method of ['GET','PUT','DELETE'])assert.equal((await api('courses/100',method,method==='PUT'?valid:method==='DELETE'?{version:1}:undefined)).status,404);
  assert.equal((await api('reminders','POST',{kind:'course',time:'08:00',course_id:100})).status,400);
  assert.equal((await api('courses/'+id,'DELETE',{version:2})).status,200);
  assert.equal(db.prepare('SELECT * FROM reminders WHERE id=?').get(reminder),undefined);
  assert.equal(db.prepare('SELECT course_id FROM tasks').get().course_id,null);
  assert.equal((await api('courses/'+id,'DELETE',{version:2})).status,404);
  assert.equal((await api('courses/999','PUT',valid)).status,404);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
  assert.equal((await api('reminders/999','PUT',{kind:'daily',time:'08:00'})).status,404);
  const bad=await request(server,'/api/reminders','POST',undefined,'{');assert.equal(bad.status,400);
});

test('Course weekday edits change reminder dispatch day',async ()=>{
  const db=openStore(':memory:');
  try{
    const monday=Date.parse('2026-12-07T06:30:00+07:00')/60000;
    db.prepare('UPDATE scheduler SET last_minute=?').run(monday-1);
    await saveReminder(db,null,{kind:'course',time:'06:30',course_id:1},monday-1);
    await saveCourse(db,1,{name:'Updated',weekday:2,starts:'07:00',ends:'08:00',version:1},monday);
    await dispatchDue(db,monday);assert.equal(db.prepare('SELECT COUNT(*) n FROM notifications').get().n,0);
    await dispatchDue(db,monday+1440);assert.match(db.prepare('SELECT message FROM notifications').get().message,/Updated/);
  }finally{db.close();}
});


test('Changing weekday does not backfill notifications before the edit',async ()=>{
  const db=openStore(':memory:');
  try{
    const monday=Date.parse('2026-12-07T06:30:00+07:00')/60000;
    db.prepare('UPDATE scheduler SET last_minute=?').run(monday-1);
    const id=await saveReminder(db,null,{kind:'course',time:'06:30',course_id:2},monday-1);
    await saveCourse(db,2,{name:'Moved',weekday:1,starts:'10:00',ends:'11:00',version:1},monday+60);
    await dispatchDue(db,monday+60);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM notifications').get().n,0);
    assert.equal(db.prepare('SELECT effective_minute FROM reminders WHERE id=?').get(id).effective_minute,monday+60);
    await dispatchDue(db,monday+7*1440);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM notifications').get().n,1);
  }finally{db.close();}
});

test('Boundary times, long names, unsafe IDs and oversized bodies',async t=>{
  const db=openStore(':memory:');const server=makeServer(db);t.after(()=>db.close());
  const body={name:'日'.repeat(120),weekday:0,starts:'00:00',ends:'23:59'};
  const created=await request(server,'/api/courses','POST',body);assert.equal(created.status,201);
  const {id}=await created.json();
  assert.equal((await request(server,'/api/courses/'+id,'PUT',{...body,version:1})).status,200);
  for(const id of ['0','9007199254740992'])
    assert.equal((await request(server,'/api/courses/'+id,'DELETE')).status,400);
  assert.equal((await request(server,'/api/courses','POST',undefined,'x'.repeat(8193))).status,413);
  assert.equal((await request(server,'/api/courses','POST',undefined,'{')).status,400);
  assert.equal((await request(server,'/api/courses','PUT',body)).status,404);
});


test('Existing database migration preserves links and never reuses deleted course IDs',async ()=>{
  const dir=mkdtempSync(join(tmpdir(),'miteoko-migration-'));const path=join(dir,'test.sqlite');
  let db=new DatabaseSync(path);
  try{
    const schema=readFileSync(new URL('../backend/schema.sql',import.meta.url),'utf8').replace('CREATE TABLE IF NOT EXISTS courses (\n  id INTEGER PRIMARY KEY AUTOINCREMENT,','CREATE TABLE IF NOT EXISTS courses (\n  id INTEGER PRIMARY KEY,');
    db.exec(schema);
    db.exec("INSERT INTO users VALUES (1,'Student'); INSERT INTO courses(id,user_id,name,weekday,starts,ends) VALUES (8,1,'Existing',1,'08:00','09:00')");
    await saveReminder(db,null,{kind:'course',time:'07:30',course_id:8});
    db.exec("INSERT INTO tasks(user_id,title,deadline,course_id) VALUES (1,'Task','2026-12-10',8)");
    db.close();db=openStore(path);
    assert.equal(db.prepare('SELECT course_id FROM reminders').get().course_id,8);
    assert.equal(db.prepare('SELECT course_id FROM tasks').get().course_id,8);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
    const body={name:'Temporary',weekday:0,starts:'00:00',ends:'01:00'};
    const old=await saveCourse(db,null,body);
    db.prepare('DELETE FROM courses WHERE id=?').run(old);
    db.close();db=openStore(path);
    const next=await saveCourse(db,null,body);
    assert.ok(next>old);
    assert.equal(await saveCourse(db,old,body),null);
  }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});


test('Overlap rules reject intersecting intervals but allow adjacency, other days and users',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());const server=makeServer(db);
  const api=(method,body,path='/api/courses')=>request(server,path,method,body);
  // Seed Monday class is 07:00–08:30.
  for(const [starts,ends] of [['07:00','08:30'],['06:30','07:30'],['08:00','09:00'],['07:15','08:00'],['06:00','09:00']]){
    const response=await api('POST',{name:'Overlap',weekday:1,starts,ends});
    assert.equal(response.status,409);assert.equal((await response.json()).code,'overlap');
  }
  for(const [weekday,starts,ends] of [[1,'06:00','07:00'],[1,'08:30','09:00'],[0,'07:00','08:30']])
    assert.equal((await api('POST',{name:'Allowed',weekday,starts,ends})).status,201);
  const response=await api('PUT',{name:'Move',weekday:1,starts:'08:00',ends:'09:00',version:1},'/api/courses/2');
  assert.equal(response.status,409);
  assert.equal(db.prepare('SELECT version FROM courses WHERE id=2').get().version,1);
  assert.equal(db.prepare('SELECT weekday FROM courses WHERE id=2').get().weekday,2);
  db.exec("INSERT INTO users VALUES (2,'Other'); INSERT INTO courses(user_id,name,weekday,starts,ends) VALUES (2,'Other class',6,'10:00','11:00')");
  assert.equal((await api('POST',{name:'Own',weekday:6,starts:'10:00',ends:'11:00'})).status,201);
});

test('Stale updates and deletes cannot overwrite or remove newer data',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());const server=makeServer(db);
  const path='/api/courses/1';const body={name:'Changed',weekday:1,starts:'07:00',ends:'08:30',version:1};
  const reminder=await saveReminder(db,null,{kind:'course',time:'06:30',course_id:1});
  const first=await request(server,path,'PUT',body);
  assert.equal(first.status,200);assert.equal((await first.json()).version,2);
  for(const method of ['PUT','DELETE']){
    const response=await request(server,path,method,method==='PUT'?{...body,name:'Old draft'}:{version:1});
    assert.equal(response.status,409);assert.equal((await response.json()).code,'stale');
  }
  assert.equal(db.prepare('SELECT name FROM courses WHERE id=1').get().name,'Changed');
  assert.ok(db.prepare('SELECT id FROM reminders WHERE id=?').get(reminder));
  assert.equal((await request(server,path,'PUT',{...body,version:undefined})).status,400);
  assert.equal((await request(server,path,'DELETE',{})).status,400);
  assert.equal((await request(server,path,'DELETE',{version:2})).status,200);
  assert.equal((await request(server,path,'PUT',{...body,version:2})).status,404);
});

test('QLĐT copy-all text reads sparse and ranged weeks and skips one-off changes',()=>{
  const plain=`Trang chủ
Học phần
1
Phòng thí nghiệm
  123456 - XX1234 (BT)
Offline
Sáng T2, Tuần: 1, 3, 5
Tiết 1 - 2 [07:00 - 08:30]
Chiều T6, Tuần: 2-4, 6
Tiết 3 [14:10 - 15:00]
Thay đổi:
Chiều T3, Tuần: 6
Tiết 3 [14:10 - 15:00]
2
Đồ án
123457 - XX1235 (DA)
Offline
3
Đại số
123458 - XX1236 (LT)
Chiều T2, Tuần: 2-3
Tiết 2 - 3 [13:25 - 14:55]
`;
  assert.deepEqual(parseTimetable(plain),{skipped:[{name:'Đồ án',reason:'importMissingSchedule'}],slots:[
    {name:'Phòng thí nghiệm',weekday:1,starts:'07:00',ends:'08:30',weeks:[1,3,5]},
    {name:'Đại số',weekday:1,starts:'13:25',ends:'14:55',weeks:[2,3]},
    {name:'Phòng thí nghiệm',weekday:5,starts:'14:10',ends:'15:00',weeks:[2,3,4,6]}
  ]});
});

test('QLĐT paste isolates tabular records and reports incomplete slots without borrowing adjacent values',()=>{
  const copyAll=[
    'Trang chủ','en','vi','1','Liên hệ',
    'STT\tHọc phần\tLịch học',
    '1\tLớp A\t123456 - XX1234 (LT)',
    'T2, Tuần: 1,3','[08:00 - 09:00]',
    'Chiều T3, Tuần: 2','Tiết 3',
    'Sáng, Tuần: 4','Tiết 2 [09:00 - 09:50]',
    '2\tTối ưu hóa','Chiều T4, Tuần: 2','Tiết 3 [14:10 - 15:00]',
    '3\tLớp C\t123457 - XX1235 (BT)','T5 [10:15 - 11:45]',
    '4\t123458 - XX1236','T6, Tuần: 1','Tiết 2 [09:00 - 09:50]',
    'Liên kết nhanh','T7, Tuần: 1','[08:30 - 09:00]','Copyright © 2026'
  ].join('\n');
  assert.deepEqual(parseTimetable(copyAll),{
    slots:[
      {name:'Lớp A',weekday:1,starts:'08:00',ends:'09:00',weeks:[1,3]},
      {name:'Tối ưu hóa',weekday:3,starts:'14:10',ends:'15:00',weeks:[2]}
    ],
    skipped:[
      {name:'Lớp A',reason:'importMissingTime'},
      {name:'Lớp A',reason:'importMissingDay'},
      {name:'Lớp C',reason:'importMissingWeeks'},
      {name:'',reason:'importMissingName'}
    ]
  });
});

test('Timetable import is atomic, idempotent and allows shared hours in disjoint weeks',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const server=makeServer(db);
  const api=courses=>request(server,'/api/courses/import','POST',{courses});
  const first={name:'Odd weeks',weekday:1,starts:'00:30',ends:'01:00',week_starts:['2026-09-28','2026-09-14']};
  const second={...first,name:'Even weeks',week_starts:['2026-09-21']};
  const saved=await api([first,second]);
  assert.equal(saved.status,201);
  assert.deepEqual(await saved.json(),{added:2,duplicates:0,new_badges:['opening']});
  assert.deepEqual(await (await api([first,second])).json(),{added:0,duplicates:2,new_badges:[]});
  assert.equal((await api([{...first,week_starts:['2026-09-15']}])).status,400);
  assert.equal((await api([{...first,name:'Rolled back',weekday:6},{...first,name:'Conflicting weeks'}])).status,409);
  const courses=await (await request(server,'/api/courses')).json();
  assert.ok(!courses.some(course=>course.name==='Rolled back'));
  const odd=courses.find(course=>course.name===first.name);
  assert.deepEqual(odd.week_starts,['2026-09-14','2026-09-28']);
  assert.equal((await request(server,'/api/courses/'+odd.id,'PUT',{...first,version:odd.version})).status,200);
  assert.deepEqual((await (await request(server,'/api/courses/'+odd.id)).json()).week_starts,odd.week_starts);
  assert.ok(!('week_starts' in courses.find(course=>course.id===1)));
});

test('Course reminders skip inactive weeks and use the class week across Sunday midnight',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const response=await request(makeServer(db),'/api/courses/import','POST',{courses:[
    {name:'Early Monday',weekday:1,starts:'00:30',ends:'01:15',week_starts:['2026-09-14','2026-09-28']}
  ]});
  assert.equal(response.status,201);
  const {id}=db.prepare("SELECT id FROM courses WHERE name='Early Monday'").get();
  const sunday=Date.parse('2026-09-13T23:30:00+07:00')/60000;
  db.prepare('UPDATE scheduler SET last_minute=?').run(sunday-1);
  await saveTimetableReminders(db,{course_ids:[id],minutes_before:60},sunday-1);
  await saveReminder(db,null,{kind:'course',time:'00:15',course_id:id},sunday-1);
  for(const minutes of [0,45,7*1440,7*1440+45,14*1440,14*1440+45])
    await dispatchDue(db,sunday+minutes);
  assert.deepEqual(db.prepare('SELECT due_minute FROM notifications ORDER BY due_minute').all().map(row=>row.due_minute),
    [sunday,sunday+45,sunday+14*1440,sunday+14*1440+45]);
});
