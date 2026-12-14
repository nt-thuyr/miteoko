import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../backend/store.js';
import {recordWeek,growth} from '../backend/levels.js';

test('EXP cập nhật cấp độ ngay và lưu tuần theo thứ Hai UTC+7',async ()=>{
  const db=openStore(':memory:');
  try{
    const task=Number(db.prepare("INSERT INTO tasks(user_id,title,deadline) VALUES(1,'Test','2026-12-09T14:00:00Z')").run().lastInsertRowid);
    await recordWeek(db,new Date('2026-12-06T16:59Z'));
    db.prepare('INSERT INTO exp_events(user_id,points,earned_at,task_id) VALUES(1,100,?,?)').run('2026-12-06T17:00:00Z',task);
    assert.deepEqual({...db.prepare("SELECT total_exp,level FROM weekly_levels WHERE week_start='2026-12-07'").get()},{total_exp:100,level:2});
    await recordWeek(db,new Date('2026-12-14T00:00Z'));
    assert.equal(db.prepare("SELECT level FROM weekly_levels WHERE week_start='2026-11-30'").get().level,1);
    assert.equal(db.prepare("SELECT level FROM weekly_levels WHERE week_start='2026-12-14'").get().level,2);
    const result=await growth(db,new Date('2026-12-14T00:00Z'));
    assert.equal(result.level,2);
    assert.deepEqual(result.weekly_levels.map(w=>[w.week_start,w.points,w.total_exp,w.level]),[
      ['2026-11-30',0,0,1],
      ['2026-12-07',100,100,2],
      ['2026-12-14',0,100,2]
    ]);
  }finally{db.close();}
});

