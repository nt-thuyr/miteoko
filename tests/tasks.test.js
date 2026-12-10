import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../backend/store.js';
import {makeServer} from '../backend/server.js';
import {saveTask} from '../backend/tasks.js';

test('Nhiệm vụ: tối thiểu hai trường, kiểm tra dữ liệu và giữ trạng thái khi sửa',async ()=>{
  const db=openStore(':memory:');
  try{
    const body={title:'  Báo cáo  ',deadline:'2026-12-09T21:00+07:00'};
    const id=await saveTask(db,null,body);
    const task=db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
    assert.equal(task.title,'Báo cáo');assert.equal(task.completed_at,null);
    assert.equal(task.course_id,null);assert.equal(task.note,'');assert.equal(task.deadline,'2026-12-09T14:00:00.000Z');
    for(const invalid of [{...body,title:' '},{...body,deadline:'2026-02-30T21:00+07:00'},{...body,deadline:'2026-12-09T21:00'},{...body,course_id:999},{...body,note:4},null])
      await assert.rejects(()=>saveTask(db,null,invalid));
    db.prepare('UPDATE tasks SET completed_at=? WHERE id=?').run('2026-12-08T00:00:00Z',id);
    assert.equal(await saveTask(db,id,{...body,course_id:1,note:'Đọc chương 2'}),id);
    assert.equal(db.prepare('SELECT completed_at FROM tasks WHERE id=?').get(id).completed_at,'2026-12-08T00:00:00Z');
    assert.equal(await saveTask(db,999,body),null);
  }finally{db.close();}
});

test('HTTP task CRUD',async t=>{
  const db=openStore(':memory:'),server=makeServer(db);
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(async()=>{await new Promise(r=>server.close(r));db.close();});
  const api=(path,method='GET',body)=>fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,{method,body:body===undefined?undefined:JSON.stringify(body)});
  assert.equal((await api('tasks','POST',{})).status,400);
  const result=await api('tasks','POST',{title:'Deadline',deadline:'2026-12-09T23:00+07:00'});
  assert.equal(result.status,201);const {id}=await result.json();
  assert.equal((await (await api('tasks')).json()).length,1);
  assert.equal((await api('tasks/'+id)).status,200);
  assert.equal((await api('tasks/'+id,'PUT',{title:'Sửa',deadline:'2026-12-10T23:00+07:00'})).status,200);
  assert.equal((await api('tasks/999')).status,404);
  const quick=await api('tasks','POST',{title:'Chỉ nhập tên'});
  assert.equal(quick.status,201);
  const quickId=(await quick.json()).id;
  assert.equal((await (await api('tasks/'+quickId)).json()).deadline,null);
  assert.equal((await api('tasks/'+id,'PUT',{title:'Xóa hạn',deadline:null})).status,200);
  assert.equal((await (await api('tasks/'+id)).json()).deadline,null);
});
