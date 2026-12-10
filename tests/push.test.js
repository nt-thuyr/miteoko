import test from 'node:test';
import assert from 'node:assert/strict';
import webpush from 'web-push';
import { openStore,currentMinute } from '../backend/store.js';
import { pushKey,registerDevice,deliverPush } from '../backend/push.js';
import { notificationText } from '../frontend/notification-text.js';

test('Mỗi thiết bị nhận đúng lịch mới, đúng ngôn ngữ, không gửi lại khi thành công',async t=>{
  const db=openStore(':memory:');t.after(()=>db.close());
  const first=await pushKey(db);assert.deepEqual(await pushKey(db),first);
  const subscription={endpoint:'https://web.push.apple.com/test',keys:{p256dh:webpush.generateVAPIDKeys().publicKey,auth:Buffer.alloc(16).toString('base64url')}};
  const insert=db.prepare('INSERT INTO notifications(user_id,reminder_key,due_minute,message) VALUES (1,?,?,?)');
  const message='Đến giờ kiểm tra Teams/Slack cho môn Mạng máy tính.';
  insert.run(1,currentMinute(),message);
  await registerDevice(db,{subscription,lang:'vi'});
  insert.run(2,currentMinute(),message);
  await registerDevice(db,{subscription,lang:'ja'});
  const sent=[];
  const send=async(sub,payload,options)=>{
    assert.deepEqual(sub,subscription);
    assert.equal(options.topic,'reminder-'+JSON.parse(payload).id);
    sent.push(JSON.parse(payload));
  };
  await deliverPush(db,async()=>{throw new Error('Temporary network failure');});
  await deliverPush(db,send);
  assert.equal(sent.length,0);
  db.exec('UPDATE push_devices SET retry_at=0');
  await deliverPush(db,send);await deliverPush(db,send);
  assert.deepEqual(sent,[{id:2,lang:'ja',message}]);
  assert.match(notificationText(message,'ja'),/コンピュータネットワーク/);
  insert.run(3,currentMinute(),message);
  await deliverPush(db,async()=>{throw Object.assign(new Error(),{statusCode:410});});
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM push_devices').get().n,0);
  await assert.rejects(()=>registerDevice(db,{subscription:{...subscription,endpoint:'http://127.0.0.1'}}));
});
