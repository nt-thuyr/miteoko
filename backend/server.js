import {database} from './database.js';
import {serveDemo} from './demo-growth.js';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { openStore, dispatchDue, saveReminder, saveCourse, deleteCourse, importCourses, readCourseWeeks, InputError } from './store.js';
import { currentUser, withUser } from './user-context.js';
import { demoIdentity, logoutDemo, resolveIdentity, authStatus, startGoogle, completeGoogle, logout } from './auth.js';
import { pushKey, registerDevice, deliverPush } from './push.js';

async function readBody(req,limit=8192) {
  let raw='';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    raw+=chunk;
    if (raw.length>limit) { const error=new InputError('Dữ liệu quá dài.'); error.status=413; throw error; }
  }
  try { return JSON.parse(raw); } catch { throw new InputError('JSON không hợp lệ.'); }
}

import {saveTask,setTaskStatus} from './tasks.js';
import {saveTimetableReminders} from './store.js';
import {checkNotification} from './notification-check.js';
import {growth,recordWeek} from './levels.js';
import {evaluateBadges} from './badges.js';

function rewardResult(db,action){
  return db.transaction(async db => {
    const total=db.prepare('SELECT COALESCE(SUM(points),0) AS points FROM exp_events WHERE user_id=?');
    const before=(await total.get(currentUser())).points;
    const result=await action(db);
    const after=(await total.get(currentUser())).points;
    const level=1+Math.floor(after/100);
    const awards=result?await evaluateBadges(db):null;
    return result && {...result,exp_delta:after-before,level_up:level>1+Math.floor(before/100)?level:null,new_badges:awards.newlyEarned};
  });
}

export function makeServer(db, options = {}) {
  return createServer(createRequestHandler(db, options));
}

export function createRequestHandler(db, { auth = false } = {}) {
  db=database(db);
  const assets = new Map(Object.entries({
    '/forest.js':['forest.js','text/javascript'],
    '/dev':['app.html','text/html'], '/dev/':['app.html','text/html'],
    '/':['index.html','text/html'], '/app.html':['app.html','text/html'],
    '/app.js':['app.js','text/javascript'], '/landing.js':['landing.js','text/javascript'],
    '/style.css':['style.css','text/css'], '/landing.css':['landing.css','text/css']
  }));
  for(const [name,type] of Object.entries({
    'sw.js':'text/javascript','ui.js':'text/javascript','theme.js':'text/javascript','celebration.js':'text/javascript','notification-text.js':'text/javascript',
    'course-calendar.js':'text/javascript','timetable-import.js':'text/javascript',
    'forest.mp3':'audio/mpeg','leaves.svg':'image/svg+xml',
    'manifest.webmanifest':'application/manifest+json','meadow.svg':'image/svg+xml','logo.svg':'image/svg+xml','icon-192.png':'image/png','icon-512.png':'image/png',
    'pwa-192.png':'image/png','pwa-512.png':'image/png'
  })) assets.set('/'+name,[name,type]);
  for(const weight of ['Regular','SemiBold']){
    const file='fonts/ChakraPetch-'+weight+'.ttf';
    assets.set('/'+file,[file,'font/ttf']);
  }
  for(const name of ['heartbeat','deadline','exp','push','import','google']){
    assets.set('/badge-art/'+name+'.png',['badge-art/'+name+'.png','image/png']);
    for(const part of ['circle','dot'])
      assets.set('/badge-art/'+name+'-'+part+'.svg',['badge-art/'+name+'-'+part+'.svg','image/svg+xml']);
  }
  return async (req,res)=>{
    const url = new URL(req.url,'http://localhost');
    const send = (status, data) => {
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(JSON.stringify(data));
    };
    try {
      const protocol = process.env.VERCEL === '1' ? 'https:' : 'http:';
      if (!['GET','HEAD'].includes(req.method) && req.headers.origin &&
          req.headers.origin !== (process.env.APP_ORIGIN || `${protocol}//${req.headers.host}`)) return send(403,{error:'Nguồn yêu cầu không hợp lệ.'});
      if (req.method==='GET' && assets.has(url.pathname)) {
        const [file,type]=assets.get(url.pathname);
        res.writeHead(200,{'Content-Type':type==='audio/mpeg'?type:type+'; charset=utf-8'});
        return res.end(readFileSync(new URL('../frontend/'+file,import.meta.url)));
      }
      if(url.pathname==='/api/dev/levels')return await serveDemo(req,res);
      const demo=auth&&req.headers['x-miteoko-demo']==='1';
      // Clear the demo cookie even if this session expired or another tab signed out.
      if(demo&&url.pathname==='/api/auth/logout'&&req.method==='POST'){
        await logoutDemo(db,req,res);
        return send(200,{ok:true});
      }
      const createDemo=demo&&url.pathname==='/api/auth/demo'&&req.method==='POST';
      const identity = demo ? await demoIdentity(db,req,res,createDemo) : auth ? await resolveIdentity(db, req, res) : {userId:1,guestId:1,authenticated:false};
      if(!identity)return send(401,{error:'Session expired'});
      if(createDemo)return send(200,await authStatus(db,identity));
      if(demo&&url.pathname.startsWith('/api/auth/')){
        return send(404,{error:'Unknown route'});
      }
      if (url.pathname === '/api/auth/session' && req.method === 'GET') return send(200,await authStatus(db,identity));
      if (auth && url.pathname === '/api/auth/google' && req.method === 'GET') {
        const result = await startGoogle(db,req,identity);
        if (result.location) {res.writeHead(302,{Location:result.location,'Cache-Control':'no-store'});return res.end();}
        return send(result.status,result.body);
      }
      if (auth && url.pathname === '/api/auth/callback' && req.method === 'GET') {
        let success = false;
        try { success = await completeGoogle(db,req,res,identity,url); }
        catch(error) { console.error('Google sign-in failed',error); }
        res.writeHead(302,{Location:success?'/app.html?auth=ok':'/app.html?auth=error','Cache-Control':'no-store'});
        return res.end();
      }
      if (auth && url.pathname === '/api/auth/logout' && req.method === 'POST') {
        await logout(db,req,res);return send(200,{ok:true});
      }
      return await withUser(identity.userId,async () => {
      if (req.method==='GET' && url.pathname==='/api/push/key') return send(200,{key:(await pushKey(db)).public_key});
      if (req.method==='POST' && url.pathname==='/api/push/devices') {
        if(!req.headers['content-type']?.startsWith('application/json')) return send(415,{error:'JSON required'});
        let raw='';
        for await(const chunk of req){raw+=chunk;if(raw.length>8192)return send(413,{error:'Too large'});}
        let data;
        try{data=JSON.parse(raw);}catch{throw new InputError('Invalid JSON');}
        // A new demo session must opt in even if the browser kept its subscription.
        if(demo&&data?.restoreOnly){
          const endpoint=data.subscription?.endpoint;
          if(typeof endpoint!=='string')return send(400,{error:'Invalid subscription'});
          const result=await db.prepare('UPDATE push_devices SET lang=? WHERE endpoint=? AND user_id=?')
            .run(data.lang==='ja'?'ja':'vi',endpoint,currentUser());
          return send(200,{ok:true,active:result.changes>0});
        }
        const {newlyEarned}=await db.transaction(async tx=>{
          await registerDevice(tx,data);
          return evaluateBadges(tx);
        });
        return send(200,{ok:true,new_badges:newlyEarned});
      }
      if (req.method==='GET' && url.pathname==='/api/courses'){
        const rows=await db.prepare('SELECT id,name,weekday,starts,ends,version,week_starts,start_date,end_date FROM courses WHERE user_id=? ORDER BY (weekday+6)%7,starts,id').all(currentUser());
        return send(200,rows.map(readCourseWeeks));
      }
      if (req.method==='POST' && url.pathname==='/api/courses/import'){
        const result=await importCourses(db,await readBody(req,65536));
        const {newlyEarned}=await db.transaction(tx=>evaluateBadges(tx));
        return send(201,{...result,new_badges:newlyEarned});
      }
      if (req.method==='DELETE' && url.pathname==='/api/notifications/checked') {
        const result=await db.prepare('UPDATE notifications SET archived_at=? WHERE user_id=? AND checked_at IS NOT NULL AND archived_at IS NULL').run(new Date().toISOString(),currentUser());
        return send(200,{archived:result.changes});
      }
      if (req.method==='GET' && url.pathname==='/api/notifications')
        return send(200,await db.prepare('SELECT id,message,due_minute,checked_at FROM notifications WHERE user_id=? AND archived_at IS NULL ORDER BY due_minute DESC,id DESC LIMIT 50').all(currentUser()));
      if (req.method==='GET' && url.pathname==='/api/notifications/pending')
        return send(200,await db.prepare('SELECT id,message,due_minute,checked_at FROM notifications WHERE user_id=? AND archived_at IS NULL AND checked_at IS NULL AND due_minute<=? ORDER BY due_minute DESC,id DESC').all(currentUser(),Math.floor(Date.now()/60000)));
      if (req.method==='GET' && url.pathname==='/api/levels') return send(200,await growth(db));
      const checked = /^\/api\/notifications\/(\d+)\/check$/.exec(url.pathname);
      if (checked && req.method==='POST') {
        const result=await rewardResult(db,db=>checkNotification(db,Number(checked[1])));
        return send(result?200:404,result??{error:'Không tìm thấy thông báo.'});
      }
      if(req.method==='DELETE' && ['/api/tasks','/api/tasks/completed'].includes(url.pathname)){
        const completedOnly=url.pathname.endsWith('/completed');
        const cleared=(await db.prepare('UPDATE tasks SET archived_at=? WHERE user_id=? AND archived_at IS NULL AND (?=0 OR completed_at IS NOT NULL)')
          .run(new Date().toISOString(),currentUser(),Number(completedOnly))).changes;
        return send(200,{cleared});
      }
      const taskMatch=/^\/api\/tasks(?:\/(\d+))?$/.exec(url.pathname);
      if(taskMatch) {
        const id=taskMatch[1]?Number(taskMatch[1]):null;
        if(req.method==='PATCH' && id!==null){
          const {status}=await readBody(req)??{};
          const result=await rewardResult(db,db=>setTaskStatus(db,id,status));
          return send(result?200:404,result??{error:'Không tìm thấy nhiệm vụ.'});
        }
        if(req.method==='DELETE' && id!==null){
          const removed=(await db.prepare('UPDATE tasks SET archived_at=? WHERE id=? AND user_id=? AND archived_at IS NULL')
            .run(new Date().toISOString(),id,currentUser())).changes;
          return send(removed?200:404,removed?{id}:{error:'Không tìm thấy nhiệm vụ.'});
        }
        if(req.method==='GET') {
          const select="SELECT id,title,NULLIF(deadline,'') AS deadline,course_id,note,completed_at FROM tasks WHERE user_id=? AND archived_at IS NULL";
          const result=id===null?await db.prepare(select+' ORDER BY deadline IS NULL,deadline,id').all(currentUser()):await db.prepare(select+' AND id=?').get(currentUser(),id);
          return send(result?200:404,result??{error:'Không tìm thấy nhiệm vụ.'});
        }
        if((req.method==='POST'&&id===null)||(req.method==='PUT'&&id!==null)) {
          let raw='';req.setEncoding('utf8');
          for await(const chunk of req){raw+=chunk;if(raw.length>16384)return send(413,{error:'Dữ liệu quá dài.'});}
          let body;try{body=JSON.parse(raw);}catch{throw new InputError('JSON không hợp lệ.');}
          const saved=await saveTask(db,id,body);
          return send(saved===null?404:id===null?201:200,saved===null?{error:'Không tìm thấy nhiệm vụ.'}:{id:saved});
        }
      }
      const courseMatch = /^\/api\/courses(?:\/(\d+))?$/.exec(url.pathname);
      if (courseMatch) {
        const id = courseMatch[1] ? Number(courseMatch[1]) : null;
        if (id !== null && (!Number.isSafeInteger(id) || id < 1)) throw new InputError('ID không hợp lệ.');
        if (req.method==='GET' && id!==null) {
          const row=await db.prepare('SELECT id,name,weekday,starts,ends,version,week_starts,start_date,end_date FROM courses WHERE user_id=? AND id=?').get(currentUser(),id);
          return row?send(200,readCourseWeeks(row)):send(404,{error:'Không tìm thấy môn học.'});
        }
        if (req.method==='DELETE' && id!==null)
          return await deleteCourse(db,id,(await readBody(req))?.version) ? send(200,{id}) : send(404,{error:'Không tìm thấy môn học.'});
        if ((req.method==='POST' && id===null) || (req.method==='PUT' && id!==null)) {
          const body=await readBody(req);
          const saved=await saveCourse(db,id,body);
          return saved===null ? send(404,{error:'Không tìm thấy môn học.'}) : send(id===null?201:200,{id:saved,version:id===null?1:body.version+1});
        }
      }
      const timetable=/^\/api\/timetable-reminders(?:\/([a-z0-9-]+))?$/.exec(url.pathname);
      if(timetable && (req.method==='PUT' || (req.method==='POST'&&!timetable[1]))){
        const creating=req.method==='POST';
        const group=await saveTimetableReminders(db,await readBody(req),undefined,creating?null:(timetable[1]??'legacy'));
        return send(creating?201:200,{ok:true,group_id:group});
      }
      const match = /^\/api\/reminders(?:\/(\d+))?$/.exec(url.pathname);
      if (match) {
        const id = match[1] ? Number(match[1]) : null;
        if (id !== null && (!Number.isSafeInteger(id) || id < 1)) throw new InputError('ID không hợp lệ.');
        if (req.method==='GET' && id===null) {
          const rows=await db.prepare("SELECT id,label,kind,time,days,course_id,minutes_before,group_id FROM reminders WHERE user_id=? ORDER BY time,id").all(currentUser());
          return send(200,rows.map(({label,minutes_before,group_id,...row})=>({...row,...(label?{label}:{}),...(minutes_before===null?{}:{minutes_before,group_id}),days:[0,1,2,3,4,5,6].filter(d=>row.days & (1<<d))})));
        }
        if (req.method==='DELETE' && id!==null &&
            (await db.prepare('DELETE FROM reminders WHERE user_id=? AND id=?').run(currentUser(),id)).changes)
          return send(200,{id});
        if ((req.method==='POST' && id===null) || (req.method==='PUT' && id!==null)) {
          const body=await readBody(req);
          const saved=await saveReminder(db,id,body);
          if(saved!==null) return send(id===null?201:200,{id:saved});
        }
      }
      send(404,{error:'Không tìm thấy dữ liệu.'});
      });
    } catch(error) {
      if (!(error instanceof InputError)) console.error(error);
      send(error instanceof InputError?(error.status??400):500,{error:error instanceof InputError?error.message:'Lỗi máy chủ.',...(error.code?{code:error.code}:{})});
    }
  };
}

async function startLocal() {
  const path=process.env.DB_PATH ?? fileURLToPath(new URL('../data/app.sqlite',import.meta.url));
  mkdirSync(dirname(path),{recursive:true});
  const db=openStore(path);
  await dispatchDue(db);
  await recordWeek(db);
  let sending=false;
  const timer=setInterval(async()=>{
    if(sending)return;
    sending=true;
    try {
      await dispatchDue(db);
      await recordWeek(db);
      await deliverPush(db);
    } catch(error){console.error(error);}
    finally{sending=false;}
  },5000);
  const server=makeServer(db,{auth:true});
  const port=Number(process.env.PORT ?? 3000);
  server.listen(port,'127.0.0.1',()=>console.log('MiteOko http://127.0.0.1:'+server.address().port));
  const stop=()=>{clearInterval(timer);server.close(()=>db.close());};
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  startLocal().catch(error => {
    console.error(error);
    process.exitCode=1;
  });
}
