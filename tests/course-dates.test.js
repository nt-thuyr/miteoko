import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openStore,saveCourse,saveReminder,dispatchDue} from '../backend/store.js';
import {courseMeetsInWeek,coursesOverlap,dateAfter,mondayOf} from '../frontend/course-calendar.js';

const mondayCourse={name:'Môn theo kỳ',weekday:1,starts:'12:00',ends:'13:00'};

test('manual course date ranges limit weeks and overlap checks',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const currentWeek=mondayOf(new Date(Date.now()+420*60000));
  const recurring=await saveCourse(db,null,{...mondayCourse,name:'Môn hằng tuần',starts:'13:00',ends:'14:00'});
  const recurringDates=db.prepare('SELECT start_date,end_date FROM courses WHERE id=?').get(recurring);
  assert.equal(recurringDates.start_date,currentWeek);assert.equal(recurringDates.end_date,null);
  const openEnded=await saveCourse(db,null,{...mondayCourse,name:'Bắt đầu sau',starts:'14:00',ends:'15:00',start_date:'2027-01-04'});
  assert.equal(db.prepare('SELECT end_date FROM courses WHERE id=?').get(openEnded).end_date,null);
  assert.equal(courseMeetsInWeek({...mondayCourse,start_date:'2027-01-04'},new Date('2026-12-28T00:00:00Z')),false);
  assert.equal(courseMeetsInWeek({...mondayCourse,start_date:'2027-01-04'},new Date('2027-01-04T00:00:00Z')),true);
  const endOnly=await saveCourse(db,null,{...mondayCourse,name:'Kết thúc sau',starts:'15:00',ends:'16:00',end_date:dateAfter(currentWeek,14)});
  assert.equal(db.prepare('SELECT start_date FROM courses WHERE id=?').get(endOnly).start_date,currentWeek);
  const first={...mondayCourse,start_date:'2026-12-14',end_date:'2026-12-21'};
  const id=await saveCourse(db,null,first);
  const stored=db.prepare('SELECT start_date,end_date FROM courses WHERE id=?').get(id);
  assert.equal(stored.start_date,'2026-12-14');assert.equal(stored.end_date,'2026-12-21');
  assert.equal(courseMeetsInWeek(first,new Date('2026-12-21T00:00:00Z')),true);
  assert.equal(courseMeetsInWeek(first,new Date('2026-12-28T00:00:00Z')),false);
  assert.equal(coursesOverlap(first,{...first,name:'Later',start_date:'2026-12-28',end_date:'2027-01-04'}),false);
  assert.equal(coursesOverlap(first,{...mondayCourse,week_starts:['2026-12-28']}),false);
  assert.equal(coursesOverlap(first,{...mondayCourse,week_starts:['2026-12-21']}),true);
  assert.equal(coursesOverlap({...first,start_date:'2027-01-04',end_date:null},first),false);
  await saveCourse(db,null,{...first,name:'Later',start_date:'2026-12-28',end_date:'2027-01-04'});
  await assert.rejects(saveCourse(db,null,{...first,name:'Conflict',start_date:'2026-12-21',end_date:'2026-12-28'}),
    error=>error.code==='overlap');
  await assert.rejects(saveCourse(db,null,{...first,end_date:'2026-12-07'}),
    error=>error.code==='courseDateOrder');
  await assert.rejects(saveCourse(db,null,{...first,start_date:'2026-12-15',end_date:'2026-12-20'}),
    error=>error.code==='courseDateNoWeekday');
  await assert.rejects(saveCourse(db,null,{...first,start_date:'2026-02-30'}),
    error=>error.code==='courseDateInvalid');
});

test('course reminders run only inside the manual date range',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const first=Date.parse('2026-12-14T11:30:00+07:00')/60000;
  db.prepare('UPDATE scheduler SET last_minute=?').run(first-1);
  const id=await saveCourse(db,null,{...mondayCourse,start_date:'2026-12-14',end_date:'2026-12-21'});
  await saveReminder(db,null,{kind:'course',time:'11:30',course_id:id},first-1);
  for(const minute of [first,first+7*1440,first+14*1440])await dispatchDue(db,minute);
  assert.deepEqual(db.prepare('SELECT due_minute FROM notifications ORDER BY due_minute').all().map(row=>row.due_minute),
    [first,first+7*1440]);
});

test('existing databases gain optional course date columns',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'miteoko-course-dates-'));
  let db;
  t.after(()=>{db?.close();rmSync(directory,{recursive:true,force:true});});
  const path=join(directory,'app.sqlite');
  const old=new DatabaseSync(path);
  old.exec(`CREATE TABLE courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL,
    name TEXT NOT NULL, weekday INTEGER NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL,
    week_starts TEXT, version INTEGER NOT NULL DEFAULT 1, UNIQUE(user_id,id)
  )`);
  old.prepare('INSERT INTO courses(user_id,name,weekday,starts,ends) VALUES (1,?,?,?,?)')
    .run('Môn cũ',1,'15:00','16:00');
  old.close();
  db=openStore(path);
  const columns=db.prepare('PRAGMA table_info(courses)').all().map(column=>column.name);
  assert.ok(columns.includes('start_date'));assert.ok(columns.includes('end_date'));
  const legacy=db.prepare('SELECT id,start_date FROM courses WHERE name=?').get('Môn cũ');
  assert.equal(legacy.start_date,null);
  await saveCourse(db,legacy.id,{name:'Môn cũ',weekday:1,starts:'15:00',ends:'16:00',start_date:null,end_date:null,version:1});
  assert.equal(db.prepare('SELECT start_date FROM courses WHERE id=?').get(legacy.id).start_date,null);
});

test('specific weeks persist, allow alternating classes and can revert to weekly',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const course={...mondayCourse,start_date:'2026-09-07',end_date:'2026-09-27'};
  const id=await saveCourse(db,null,{...course,week_starts:['2026-09-21','2026-09-07']});
  const read=()=>db.prepare('SELECT week_starts FROM courses WHERE id=?').get(id).week_starts;
  assert.deepEqual(JSON.parse(read()),['2026-09-07','2026-09-21']);
  await assert.rejects(saveCourse(db,id,{...course,version:1,week_starts:[]}));
  await saveCourse(db,id,{...course,version:1,week_starts:['2026-09-07']});
  assert.deepEqual(JSON.parse(read()),['2026-09-07']);
  await saveCourse(db,null,{...course,name:'Other',week_starts:['2026-09-14']});
  await assert.rejects(saveCourse(db,id,{...course,version:2,week_starts:null}),/trùng/);
  await saveCourse(db,id,{...course,version:2,ends:'12:00',starts:'11:00',week_starts:null});
  assert.equal(read(),null);
});
