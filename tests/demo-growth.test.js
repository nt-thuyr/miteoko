import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../backend/store.js';
import {makeServer} from '../backend/server.js';
import {request} from './helpers/request.js';

test('Demo chỉ đọc, không tạo phiên hoặc ghi dữ liệu vào ứng dụng',async t=>{
  const db=openStore(':memory:');
  t.after(()=>db.close());
  const server=makeServer(db,{auth:true});
  const before=db.prepare('SELECT total_changes() AS n').get().n;
  assert.match(await (await request(server,'/dev')).text(),/weeklyHistory/);
  const result=await (await request(server,'/api/dev/levels')).json();
  assert.deepEqual(result.weekly_levels.map(w=>w.points),[40,70,30,80,60,40]);
  assert.equal(result.level,4);
  assert.equal(result.total_exp,320);
  assert.deepEqual(result.new_badges,[]);
  assert.equal((await request(server,'/api/dev/levels','POST')).status,405);
  assert.equal(db.prepare('SELECT total_changes() AS n').get().n,before);
});
