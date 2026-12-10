import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../backend/store.js';
import {checkNotification} from '../backend/notification-check.js';

test('Xác nhận thông báo giữ thời điểm đầu tiên và không đụng dữ liệu người khác',async ()=>{
  const db=openStore(':memory:');
  try{
    db.exec("INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES(1,1,1,'Teams'); INSERT INTO users VALUES(2,'Other'); INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES(2,2,1,'Private')");
    const first=await checkNotification(db,1,new Date('2026-12-07T14:00Z'));
    assert.deepEqual(await checkNotification(db,1,new Date('2026-12-08T14:00Z')),first);
    assert.equal(await checkNotification(db,2),null);assert.equal(await checkNotification(db,999),null);
  }finally{db.close();}
});

