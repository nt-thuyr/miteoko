import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../backend/store.js';
import {makeServer} from '../backend/server.js';
import {request} from './helpers/request.js';
import {branchLayout,branchesAt,forestWeeks,treeArt,weekLayout,weeksPerTree} from '../frontend/forest.js';

test('Mốc ngày luôn đi từ dưới lên, kể cả tuần không mọc tán',()=>{
  for(let length=1;length<=weeksPerTree;length++){
    for(let mask=0;mask<2**length;mask++){
      const weeks=Array.from({length},(_,i)=>({points:mask & (1<<i)?30:0}));
      const labels=weekLayout(weeks);
      const tips=branchLayout(weeks);
      let earned=0;
      labels.forEach(({right,y},i)=>{
        assert.ok(y>=50 && y<=370);
        for(const previous of labels.slice(0,i)){
          assert.ok(previous.y>y);
          if(previous.right===right)assert.ok(previous.y-y>=90);
        }
        if(weeks[i].points){
          assert.equal(tips[i].slot,earned++);
          assert.equal(right,tips[i].slot%2===1);
          assert.equal(branchLayout(weeks.slice(0,i+1))[i].slot,tips[i].slot);
        }
      });
    }
  }
});

test('Mỗi tuần đạt 30 EXP mọc đúng một cành, không cộng dồn tuần thiếu',()=>{
  const weeks=[25,30,0,150].map(points=>({points}));
  assert.deepEqual(weeks.map((_,i)=>branchesAt(weeks,i).length),[0,1,1,2]);
  const records=forestWeeks([{week_start:'2026-11-30',points:40},{week_start:'2026-12-28',points:30}]);
  assert.deepEqual(records.map(w=>w.points),[40,0,0,0,30]);
  assert.equal(records[weeksPerTree].week_start,'2026-12-28');
});

test('Tán lá giữ đúng vị trí tuần đạt mốc và tám loại cây lặp theo thứ tự',()=>{
  const weeks=[29,30,0,150].map(points=>({points}));
  const art=treeArt(weeks,0);
  assert.deepEqual([...art.matchAll(/data-week="(\d)"/g)].map(match=>match[1]),['1','3']);
  assert.doesNotMatch(treeArt([{points:0}],0),/class="crown"/);
  assert.equal((treeArt(Array(4).fill({points:30}),0).match(/class="crown"/g)??[]).length,4);
  assert.equal(new Set(Array.from({length:8},(_,index)=>treeArt(weeks,index))).size,8);
  assert.equal(treeArt(weeks,8),art);
});

test('Cây giữ đúng tuần mọc lá kể cả khi bỏ qua các tuần đầu',()=>{
  for(let kind=0;kind<8;kind++){
    for(let mask=0;mask<16;mask++){
      const weeks=Array.from({length:weeksPerTree},(_,i)=>({points:mask & (1<<i)?30:0}));
      const art=treeArt(weeks,kind);
      const slots=weeks.flatMap(({points},i)=>points?[i]:[]);
      assert.deepEqual([...art.matchAll(/data-week="(\d)"/g)].map(m=>Number(m[1])),slots);
      assert.ok(art.includes(`data-expression="${slots.length}"`));
      if(slots.length===2){
        const layout=branchLayout(weeks);
        const [left,right]=slots.map(i=>layout[i]);
        assert.equal(left.slot,0);
        assert.equal(right.slot,1);
        assert.equal(left.y-right.y,66);
        assert.equal(new Set(layout.map(point=>point.slot)).size,4);
      }
      assert.doesNotMatch(art,/NaN|undefined/);
    }
  }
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
