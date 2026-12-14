import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../backend/store.js';
import {makeServer} from '../backend/server.js';
import {request} from './helpers/request.js';
import {branchesAt,forestWeeks,weeksPerTree} from '../frontend/forest.js';

test('Mỗi tuần đạt 30 EXP mọc đúng một cành, không cộng dồn tuần thiếu',()=>{
  const weeks=[25,30,0,150].map(points=>({points}));
  assert.deepEqual(weeks.map((_,i)=>branchesAt(weeks,i).length),[0,1,1,2]);
  const records=forestWeeks([{week_start:'2026-11-30',points:40},{week_start:'2026-12-28',points:30}]);
  assert.deepEqual(records.map(w=>w.points),[40,0,0,0,30]);
  assert.equal(records[weeksPerTree].week_start,'2026-12-28');
});

test('Demo chỉ đọc, không tạo phiên hoặc ghi dữ liệu vào ứng dụng',async t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  const server=makeServer(db,{auth:true});
  const before=db.prepare('SELECT total_changes() AS n').get().n;
  assert.match(await (await request(server,'/dev')).text(),/weeklyHistory/);
  const result=await (await request(server,'/api/dev/levels')).json();
  const weeks=result.weekly_levels;
  assert.equal(weeks.length,35);
  assert.deepEqual(Array.from({length:9},(_,i)=>branchesAt(weeks.slice(i*4,i*4+4)).length),[2,4,0,3,4,1,4,2,2]);
  assert.equal(result.level,12);
  assert.equal(result.total_exp,1150);
  assert.deepEqual(result.new_badges,[]);
  assert.equal((await request(server,'/api/dev/levels','POST')).status,405);
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n,before);
});
