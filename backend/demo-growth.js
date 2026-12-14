import {openStore} from './store.js';
import {growth} from './levels.js';
import {dateAfter} from '../frontend/course-calendar.js';

async function buildSample(now){
  const db=openStore(':memory:');
  try{
    const {current_week,today}=await growth(db,now);
    const insert=db.prepare("INSERT INTO tasks(user_id,title,deadline) VALUES(1,'Demo',?)");
    const complete=db.prepare('UPDATE tasks SET completed_at=?,archived_at=? WHERE id=?');
    for(const [index,count] of [4,7,3,8,6,4].entries()){
      const monday=dateAfter(current_week,7*(index-5));
      for(let i=0;i<count;i++){
        const day=dateAfter(monday,(i*3)%7);
        const when=day>=today?now.toISOString():day+'T08:00:00Z';
        const task=insert.run(dateAfter(monday,7)+'T12:00:00Z');
        complete.run(when,when,task.lastInsertRowid);
      }
    }
    const result=await growth(db,now);
    return {...result,new_badges:[]};
  }finally{db.close();}
}

let sample;
export async function serveDemo(req,res){
  if(req.method!=='GET'){
    res.writeHead(405,{Allow:'GET'});
    return res.end();
  }
  const now=new Date();
  const today=new Date(now.getTime()+420*60000).toISOString().slice(0,10);
  if(sample?.today!==today)sample=await buildSample(now);
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(sample));
}
