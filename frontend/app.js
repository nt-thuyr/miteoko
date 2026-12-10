import {lang,setLanguage,t,day,icon,element} from './ui.js';
import {subject,notificationText} from './notification-text.js';
const $=id=>document.getElementById(id);
let tasks=[],taskEditing=null,progress=null;
let courseDeleting=null,courseEditing=null,courseVersion=null,coursesLoaded=false,courseBusy=false,reminderBusy=false;
let courses=[],rows=[],items=[],editing=null,promptInstall,device,inboxOk=true,loaded=false;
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
    info.append(element('strong',title),element('small',grouped?t('byCourse'):label(row)));
    if(grouped)for(const r of relative){
      const c=courseFor(r);
      if(c)info.append(element('small',subject(c.name,lang)+', '+day(reminderDay(r))+' '+r.time));
    }
    actions.append(action('edit',t('edit')+' '+title,()=>open(row)),action('remove',t('remove')+' '+title,async()=>{
      if(!await askConfirmation(t('remove'),t('deleted')+' '+title))return;
      try{if(grouped)await api('timetable-reminders/'+row.group_id,'PUT',{course_ids:[],minutes_before:0});
        else await api('reminders/'+row.id,'DELETE');await refresh();}catch{$('status').textContent=t('failed');}
    }));
    line.append(info,actions);$('list').append(line);
  }
  next();inbox();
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
      info.append(element('strong',subject(c.name,lang)),element('small',c.starts+' – '+c.ends));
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
}
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
function updateTheme(){
  const dark=(localStorage.getItem('miteoko-theme')??(systemTheme.matches?'dark':'light'))==='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]').content=dark?'#101524':'#f8f6ef';
  icon($('theme'),dark?'sun':'moon',t('dark'));
  $('theme').setAttribute('aria-pressed',String(dark));
}
$('theme').onclick=()=>{
  localStorage.setItem('miteoko-theme',document.documentElement.dataset.theme==='dark'?'light':'dark');
  updateTheme();
};
systemTheme.addEventListener('change',updateTheme);
function paint(){
  updateTheme();
  setLanguage(lang);$('lang').value=lang;
  document.querySelectorAll('[data-t]').forEach(n=>n.textContent=t(n.dataset.t));
  document.querySelectorAll('[data-icon]').forEach(n=>icon(n,n.dataset.icon,n.dataset.label?t(n.dataset.label):null));
  if(device)icon($('notify'),'check',t('enabled'));
  if(installed){document.querySelector('.install').hidden=true;}
  list();inbox();taskList();timetable();setCourseBusy(courseBusy);
  renderProgress();quickFields();
  $('quickTitle').placeholder=t('quickHint');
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
  $('clearDone').hidden=!tasks.some(task=>task.completed_at);
  $('missionCount').textContent=tasks.filter(task=>task.completed_at).length+'/'+tasks.length+' '+t('finished');
  $('tasks').replaceChildren();
  if(!tasks.length)hint($('tasks'),'noTasks');
  for(const task of [...tasks].sort((a,b)=>Boolean(a.completed_at)-Boolean(b.completed_at))){
    const line=element('div'),info=element('span');line.className='row';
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
}
$('clearDone').onclick=async()=>{
  if(!await askConfirmation(t('clearDone'),t('clearConfirm')))return;
  $('clearDone').disabled=true;
  try{await api('tasks/completed','DELETE');await refreshTasks();$('taskFeedback').textContent='';}
  catch{$('status').textContent=t('failed');}finally{$('clearDone').disabled=false;}
};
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
function renderProgress(){
  $('expTotal').value=progress?.total_exp??'…';
  $('sealLevel').textContent=progress?.level??'…';
  $('levelBar').value=(progress?.total_exp??0)%100;
  $('levelBar').setAttribute('aria-label',t('levelProgress'));
  $('levelCaption').textContent=progress?(100-$('levelBar').value)+' '+t('toNext')+' '+(progress.level+1):'';
  const weeks=progress?.weekly_levels??[];
  const current=weeks.find(week=>week.week_start===progress?.current_week);
  renderCalendar();
  const summary=week=>[week.days.filter(Boolean).length+'/7 '+t('activeDays'),week.tasks+' '+t('tasksDone'),week.checks+' '+t('checksDone')].join(', ');
  $('weekSummary').textContent=current?t('weekActive').replace('{n}',current.days.filter(Boolean).length):'';
  const past=weeks.filter(week=>week.week_start<progress.current_week).reverse();
  $('weeks').replaceChildren(...past.map(week=>{
    const date=new Date(week.week_start+'T00:00:00+07:00').toLocaleDateString(lang,{year:'numeric',month:'short',day:'numeric',timeZone:'Asia/Ho_Chi_Minh'});
    const li=element('li'),detail=element('div');
    detail.append(element('strong',t('weekOf')+' '+date),element('small',summary(week)));
    const score=element('div');score.append(element('strong','+'+week.points+' EXP'),element('small',t('level')+' '+week.level));
    li.append(detail,score);return li;
  }));
  if(progress&&!past.length)$('weeks').append(element('li',t('firstWeek')));
}
async function refreshExp(){
  try{progress=await api('levels');}catch{progress=null;$('status').textContent=t('failed');}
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
for(const id of ['quickDeadline','taskDeadline']){
  $(id).addEventListener('input',()=>{$(id+'Time').disabled=!$(id).value;});
}
function defaultDeadline(){
  return new Date(Date.now()+(24*60+420)*60000).toISOString().slice(0,10)+'T23:59';
}
function quickFields(){
  const selected=$('quickCourse').value;
  $('quickCourse').replaceChildren(new Option(t('none'),''),...courses.map(c=>new Option(subject(c.name,lang),c.id)));
  $('quickCourse').value=selected;
  const value=deadlineValue('quickDeadline');
  if(!value){$('quickDue').textContent=t('noDeadline');return;}
  const [date,time]=value.split('T');
  const today=new Date(Date.now()+420*60000).toISOString().slice(0,10);
  const tomorrow=defaultDeadline().slice(0,10);
  const when=date===today?t('today'):date===tomorrow?t('tomorrow'):
    new Intl.DateTimeFormat(lang,{dateStyle:'long',timeZone:'UTC'}).format(new Date(date+'T00:00:00Z'));
  $('quickDue').textContent=t('quickDueTime').replace('{day}',when).replace('{time}',time);
}
setDeadline('quickDeadline',defaultDeadline());
$('quickDeadline').oninput=$('quickDeadlineTime').oninput=quickFields;
$('quickTask').onsubmit=async event=>{
  event.preventDefault();const button=$('quickTask').querySelector('button');
  if(button.disabled)return;
  if(!$('quickTitle').value.trim()){ $('quickTitle').focus();return; }
  button.disabled=true;$('quickError').textContent='';
  try{
    const deadline=deadlineValue('quickDeadline');
    await api('tasks','POST',{title:$('quickTitle').value,deadline:deadline?deadline+':00+07:00':null,
      course_id:Number($('quickCourse').value)||null,note:$('quickNote').value});
    $('quickTask').reset();setDeadline('quickDeadline',defaultDeadline());$('quickOptions').open=false;quickFields();
    await refreshTasks();$('quickTitle').focus();$('taskFeedback').textContent='';
  }catch{$('quickError').textContent=t('failed');}finally{button.disabled=false;}
};
function showView(){
  const views=[...document.querySelectorAll('.view')];
  const current=views.find(view=>'#'+view.id===location.hash)??views[0];
  views.forEach(view=>view.hidden=view!==current);
  document.querySelectorAll('.views a').forEach(a=>{
    if(a.hash==='#'+current.id)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  if(current.id==='growth')refreshExp();
  if(current.id==='missions')quickFields();
  window.scrollTo(0,0);
}
window.addEventListener('hashchange',showView);
function openTask(task){
  taskEditing=task?.id??null;
  $('taskTitle').value=task?.title??'';
  setDeadline('taskDeadline',task?.deadline?new Date(Date.parse(task.deadline)+420*60000).toISOString().slice(0,16):'');
  $('taskCourse').replaceChildren(new Option(t('none'),''),...courses.map(c=>new Option(subject(c.name,lang),c.id)));
  $('taskCourse').value=task?.course_id??'';$('taskNote').value=task?.note??'';
  $('taskError').textContent='';$('taskEditor').showModal();
}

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
$('lang').onchange=async()=>{setLanguage($('lang').value);$('status').textContent='';paint();if(device)try{await syncDevice(device);}catch{$('status').textContent=t('pushFailed');}};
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
try{courses=await api('courses');coursesLoaded=true;timetable();setCourseBusy(false);quickFields();await refresh();await refreshTasks();}catch{$('status').textContent=t('failed');}
poll();
if(pushRegistration){
  try{const registration=await pushRegistration;
    const existing=await registration?.pushManager?.getSubscription();if(existing)await syncDevice(existing);
  }catch{$('status').textContent=t('pushFailed');}
}
