import {lang,setLanguage,t,day,icon,element} from './ui.js';
import {subject,notificationText} from './notification-text.js';
const $=id=>document.getElementById(id);
let tasks=[],taskEditing=null,progress=null;
let progressLoading=true,latestBadges=[];
let courseDeleting=null,courseEditing=null,courseVersion=null,coursesLoaded=false,courseBusy=false,reminderBusy=false;
let courses=[],rows=[],items=[],editing=null,promptInstall,device,inboxOk=true,loaded=false;
let account=null;
function showAccount(){
  const authenticated=Boolean(account?.authenticated);
  $('googleLogin').hidden=authenticated;
  $('googleLogin').setAttribute('aria-disabled',String(!account?.google_available));
  $('googleLogin').title=account?.google_available?'':t('googleUnavailable');
  $('googleLogout').hidden=!authenticated;
  const name=authenticated?(account.name||t('accountSaved')):t('guest');
  $('accountName').textContent=name;
  $('accountAvatar').textContent=authenticated?(Array.from(name.trim())[0]?.toLocaleUpperCase()||'G'):'G';
  $('accountAvatar').setAttribute('aria-label',name);
}
$('googleLogin').onclick=event=>{if(!account?.google_available){event.preventDefault();$('status').textContent=t('googleUnavailable');}};
document.addEventListener('click',event=>{for(const menu of [$('accountMenu'),$('notificationMenu')])if(!menu.contains(event.target))menu.open=false;});
document.addEventListener('keydown',event=>{if(event.key==='Escape')for(const menu of [$('accountMenu'),$('notificationMenu')])menu.open=false;});
for(const menu of [$('accountMenu'),$('notificationMenu')])menu.addEventListener('toggle',()=>{if(menu.open)for(const other of [$('accountMenu'),$('notificationMenu')])if(other!==menu)other.open=false;});
$('googleLogout').onclick=async()=>{try{await api('auth/logout','POST');location.replace('/');}catch{$('status').textContent=t('failed');}};
const pushRegistration='serviceWorker' in navigator
  ? navigator.serviceWorker.register('/sw.js',{type:'module'}).then(()=>navigator.serviceWorker.ready).catch(()=>null)
  : null;
let installed=matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const api=async(path,method='GET',body)=>{
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);
  try{
    const r=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
    const data=await r.json().catch(error=>{if(controller.signal.aborted)throw error;return null;});
    if(!r.ok){
      const error=new Error(data?.error??t('failed'));error.status=r.status;error.code=data?.code;throw error;
    }
    if(data===null)throw new Error(t('failed'));
    return data;
  }finally{clearTimeout(timeout);}
};
function courseErrorMessage(error){
  if(error.code==='overlap')return t('courseOverlap');
  if(error.code==='stale')return t('courseStale');
  if(error.code==='duplicateReminder')return t('duplicateReminder');
  if(error.status===413)return t('courseTooLarge');
  if(error.status===404)return t('courseNotFound');
  if(error.status===403)return t('courseForbidden');
  if(error.status===400)return lang==='vi'?error.message:t('courseInvalid');
  if(error.status>=500)return t('courseServerError');
  return t('courseFailed');
}
function courseFor(row){return courses.find(c=>c.id===row.course_id);}
let editingGroup=null;
function relativeRows(group){return rows.filter(r=>r.minutes_before!=null&&r.group_id===group);}
function reminderDay(row){
  const c=courseFor(row);
  if(!c)return null;
  return (c.weekday+(row.minutes_before!=null && row.time>c.starts?6:0))%7;
}
function label(row){
  if(row.kind==='daily')return t('daily');
  if(row.kind==='weekly')return row.days.map(day).join(', ');
  const c=courseFor(row);
  return c?subject(c.name,lang)+', '+day(c.weekday):t('byCourse');
}
function next(){
  const now=Date.now(), shifted=new Date(now+420*60000);
  const midnight=Date.UTC(shifted.getUTCFullYear(),shifted.getUTCMonth(),shifted.getUTCDate())-420*60000;
  let best;
  for(let offset=0;offset<=7;offset++){
    const weekday=(shifted.getUTCDay()+offset)%7;
    for(const row of rows){
      if(row.kind==='weekly'&&!row.days.includes(weekday) || row.kind==='course'&&reminderDay(row)!==weekday)continue;
      const [h,m]=row.time.split(':').map(Number);
      const at=midnight+offset*86400000+(h*60+m)*60000;
      if(at>=now && (!best||at<best.at))best={row,at,offset,weekday,h,m};
    }
    if(best)break;
  }
  for(const item of items){
    if(item.checked_at)continue;
    const at=Number(localStorage.getItem(snoozeKey(item.id)));
    if(at<=now||(best&&at>best.at))continue;
    const date=new Date(at+420*60000);
    best={item,at,offset:Math.floor((at-midnight)/86400000),weekday:date.getUTCDay(),h:date.getUTCHours(),m:date.getUTCMinutes()};
  }
  $('nextTime').textContent=best?[best.h,best.m].map(n=>String(n).padStart(2,'0')).join(':'):t('noNext');
  if(best){
    const when=best.offset<2?t(best.offset?'tomorrow':'today'):day(best.weekday);
    if(best.item){
      $('nextDesc').textContent=[when,t('snoozed'),notificationText(best.item.message,lang)].join(', ');
    }else{
      const course=courseFor(best.row);
      $('nextDesc').textContent=course?when+', '+subject(course.name,lang):when;
    }
  }else $('nextDesc').textContent=t('nextHint');
  $('nextTime').classList.toggle('unscheduled',!best);
  const clock=document.querySelector('.clock');
  clock.style.setProperty('--h',((best?.h??shifted.getUTCHours())*30+(best?.m??shifted.getUTCMinutes())/2)+'deg');
  clock.style.setProperty('--m',(best?.m??shifted.getUTCMinutes())*6+'deg');
}
function action(name,title,click){
  const b=element('button');b.className='icon';icon(b,name,title);b.onclick=click;return b;
}
function hint(node,key){const p=element('p',t(key));p.className='hint';node.append(p);}
function askConfirmation(title,message){
  const dialog=$('actionDialog');
  if(dialog.open)return Promise.resolve(false);
  $('actionTitle').textContent=title;
  $('actionMessage').textContent=message;
  dialog.returnValue='';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='confirmed'),{once:true});
    dialog.showModal();
  });
}
$('actionCancel').onclick=()=>$('actionDialog').close('cancelled');
function list(){
  $('list').replaceChildren();
  if(!rows.length)hint($('list'),loaded?'noList':'failed');
  for(const row of rows){
    const grouped=row.minutes_before!=null;
    const relative=grouped?relativeRows(row.group_id):[];
    if(grouped && row!==relative[0])continue;
    const line=element('div'),info=element('div'),actions=element('div');
    line.className='row';actions.className='actions';
    const title=grouped?(row.minutes_before?t('beforeClass').replace('{n}',row.minutes_before):t('atStart')):row.time;
    const heading=element('strong',title);
    if(!grouped)heading.className='reminder-time';
    info.append(heading,element('small',grouped?t('byCourse'):label(row)));
    if(grouped)for(const r of relative){
      const c=courseFor(r);
      if(c){
        const detail=element('small'),time=element('span',r.time);time.className='reminder-time';
        detail.append(document.createTextNode(subject(c.name,lang)+', '+day(reminderDay(r))+' '),time);info.append(detail);
      }
    }
    actions.append(action('edit',t('edit')+' '+title,()=>open(row)),action('remove',t('remove')+' '+title,async()=>{
      if(!await askConfirmation(t('remove'),t('deleted')+' '+title))return;
      try{if(grouped)await api('timetable-reminders/'+row.group_id,'PUT',{course_ids:[],minutes_before:0});
        else await api('reminders/'+row.id,'DELETE');await refresh();}catch{$('status').textContent=t('failed');}
    }));
    line.append(info,actions);$('list').append(line);
  }
  next();inbox();renderHome();
}
function courseLabels(){
  $('courseTitle').textContent=t(courseEditing===null?'addCourse':'editCourse');
  const selected=$('courseDay').value;
  $('courseDay').replaceChildren(...[1,2,3,4,5,6,0].map(d=>new Option(day(d),d)));
  $('courseDay').value=selected||'1';
}
function setCourseBusy(value){
  courseBusy=value;
  document.querySelectorAll('#courseForm input,#courseForm select,#courseForm button,#courseDeleteDialog button,#courseList button,#addCourse').forEach(control=>control.disabled=value);
  $('addCourse').disabled=value||!coursesLoaded;
}
function timetable(){
  const root=$('courseList');root.replaceChildren();
  if(!coursesLoaded){hint(root,'failed');return;}
  if(!courses.length){hint(root,'noCourses');return;}
  for(const weekday of [1,2,3,4,5,6,0]){
    const group=element('section');group.className='course-day';
    group.append(element('h3',day(weekday)));
    const entries=courses.filter(c=>c.weekday===weekday).sort((a,b)=>a.starts.localeCompare(b.starts)||a.id-b.id);
    if(!entries.length)hint(group,'noClasses');
    for(const c of entries){
      const row=element('div'),info=element('div'),actions=element('div');row.className='row';actions.className='actions';
      const time=element('small',c.starts+' – '+c.ends);time.className='reminder-time';
      info.append(element('strong',subject(c.name,lang)),time);
      actions.append(action('edit',t('editCourse')+' '+c.name,()=>editCourse(c)),action('remove',t('removeCourse')+' '+c.name,()=>{
        if(courseBusy)return;
        courseDeleting={id:c.id,version:c.version};$('courseDeleteName').textContent=subject(c.name,lang);
        $('courseDeleteError').textContent='';$('courseDeleteDialog').showModal();
      }));
      row.append(info,actions);group.append(row);
    }
    root.append(group);
  }
}
function editCourse(course){
  if(courseBusy||!coursesLoaded)return;
  courseEditing=course?.id??null;courseVersion=course?.version??null;courseLabels();
  $('courseName').value=course?.name??'';$('courseDay').value=course?.weekday??1;
  $('courseStarts').value=course?.starts??'07:00';$('courseEnds').value=course?.ends??'08:30';
  $('courseError').textContent='';$('courseStatus').textContent='';$('courseEditor').showModal();$('courseName').focus();
}
$('addCourse').onclick=()=>editCourse(null);
$('cancelCourse').onclick=()=>{if(courseBusy)return;$('courseEditor').close();$('addCourse').focus();};
$('closeCourse').onclick=()=>$('cancelCourse').click();
$('courseEditor').addEventListener('cancel',event=>{if(courseBusy)event.preventDefault();});
$('courseDeleteDialog').addEventListener('cancel',event=>{if(courseBusy)event.preventDefault();});
$('cancelCourseDelete').onclick=()=>{if(!courseBusy)$('courseDeleteDialog').close();};
$('confirmCourseDelete').onclick=async()=>{
  if(courseBusy||courseDeleting===null)return;
  const {id,version}=courseDeleting;setCourseBusy(true);$('courseDeleteError').textContent='';
  try{
    await api('courses/'+id,'DELETE',{version});
    courses=courses.filter(item=>item.id!==id);rows=rows.filter(item=>item.course_id!==id);
    timetable();list();$('courseStatus').textContent=t('courseRemoved');$('courseDeleteDialog').close();courseDeleting=null;
  }catch(error){$('courseDeleteError').textContent=courseErrorMessage(error);}
  finally{setCourseBusy(false);if(!$('courseDeleteDialog').open)$('addCourse').focus();else $('cancelCourseDelete').focus();}
};
$('courseForm').onsubmit=async event=>{
  event.preventDefault();
  if(courseBusy)return;
  const body={name:$('courseName').value.trim(),weekday:Number($('courseDay').value),starts:$('courseStarts').value,ends:$('courseEnds').value,...(courseEditing===null?{}:{version:courseVersion})};
  if(!body.name||body.ends<=body.starts){$('courseError').textContent=t('courseInvalid');return;}
  setCourseBusy(true);
  $('courseError').textContent='';
  try{
    const {id,version}=await api(courseEditing===null?'courses':'courses/'+courseEditing,courseEditing===null?'POST':'PUT',body);
    courses=courses.filter(course=>course.id!==id);courses.push({...body,id,version});coursesLoaded=true;
    $('courseEditor').close();timetable();await refresh();$('courseStatus').textContent=t('courseSaved');
  }catch(error){$('courseError').textContent=courseErrorMessage(error);}
  finally{setCourseBusy(false);if(!$('courseEditor').open)$('addCourse').focus();else $('saveCourse').focus();}
};
function taskTiming(task,now=Date.now()){
  if(task.completed_at || !task.deadline)return '';
  const remaining=Date.parse(task.deadline)-now;
  if(remaining<=0)return 'late';
  return remaining<=86400000?'dueSoon':'';
}
let taskFilter='all',taskDateFilter='all',taskPage=1;
let taskRange={start:'',end:''};
const taskPageSize=8;
const vietnamDate=(value,offset=0)=>new Date(value+420*60000+offset*86400000).toISOString().slice(0,10);
const taskDueDate=task=>task.deadline?vietnamDate(Date.parse(task.deadline)):'';
function closeTaskFilterMenus(){
  for(const [toggle,menu] of [['taskTimeToggle','taskTimeMenu'],['taskStatusToggle','taskStatusMenu']]){
    $(menu).hidden=true;$(toggle).setAttribute('aria-expanded','false');
  }
  $('taskTimeChoices').hidden=false;$('taskCustomRange').hidden=true;
  $('taskRangeError').textContent='';
}
function toggleTaskFilterMenu(toggleId,menuId){
  const open=$(menuId).hidden;
  closeTaskFilterMenus();
  if(open){$(menuId).hidden=false;$(toggleId).setAttribute('aria-expanded','true');}
}
$('taskTimeToggle').onclick=()=>toggleTaskFilterMenu('taskTimeToggle','taskTimeMenu');
$('taskStatusToggle').onclick=()=>toggleTaskFilterMenu('taskStatusToggle','taskStatusMenu');
document.addEventListener('click',event=>{if(!event.target.closest('.task-filter-control'))closeTaskFilterMenus();});
document.addEventListener('keydown',event=>{if(event.key==='Escape')closeTaskFilterMenus();});
function updateTaskFilterSummaries(){
  const format=date=>new Intl.DateTimeFormat(lang,{day:'numeric',month:'numeric',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
  $('taskTimeValue').textContent=taskDateFilter==='custom'&&taskRange.start&&taskRange.end
    ?format(taskRange.start)+' – '+format(taskRange.end)
    :document.querySelector('.date-filter.is-active')?.textContent.trim()||'';
  $('taskStatusValue').textContent=document.querySelector('.task-status-filters .filter.is-active')?.textContent.trim()||'';
}
function updateDateFilter(){
  document.querySelectorAll('.date-filter').forEach(button=>{
    const active=button.dataset.dateFilter===taskDateFilter;
    button.classList.toggle('is-active',active);
    button.setAttribute('aria-pressed',String(active));
  });
}
document.querySelectorAll('.date-filter').forEach(button=>button.onclick=()=>{
  if(button.dataset.dateFilter==='custom'){
    $('taskTimeChoices').hidden=true;
    $('taskCustomRange').hidden=false;
    $('taskRangeStart').focus();
    return;
  }
  taskDateFilter=button.dataset.dateFilter;taskPage=1;updateDateFilter();updateTaskFilterSummaries();
  $('taskCustomRange').hidden=true;$('taskRangeError').textContent='';closeTaskFilterMenus();taskList();
});
$('taskRangeBack').onclick=()=>{$('taskCustomRange').hidden=true;$('taskTimeChoices').hidden=false;document.querySelector('[data-date-filter=custom]').focus();};
$('applyTaskRange').onclick=()=>{
  const start=$('taskRangeStart').value,end=$('taskRangeEnd').value;
  if(!start||!end||start>end){$('taskRangeError').textContent=t('invalidDateRange');return;}
  taskRange={start,end};taskDateFilter='custom';taskPage=1;
  $('taskRangeError').textContent='';updateDateFilter();updateTaskFilterSummaries();closeTaskFilterMenus();taskList();
};
document.querySelectorAll('.task-status-filters .filter').forEach(button=>button.onclick=()=>{
  taskFilter=button.dataset.filter;taskPage=1;
  document.querySelectorAll('.task-status-filters .filter').forEach(filter=>{
    const active=filter===button;filter.classList.toggle('is-active',active);filter.setAttribute('aria-pressed',String(active));
  });
  updateTaskFilterSummaries();closeTaskFilterMenus();
  taskList();
});
$('taskPrev').onclick=()=>{if(taskPage>1){taskPage--;taskList();}};
$('taskNext').onclick=()=>{taskPage++;taskList();};
function renderHome(){
  const now=new Date(Date.now()+420*60000);
  $('homeDate').textContent=new Intl.DateTimeFormat(lang,{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
  const weekday=now.getUTCDay();
  const todayRows=rows.filter(row=>row.kind==='daily'||row.kind==='weekly'&&row.days.includes(weekday)||row.kind==='course'&&reminderDay(row)===weekday).sort((a,b)=>a.time.localeCompare(b.time));
  const reminderRoot=$('todayReminders');reminderRoot.replaceChildren();
  if(!todayRows.length)hint(reminderRoot,'nothingToday');
  for(const row of todayRows.slice(0,5)){
    const card=element('a');card.className='home-line';card.href='#reminders';
    const time=element('span',row.time);time.className='line-time';
    const info=element('span');info.append(element('strong',row.kind==='course'?subject(courseFor(row)?.name||t('byCourse'),lang):t('checkIn')),element('small',label(row)));
    card.append(time,info);reminderRoot.append(card);
  }
  const urgent=tasks.filter(task=>taskTiming(task)).sort((a,b)=>a.deadline.localeCompare(b.deadline));
  const deadlineRoot=$('homeDeadlines');deadlineRoot.replaceChildren();
  for(const task of urgent.slice(0,3)){
    const card=element('button');card.type='button';card.className='home-line home-deadline';
    const mark=element('span',taskTiming(task)==='late'?t('late'):t('dueSoon'));mark.className='line-tag '+taskTiming(task);
    const info=element('span');info.append(element('strong',task.title),element('small',formatDeadline(task.deadline)));
    card.append(mark,info);card.onclick=()=>{location.hash='missions';openTask(task);};deadlineRoot.append(card);
  }
  const taskRoot=$('homeTasks');taskRoot.replaceChildren();
  const upcoming=tasks.filter(task=>!task.completed_at&&!urgent.includes(task)).sort((a,b)=>(a.deadline||'9999').localeCompare(b.deadline||'9999')).slice(0,Math.max(0,3-urgent.length));
  for(const task of upcoming){
    const card=element('div');card.className='home-line';
    const toggle=element('input');toggle.type='checkbox';toggle.setAttribute('aria-label',t('finishTask')+' '+task.title);
    const info=element('span');info.append(element('strong',task.title),element('small',formatDeadline(task.deadline)));
    toggle.onchange=async()=>{
      toggle.disabled=true;
      try{
        const saved=await api('tasks/'+task.id,'PATCH',{status:'completed'});
        task.completed_at=saved.completed_at;taskList();celebrate(saved.level_up);await refreshExp();announceBadges(saved.new_badges);
      }catch{$('status').textContent=t('failed');toggle.checked=false;toggle.disabled=false;}
    };
    card.append(toggle,info);taskRoot.append(card);
  }
  if(!urgent.length&&!upcoming.length)hint(taskRoot,tasks.length?'allCaughtUp':'nothingUrgent');
}
let timingSnapshot='';
function deadlineAlerts(){
  const alerts=tasks.filter(task=>taskTiming(task)).sort((a,b)=>a.deadline.localeCompare(b.deadline));
  const root=$('deadlineAlerts');root.replaceChildren();
  for(const task of alerts.slice(0,3)){
    const timing=taskTiming(task);
    const row=element('div'),info=element('div');
    row.className='row deadline-alert '+timing;
    info.append(element('small',t(timing)),element('strong',task.title),element('small',formatDeadline(task.deadline)));
    const view=element('button',t('reviewTask'));view.className='text-action';
    view.onclick=()=>{location.hash='missions';openTask(task);};
    row.append(info,view);root.append(row);
  }
  if(alerts.length>3){
    const more=element('a',t('moreAlerts')+' ('+(alerts.length-3)+')');more.href='#missions';root.append(more);
  }
}
function celebrate(level,reward=''){
  if(!level)return;
  $('newLevel').textContent=t('level')+' '+level;
  $('levelReward').textContent=reward;
  if(!$('levelUpDialog').open)$('levelUpDialog').showModal();
}
const checkReward=$('checkReward');
let checkRewardTimer;
function showCheckReward(points){
  clearTimeout(checkRewardTimer);
  checkReward.firstElementChild.textContent='+'+points+' EXP';
  checkReward.lastElementChild.textContent=t('checked');
  checkRewardTimer=setTimeout(()=>{
    checkReward.firstElementChild.textContent='';
    checkReward.lastElementChild.textContent='';
  },4500);
}
$('continuePlay').onclick=()=>$('levelUpDialog').close();
const alertDialog=$('reminderAlert');
let activeReminder=null;
const snoozeKey=id=>'miteoko:snooze:'+id;
function closeReminder(){
  activeReminder=null;
  if(alertDialog.open)alertDialog.close();
}
function updateReminderAlert(){
  if(!inboxOk)return;
  const now=Date.now();
  if(activeReminder!==null){
    const item=items.find(i=>i.id===activeReminder);
    if(item&&!item.checked_at&&Number(localStorage.getItem(snoozeKey(item.id)))<=now)return;
    closeReminder();
  }
  if(document.hidden||$('levelUpDialog').open)return;
  const item=items.find(item=>{
    if(item.checked_at)return false;
    const until=Number(localStorage.getItem(snoozeKey(item.id)));
    return until ? until<=now : item.due_minute*60000>=now-120000;
  });
  if(!item)return;
  activeReminder=item.id;
  $('alertMessage').textContent=notificationText(item.message,lang);
  $('alertError').textContent='';
  alertDialog.showModal();
  $('alertTitle').focus();
}
function snoozeReminder(){
  if(activeReminder===null)return;
  localStorage.setItem(snoozeKey(activeReminder),String(Date.now()+300000));
  next();
  closeReminder();
  updateReminderAlert();
}
$('alertLater').onclick=snoozeReminder;
alertDialog.oncancel=event=>{event.preventDefault();if(!$('alertCheck').disabled)snoozeReminder();};
window.addEventListener('storage',event=>{if(event.key?.startsWith('miteoko:snooze:')){next();updateReminderAlert();}});
async function confirmReminder(id){
  const saved=await api('notifications/'+id+'/check','POST',{});
  const item=items.find(i=>i.id===id);
  if(item)item.checked_at=saved.checked_at;
  localStorage.removeItem(snoozeKey(id));
  next();
  if(activeReminder===id)closeReminder();
  inbox();
  if(saved.level_up)celebrate(saved.level_up,saved.exp_delta>0?'+'+saved.exp_delta+' EXP':'');
  else if(saved.exp_delta>0)showCheckReward(saved.exp_delta);
  await refreshExp();
  announceBadges(saved.new_badges);
}
$('alertCheck').onclick=async()=>{
  $('alertCheck').disabled=$('alertLater').disabled=true;
  try{await confirmReminder(activeReminder);}
  catch{$('alertError').textContent=t('failed');}
  finally{$('alertCheck').disabled=$('alertLater').disabled=false;}
};
$('clearChecked').onclick=async()=>{
  if(!await askConfirmation(t('clearChecked'),t('clearCheckedHelp')))return;
  try{await api('notifications/checked','DELETE');items=await api('notifications');inbox();}
  catch{$('status').textContent=t('failed');}
};
function inbox(){
  $('clearChecked').hidden=!inboxOk||!items.some(item=>item.checked_at);
  $('inbox').replaceChildren();
  if(!inboxOk)hint($('inbox'),'failed');
  if(inboxOk&&!items.length&&!tasks.some(task=>taskTiming(task)))hint($('inbox'),'emptyNotifications');
  if(inboxOk&&!items.length&&!rows.length&&loaded){
    const add=element('button',t('add'));add.className='text-action';add.onclick=()=>open(null);$('inbox').append(add);
  }
  if(!inboxOk)return;
  for(const item of items){
    const line=element('div'),info=element('div');line.className=item.checked_at?'row':'row unread';
    info.append(element('strong',notificationText(item.message,lang)),element('small',formatDeadline(item.due_minute*60000)));
    const button=element('button',t(item.checked_at?'checked':'checkNotification'));
    button.type='button';button.disabled=Boolean(item.checked_at);
    button.onclick=async()=>{
      button.disabled=true;
      try{await confirmReminder(item.id);}
      catch{$('status').textContent=t('failed');button.disabled=false;}
    };
    line.append(info,button);$('inbox').append(line);
  }
  const unread=items.some(item=>!item.checked_at)||tasks.some(task=>taskTiming(task));
  $('notificationToggle').classList.toggle('has-unread',unread);
  renderHome();
}
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
function updateTheme(){
  const dark=(localStorage.getItem('miteoko-theme')??(systemTheme.matches?'dark':'light'))==='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]').content=dark?'#201e2a':'#f7f5f1';
  icon($('theme').querySelector('.menu-action-icon'),dark?'sun':'moon');
  $('theme').setAttribute('aria-pressed',String(dark));
  $('themeState').textContent=dark?t('on'):t('off');
}
$('theme').onclick=()=>{
  localStorage.setItem('miteoko-theme',document.documentElement.dataset.theme==='dark'?'light':'dark');
  updateTheme();
};
systemTheme.addEventListener('change',updateTheme);
function paint(){
  updateTheme();
  setLanguage(lang);
  document.querySelectorAll('[data-t]').forEach(n=>n.textContent=t(n.dataset.t));
  updateTaskFilterSummaries();
  document.querySelectorAll('[data-icon]').forEach(n=>icon(n,n.dataset.icon,n.dataset.label?t(n.dataset.label):null));
  document.querySelectorAll('[data-label]:not([data-icon])').forEach(n=>{n.title=t(n.dataset.label);n.setAttribute('aria-label',t(n.dataset.label));});
  $('languageFlag').textContent=lang==='vi'?'🇻🇳':'🇯🇵';
  $('languageState').textContent=t(lang==='vi'?'languageVi':'languageJa');
  showAccount();
  if(device)icon($('notify'),'check',t('enabled'));
  $('install').hidden=Boolean(installed);
  list();inbox();taskList();timetable();setCourseBusy(courseBusy);
  renderProgress();
  if(latestBadges.length)announceBadges(latestBadges);
  if($('courseEditor').open)courseLabels();
}
async function refresh(){rows=await api('reminders');loaded=true;list();}
function fields(){
  const course=$('kind').value==='course',batch=course&&(editing===null||editing==='timetable');
  $('week').hidden=$('kind').value!=='weekly';$('subject').hidden=!course||batch;$('course').required=!$('subject').hidden;
  $('courseChoices').hidden=!batch;$('timeField').hidden=batch;$('time').required=!batch;$('time').disabled=batch;
  $('lead').disabled=!batch;$('lead').required=batch;
  courseTime();
}
function open(row){
  if(reminderBusy)return;
  editing=row?.minutes_before!=null?'timetable':row?.id??null;$('title').textContent=t(row?'edit':'add');
  $('kind').parentElement.hidden=editing==='timetable';
  editingGroup=row?.group_id??null;
  const relative=relativeRows(editingGroup);
  $('lead').value=relative[0]?.minutes_before??30;
  $('courseChecks').replaceChildren();
  if(!courses.length)hint($('courseChecks'),'noCourses');
  for(const c of courses){
    const box=element('input');box.type='checkbox';box.value=c.id;
    box.checked=!relative.length||relative.some(r=>r.course_id===c.id);
    const l=element('label');l.append(box,subject(c.name,lang)+', '+day(c.weekday)+' '+c.starts);$('courseChecks').append(l);
  }
  $('kind').value=row?.kind??'daily';$('time').value=row?.time??'20:00';$('error').textContent='';
  $('week').querySelectorAll('label').forEach(n=>n.remove());
  for(const d of [1,2,3,4,5,6,0]){
    const l=element('label'),b=element('input');b.type='checkbox';b.value=d;b.checked=row?.days.includes(d)??false;
    l.append(b,day(d));$('week').append(l);
  }
  $('course').replaceChildren(...courses.map(c=>new Option(subject(c.name,lang)+', '+day(c.weekday)+' '+c.starts,c.id)));
  $('course').value=row?.course_id??courses[0]?.id??'';
  fields();$('editor').showModal();
}
function suggest(){
  const c=courses.find(c=>c.id===Number($('course').value));if(!c)return;
  const [h,m]=c.starts.split(':').map(Number),mins=Math.max(0,h*60+m-30);
  $('time').value=[Math.floor(mins/60),mins%60].map(n=>String(n).padStart(2,'0')).join(':');
  courseTime();
}
function courseTime(){
  const c=courses.find(c=>c.id===Number($('course').value));
  $('courseTime').textContent=c?t('courseTime')+': '+day(c.weekday)+' '+c.starts+'–'+c.ends:'';
}
function taskList(){
  timingSnapshot=tasks.map(task=>taskTiming(task)).join('|');
  deadlineAlerts();inbox();
  $('missionCount').textContent=tasks.filter(task=>task.completed_at).length+'/'+tasks.length+' '+t('finished');
  $('tasks').replaceChildren();
  const today=vietnamDate(Date.now()),tomorrow=vietnamDate(Date.now(),1);
  const weekday=(new Date(today+'T00:00:00Z').getUTCDay()+6)%7;
  const weekStart=vietnamDate(Date.now(),-weekday),weekEnd=vietnamDate(Date.now(),6-weekday);
  const filtered=tasks.filter(task=>{
    const status=taskFilter==='all'||(taskFilter==='late'?taskTiming(task)==='late':taskFilter==='completed'?Boolean(task.completed_at):!task.completed_at);
    const due=taskDueDate(task);
    const date=taskDateFilter==='all'||(due&&(
      taskDateFilter==='today'?due===today:
      taskDateFilter==='week'?due>=weekStart&&due<=weekEnd:
      taskDateFilter==='custom'?due>=taskRange.start&&due<=taskRange.end:false));
    return status&&date;
  }).sort((a,b)=>Boolean(a.completed_at)-Boolean(b.completed_at)||(a.deadline||'9999').localeCompare(b.deadline||'9999')||a.id-b.id);
  $('taskVisibleCount').textContent=filtered.length+' / '+tasks.length;
  const pageCount=Math.max(1,Math.ceil(filtered.length/taskPageSize));
  taskPage=Math.min(taskPage,pageCount);
  $('taskPagination').hidden=pageCount<=1;
  $('taskPageInfo').textContent=t('pageOf').replace('{page}',taskPage).replace('{total}',pageCount);
  $('taskPrev').disabled=taskPage===1;$('taskNext').disabled=taskPage===pageCount;
  if(!filtered.length)hint($('tasks'),tasks.length?'noFilteredTasks':'noTasks');
  let previousDate;
  for(const task of filtered.slice((taskPage-1)*taskPageSize,taskPage*taskPageSize)){
    const due=taskDueDate(task);
    if(due!==previousDate){
      const heading=element('h3',!due?t('noDeadline'):due===today?t('today'):due===tomorrow?t('tomorrow'):
        new Intl.DateTimeFormat(lang,{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(due+'T00:00:00Z')));
      heading.className='task-date-heading';$('tasks').append(heading);previousDate=due;
    }
    const line=element('div'),info=element('span');line.className='row';
    line.classList.add('task-row');
    line.classList.toggle('is-done',Boolean(task.completed_at));
    const timing=taskTiming(task);
    line.classList.toggle('late',timing==='late');
    info.append(element('strong',task.title),element('small',(timing==='late'?t('late')+' • ':'')+formatDeadline(task.deadline)));
    const toggle=element('input');toggle.type='checkbox';toggle.id='task-check-'+task.id;
    toggle.checked=Boolean(task.completed_at);
    toggle.setAttribute('aria-label',t(task.completed_at?'reopenTask':'finishTask')+' '+task.title);
    const hitArea=element('label');hitArea.className='task-hit';hitArea.htmlFor=toggle.id;
    hitArea.append(toggle,info);
    toggle.onchange=async()=>{
      const restoreFocus=document.activeElement===toggle;
      toggle.disabled=true;
      try{
        const saved=await api('tasks/'+task.id,'PATCH',{status:task.completed_at?'pending':'completed'});
        task.completed_at=saved.completed_at;taskList();
        if(restoreFocus)$(toggle.id)?.focus({preventScroll:true});
        celebrate(saved.level_up);
        $('taskFeedback').textContent=t(task.completed_at?'earned':'revoked')+(saved.exp_delta?' '+(saved.exp_delta>0?'+':'')+saved.exp_delta+' EXP':'');await refreshExp();
        announceBadges(saved.new_badges);
      }catch{$('status').textContent=t('failed');toggle.checked=Boolean(task.completed_at);toggle.disabled=false;}
    };
    const actions=element('div');actions.className='actions';
    actions.append(action('edit',t('editTask')+' '+task.title,()=>openTask(task)));
    actions.append(action('remove',t('removeTask')+' '+task.title,async()=>{
      if(!await askConfirmation(t('removeTask'),t('removeConfirm')+' '+task.title))return;
      try{await api('tasks/'+task.id,'DELETE');await refreshTasks();$('taskFeedback').textContent='';}
      catch{$('status').textContent=t('failed');}
    }));
    line.append(hitArea,actions);$('tasks').append(line);
  }
  renderHome();
}
async function refreshTasks(){tasks=await api('tasks');taskList();}
let selectedDay='';
function renderCalendar(){
  const grid=$('activityGrid'),detail=$('activityDetail');
  grid.replaceChildren();detail.textContent='';
  if(!progress?.today)return;
  const start=Date.parse(progress.current_week)-77*86400000;
  const activity=new Map(progress.activity.map(row=>[row.date,row]));
  const first=new Date(start).toISOString().slice(0,10);
  if(selectedDay<first || selectedDay>progress.today)selectedDay=progress.today;
  const dates=new Intl.DateTimeFormat(lang,{weekday:'long',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const months=new Intl.DateTimeFormat(lang,{month:'numeric',timeZone:'UTC'});
  function select(button,key,date,row){
    grid.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed','false');
    button.setAttribute('aria-pressed','true');selectedDay=key;
    const metrics=element('dl');
    for(const [name,value] of [[t('dailyTasks'),row?.tasks??0],[t('dailyChecks'),row?.checks??0]]){
      metrics.append(element('dt',name),element('dd',String(value)));
    }
    detail.replaceChildren(element('h3',dates.format(date)),element('strong',(row?.points??0)+' EXP'),metrics);
  }
  for(let i=0;i<84;i++){
    const date=new Date(start+i*86400000),key=date.toISOString().slice(0,10);
    const column=2+Math.floor(i/7),weekday=i%7;
    if(!weekday && (!i || date.getUTCDate()<=7)){
      const month=element('small',months.format(date));month.style.gridArea='1 / '+column;grid.append(month);
    }
    if(i<7){
      const name=element('small',day((weekday+1)%7));name.style.gridArea=(weekday+2)+' / 1';grid.append(name);
    }
    const row=activity.get(key),count=(row?.tasks??0)+(row?.checks??0);
    const button=element('button');button.type='button';button.className='activity-day';
    button.style.gridArea=(weekday+2)+' / '+column;button.dataset.count=Math.min(count,4);
    const label=dates.format(date)+': '+(row?.tasks??0)+' '+t('tasksDone')+', '+(row?.checks??0)+' '+t('checksDone')+', '+(row?.points??0)+' EXP';
    button.disabled=key>progress.today;button.title=label;button.setAttribute('aria-label',label);
    button.setAttribute('aria-pressed','false');button.onclick=()=>select(button,key,date,row);grid.append(button);
    if(key===selectedDay)select(button,key,date,row);
  }
}
function announceBadges(codes=[]){
  latestBadges=codes;
  const names=codes.map(code=>progress?.badges?.find(badge=>badge.code===code)?.name[lang]).filter(Boolean);
  if(!names.length)return;
  $('badgeNotice').textContent=t('badgeUnlocked').replace('{names}',names.join(' · '));
  $('badgeNotice').hidden=false;
  clearTimeout(announceBadges.timer);
  announceBadges.timer=setTimeout(()=>$('badgeNotice').hidden=true,6000);
}
function renderBadges(){
  const badges=progress?.badges;
  $('badges').replaceChildren();
  $('badgesCount').textContent=badges?t('badgesCount').replace('{n}',badges.filter(b=>b.earned_at).length).replace('{total}',badges.length):'';
  $('badgesStatus').textContent=badges?'':t(progressLoading?'badgeLoading':'badgeLoadError');
  $('retryBadges').hidden=Boolean(badges)||progressLoading;
  if(!badges)return;
  for(const badge of badges){
    const row=element('li');row.className='badge-item';row.dataset.earned=String(Boolean(badge.earned_at));
    const button=element('button');button.type='button';button.className='badge-tile';
    button.setAttribute('aria-label',badge.name[lang]+', '+t(badge.earned_at?'badgeOpened':'badgeLocked'));
    const art=element('span');art.className='badge-visual';
    const mark=element('span');mark.className='badge-mark';icon(mark,badge.code);
    art.append(mark);
    const title=element('strong',badge.name[lang]);title.className='badge-name';
    const status=element('small',badge.earned_at?t('badgeOpened'):badge.progress+'/'+badge.target);
    const track=element('progress');track.className='badge-tile-progress';track.max=badge.target;track.value=badge.progress;
    button.append(art,title,status,track);
    button.onclick=()=>openBadgeDetail(badge);
    row.append(button);$('badges').append(row);
  }
  if($('badgeDialog').open){
    const active=badges.find(badge=>badge.code===activeBadgeCode);
    if(active)fillBadgeDetail(active);
  }
}
let activeBadgeCode=null;
function fillBadgeDetail(badge){
  $('badgeDialog').dataset.earned=String(Boolean(badge.earned_at));
  $('badgeDialogState').textContent=t(badge.earned_at?'badgeOpened':'badgeLocked');
  icon($('badgeDialogIcon'),badge.code);
  $('badgeDialogTitle').textContent=badge.name[lang];
  $('badgeDialogDescription').textContent=badge.description[lang];
  $('badgeDialogCount').textContent=badge.progress+'/'+badge.target;
  $('badgeDialogBar').max=badge.target;
  $('badgeDialogBar').value=badge.progress;
  const date=badge.earned_at?new Intl.DateTimeFormat(lang,{year:'numeric',month:'short',day:'numeric',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(badge.earned_at)):'';
  $('badgeDialogDate').textContent=date?t('badgeEarned').replace('{date}',date):'';
}
function openBadgeDetail(badge){
  activeBadgeCode=badge.code;
  fillBadgeDetail(badge);
  if(!$('badgeDialog').open)$('badgeDialog').showModal();
}
$('closeBadgeDialog').onclick=()=>$('badgeDialog').close();
$('badgeDialog').addEventListener('close',()=>{activeBadgeCode=null;});
$('retryBadges').onclick=()=>refreshExp();
function renderProgress(){
  renderBadges();
  $('expTotal').value=progress?.total_exp??'…';
  $('sealLevel').textContent=progress?.level??'…';
  $('levelBar').value=(progress?.total_exp??0)%100;
  $('levelBar').setAttribute('aria-label',t('levelProgress'));
  $('levelCaption').textContent=progress?(100-$('levelBar').value)+' '+t('toNext')+' '+(progress.level+1):'';
  $('homeLevel').textContent='Lv '+(progress?.level??'…');
  $('homeExp').textContent=(progress?.total_exp??'…')+' EXP';
  $('homeLevelBar').value=(progress?.total_exp??0)%100;
  const weeks=progress?.weekly_levels??[];
  const current=weeks.find(week=>week.week_start===progress?.current_week);
  renderCalendar();
  $('weekSummary').textContent=current?t('weekActive').replace('{n}',current.days.filter(Boolean).length):'';
}
async function refreshExp(){
  progressLoading=true;$('retryBadges').disabled=true;
  try{progress=await api('levels');}catch{progress=null;$('status').textContent=t('failed');}
  finally{progressLoading=false;$('retryBadges').disabled=false;}
  renderProgress();
}
function formatDeadline(value){
  return value?new Date(value).toLocaleString(lang,{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short',hourCycle:'h23'}):t('noDeadline');
}
function setDeadline(id,value){
  const [date,time]=value.split('T');
  $(id).value=date;
  $(id+'Time').value=time||'23:59';
  $(id+'Time').disabled=!date;
}
function deadlineValue(id){
  return $(id).value ? $(id).value+'T'+($(id+'Time').value||'23:59') : '';
}
document.querySelectorAll('.clock-input').forEach(input=>{
  input.addEventListener('input',()=>{
    if(/^\d{4}$/.test(input.value))input.value=input.value.slice(0,2)+':'+input.value.slice(2);
  });
});
$('taskDeadline').addEventListener('input',()=>{$('taskDeadlineTime').disabled=!$('taskDeadline').value;});
function showView(){
  const views=[...document.querySelectorAll('.view')];
  const current=views.find(view=>'#'+view.id===location.hash)??(location.hash==='#schedule'?$('reminders'):views[0]);
  views.forEach(view=>view.hidden=view!==current);
  document.querySelectorAll('.views a').forEach(a=>{
    if(a.hash==='#'+current.id)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  if(current.id==='growth'){
    latestBadges=[];$('badgeNotice').hidden=true;refreshExp();
  }
  if(current.id==='reminders')selectReminderTab(location.hash==='#schedule'?'schedule':'reminder');
  window.scrollTo(0,0);
}
function selectReminderTab(which){
  const schedule=which==='schedule';
  $('reminderPanel').hidden=schedule;
  $('schedulePanel').hidden=!schedule;
  for(const [id,active] of [['reminderTab',!schedule],['scheduleTab',schedule]]){
    const button=$(id);button.classList.toggle('is-active',active);button.setAttribute('aria-selected',String(active));
  }
}
$('reminderTab').onclick=()=>selectReminderTab('reminder');
$('scheduleTab').onclick=()=>selectReminderTab('schedule');
window.addEventListener('hashchange',showView);
function openTask(task){
  taskEditing=task?.id??null;
  $('taskHeading').textContent=t(task?'editTask':'newTask');
  $('taskTitle').value=task?.title??'';
  setDeadline('taskDeadline',task?.deadline?new Date(Date.parse(task.deadline)+420*60000).toISOString().slice(0,16):'');
  $('taskCourse').replaceChildren(new Option(t('none'),''),...courses.map(c=>new Option(subject(c.name,lang),c.id)));
  $('taskCourse').value=task?.course_id??'';$('taskNote').value=task?.note??'';
  $('taskError').textContent='';$('taskEditor').showModal();$('taskTitle').focus();
}
for(const button of document.querySelectorAll('.new-task-button'))button.onclick=()=>openTask(null);

$('cancelTask').onclick=()=>$('taskEditor').close();
$('taskForm').onsubmit=async e=>{
  e.preventDefault();$('saveTask').disabled=true;
  try{
    await api(taskEditing?'tasks/'+taskEditing:'tasks',taskEditing?'PUT':'POST',{
      title:$('taskTitle').value,deadline:$('taskDeadline').value?deadlineValue('taskDeadline')+':00+07:00':null,
      course_id:$('taskCourse').value?Number($('taskCourse').value):null,note:$('taskNote').value
    });
    $('taskEditor').close();await refreshTasks();
  }catch{$('taskError').textContent=t('failed');}finally{$('saveTask').disabled=false;}
};
$('kind').onchange=()=>{fields();if(!$('subject').hidden)suggest();};
$('course').onchange=suggest;$('add').onclick=()=>open(null);$('cancel').onclick=()=>{if(!reminderBusy)$('editor').close();};
$('editor').addEventListener('cancel',event=>{if(reminderBusy)event.preventDefault();});
$('form').onsubmit=async e=>{
  e.preventDefault();
  if(reminderBusy)return;
  const days=[...$('week').querySelectorAll('input:checked')].map(b=>Number(b.value));
  if($('kind').value==='weekly'&&!days.length){$('error').textContent=t('dayError');return;}
  const batch=!$('courseChoices').hidden;
  const selected=[...$('courseChecks').querySelectorAll('input:checked')].map(b=>Number(b.value));
  if(batch&&!selected.length&&!editingGroup){$('error').textContent=t(courses.length?'chooseOne':'noCourses');return;}
  const controls=[...$('form').elements];reminderBusy=true;
  controls.forEach(control=>control.disabled=true);
  try{
    if(batch)await api(editingGroup?'timetable-reminders/'+editingGroup:'timetable-reminders',editingGroup?'PUT':'POST',{course_ids:selected,minutes_before:Number($('lead').value)});
    else await api(editing?'reminders/'+editing:'reminders',editing?'PUT':'POST',{kind:$('kind').value,time:$('time').value,course_id:Number($('course').value),days});
    $('editor').close();await refresh();
  }catch(error){($('editor').open?$('error'):$('status')).textContent=t(error.code==='duplicateReminder'?'duplicateReminder':'failed');}finally{reminderBusy=false;controls.forEach(control=>control.disabled=false);}
};
function guide(title,keys){
  $('guideTitle').textContent=t(title);$('steps').replaceChildren(...keys.map((key,i)=>{
    const row=element('div');row.className='step';row.append(element('b',String(i+1)),element('p',t(key)));return row;
  }));
  $('guide').showModal();
}
$('help').onclick=()=>guide('guide',['purpose','installGuide','android','pushHelp','usage','editHelp','checkHelp']);
for(const button of document.querySelectorAll('.exp-help'))
  button.onclick=()=>guide('expRules',['ruleOnTime','ruleLate','ruleCheck','ruleUndo','ruleLevel']);
$('closeGuide').onclick=()=>$('guide').close();
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();promptInstall=e;});
window.addEventListener('appinstalled',()=>{installed=true;paint();});
$('install').onclick=async()=>{
  if(promptInstall){const p=promptInstall;promptInstall=null;await p.prompt();}
  else guide('install',['installGuide','android','pushHelp']);
};
async function syncDevice(subscription){await api('push/devices','POST',{subscription,lang});device=subscription;icon($('notify'),'check',t('enabled'));}
$('languageToggle').onclick=async()=>{
  setLanguage(lang==='vi'?'ja':'vi');$('status').textContent='';paint();
  if(device)try{await syncDevice(device);}catch{$('status').textContent=t('pushFailed');}
};
for(const id of ['status','taskFeedback','courseStatus']){
  const node=$(id);let timer;
  new MutationObserver(()=>{
    clearTimeout(timer);
    if(node.textContent.trim())timer=setTimeout(()=>node.textContent='',5000);
  }).observe(node,{childList:true,characterData:true,subtree:true});
}
$('notify').onclick=async()=>{
  if(device){$('status').textContent=t('enabled');return;}
  if(!pushRegistration||!('PushManager' in window)||!('Notification' in window)){guide('enable',['installGuide','android','pushHelp']);return;}
  $('notify').disabled=true;
  try{
    if(await Notification.requestPermission()!=='granted'){$('status').textContent=t('denied');return;}
    const registration=await pushRegistration;
    if(!registration){$('status').textContent=t('pushFailed');return;}
    const {key}=await api('push/key');
    const applicationServerKey=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    await syncDevice(await registration.pushManager.getSubscription()??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey}));
    $('status').textContent=t('enabled');
  }catch{$('status').textContent=t('pushFailed');}
  finally{$('notify').disabled=false;}
};
async function poll(){
  try{const data=await api('notifications');const changed=!inboxOk||JSON.stringify(data)!==JSON.stringify(items);inboxOk=true;items=data;if(changed)inbox();updateReminderAlert();}
  catch{inboxOk=false;inbox();}
  if(timingSnapshot!==tasks.map(task=>taskTiming(task)).join('|'))taskList();
  next();setTimeout(poll,5000);
}
paint();
showView();
try{account=await api('auth/session');showAccount();}catch{$('status').textContent=t('failed');}
if(new URL(location.href).searchParams.get('auth')==='error'){$('status').textContent=t('googleError');history.replaceState(null,'',location.pathname+location.hash);}
try{courses=await api('courses');coursesLoaded=true;timetable();setCourseBusy(false);await refresh();await refreshTasks();await refreshExp();}catch{$('status').textContent=t('failed');}
poll();
if(pushRegistration){
  try{const registration=await pushRegistration;
    const existing=await registration?.pushManager?.getSubscription();if(existing)await syncDevice(existing);
  }catch{$('status').textContent=t('pushFailed');}
}
