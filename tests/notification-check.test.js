import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../backend/store.js';
import {checkNotification} from '../backend/notification-check.js';
import {makeServer} from '../backend/server.js';
import {request} from './helpers/request.js';

test('Pending reminders include missed deliveries and exclude future, checked and private notifications',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  db.exec(`
    INSERT INTO users VALUES(2,'Other');
    INSERT INTO notifications(user_id,reminder_key,due_minute,message,checked_at) VALUES
      (1,1,1,'Missed',NULL),
      (1,2,2,'Checked','2026-12-07T14:00Z'),
      (1,3,99999999,'Future',NULL),
      (2,4,1,'Private',NULL);
  `);
  const result=await request(makeServer(db),'/api/notifications/pending');
  assert.equal(result.status,200);
  assert.deepEqual((await result.json()).map(row=>row.message),['Missed']);
});

test('Xác nhận thông báo giữ thời điểm đầu tiên và không đụng dữ liệu người khác',async ()=>{
  const db=openStore(':memory:');
  try{
    db.exec("INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES(1,1,1,'Teams'); INSERT INTO users VALUES(2,'Other'); INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES(2,2,1,'Private')");
    const first=await checkNotification(db,1,new Date('2026-12-07T14:00Z'));
    assert.deepEqual(await checkNotification(db,1,new Date('2026-12-08T14:00Z')),first);
    assert.equal(await checkNotification(db,2),null);assert.equal(await checkNotification(db,999),null);
  }finally{db.close();}
});

