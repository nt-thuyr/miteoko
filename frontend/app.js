import {lang,setLanguage,t,day,icon,element} from './ui.js';
import {subject,notificationText} from './notification-text.js';
const $=id=>document.getElementById(id);
let tasks=[],taskEditing=null;
let courseDeleting=null,courseEditing=null,courseVersion=null,coursesLoaded=false,courseBusy=false,reminderBusy=false;
let courses=[],rows=[],items=[],editing=null,promptInstall,device,registration,inboxOk=true,loaded=false;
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
      if(row.kind==='weekly'&&!row.days.includes(weekday) || row.kind==='course'&&courseFor(row)?.weekday!==weekday)continue;
      const [h,m]=row.time.split(':').map(Number);
      const at=midnight+offset*86400000+(h*60+m)*60000;
      if(at>=now && (!best||at<best.at))best={row,at,offset,weekday,h,m};
    }
    if(best)break;
  }
  $('nextTime').textContent=best?best.row.time:t('noNext');
  if(best){
    const when=best.offset<2?t(best.offset?'tomorrow':'today'):day(best.weekday);
    const course=courseFor(best.row);
    $('nextDesc').textContent=course?when+', '+subject(course.name,lang):when;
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
function list(){
  $('list').replaceChildren();
  if(!rows.length)hint($('list'),loaded?'noList':'failed');
  for(const row of rows){
    const line=element('div'),info=element('div'),actions=element('div');
    line.className='row';actions.className='actions';
    info.append(element('strong',row.time),element('small',label(row)));
    actions.append(action('edit',t('edit')+' '+row.time,()=>open(row)),action('remove',t('remove')+' '+row.time,async()=>{
      if(!confirm(t('deleted')+' '+row.time+', '+label(row)))return;
      try{await api('reminders/'+row.id,'DELETE');await refresh();}catch{$('status').textContent=t('failed');}
    }));
    line.append(info,actions);$('list').append(line);
  }
  next();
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
    $('courseEditor').close();timetable();list();$('courseStatus').textContent=t('courseSaved');
  }catch(error){$('courseError').textContent=courseErrorMessage(error);}
  finally{setCourseBusy(false);if(!$('courseEditor').open)$('addCourse').focus();else $('saveCourse').focus();}
};
function inbox(){
  $('inbox').replaceChildren();
  if(!inboxOk||!items.length)hint($('inbox'),inboxOk?'noInbox':'failed');
  if(!inboxOk)return;
  for(const item of items){
    const line=element('div'),info=element('div');line.className='row';
    info.append(element('strong',notificationText(item.message,lang)),element('small',new Date(item.due_minute*60000).toLocaleString(lang,{timeZone:'Asia/Ho_Chi_Minh'})));
    const button=element('button',t(item.checked_at?'checked':'checkNotification'));
    button.type='button';button.disabled=Boolean(item.checked_at);
    button.onclick=async()=>{
      button.disabled=true;
      try{const saved=await api('notifications/'+item.id+'/check','POST',{});item.checked_at=saved.checked_at;inbox();}
      catch{$('status').textContent=t('failed');button.disabled=false;}
    };
    line.append(info,button);$('inbox').append(line);
  }
}
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
function updateTheme(){
  const dark=(localStorage.getItem('miteoko-theme')??(systemTheme.matches?'dark':'light'))==='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]').content=dark?'#162521':'#f8f6ef';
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
  if($('courseEditor').open)courseLabels();
}
async function refresh(){rows=await api('reminders');loaded=true;list();}
function fields(){
  $('week').hidden=$('kind').value!=='weekly';$('subject').hidden=$('kind').value!=='course';$('course').required=!$('subject').hidden;
  courseTime();
}
function open(row){
  if(reminderBusy)return;
  editing=row?.id??null;$('title').textContent=t(row?'edit':'add');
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
  $('tasks').replaceChildren();
  if(!tasks.length)hint($('tasks'),'noTasks');
  for(const task of tasks){
    const line=element('div'),info=element('div');line.className='row';
    info.append(element('strong',task.title),element('small',new Date(task.deadline).toLocaleString(lang,{timeZone:'Asia/Ho_Chi_Minh'})+' · '+t(task.completed_at?'completed':'pending')));
    line.append(info,action('edit',t('saveTask'),()=>openTask(task)));$('tasks').append(line);
  }
}
async function refreshTasks(){tasks=await api('tasks');taskList();}
function openTask(task){
  taskEditing=task?.id??null;
  $('taskTitle').value=task?.title??'';
  $('taskDeadline').value=task?new Date(Date.parse(task.deadline)+420*60000).toISOString().slice(0,16):'';
  $('taskCourse').replaceChildren(new Option(t('none'),''),...courses.map(c=>new Option(subject(c.name,lang),c.id)));
  $('taskCourse').value=task?.course_id??'';$('taskNote').value=task?.note??'';
  $('taskError').textContent='';$('taskEditor').showModal();
}
$('addTask').onclick=()=>openTask(null);
$('cancelTask').onclick=()=>$('taskEditor').close();
$('taskForm').onsubmit=async e=>{
  e.preventDefault();$('saveTask').disabled=true;
  try{
    await api(taskEditing?'tasks/'+taskEditing:'tasks',taskEditing?'PUT':'POST',{
      title:$('taskTitle').value,deadline:$('taskDeadline').value+':00+07:00',
      course_id:$('taskCourse').value?Number($('taskCourse').value):null,note:$('taskNote').value
    });
    $('taskEditor').close();await refreshTasks();
  }catch{$('taskError').textContent=t('failed');}finally{$('saveTask').disabled=false;}
};
$('kind').onchange=()=>{fields();if($('kind').value==='course')suggest();};
$('course').onchange=suggest;$('add').onclick=()=>open(null);$('cancel').onclick=()=>{if(!reminderBusy)$('editor').close();};
$('editor').addEventListener('cancel',event=>{if(reminderBusy)event.preventDefault();});
$('form').onsubmit=async e=>{
  e.preventDefault();
  if(reminderBusy)return;
  const days=[...$('week').querySelectorAll('input:checked')].map(b=>Number(b.value));
  if($('kind').value==='weekly'&&!days.length){$('error').textContent=t('dayError');return;}
  const controls=[...$('form').elements];reminderBusy=true;
  controls.forEach(control=>control.disabled=true);
  try{
    await api(editing?'reminders/'+editing:'reminders',editing?'PUT':'POST',{kind:$('kind').value,time:$('time').value,course_id:Number($('course').value),days});
    $('editor').close();await refresh();
  }catch{($('editor').open?$('error'):$('status')).textContent=t('failed');}finally{reminderBusy=false;controls.forEach(control=>control.disabled=false);}
};
function guide(title,keys){
  $('guideTitle').textContent=t(title);$('steps').replaceChildren(...keys.map((key,i)=>{
    const row=element('div');row.className='step';row.append(element('b',String(i+1)),element('p',t(key)));return row;
  }));
  $('guide').showModal();
}
$('help').onclick=()=>guide('guide',['purpose','installGuide','android','pushHelp','usage','editHelp']);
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
  if(!registration||!('PushManager' in window)||!('Notification' in window)){guide('enable',['installGuide','android','pushHelp']);return;}
  try{
    if(await Notification.requestPermission()!=='granted'){$('status').textContent=t('denied');return;}
    const {key}=await api('push/key');
    const applicationServerKey=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    await syncDevice(await registration.pushManager.getSubscription()??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey}));
    $('status').textContent=t('enabled');
  }catch{$('status').textContent=t('pushFailed');}
};
async function poll(){
  try{const data=await api('notifications');const changed=!inboxOk||JSON.stringify(data)!==JSON.stringify(items);inboxOk=true;items=data;if(changed)inbox();}
  catch{inboxOk=false;inbox();}
  next();setTimeout(poll,5000);
}
paint();
try{courses=await api('courses');coursesLoaded=true;timetable();setCourseBusy(false);await refresh();await refreshTasks();}catch{$('status').textContent=t('failed');}
poll();
if('serviceWorker' in navigator){
  try{await navigator.serviceWorker.register('/sw.js',{type:'module'});registration=await navigator.serviceWorker.ready;
    const existing=await registration.pushManager?.getSubscription();if(existing)await syncDevice(existing);
  }catch{$('status').textContent=t('pushFailed');}
}
