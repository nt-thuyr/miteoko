import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {openStore} from '../backend/store.js';
import {makeServer} from '../backend/server.js';
import {createClient} from '@libsql/client';
import {initializeRemoteDatabase} from '../backend/remote-store.js';
import {reminderDay} from '../frontend/course-calendar.js';

function caller(server) {
  return async (path, cookie='', method='GET', body) => {
    const req=Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    Object.assign(req,{url:path,method,headers:{host:'localhost',cookie,'content-type':'application/json'}});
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
