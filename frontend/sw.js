import { notificationText } from './notification-text.js';
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
  const item=event.data?.json();
  if(!item)return;
  event.waitUntil(self.registration.showNotification('MiteOko',{
    silent:false,vibrate:[200,100,200],
    body:notificationText(item.message,item.lang),tag:'reminder-'+item.id,icon:'/icon-192.png'
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const target=new URL(self.registration.scope).pathname==='/dev'?'/dev?account=demo':'/app.html';
    for(const client of await self.clients.matchAll({type:'window',includeUncontrolled:true}))
      if(new URL(client.url).origin===self.location.origin && client.url.split('#')[0]===self.location.origin+target){await client.focus();return;}
    await self.clients.openWindow(target);
  })());
});
