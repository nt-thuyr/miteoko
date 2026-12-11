import { notificationText } from './notification-text.js';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
  const item=event.data?.json();
  if(!item)return;
  event.waitUntil(self.registration.showNotification('MiteOko',{
    body:notificationText(item.message,item.lang),tag:'reminder-'+item.id,icon:'/icon-192.png'
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))
      if(new URL(client.url).origin===self.location.origin && new URL(client.url).pathname==='/app.html'){await client.focus();return;}
    await self.clients.openWindow('/app.html');
  })());
});
