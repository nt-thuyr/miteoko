import webpush from 'web-push';
import { InputError, demoUser, currentMinute } from './store.js';

export function pushKey(db) {
  let keys=db.prepare('SELECT public_key,private_key FROM push_identity WHERE id=1').get();
  if (!keys) {
    const pair=webpush.generateVAPIDKeys();
    db.prepare('INSERT OR IGNORE INTO push_identity VALUES (1,?,?)').run(pair.publicKey,pair.privateKey);
    keys=db.prepare('SELECT public_key,private_key FROM push_identity WHERE id=1').get();
  }
  return keys;
}

export function registerDevice(db, body) {
  const {endpoint,keys}=body?.subscription ?? {};
  let url;
  try {url=new URL(endpoint);} catch {throw new InputError('Invalid subscription');}
  const providers=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'];
  const allowed=providers.includes(url.hostname) || url.hostname.endsWith('.notify.windows.com') ||
    url.hostname.endsWith('.push.apple.com') || url.hostname.endsWith('.push.services.mozilla.com');
  if (!allowed || url.protocol!=='https:' || url.port || url.username || url.password ||
      typeof keys?.p256dh!=='string' || Buffer.from(keys.p256dh,'base64url').length!==65 ||
      typeof keys?.auth!=='string' || Buffer.from(keys.auth,'base64url').length!==16)
    throw new InputError('Invalid subscription');
  const last=db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM notifications WHERE user_id=?').get(demoUser).n;
  db.prepare(`INSERT INTO push_devices(endpoint,user_id,subscription,lang,last_id) VALUES (?,?,?,?,?)
    ON CONFLICT(endpoint) DO UPDATE SET subscription=excluded.subscription,lang=excluded.lang`)
    .run(endpoint,demoUser,JSON.stringify({endpoint,keys}),body.lang==='ja'?'ja':'vi',last);
}

export async function deliverPush(db, send=webpush.sendNotification.bind(webpush)) {
  for (const device of db.prepare('SELECT * FROM push_devices WHERE retry_at<=?').all(Date.now())) {
    const pending=db.prepare('SELECT * FROM notifications WHERE id>? AND user_id=? AND due_minute>=? ORDER BY id LIMIT 20')
      .all(device.last_id,device.user_id,currentMinute()-5);
    for (const item of pending) {
      try {
        const keys=pushKey(db);
        const subject=process.env.VAPID_SUBJECT || 'mailto:developer@localhost.localdomain';
        await send(JSON.parse(device.subscription),JSON.stringify({id:item.id,message:item.message,lang:device.lang}),{
          TTL:300,timeout:10000,topic:'reminder-'+item.id,
          vapidDetails:{subject,publicKey:keys.public_key,privateKey:keys.private_key}
        });
        db.prepare('UPDATE push_devices SET last_id=? WHERE endpoint=?').run(item.id,device.endpoint);
      } catch(error) {
        if ([404,410].includes(error.statusCode)) db.prepare('DELETE FROM push_devices WHERE endpoint=?').run(device.endpoint);
        else db.prepare('UPDATE push_devices SET retry_at=? WHERE endpoint=?').run(Date.now()+30000,device.endpoint);
        break;
      }
    }
  }
}
