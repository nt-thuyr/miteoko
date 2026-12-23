import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {openStore} from '../backend/store.js';
import {makeServer} from '../backend/server.js';
import {createClient} from '@libsql/client';
import {initializeRemoteDatabase} from '../backend/remote-store.js';
import {branchesAt,weeksPerTree} from '../frontend/forest.js';
import {reminderDay} from '../frontend/course-calendar.js';

function caller(server,extraHeaders={}) {
  return async (path, cookie='', method='GET', body) => {
    const req=Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    Object.assign(req,{url:path,method,headers:{...extraHeaders,host:'localhost',cookie,'content-type':'application/json'}});
    let status=200, headers={};
    const result=await new Promise((resolve,reject)=>{
      const res={
        setHeader(name,value){headers[name.toLowerCase()]=value;},
        getHeader(name){return headers[name.toLowerCase()];},
        writeHead(code,values={}){status=code;for(const [name,value] of Object.entries(values))this.setHeader(name,value);},
        end(data){resolve({status,headers,body:data?JSON.parse(data):null});}
      };
      Promise.resolve(server.listeners('request')[0](req,res)).catch(reject);
    });
    const set=result.headers['set-cookie'];
    result.cookie=[...cookie.split('; ').filter(Boolean),...(Array.isArray(set)?set:set?[set]:[]).map(s=>s.split(';')[0])]
      .reduce((map,part)=>(map.set(part.split('=')[0],part),map),new Map());
    result.cookie=[...result.cookie.values()].join('; ');
    return result;
  };
}

test('Guest imports 60 sessions and reads grouped reminders before creating any task',async t=>{
  const client=createClient({url:'file::memory:'});
  t.after(()=>client.close());
  const request=caller(makeServer(await initializeRemoteDatabase(client),{auth:true}));
  const {cookie}=await request('/api/auth/session');
  const courses=Array.from({length:60},(_,i)=>({
    name:'QLĐT '+i,weekday:i%6+1,starts:'00:30',ends:'01:30',
    week_starts:[new Date(Date.UTC(2026,8,14+7*Math.floor(i/6))).toISOString().slice(0,10)]
  }));
  const imported=await request('/api/courses/import',cookie,'POST',{courses});
  assert.deepEqual(imported.body,{added:60,duplicates:0,new_badges:['opening']});
  const saved=(await request('/api/courses',cookie)).body;
  const course_ids=saved.map(c=>c.id);
  const group=await request('/api/timetable-reminders',cookie,'POST',{course_ids,minutes_before:60});
  assert.equal(group.status,201);
  const rows=(await request('/api/reminders',cookie)).body;
  assert.equal(rows.length,60);
  for(const row of rows){
    const course=saved.find(c=>c.id===row.course_id);
    assert.equal(row.group_id,group.body.group_id);
    assert.equal(row.time,'23:30');
    assert.equal(reminderDay(row,course),course.weekday-1);
    assert.equal(reminderDay({...row,time:'00:30',minutes_before:0},course),course.weekday);
  }
  assert.deepEqual((await request('/api/tasks',cookie)).body,[]);
  assert.deepEqual((await request('/api/reminders')).body,[]);
});

test('guest data stays private and first Google login claims it across devices',async()=>{
  const db=openStore(':memory:');
  const server=makeServer(db,{auth:true});
  const request=caller(server);
  const previous={id:process.env.GOOGLE_CLIENT_ID,secret:process.env.GOOGLE_CLIENT_SECRET};
  const originalFetch=globalThis.fetch;
  process.env.GOOGLE_CLIENT_ID='test-client';process.env.GOOGLE_CLIENT_SECRET='test-secret';
  globalThis.fetch=async url=>new Response(JSON.stringify(url.includes('/token')?{access_token:'test-access'}:{sub:'google-subject',email:'x@example.com',email_verified:true,name:'Test User'}),{status:200});
  try {
    let a=await request('/api/auth/session');
    let b=await request('/api/auth/session');
    assert.notEqual(a.cookie,b.cookie);
    const guestToken=a.cookie.split('=')[1];
    assert.equal((await request('/api/auth/session','miteoko_auth='+guestToken+'; '+a.cookie)).body.authenticated,false);
    const saved=await request('/api/tasks',a.cookie,'POST',{title:'Private task'});
    assert.equal(saved.status,201);
    a.cookie=saved.cookie;
    assert.deepEqual((await request('/api/tasks',b.cookie)).body,[]);
    const start=await request('/api/auth/google',a.cookie);
    assert.equal(start.status,302);
    const state=new URL(start.headers.location).searchParams.get('state');
    const callback=await request('/api/auth/callback?state='+state+'&code=test',a.cookie);
    assert.equal(callback.status,302);
    assert.equal(callback.headers.location,'/app.html?auth=ok');
    assert.equal((await request('/api/auth/callback?state='+state+'&code=test',a.cookie)).headers.location,'/app.html?auth=error');
    a.cookie=callback.cookie;
    assert.equal((await request('/api/auth/session',a.cookie)).body.authenticated,true);
    const progress=await request('/api/levels',a.cookie);
    assert.deepEqual(progress.body.new_badges,['journey']);
    assert.equal(progress.body.badges.find(badge=>badge.code==='journey').level,1);
    assert.equal((await request('/api/tasks',a.cookie)).body[0].title,'Private task');
    const secondStart=await request('/api/auth/google',b.cookie);
    const secondState=new URL(secondStart.headers.location).searchParams.get('state');
    b.cookie=(await request('/api/auth/callback?state='+secondState+'&code=test',b.cookie)).cookie;
    assert.equal((await request('/api/tasks',b.cookie)).body[0].title,'Private task');
    b.cookie=(await request('/api/auth/logout',b.cookie,'POST')).cookie;
    assert.deepEqual((await request('/api/tasks',b.cookie)).body,[]);
    assert.equal((await request('/api/tasks',a.cookie)).body[0].title,'Private task');
  } finally {
    globalThis.fetch=originalFetch;
    if(previous.id===undefined)delete process.env.GOOGLE_CLIENT_ID;else process.env.GOOGLE_CLIENT_ID=previous.id;
    if(previous.secret===undefined)delete process.env.GOOGLE_CLIENT_SECRET;else process.env.GOOGLE_CLIENT_SECRET=previous.secret;
    db.close();
  }
});

test('Demo sessions persist edits, earn EXP and stay separate from the guest',async t=>{
  const client=createClient({url:'file::memory:'});
  t.after(()=>client.close());
  const server=makeServer(await initializeRemoteDatabase(client),{auth:true});
  const demo=caller(server,{'x-miteoko-demo':'1'});
  const guest=caller(server);
  const first=await demo('/api/auth/demo','','POST');
  assert.equal(first.status,200);
  const {cookie}=first;
  assert.equal(first.body.name,'Minh Anh');
  const demoCourses=(await demo('/api/courses',cookie)).body;
  assert.equal(demoCourses.length,5);
  assert.ok(demoCourses.every(course=>!course.week_starts&&!course.end_date));
  assert.equal((await demo('/api/reminders',cookie)).body.length,6);
  const before=(await demo('/api/levels',cookie)).body;
  assert.equal(before.total_exp,780);
  assert.equal(before.level,8);
  const lastTree=Math.floor((before.weekly_levels.length-1)/weeksPerTree);
  assert.equal(lastTree+1,8);
  const branches=Array.from({length:lastTree+1},(_,i)=>branchesAt(before.weekly_levels.slice(i*weeksPerTree,(i+1)*weeksPerTree)).length);
  assert.deepEqual(branches,[2,3,1,4,2,1,3,3]);
  assert.deepEqual(before.new_badges,[]);
  const badge=code=>before.badges.find(b=>b.code===code);
  assert.equal(badge('opening').level,1);
  assert.equal(badge('heartbeat').progress,6);
  assert.equal(badge('deadline').progress,47);
  assert.equal(badge('aura').progress,780);
  assert.equal(badge('hello').level,0);
  assert.equal(badge('journey').level,0);
  let total=0;
  for(const week of before.weekly_levels){
    total+=week.points;
    assert.equal(week.total_exp,total);
  }
  assert.equal(total,780);
  const pending=(await demo('/api/tasks',cookie)).body.filter(t=>!t.completed_at);
  for(const [index,task] of pending.slice(0,3).entries()){
    const reward=await demo('/api/tasks/'+task.id,cookie,'PATCH',{status:'completed'});
    assert.equal(reward.status,200);
    assert.equal(reward.body.exp_delta,10);
    assert.equal(reward.body.level_up,index===1?9:null);
    assert.deepEqual(reward.body.new_badges,index===2?['deadline']:[]);
  }
  await demo('/api/auth/demo',cookie,'POST');
  assert.equal((await demo('/api/levels',cookie)).body.total_exp,810);
  const reminder=(await demo('/api/reminders',cookie)).body.find(r=>r.kind==='daily');
  const notification=await client.execute({
    sql:`INSERT INTO notifications(user_id,reminder_key,due_minute,message)
      SELECT user_id,id,?,'Daily reminder' FROM reminders WHERE id=?`,
    args:[Math.floor(Date.now()/60000),reminder.id]
  });
  const checked=await demo('/api/notifications/'+notification.lastInsertRowid+'/check',cookie,'POST',{});
  assert.deepEqual(checked.body.new_badges,['heartbeat']);
  assert.deepEqual((await guest('/api/tasks',cookie)).body,[]);
  const subscription={endpoint:'https://web.push.apple.com/demo',keys:{
    p256dh:Buffer.alloc(65).toString('base64url'),auth:Buffer.alloc(16).toString('base64url')
  }};
  const restore={subscription,restoreOnly:true};
  assert.equal((await demo('/api/push/devices',cookie,'POST',{subscription})).status,200);
  assert.equal((await demo('/api/push/devices',cookie,'POST',restore)).body.active,true);
  const guestDevice={...subscription,endpoint:'https://web.push.apple.com/guest'};
  const synced=await guest('/api/push/devices',cookie,'POST',{subscription:guestDevice});
  assert.equal(synced.body.ok,true);
  assert.equal((await demo('/api/reminders/'+reminder.id,cookie,'DELETE')).status,200);
  const demoId=(await client.execute('SELECT user_id FROM courses WHERE id='+demoCourses[0].id)).rows[0].user_id;
  const logout=await demo('/api/auth/logout',cookie,'POST');
  assert.equal(logout.status,200);
  assert.equal((await client.execute({sql:'SELECT id FROM users WHERE id=?',args:[demoId]})).rows.length,0);
  assert.deepEqual((await client.execute('PRAGMA foreign_key_check')).rows,[]);
  assert.equal((await client.execute({sql:'SELECT endpoint FROM push_devices WHERE endpoint=?',args:[guestDevice.endpoint]})).rows.length,1);
  assert.match(logout.headers['set-cookie'],/miteoko_demo=;.*Max-Age=0/);
  assert.equal((await demo('/api/auth/logout',cookie,'POST')).status,200);
  // Even a browser that retained the revoked cookie gets a new account.
  const next=await demo('/api/auth/demo',cookie,'POST');
  assert.notEqual(next.cookie,cookie);
  assert.equal((await demo('/api/levels',next.cookie)).body.total_exp,before.total_exp);
  const freshTasks=(await demo('/api/tasks',next.cookie)).body.filter(task=>!task.completed_at);
  assert.equal(freshTasks.length,pending.length);
  const freshReminders=(await demo('/api/reminders',next.cookie)).body;
  assert.equal(freshReminders.length,6);
  assert.ok(freshReminders.every(row=>row.id!==reminder.id));
  assert.equal((await demo('/api/push/devices',next.cookie,'POST',restore)).body.active,false);
  assert.equal((await demo('/api/tasks',cookie)).status,401);
});
