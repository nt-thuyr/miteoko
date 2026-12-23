import {appleMobile,standalone,bindInstall,installSteps,lang,setLanguage,toggleLanguage,paintLanguageToggle,t,day,icon,element} from './ui.js';
import {subject,notificationText} from './notification-text.js';
import {bindTheme} from './theme.js';
import {playFireworks} from './celebration.js';
import {courseMeetsInWeek,courseMeetsOnDate,coursesOverlap,dateAfter,dayMs,mondayOf,isEveReminder,reminderDay} from './course-calendar.js';
import {parseTimetable} from './timetable-import.js';
import {branchExp,treeArt,weekLayout,playNature,forestWeeks,weeksPerTree} from './forest.js';
const $=id=>document.getElementById(id);
const gardenRoute=location.pathname==='/dev'||location.pathname==='/dev/';
const sampleMode=gardenRoute&&new URLSearchParams(location.search).get('account')==='demo';
const demoMode=gardenRoute&&!sampleMode;
let use12Hours=localStorage.getItem('miteoko-hour-format')==='12';
let tasks=[],taskEditing=null,progress=null;
let progressLoading=true;
let courseDeleting=null,courseEditing=null,courseVersion=null,coursesLoaded=false,courseBusy=false,reminderBusy=false;
let courses=[],rows=[],items=[],editing=null,device,reminderPollOk=true,loaded=false;
let account=null,starting=true,tasksLoaded=false;
function showAccount(){
  const authenticated=Boolean(account?.authenticated);
  $('googleLogin').hidden=demoMode||authenticated;
  $('googleLogin').setAttribute('aria-disabled',String(!account?.google_available));
  $('googleLogin').title=account?.google_available?'':t('googleUnavailable');
  $('googleLogout').hidden=!authenticated;
  $('guestLanding').hidden=authenticated;
  const name=authenticated?(account.name||t('accountSaved')):t('guest');
  $('accountName').textContent=name;
  $('accountAvatar').textContent=authenticated?(Array.from(name.trim())[0]?.toLocaleUpperCase()||'G'):'G';
  $('accountAvatar').setAttribute('aria-label',name);
}
$('googleLogin').onclick=event=>{if(!account?.google_available){event.preventDefault();$('status').textContent=t('googleUnavailable');}};
document.addEventListener('click',event=>{if(!$('accountMenu').contains(event.target))$('accountMenu').open=false;});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&$('accountMenu').open)closeAccountMenu();});
$('googleLogout').onclick=async()=>{try{await api('auth/logout','POST');location.replace('/');}catch{$('status').textContent=t('failed');}};
const pushRegistration=!demoMode&&'serviceWorker' in navigator
  ? navigator.serviceWorker.register('/sw.js',{type:'module',scope:sampleMode?'/dev':'/'}).then(async registration=>{
      // A root worker may already control this page while the demo worker installs.
      if(!registration.active){
        const worker=registration.installing??registration.waiting;
        if(!worker)return null;
        await new Promise(resolve=>{
          const check=()=>{
            if(worker.state==='activated'||worker.state==='redundant'){
              worker.removeEventListener('statechange',check);
              resolve();
            }
          };
          worker.addEventListener('statechange',check);
          check();
        });
      }
      return registration.active?registration:null;
    }).catch(()=>null)
  : null;
const installation=bindInstall($('install'));
const supportsPush=(!appleMobile||standalone)&&pushRegistration&&
  'Notification' in window&&'PushManager' in window&&typeof Notification.requestPermission==='function';
let pushReady=false;
const api=async(path,method='GET',body)=>{
  if(demoMode){
    if(method!=='GET'||path!=='levels')throw new Error(t('sampleGarden'));
    path='dev/levels';
  }
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),15000);
  try{
    const r=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json',...(sampleMode?{'X-Miteoko-Demo':'1'}:{})},body:JSON.stringify(body),signal:controller.signal});
    const data=await r.json().catch(error=>{if(controller.signal.aborted)throw error;return null;});
    if(!r.ok){
      const error=new Error(data?.error??t('failed'));error.status=r.status;error.code=data?.code;throw error;
    }
    if(data===null)throw new Error(t('failed'));
    return data;
  }finally{clearTimeout(timeout);}
};
function courseErrorMessage(error){
  if(['courseDateInvalid','courseDateOrder','courseDateNoWeekday'].includes(error.code))return t(error.code);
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
let scheduleWeek=null,lastHomeDate='';
const vietnamNow=()=>new Date(Date.now()+420*60000);
function relativeRows(group){return rows.filter(r=>r.minutes_before!=null&&r.group_id===group);}
function reminderRunsOn(row,date){
  const weekday=date.getUTCDay();
  if(row.kind==='daily')return true;
  if(row.kind==='weekly')return row.days.includes(weekday);
  const course=courseFor(row);
  if(!course)return false;
  const classDate=isEveReminder(row,course)?new Date(date.getTime()+dayMs):date;
  return course.weekday===classDate.getUTCDay()&&courseMeetsOnDate(course,classDate);
}
function label(row){
  if(row.kind==='daily')return t('daily');
  if(row.kind==='weekly')return row.days.map(day).join(', ');
  const c=courseFor(row);
  return c?subject(c.name,lang)+', '+day(c.weekday):t('byCourse');
}
function next(){
  const now=Date.now(),localDay=new Date(now+420*60000);
  localDay.setUTCHours(0,0,0,0);
  const midnight=localDay.getTime()-420*60000;
  let best;
  for(const row of rows){
    const course=courseFor(row);
    const startOffset=course?.start_date?Math.max(0,(Date.parse(course.start_date+'T00:00:00Z')-localDay.getTime())/dayMs-1):0;
    const offsets=course?.week_starts
      ?course.week_starts.map(week=>(Date.parse(week+'T00:00:00Z')-localDay.getTime())/dayMs+(course.weekday+6)%7-Number(isEveReminder(row,course)))
      :Array.from({length:8},(_,index)=>startOffset+index);
    const [h,m]=row.time.split(':').map(Number);
    for(const offset of offsets){
      if(offset<0)continue;
      const date=new Date(localDay.getTime()+offset*dayMs);
      if(!reminderRunsOn(row,date))continue;
      const at=midnight+offset*dayMs+(h*60+m)*60000;
      if(at>=now && (!best||at<best.at))best={row,at,offset,weekday:date.getUTCDay(),h,m};
    }
  }
  for(const item of items){
    if(item.checked_at)continue;
    const at=Number(localStorage.getItem(snoozeKey(item.id)));
    if(at<=now||(best&&at>best.at))continue;
    const date=new Date(at+420*60000);
    best={item,at,offset:Math.floor((at-midnight)/dayMs),weekday:date.getUTCDay(),h:date.getUTCHours(),m:date.getUTCMinutes()};
  }
  $('nextTime').textContent=best?formatClock([best.h,best.m].map(n=>String(n).padStart(2,'0')).join(':')):t('noNext');
  if(best){
    const when=best.offset<2?t(best.offset?'tomorrow':'today'):best.offset<7?day(best.weekday):
      new Intl.DateTimeFormat(lang,{weekday:'short',day:'numeric',month:'numeric',timeZone:'Asia/Ho_Chi_Minh'}).format(best.at);
    if(best.item){
      $('nextDesc').textContent=[when,t('snoozed'),notificationText(best.item.message,lang)].join(', ');
    }else{
      const course=courseFor(best.row);
      $('nextDesc').textContent=[when,best.row.label,course&&subject(course.name,lang)].filter(Boolean).join(', ');
    }
  }else $('nextDesc').textContent=t('nextHint');
  $('nextTime').classList.toggle('unscheduled',!best);
  const shifted=new Date(now+420*60000);
  const clock=document.querySelector('.clock');
  clock.style.setProperty('--h',((best?.h??shifted.getUTCHours())*30+(best?.m??shifted.getUTCMinutes())/2)+'deg');
  clock.style.setProperty('--m',(best?.m??shifted.getUTCMinutes())*6+'deg');
}
function action(name,title,click){
  const b=element('button');b.className='icon';icon(b,name,title);b.onclick=click;return b;
}
function hint(node,key){const p=element('p',t(key));p.className='hint';node.append(p);}
function loadHint(node){
  hint(node,starting?'loading':'failed');
  if(!starting){
    const retry=element('button',t('retry'));
    retry.type='button';retry.onclick=()=>location.reload();node.append(retry);
  }
}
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
  if(!loaded||!coursesLoaded){loadHint($('list'));return;}
  if(!rows.length)hint($('list'),'noList');
  for(const row of rows){
    const grouped=row.minutes_before!=null;
    const relative=grouped?relativeRows(row.group_id):[];
    if(grouped && row!==relative[0])continue;
    const line=element('div'),info=element('div'),actions=element('div');
    line.className='row';actions.className='actions';
    const title=grouped?(row.minutes_before?t('beforeClass').replace('{n}',row.minutes_before):t('atStart')):formatClock(row.time);
    const heading=element('strong',title);
    if(!grouped)heading.className='reminder-time';
    info.append(heading,element('small',[row.label,grouped?t('byCourse'):label(row)].filter(Boolean).join(' · ')));
    if(grouped)for(const r of relative){
      const c=courseFor(r);
      if(c){
        const detail=element('small'),time=element('span',formatClock(r.time));time.className='reminder-time';
        detail.append(document.createTextNode(subject(c.name,lang)+', '+day(reminderDay(r,c))+' '),time);info.append(detail);
      }
    }
    actions.append(action('edit',t('edit')+' '+title,()=>open(row)),action('remove',t('remove')+' '+title,async()=>{
      if(!await askConfirmation(t('remove'),t('deleted')+' '+title))return;
      try{if(grouped)await api('timetable-reminders/'+row.group_id,'PUT',{course_ids:[],minutes_before:0});
        else await api('reminders/'+row.id,'DELETE');await refresh();}catch{$('status').textContent=t('failed');}
    }));
    line.append(info,actions);$('list').append(line);
  }
  next();renderHome();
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
  $('importCourses').disabled=value||!coursesLoaded;
}
function timetable(){
  const root=$('courseList');root.replaceChildren();
  const week=scheduleWeek??mondayOf(vietnamNow());
  const hasTermCourses=courses.some(course=>course.week_starts||course.start_date);
  $('scheduleWeeks').hidden=!hasTermCourses;
  if(hasTermCourses){
    const format=new Intl.DateTimeFormat(lang,{day:'numeric',month:'numeric',year:'numeric',timeZone:'UTC'});
    $('scheduleWeekLabel').textContent=format.format(new Date(week))+' – '+format.format(new Date(dateAfter(week,6)));
  }
  if(!coursesLoaded){loadHint(root);return;}
  if(!courses.length){hint(root,'noCourses');return;}
  const active=courses.filter(course=>courseMeetsInWeek(course,new Date(week)));
  if(!active.length){hint(root,'emptyScheduleWeek');return;}
  for(const weekday of [1,2,3,4,5,6,0]){
    const entries=active.filter(c=>c.weekday===weekday).sort((a,b)=>a.starts.localeCompare(b.starts)||a.id-b.id);
    if(!entries.length)continue;
    const group=element('section');group.className='course-day';
    group.append(element('h3',day(weekday)));
    for(const c of entries){
      const row=element('div'),info=element('div'),actions=element('div');row.className='row';actions.className='actions';
      const time=element('small',formatClock(c.starts)+' – '+formatClock(c.ends));time.className='reminder-time';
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
function moveScheduleWeek(days){
  if(courseBusy)return;
  scheduleWeek=dateAfter(scheduleWeek??mondayOf(vietnamNow()),days);
  timetable();
}
$('previousScheduleWeek').onclick=()=>moveScheduleWeek(-7);
$('nextScheduleWeek').onclick=()=>moveScheduleWeek(7);
let pickedWeeks=new Set(),weekPage;
function renderWeekPicker(){
  const specific=$('courseRepeat').value==='specific';
  $('courseDates').hidden=specific;
  $('weekPicker').hidden=!specific;
  if(!specific)return;
  const offset=(Number($('courseDay').value)+6)%7;
  const format=new Intl.DateTimeFormat(lang,{day:'2-digit',month:'2-digit',timeZone:'UTC'});
  const first=dateAfter(weekPage,offset),last=dateAfter(first,77);
  $('weekPeriod').textContent=first.slice(0,4)===last.slice(0,4)?first.slice(0,4):first.slice(0,4)+' – '+last.slice(0,4);
  $('weekCount').textContent=pickedWeeks.size+'/52';
  $('weekChoices').replaceChildren();
  for(let i=0;i<12;i++){
    const week=dateAfter(weekPage,i*7),date=dateAfter(week,offset);
    const button=element('button',format.format(new Date(date)));
    button.type='button';
    button.setAttribute('aria-label',date);
    button.setAttribute('aria-pressed',pickedWeeks.has(week));
    button.onclick=()=>{
      if(pickedWeeks.has(week))pickedWeeks.delete(week);
      else if(pickedWeeks.size<52)pickedWeeks.add(week);
      button.setAttribute('aria-pressed',pickedWeeks.has(week));
      $('weekCount').textContent=pickedWeeks.size+'/52';
      $('courseError').textContent='';
    };
    $('weekChoices').append(button);
  }
}
$('courseRepeat').onchange=renderWeekPicker;
$('courseDay').onchange=renderWeekPicker;
$('earlierWeeks').onclick=()=>{weekPage=dateAfter(weekPage,-84);renderWeekPicker();};
$('laterWeeks').onclick=()=>{weekPage=dateAfter(weekPage,84);renderWeekPicker();};
function editCourse(course){
  if(courseBusy||!coursesLoaded)return;
  courseEditing=course?.id??null;courseVersion=course?.version??null;courseLabels();
  $('courseName').value=course?.name??'';$('courseDay').value=course?.weekday??1;
  $('courseStarts').value=course?.starts??'07:00';$('courseEnds').value=course?.ends??'08:30';
  $('courseStartDate').value=course?.start_date??'';$('courseEndDate').value=course?.end_date??'';
  pickedWeeks=new Set(course?.week_starts);
  weekPage=course?.week_starts?.[0]??(course?.start_date?mondayOf(new Date(course.start_date)):mondayOf(vietnamNow()));
  $('courseRepeat').value=pickedWeeks.size?'specific':'weekly';
  renderWeekPicker();
  $('courseError').textContent='';$('courseEditor').showModal();$('courseName').focus();
}
$('addCourse').onclick=()=>editCourse(null);
$('courseEndDate').oninput=()=>{
  if($('courseEndDate').value&&!$('courseStartDate').value)$('courseStartDate').value=mondayOf(vietnamNow());
};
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
    timetable();list();$('status').textContent=t('courseRemoved');$('courseDeleteDialog').close();courseDeleting=null;
  }catch(error){$('courseDeleteError').textContent=courseErrorMessage(error);}
  finally{setCourseBusy(false);if(!$('courseDeleteDialog').open)$('addCourse').focus();else $('cancelCourseDelete').focus();}
};
$('courseForm').onsubmit=async event=>{
  event.preventDefault();
  if(courseBusy)return;
  const body={name:$('courseName').value.trim(),weekday:Number($('courseDay').value),starts:$('courseStarts').value,ends:$('courseEnds').value,
    start_date:$('courseStartDate').value||null,end_date:$('courseEndDate').value||null,...(courseEditing===null?{}:{version:courseVersion})};
  if(!body.name||body.ends<=body.starts){$('courseError').textContent=t('courseInvalid');return;}
  const existing=courses.find(course=>course.id===courseEditing);
  body.week_starts=null;
  if($('courseRepeat').value==='specific'){
    if(!pickedWeeks.size){$('courseError').textContent=t('weekRequired');return;}
    body.week_starts=[...pickedWeeks].sort();
    body.start_date=body.week_starts[0];
    body.end_date=dateAfter(body.week_starts.at(-1),6);
  }
  if(!body.start_date&&(body.end_date||courseEditing===null||existing?.start_date)){
    body.start_date=mondayOf(vietnamNow());$('courseStartDate').value=body.start_date;
  }
  if(body.end_date&&body.end_date<body.start_date){
    $('courseError').textContent=t('courseDateOrder');$('courseEndDate').focus();return;
  }
  if(body.end_date&&dateAfter(body.start_date,(body.weekday-new Date(body.start_date+'T00:00:00Z').getUTCDay()+7)%7)>body.end_date){
    $('courseError').textContent=t('courseDateNoWeekday');$('courseDay').focus();return;
  }
  setCourseBusy(true);
  $('courseError').textContent='';
  try{
    const {id,version}=await api(courseEditing===null?'courses':'courses/'+courseEditing,courseEditing===null?'POST':'PUT',body);
    const previous=courses.find(course=>course.id===id);
    courses=courses.filter(course=>course.id!==id);courses.push({...previous,...body,id,version});coursesLoaded=true;
    if(body.week_starts){
      scheduleWeek=body.week_starts.find(week=>week>=mondayOf(vietnamNow()))??body.week_starts.at(-1);
    }else if(body.start_date){
      const firstClass=dateAfter(body.start_date,(body.weekday-new Date(body.start_date+'T00:00:00Z').getUTCDay()+7)%7);
      const current=mondayOf(vietnamNow()),first=mondayOf(new Date(firstClass+'T00:00:00Z'));
      if(body.end_date){
        const lastClass=dateAfter(body.end_date,-((new Date(body.end_date+'T00:00:00Z').getUTCDay()-body.weekday+7)%7));
        const last=mondayOf(new Date(lastClass+'T00:00:00Z'));
        scheduleWeek=current<first?first:current>last?last:current;
      }else scheduleWeek=current<first?first:current;
    }else if(previous?.start_date)scheduleWeek=null;
    $('courseEditor').close();timetable();await refresh();$('status').textContent=t('courseSaved');
  }catch(error){$('courseError').textContent=courseErrorMessage(error);}
  finally{setCourseBusy(false);if(!$('courseEditor').open)$('addCourse').focus();else $('saveCourse').focus();}
};

const importDialog=$('importDialog');
// Keep native scrolling for touch, keyboard and wheel. Only draw and drag the thumb.
function importScrollbar(view,content){
  const track=document.createElement('span'),thumb=document.createElement('span');
  track.className='import-track';
  thumb.className='import-thumb';
  track.setAttribute('aria-hidden','true');
  track.append(thumb);
  view.after(track);
  let scale=0,grab=0;
  function sync(){
    const range=view.scrollHeight-view.clientHeight;
    track.hidden=range<=0;
    if(track.hidden)return;
    const height=track.clientHeight;
    const size=Math.min(height,Math.max(28,height*view.clientHeight/view.scrollHeight));
    scale=(height-size)/range;
    thumb.style.height=size+'px';
    thumb.style.transform='translateY('+Math.min(range,Math.max(0,view.scrollTop))*scale+'px)';
  }
  function drag(event){
    if(!scale||!track.hasPointerCapture(event.pointerId))return;
    view.scrollTop=(event.clientY-track.getBoundingClientRect().top-grab)/scale;
  }
  track.onpointerdown=event=>{
    if(event.button!==0||!event.isPrimary)return;
    event.preventDefault();
    const rect=thumb.getBoundingClientRect();
    grab=event.clientY>=rect.top&&event.clientY<=rect.bottom?event.clientY-rect.top:rect.height/2;
    track.setPointerCapture(event.pointerId);
    drag(event);
  };
  track.onpointermove=drag;
  track.onclick=event=>event.preventDefault();
  track.addEventListener('wheel',event=>{
    if(event.ctrlKey||!event.deltaY)return;
    event.preventDefault();
    const unit=event.deltaMode===1?16:event.deltaMode===2?view.clientHeight:1;
    view.scrollTop+=event.deltaY*unit;
  },{passive:false});
  view.addEventListener('scroll',sync);
  const observer=new ResizeObserver(sync);
  observer.observe(view);
  if(content)observer.observe(content);
  return sync;
}
importScrollbar($('importScroll'),$('importContent'));
const syncPasteScroll=importScrollbar($('importText'));
let parsedImport=null,importCandidates=[],importSaving=false,importChoices=new Map(),importChoiceTouched=false;
$('importCourses').onclick=()=>{if(!courseBusy)importDialog.showModal();};
$('closeImport').onclick=()=>{if(!importSaving)importDialog.close();};
importDialog.addEventListener('cancel',event=>{if(importSaving)event.preventDefault();});
function clearImportPreview(){
  importCandidates=[];
  $('importPreview').hidden=true;
  $('importRows').replaceChildren();
  $('saveImport').disabled=true;
  $('selectAllImport').disabled=true;
  $('importSkipped').hidden=true;
  $('importSkipped').open=false;
  $('importSkippedRows').replaceChildren();
  $('importError').textContent='';
}
importDialog.addEventListener('close',()=>{
  $('importText').value='';
  parsedImport=null;
  importChoices.clear();importChoiceTouched=false;
  clearImportPreview();
});
$('importText').addEventListener('paste',event=>{
  const html=event.clipboardData?.getData('text/html');
  const plain=event.clipboardData?.getData('text/plain');
  if(!plain&&!html)return;
  event.preventDefault();
  $('importText').value=(plain||html).slice(0,250000);
  previewImport(html?.length<=500000?html:'');
});
$('importText').oninput=()=>previewImport();
$('importWeek').oninput=$('importMonday').oninput=renderImportPreview;
const selectedImportRows=()=>[...$('importRows').querySelectorAll('input:checked:not(:disabled)')].map(input=>importCandidates[Number(input.value)]);
function importAnchorValidity(){
  const anchor=$('importMonday').value,week=Number($('importWeek').value);
  const date=new Date(anchor+'T00:00:00Z');
  const validMonday=anchor.length===10&&!Number.isNaN(date.getTime())&&date.toISOString().slice(0,10)===anchor&&date.getUTCDay()===1;
  const validWeek=Number.isInteger(week)&&week>=1&&week<=52;
  return {validMonday,validWeek};
}
function updateImportActions(){
  const available=[...$('importRows').querySelectorAll('input:not(:disabled)')];
  $('saveImport').disabled=!available.some(input=>input.checked);
  const allSelected=available.length>0&&available.every(input=>input.checked);
  const selectAll=$('selectAllImport');
  selectAll.disabled=!available.length;
  selectAll.dataset.t=allSelected?'importClearAll':'importSelectAll';
  selectAll.textContent=t(selectAll.dataset.t);
}
$('selectAllImport').onclick=()=>{
  if(!parsedImport||importSaving)return;
  const available=[...$('importRows').querySelectorAll('input:not(:disabled)')];
  if(!available.length)return;
  const select=!available.every(input=>input.checked);
  importChoices=new Map(parsedImport.slots.map((_,index)=>[index,select]));
  importChoiceTouched=true;
  renderImportPreview();
};
$('importRows').addEventListener('change',event=>{
  if(event.target.type!=='checkbox')return;
  const index=Number(event.target.value);
  importChoices.set(index,event.target.checked);importChoiceTouched=true;
  renderImportPreview();
  $('importRows').querySelector(`input[value="${index}"]:not(:disabled)`)?.focus();
});
function weekRanges(weeks){
  const ranges=[];
  for(const week of weeks){
    const last=ranges.at(-1);
    if(last&&week===last[1]+1)last[1]=week;
    else ranges.push([week,week]);
  }
  return ranges.map(([first,last])=>first===last?String(first):first+'–'+last).join(', ');
}
function previewImport(html=''){
  syncPasteScroll();
  const text=$('importText').value;
  importChoices.clear();importChoiceTouched=false;
  parsedImport=text.trim()?parseTimetable(text,html):null;
  renderImportPreview();
}
$('importForm').onsubmit=event=>{event.preventDefault();renderImportPreview();};
function renderImportPreview(){
  if(importSaving)return;
  clearImportPreview();
  if(!parsedImport)return;
  const {slots,skipped}=parsedImport;
  const anchor=$('importMonday').value,anchorWeek=Number($('importWeek').value);
  const {validMonday,validWeek}=importAnchorValidity();
  const anchored=validMonday&&validWeek;
  if(slots.length>60){$('importError').textContent=t('importSize');return;}
  if(!slots.length)$('importError').textContent=t('importEmpty');
  else if(anchor&&!validMonday)$('importError').textContent=t('importBadMonday');
  else if(!validWeek)$('importError').textContent=t('importBadWeek');
  if(!slots.length&&!skipped.length)return;
  const compared=[...courses];
  for(const [index,{weeks,...slot}] of slots.entries()){
    const course=anchored?{...slot,week_starts:weeks.map(week=>dateAfter(anchor,(week-anchorWeek)*7))}:slot;
    const conflicts=anchored?compared.filter(other=>coursesOverlap(other,course)):[];
    const duplicate=conflicts.some(other=>other.name===course.name&&other.starts===course.starts&&other.ends===course.ends&&
      JSON.stringify(other.week_starts)===JSON.stringify(course.week_starts));
    const label=element('label');label.className='import-row';
    const toggle=element('input');toggle.type='checkbox';toggle.value=index;
    toggle.disabled=Boolean(conflicts.length);
    toggle.checked=!toggle.disabled&&(importChoices.has(index)?importChoices.get(index):anchored&&!importChoiceTouched);
    if(anchored)importChoices.set(index,toggle.checked);
    const details=element('span');
    const when=[day(course.weekday)+' '+formatClock(course.starts)+' – '+formatClock(course.ends),
      t('importWeeks').replace('{weeks}',weekRanges(weeks))];
    details.append(element('strong',course.name),element('small',when.join(' / ')));
    if(conflicts.length)details.append(element('small',t(duplicate?'importDuplicate':'importOverlap')));
    if(toggle.checked)compared.push(course);
    label.append(toggle,details);$('importRows').append(label);importCandidates.push(course);
  }
  const summary=[];
  if(slots.length)summary.push(t('importFound').replace('{n}',slots.length));
  if(skipped.length)summary.push(t('importMissing').replace('{n}',skipped.length));
  $('importSummary').textContent=summary.join('\n');
  $('importSkipped').hidden=!skipped.length;
  $('importSkippedRows').replaceChildren(...skipped.map(({name,reason})=>element('li',name?name+' ('+t(reason)+')':t(reason))));
  $('importPreview').hidden=false;
  updateImportActions();
}
$('saveImport').onclick=async()=>{
  if(importSaving)return;
  const selected=selectedImportRows();
  if(!selected.length)return;
  const {validMonday,validWeek}=importAnchorValidity();
  if(!validMonday||!validWeek){
    const key=validMonday?'importBadWeek':'importBadMonday';
    $('importError').textContent=t(key);
    $(validMonday?'importWeek':'importMonday').focus();
    return;
  }
  const [formControls,choices]=[$('importForm').elements,$('importRows').querySelectorAll('input:not(:disabled)')];
  importSaving=true;setCourseBusy(true);
  $('saveImport').disabled=true;
  for(const control of [...formControls,...choices])control.disabled=true;
  $('importError').textContent='';
  try{
    const saved=await api('courses/import','POST',{courses:selected});
    const {added}=saved;
    try{courses=await api('courses');}
    catch{
      coursesLoaded=false;timetable();list();$('add').disabled=true;
      importDialog.close();$('status').textContent=t('importSavedReload');return;
    }
    const weeks=selected.flatMap(course=>course.week_starts).sort();
    const current=mondayOf(vietnamNow());
    scheduleWeek=weeks.find(week=>week>=current)??weeks.at(-1);
    timetable();renderHome();next();
    $('status').textContent=added?t('importSaved').replace('{n}',added):t('importNotChanged');
    importDialog.close();
    if(saved.new_badges?.length)await reward({...saved,exp_delta:0,level_up:null},'earned');
  }catch(error){
    if(error.code==='overlap'){
      try{courses=await api('courses');timetable();}catch{}
      clearImportPreview();
    }
    $('importError').textContent=courseErrorMessage(error);
  }finally{
    importSaving=false;setCourseBusy(false);
    for(const control of [...formControls,...choices])control.disabled=false;
    updateImportActions();
    if(!importDialog.open)$('importCourses').focus();
  }
};

function taskTiming(task,now=Date.now()){
  if(task.completed_at || !task.deadline)return '';
  const remaining=Date.parse(task.deadline)-now;
  if(remaining<=0)return 'late';
  return remaining<=86400000?'dueSoon':'';
}
let taskFilter='all',taskDateFilter='all',taskPage=1;
let taskRange={start:'',end:''};
const taskPageSize=6;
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
function setTaskStatusFilter(value){
  taskFilter=value;taskPage=1;
  document.querySelectorAll('.task-status-filters .filter').forEach(filter=>{
    const active=filter.dataset.filter===value;filter.classList.toggle('is-active',active);filter.setAttribute('aria-pressed',String(active));
  });
  updateTaskFilterSummaries();closeTaskFilterMenus();
  taskList();
}
document.querySelectorAll('.task-status-filters .filter').forEach(button=>button.onclick=()=>setTaskStatusFilter(button.dataset.filter));
$('taskPrev').onclick=()=>{if(taskPage>1){taskPage--;taskList();}};
$('taskNext').onclick=()=>{taskPage++;taskList();};
function renderHome(){
  const now=vietnamNow();
  lastHomeDate=now.toISOString().slice(0,10);
  $('homeDate').textContent=new Intl.DateTimeFormat(lang,{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date());
  const todayRows=rows.filter(row=>reminderRunsOn(row,now)).sort((a,b)=>a.time.localeCompare(b.time));
  const reminderRoot=$('todayReminders');reminderRoot.replaceChildren();
  if(!todayRows.length)hint(reminderRoot,'nothingToday');
  for(const row of todayRows.slice(0,5)){
    const card=element('a');card.className='home-line';card.href='#reminders';
    const time=element('span',formatClock(row.time));time.className='line-time';
    const info=element('span');info.append(element('strong',row.label||(row.kind==='course'?subject(courseFor(row)?.name||t('byCourse'),lang):t('checkIn'))),element('small',label(row)));
    card.append(time,info);reminderRoot.append(card);
  }
  const overdue=tasks.filter(task=>taskTiming(task)==='late').sort((a,b)=>a.deadline.localeCompare(b.deadline));
  $('overduePanel').hidden=!overdue.length;
  $('homeOverdue').replaceChildren(...overdue.slice(0,3).map(task=>deadlineRow(task,'late')));
  const taskRoot=$('homeTasks');taskRoot.replaceChildren();
  const upcoming=tasks.filter(task=>!task.completed_at&&taskTiming(task)!=='late')
    .sort((a,b)=>(a.deadline||'9999').localeCompare(b.deadline||'9999')).slice(0,3);
  for(const task of upcoming){
    const card=element('div');card.className='home-line';
    const toggle=element('input');toggle.type='checkbox';toggle.setAttribute('aria-label',t('finishTask')+' '+task.title);
    const info=element('span');info.append(element('strong',task.title),element('small',formatDeadline(task.deadline)));
    toggle.onchange=async()=>{
      toggle.disabled=true;
      try{
        const saved=await api('tasks/'+task.id,'PATCH',{status:'completed'});
        task.completed_at=saved.completed_at;taskList();await reward(saved,'earned');
      }catch{$('status').textContent=t('failed');toggle.checked=false;toggle.disabled=false;}
    };
    card.append(toggle,info);taskRoot.append(card);
  }
  if(!upcoming.length)hint(taskRoot,tasks.length?'allCaughtUp':'nothingUrgent');
}
let timingSnapshot='';
function deadlineRow(task,timing){
  const card=element('button');card.type='button';card.className='home-line home-deadline';
  const mark=element('span',t(timing));mark.className='line-tag '+timing;
  const info=element('span');info.append(element('strong',task.title),element('small',formatDeadline(task.deadline)));
  card.append(mark,info);card.onclick=()=>{location.hash='missions';openTask(task);};
  return card;
}
$('allOverdue').onclick=()=>{
  taskDateFilter='all';
  updateDateFilter();
  setTaskStatusFilter('late');
};
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const expNotice=$('checkReward');
const levelDialog=$('levelUpDialog');
const badgeRewardDialog=$('badgeRewardDialog');
let expNoticeTimer;
let pendingBadges=[],activeRewardBadge=null;
function enqueueBadges(codes){
  pendingBadges=[...new Set([...pendingBadges,...codes.filter(code=>code!==activeRewardBadge)])];
}

function sparkBurst(target,count,delay=0){
  if(reducedMotion.matches)return;
  const colors=['#e771a0','#f2b955','#9f8ae3','#55afab'];
  for(let i=0;i<count;i++){
    const angle=i/count*Math.PI*2;
    const distance=25+(i%4)*8;
    const x=Math.cos(angle)*distance;
    const y=Math.sin(angle)*distance;
    const spark=element('span');
    spark.className='reward-spark';
    spark.style.backgroundColor=colors[i%colors.length];
    target.append(spark);
    const animation=spark.animate([
      {transform:'scale(.4)',opacity:0},
      {transform:`translate(${x*.65}px,${y*.65}px) rotate(${i*37}deg)`,opacity:1,offset:.35},
      {transform:`translate(${x}px,${y+10}px) rotate(${i*67}deg) scale(.25)`,opacity:0},
    ],{duration:750,delay,easing:'cubic-bezier(.15,.65,.3,1)'});
    animation.onfinish=()=>spark.remove();
  }
}

async function reward(saved,label){
  const {level_up:level,exp_delta:points,new_badges:badges=[]}=saved;
  if(level){
    $('newLevel').textContent=t('level')+' '+level;
    $('levelReward').textContent=points>0?'+'+points+' EXP':'';
    if(!levelDialog.open)levelDialog.showModal();
    playFireworks('level');
    const art=levelDialog.querySelector('.level-celebration');
    sparkBurst(art,22);
    sparkBurst(art,18,260);
  }else if(points>0){
    clearTimeout(expNoticeTimer);
    expNotice.firstElementChild.textContent='+'+points+' EXP';
    expNotice.lastElementChild.textContent=t(label);
    sparkBurst(expNotice.firstElementChild,10);
    if(!badges.length)playFireworks('exp');
    expNoticeTimer=setTimeout(()=>{
      expNotice.firstElementChild.textContent='';
      expNotice.lastElementChild.textContent='';
    },4500);
  }
  await refreshExp();
  if(badges.length){
    enqueueBadges(badges);
    announceBadges();
  }
}
$('continuePlay').onclick=()=>$('levelUpDialog').close();
levelDialog.addEventListener('close',()=>announceBadges());
$('continueBadge').onclick=()=>badgeRewardDialog.close();
badgeRewardDialog.addEventListener('close',()=>{activeRewardBadge=null;announceBadges();});
const alertDialog=$('reminderAlert');
let activeReminder=null;
const snoozeKey=id=>'miteoko:snooze:'+id;
function closeReminder(){
  activeReminder=null;
  if(alertDialog.open)alertDialog.close();
}
function updateReminderAlert(){
  if(!reminderPollOk||$('alertCheck').disabled)return;
  const now=Date.now();
  if(activeReminder!==null){
    const item=items.find(i=>i.id===activeReminder);
    if(item&&!item.checked_at&&Number(localStorage.getItem(snoozeKey(item.id)))<=now)return;
    closeReminder();
  }
  if(document.hidden||document.querySelector('dialog[open]'))return;
  const item=items.find(item=>{
    if(item.checked_at)return false;
    const until=Number(localStorage.getItem(snoozeKey(item.id)));
    return until<=now;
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
document.addEventListener('visibilitychange',updateReminderAlert);
async function confirmReminder(id){
  const saved=await api('notifications/'+id+'/check','POST',{});
  const item=items.find(i=>i.id===id);
  if(item)item.checked_at=saved.checked_at;
  localStorage.removeItem(snoozeKey(id));
  next();
  if(activeReminder===id)closeReminder();
  await reward(saved,'checked');
}
$('alertCheck').onclick=async()=>{
  $('alertCheck').disabled=$('alertLater').disabled=true;
  try{await confirmReminder(activeReminder);}
  catch{$('alertError').textContent=t('failed');}
  finally{$('alertCheck').disabled=$('alertLater').disabled=false;}
};
const updateTheme=bindTheme($('theme'));
function paint(){
  updateTheme();
  setLanguage(lang);
  document.querySelectorAll('[data-t]').forEach(n=>n.textContent=t(n.dataset.t));
  updateTaskFilterSummaries();
  document.querySelectorAll('[data-icon]').forEach(n=>icon(n,n.dataset.icon,n.dataset.label?t(n.dataset.label):null));
  document.querySelectorAll('[data-label]:not([data-icon])').forEach(n=>{n.title=t(n.dataset.label);n.setAttribute('aria-label',t(n.dataset.label));});
  paintLanguageToggle($('languageToggle'));
  $('hourFormatValue').textContent=use12Hours?'12h':'24h';
  showAccount();
  paintPushSetting();
  $('install').hidden=installation.installed;
  if(appleMobile&&lang==='vi')$('install').lastElementChild.textContent='Cài đặt MiteOko';
  list();taskList();timetable();setCourseBusy(courseBusy);
  renderProgress();
  if(activeRewardBadge)paintBadgeReward();
  if($('courseEditor').open)courseLabels();
}
async function refresh(){
  rows=await api('reminders');loaded=true;list();
  $('add').disabled=!coursesLoaded;
}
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
  $('reminderLabel').value=row?.label??'';
  editingGroup=row?.group_id??null;
  const relative=relativeRows(editingGroup);
  $('lead').value=relative[0]?.minutes_before??30;
  $('courseChecks').replaceChildren();
  if(!courses.length)hint($('courseChecks'),'noCourses');
  for(const c of courses){
    const box=element('input');box.type='checkbox';box.value=c.id;
    box.checked=!relative.length||relative.some(r=>r.course_id===c.id);
    const l=element('label');l.append(box,subject(c.name,lang)+', '+day(c.weekday)+' '+formatClock(c.starts));$('courseChecks').append(l);
  }
  $('kind').value=row?.kind??'daily';$('time').value=row?.time??'20:00';$('error').textContent='';
  $('week').querySelectorAll('label').forEach(n=>n.remove());
  for(const d of [1,2,3,4,5,6,0]){
    const l=element('label'),b=element('input');b.type='checkbox';b.value=d;b.checked=row?.days.includes(d)??false;
    l.append(b,day(d));$('week').append(l);
  }
  $('course').replaceChildren(...courses.map(c=>new Option(subject(c.name,lang)+', '+day(c.weekday)+' '+formatClock(c.starts),c.id)));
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
  $('courseTime').textContent=c?t('courseTime')+': '+day(c.weekday)+' '+formatClock(c.starts)+' – '+formatClock(c.ends):'';
}
function taskList(){
  timingSnapshot=tasks.map(task=>taskTiming(task)).join('|');
  renderHome();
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
  }).sort((a,b)=>{
    const statusOrder=Number(Boolean(a.completed_at))-Number(Boolean(b.completed_at));
    const deadlineOrder=Number(!a.deadline)-Number(!b.deadline)||(a.deadline??'').localeCompare(b.deadline??'');
    const creationOrder=a.completed_at||a.deadline?a.id-b.id:b.id-a.id;
    return statusOrder||deadlineOrder||creationOrder;
  });
  $('taskVisibleCount').textContent=filtered.length+' / '+tasks.length;
  const pageCount=Math.max(1,Math.ceil(filtered.length/taskPageSize));
  taskPage=Math.min(taskPage,pageCount);
  $('taskPagination').hidden=pageCount<=1;
  $('taskPageInfo').textContent=t('pageOf').replace('{page}',taskPage).replace('{total}',pageCount);
  $('taskPrev').disabled=taskPage===1;$('taskNext').disabled=taskPage===pageCount;
  if(!tasksLoaded)loadHint($('tasks'));
  else if(!filtered.length)hint($('tasks'),tasks.length?'noFilteredTasks':'noTasks');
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
    info.append(element('strong',task.title),element('small',formatDeadline(task.deadline)+(timing==='late'?' ('+t('late')+')':'')));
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
        if(saved.exp_delta<=0)$('status').textContent=t(task.completed_at?'earned':'revoked')+(saved.exp_delta?' '+saved.exp_delta+' EXP':'');
        await reward(saved,'earned');
      }catch{$('status').textContent=t('failed');toggle.checked=Boolean(task.completed_at);toggle.disabled=false;}
    };
    const actions=element('div');actions.className='actions';
    actions.append(action('edit',t('editTask')+' '+task.title,()=>openTask(task)));
    actions.append(action('remove',t('removeTask')+' '+task.title,async()=>{
      if(!await askConfirmation(t('removeTask'),t('removeConfirm')+' '+task.title))return;
      try{await api('tasks/'+task.id,'DELETE');await refreshTasks();}
      catch{$('status').textContent=t('failed');}
    }));
    line.append(hitArea,actions);$('tasks').append(line);
  }
  renderHome();
}
async function refreshTasks(){tasks=await api('tasks');tasksLoaded=true;taskList();}
function paintBadgeReward(){
  const badge=progress?.badges?.find(item=>item.code===activeRewardBadge);
  if(!badge)return;
  $('badgeRewardArt').replaceChildren(makeBadgeArt(badge,true));
  $('badgeRewardName').textContent=badge.name[lang];
  $('badgeRewardDescription').textContent=badge.tiers[badge.level-1]?.description[lang]??'';
}
async function announceBadges(){
  if(levelDialog.open||badgeRewardDialog.open||activeRewardBadge||!pendingBadges.length)return;
  const index=pendingBadges.findIndex(code=>progress?.badges?.some(badge=>badge.code===code));
  if(index<0)return;
  activeRewardBadge=pendingBadges.splice(index,1)[0];
  await preloadBadgeImage(activeRewardBadge);
  if(levelDialog.open||!progress?.badges?.some(badge=>badge.code===activeRewardBadge)){
    pendingBadges.unshift(activeRewardBadge);
    activeRewardBadge=null;
    return;
  }
  paintBadgeReward();
  badgeRewardDialog.showModal();
  playFireworks('badge');
  sparkBurst($('badgeRewardArt'),22);
}
const badgeArt={heartbeat:'heartbeat',deadline:'deadline',aura:'exp',hello:'push',opening:'import',journey:'google'};
const badgeImageLoads=new Map();
function preloadBadgeImage(code){
  if(!badgeImageLoads.has(code)){
    const image=new Image();
    image.src='/badge-art/'+badgeArt[code]+'.png';
    badgeImageLoads.set(code,image.decode().catch(()=>{}));
  }
  return badgeImageLoads.get(code);
}
function roundedStar(){
  const star=element('span');star.className='badge-star';
  star.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.25c.4 0 .76.22 .94.58l2.42 4.92 5.43.79c.94.14 1.31 1.29.63 1.95l-3.93 3.83.93 5.41c.16.94-.82 1.65-1.66 1.21L12 18.39l-4.86 2.55c-.84.44-1.82-.27-1.66-1.21l.93-5.41-3.93-3.83c-.68-.66-.31-1.81.63-1.95l5.43-.79 2.42-4.92c.18-.36.54-.58.94-.58Z"/></svg>';
  return star;
}
function makeBadgeArt(badge,eager=false){
  const visual=element('span');visual.className='badge-visual badge-visual--'+badge.code+(badge.tiers.length===1?' badge-visual--single':'');
  visual.dataset.earned=String(badge.level>0);
  const art=badgeArt[badge.code];
  for(const position of ['top','right','bottom']){
    for(const part of ['circle','dot']){
      const ornament=document.createElement('img');
      ornament.className='badge-ornament badge-ornament--'+position+' badge-ornament--'+part;
      ornament.src='/badge-art/'+art+'-'+part+'.svg';ornament.alt='';ornament.loading='eager';ornament.decoding='async';
      visual.append(ornament);
    }
  }
  const image=document.createElement('img');image.className='badge-art-image';
  image.src='/badge-art/'+art+'.png';image.alt='';image.loading='eager';image.decoding=eager?'sync':'async';visual.append(image);
  if(badge.tiers.length>1){
    const rank=element('span');rank.className='badge-rank';
    for(let index=0;index<3;index++){
      const star=roundedStar();star.dataset.active=String(index<badge.level);rank.append(star);
    }
    visual.append(rank);
  }
  return visual;
}
function renderBadges(){
  const badges=progress?.badges;
  $('badges').replaceChildren();
  $('badgesStatus').textContent=badges?'':t(progressLoading?'badgeLoading':'badgeLoadError');
  $('retryBadges').hidden=Boolean(badges)||progressLoading;
  if(!badges)return;
  for(const badge of badges){
    const row=element('li');row.className='badge-item';row.dataset.earned=String(badge.level>0);
    const button=element('button');button.type='button';button.className='badge-tile';
    button.setAttribute('aria-label',badge.name[lang]+', '+(badge.tiers.length>1?
      t('badgeStars').replace('{n}',badge.level):t(badge.level?'badgeOpened':'badgeLocked')));
    const art=makeBadgeArt(badge);
    const title=element('strong',badge.name[lang]);title.className='badge-name';
    button.append(art,title);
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
  $('badgeDialog').dataset.earned=String(badge.level>0);
  $('badgeDialogArt').replaceChildren(makeBadgeArt(badge));
  $('badgeDialogTitle').textContent=badge.name[lang];
  $('badgeDialogDescription').textContent=badge.tiers.length===1?badge.tiers[0].description[lang]:'';
  const list=$('badgeDialogTiers');list.replaceChildren();list.hidden=badge.tiers.length===1;
  if(badge.tiers.length>1)for(const [index,tier] of badge.tiers.entries()){
    const item=element('li');item.dataset.earned=String(Boolean(tier.earned_at));
    const stars=element('span');stars.className='badge-tier-stars';stars.setAttribute('aria-hidden','true');
    for(let count=0;count<=index;count++)stars.append(roundedStar());
    const description=element('span',tier.description[lang]);description.className='badge-tier-description';
    item.setAttribute('aria-label',t('badgeMilestone').replace('{n}',index+1)+': '+tier.description[lang]);
    item.append(stars,description);list.append(item);
  }
  $('badgeDialogProgress').hidden=badge.tiers.length===1||badge.level===3;
  $('badgeDialogCount').textContent=badge.progress+'/'+badge.target;
  $('badgeDialogBar').max=badge.target;
  $('badgeDialogBar').value=badge.progress;
}
function openBadgeDetail(badge){
  activeBadgeCode=badge.code;
  fillBadgeDetail(badge);
  if(!$('badgeDialog').open)$('badgeDialog').showModal();
}
$('closeBadgeDialog').onclick=()=>$('badgeDialog').close();
$('badgeDialog').addEventListener('close',()=>{activeBadgeCode=null;});
$('retryBadges').onclick=()=>refreshExp();
if(demoMode){
  $('growth').querySelector('.eyebrow').dataset.t='sampleGarden';
  for(const link of document.querySelectorAll('.app-header .brand,.views a')){
    if(link.hash!=='#growth')link.href='/app.html'+link.hash;
  }
}
let treeIndex=null,selectedWeek='',stopSound;
const treeScene=document.querySelector('.tree-scene svg');
const compact=matchMedia('(max-width:850px)');
const info=document.querySelector('.tree-info');
function placeInfo(){
  $('weekDialog').close();
  $(compact.matches?'weekDialog':'weekSlot').append(info);
}
placeInfo();
compact.addEventListener('change',placeInfo);
$('closeWeek').onclick=()=>$('weekDialog').close();

function setSound(enabled){
  stopSound?.();
  stopSound=enabled?playNature(()=>setSound(false)):null;
  $('natureSound').setAttribute('aria-pressed',String(!!stopSound));
}
const soundKey='miteoko-forest-sound';
function restoreSound(){
  if(!stopSound&&localStorage.getItem(soundKey)!=='off')setSound(true);
}
$('natureSound').onclick=()=>{
  const enabled=!stopSound;
  localStorage.setItem(soundKey,enabled?'on':'off');
  setSound(enabled);
};
window.addEventListener('pageshow',event=>{
  if(!event.persisted)return;
  if(sampleMode)return location.reload();
  if(location.hash==='#forest')restoreSound();
});
window.addEventListener('pagehide',()=>setSound(false));
$('openForest').onclick=()=>{
  location.hash='forest';
  restoreSound();
};
function backToGarden(){
  location.hash='growth';
  requestAnimationFrame(()=>$('weeklyHistory').scrollIntoView({block:'center'}));
}
$('backForest').onclick=backToGarden;

function renderForest(history){
  const grove=$('grove'),count=Math.ceil(history.length/weeksPerTree);
  const scale=Math.min(1,innerWidth/500);
  grove.style.zoom=scale;
  $('meadow').style.setProperty('--tile-width',440*scale+'px');
  $('meadow').style.setProperty('--tile-height',220*scale+'px');
  const columns=Math.max(1,Math.min(Math.ceil(Math.sqrt(count)),Math.floor((innerWidth/scale-50)/220)));
  const rows=Math.ceil(count/columns);
  grove.style.width=columns*220+50+'px';
  grove.style.height=rows*110+90+'px';
  grove.replaceChildren();
  for(let i=0;i<count;i++){
    const row=Math.floor(i/columns),col=i%columns;
    const button=element('button');
    const weeks=history.slice(i*weeksPerTree,(i+1)*weeksPerTree);
    button.style.left=(col*220+(row%2?110:0))+'px';
    button.style.top=row*110+'px';
    button.title=t('treeName').replace('{n}',i+1);
    button.setAttribute('aria-label',button.title);
    button.innerHTML=`<svg viewBox="140 0 320 410" aria-hidden="true">${treeArt(weeks,i)}</svg>`;
    button.onclick=()=>{
      treeIndex=i;
      selectedWeek='';
      renderWeeklyHistory();
      backToGarden();
    };
    grove.append(button);
  }
}
window.addEventListener('resize',()=>{
  if(!$('forest').hidden)renderForest(forestWeeks(progress?.weekly_levels??[]));
});

function renderWeeklyHistory(){
  const history=forestWeeks(progress?.weekly_levels??[]);
  if(!$('forest').hidden)renderForest(history);
  $('weeklyHistory').hidden=!history.length;
  if(!history.length)return;
  const latest=Math.floor((history.length-1)/weeksPerTree);
  if(treeIndex>=latest)treeIndex=null;
  const index=treeIndex??latest;
  const weeks=history.slice(index*weeksPerTree,(index+1)*weeksPerTree);
  $('treeNumber').textContent=t('treeName').replace('{n}',index+1);
  $('prevTree').disabled=index===0;
  $('nextTree').disabled=index===latest;
  $('prevTree').onclick=()=>{treeIndex=index-1;renderWeeklyHistory();};
  $('nextTree').onclick=()=>{treeIndex=index+1;renderWeeklyHistory();};
  const layout=weekLayout(weeks);
  const dates=new Intl.DateTimeFormat(lang,{day:'numeric',month:'numeric',year:'numeric',timeZone:'UTC'});
  const short=new Intl.DateTimeFormat(lang,{day:'numeric',month:'numeric',timeZone:'UTC'});
  const list=$('weekList');
  list.replaceChildren();
  function show(slot){
    if(list.children[slot].getAttribute('aria-pressed')==='true')return;
    const week=weeks[slot];
    selectedWeek=week.week_start;
    Array.from(list.children).forEach((button,i)=>button.setAttribute('aria-pressed',String(i===slot)));
    // Inspecting a week on the current tree should only move the highlight.
    const visibleWeeks=index===latest?weeks:weeks.slice(0,slot+1);
    treeScene.innerHTML=treeArt(visibleWeeks,index);
    treeScene.querySelector(`.crown[data-week="${slot}"]`)?.classList.add('highlight');
    $('treeDate').textContent=dates.formatRange(new Date(selectedWeek),new Date(dateAfter(selectedWeek,6)));
    const stats=$('treeStats');
    stats.replaceChildren();
    for(const [key,value] of [['weeklyExp','+'+week.points],['totalExp',week.total_exp],['dailyTasks',week.tasks],['dailyChecks',week.checks]]){
      stats.append(element('dt',t(key)),element('dd',value));
    }
  }
  weeks.forEach((week,i)=>{
    const grown=week.points>=branchExp;
    const start=new Date(week.week_start);
    const button=element('button',(grown?'✓ ':'')+short.format(start));
    button.classList.toggle('grown',grown);
    button.classList.toggle('right',layout[i].right);
    button.style.top=layout[i].y/420*100+'%';
    button.setAttribute('aria-label',dates.format(start)+', '+t(grown?'earnedCrown':'missingCrown'));
    button.onpointerenter=event=>{if(event.pointerType==='mouse')show(i);};
    button.onfocus=()=>show(i);
    button.onclick=()=>{
      show(i);
      if(compact.matches)$('weekDialog').showModal();
    };
    list.append(button);
  });
  const selected=weeks.findIndex(week=>week.week_start===selectedWeek);
  show(selected<0?weeks.length-1:selected);
}
async function loadArtwork(src){
  const image=new Image();
  image.src=src;
  await image.decode();
  return image;
}

// Fit the whole grove into the PNG, independent of the selected week and screen width.
function shareForest(history){
  const count=Math.max(1,Math.ceil(history.length/weeksPerTree));
  const columns=Math.ceil(Math.sqrt(count));
  const rows=Math.ceil(count/columns);
  const scale=Math.min(1.64,1000/(columns*345),640/(410+(rows-1)*188));
  const step=rows===1?0:Math.min(210*scale,(640-410*scale)/(rows-1));
  const firstRoot=rows===1?540:610-(rows-1)*step;
  let trees='',index=0;
  for(let row=0;row<rows;row++){
    const size=Math.floor((row+1)*count/rows+.5)-index;
    const pitch=Math.min(385*scale,1000/size);
    const stagger=size===columns&&rows>1?(row%2?1:-1)*Math.min(45*scale,(1000-size*pitch)/2):0;
    for(let col=0;col<size;col++,index++){
      const x=540+stagger+(col-(size-1)/2)*pitch;
      const weeks=history.slice(index*weeksPerTree,(index+1)*weeksPerTree);
      trees+='<g transform="translate('+x+' '+(firstRoot+row*step)+') scale('+scale+') translate(-300 -375)">'+treeArt(weeks,index)+'</g>';
    }
  }
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="680">'+trees+'</svg>';
  return {svg,count,horizon:350+firstRoot-Math.min(72,scale*120)};
}

async function growthPNG({level,total_exp,badges,weekly_levels}){
  const earned=badges.filter(badge=>badge.level>0);
  const {svg,count,horizon}=shareForest(forestWeeks(weekly_levels??[]));
  const [forestImage,grass,logo,...art]=await Promise.all([
    loadArtwork('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)),
    loadArtwork('/meadow.svg'),loadArtwork('/icon-192.png'),
    ...earned.map(badge=>loadArtwork('/badge-art/'+badgeArt[badge.code]+'.png'))
  ]);
  const canvas=element('canvas');
  canvas.width=1080;canvas.height=1350;
  const ctx=canvas.getContext('2d');
  const ink='#24212e';
  function text(value,x,y,size,align='center',color=ink,maxWidth=960){
    ctx.font='700 '+size+'px "Varela Round",sans-serif';
    ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(value,x,y,maxWidth);
  }
  ctx.fillStyle='#eef0ff';ctx.fillRect(0,0,1080,1350);
  ctx.drawImage(logo,64,54,68,68);
  text('MiteOko',148,106,48,'left');
  text(t('forestCount').replace('{n}',count),1016,103,36,'right','#605a6b');
  text(t('level')+' '+level,540,250,110);
  text(total_exp+' EXP',540,326,54,'center','#6342a0');
  ctx.save();
  ctx.beginPath();ctx.moveTo(0,horizon);ctx.quadraticCurveTo(540,horizon-100,1080,horizon);
  ctx.lineTo(1080,1090);ctx.lineTo(0,1090);ctx.closePath();ctx.clip();
  ctx.fillStyle='#b6dc55';ctx.fillRect(0,300,1080,790);
  // WebKit blocks PNG export after createPattern() with an SVG. Tile it directly.
  for(let y=Math.floor((horizon-50)/grass.naturalHeight)*grass.naturalHeight;y<1040;y+=grass.naturalHeight){
    for(let x=0;x<canvas.width;x+=grass.naturalWidth)ctx.drawImage(grass,x,y);
  }
  ctx.restore();
  ctx.drawImage(forestImage,0,350);
  ctx.fillStyle='#fffcf6';ctx.fillRect(0,1040,1080,310);
  text(t('earnedBadges'),64,1121,42,'left');
  text(earned.length+' / '+badges.length,1016,1121,42,'right');
  const spacing=Math.min(184,960/badges.length);
  for(let i=0;i<badges.length;i++){
    const x=540+(i-(badges.length-1)/2)*spacing;
    ctx.beginPath();ctx.arc(x,1225,65,0,Math.PI*2);
    ctx.fillStyle=i<earned.length?'#e6dfff':'#eeece7';ctx.fill();
    if(!art[i])continue;
    const image=art[i],scale=116/Math.max(image.width,image.height);
    const w=image.width*scale,h=image.height*scale;
    ctx.drawImage(image,x-w/2,1225-h/2,w,h);
    if(earned[i].tiers.length>1)text('★'.repeat(earned[i].level),x,1325,34,'center','#92600d');
  }
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG')),'image/png'));
}

let shareFile,previewURL;
const shareDialog=$('shareDialog');
$('closeShare').onclick=()=>shareDialog.close();
shareDialog.onclose=()=>{
  if(previewURL)URL.revokeObjectURL(previewURL);
  previewURL=shareFile=null;
  $('growthImage').removeAttribute('src');
  $('downloadGrowth').removeAttribute('href');
};
$('shareGrowth').onclick=async()=>{
  if(!progress||shareDialog.open)return;
  $('growthImage').hidden=$('imageActions').hidden=true;
  $('shareFeedback').textContent=t('makingImage');
  shareDialog.showModal();
  try{
    const blob=await growthPNG(progress);
    if(!shareDialog.open)return;
    previewURL=URL.createObjectURL(blob);
    $('growthImage').src=$('downloadGrowth').href=previewURL;
    shareFile=new File([blob],'MiteOko.png',{type:'image/png'});
    const canShare=navigator.share&&navigator.canShare?.({files:[shareFile]});
    $('sendGrowth').hidden=!canShare;
    $('downloadGrowth').className=canShare?'secondary':'save';
    $('shareFeedback').textContent='';
    $('growthImage').hidden=$('imageActions').hidden=false;
  }catch{
    $('shareFeedback').textContent=t('imageFailed');
  }
};
$('sendGrowth').onclick=async()=>{
  try{await navigator.share({files:[shareFile]});}
  catch(error){if(error.name!=='AbortError')$('shareFeedback').textContent=t('shareFailed');}
};
function renderProgress(){
  $('shareGrowth').disabled=!progress;
  renderBadges();
  $('expTotal').value=progress?.total_exp??'…';
  $('sealLevel').textContent=progress?.level??'…';
  $('levelBar').value=(progress?.total_exp??0)%100;
  $('levelBar').setAttribute('aria-label',t('levelProgress'));
  $('levelCaption').textContent=progress?(100-$('levelBar').value)+' '+t('toNext')+' '+(progress.level+1):'';
  $('homeLevel').textContent='Lv '+(progress?.level??'…');
  $('homeExp').textContent=(progress?.total_exp??'…')+' EXP';
  $('homeLevelBar').value=(progress?.total_exp??0)%100;
  renderWeeklyHistory();
}
async function refreshExp(){
  progressLoading=true;$('retryBadges').disabled=true;
  try{
    progress=await api('levels');
  }catch{progress=null;}
  finally{progressLoading=false;$('retryBadges').disabled=false;}
  if(progress?.new_badges?.length)enqueueBadges(progress.new_badges);
  renderProgress();
  for(const badge of progress?.badges??[])preloadBadgeImage(badge.code);
  announceBadges();
}
function formatClock(value){
  if(!use12Hours)return value;
  return new Date('2000-01-01T'+value+':00Z').toLocaleTimeString(lang,{
    timeZone:'UTC',hour:'numeric',minute:'2-digit',hourCycle:'h12'
  });
}
$('hourFormat').onclick=()=>{
  use12Hours=!use12Hours;
  localStorage.setItem('miteoko-hour-format',use12Hours?'12':'24');
  paint();
};
function formatDeadline(value){
  return value?new Date(value).toLocaleString(lang,{timeZone:'Asia/Ho_Chi_Minh',weekday:'short',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:use12Hours?'h12':'h23'}):t('noDeadline');
}
function setDeadline(id,value){
  const [date,time]=value.split('T');
  $(id).value=date;
  $(id+'Time').value=time||'23:59';
  $(id+'Time').disabled=!date;
  updateDeadlineSummary();
}
function deadlineValue(id){
  return $(id).value ? $(id).value+'T'+($(id+'Time').value||'23:59') : '';
}
$('taskDeadline').addEventListener('input',()=>{$('taskDeadlineTime').disabled=!$('taskDeadline').value;});
function updateDeadlineSummary(){
  const value=deadlineValue('taskDeadline');
  $('deadlineSummary').textContent=value&&$('taskDeadlineTime').validity.valid?formatDeadline(value+':00+07:00'):'';
}
for(const id of ['taskDeadline','taskDeadlineTime'])$(id).addEventListener('input',updateDeadlineSummary);
function showView(){
  const views=[...document.querySelectorAll('.view')];
  const current=location.hash==='#forest'?$('forest'):demoMode?$('growth'):views.find(view=>'#'+view.id===location.hash)??(location.hash==='#schedule'?$('reminders'):views[0]);
  const previousView=views.find(view=>!view.hidden)?.id;
  views.forEach(view=>view.hidden=view!==current);
  $('weekDialog').close();
  if(current.id==='forest'){
    restoreSound();
    renderForest(forestWeeks(progress?.weekly_levels??[]));
    $('meadow').scrollTop=0;
    $('backForest').focus();
    const leafCount=innerWidth<650?5:9;
    $('breeze').replaceChildren(...Array.from({length:leafCount},(_,i)=>{
      const leaf=element('i');
      const flight=14+Math.random()*9;
      leaf.style.left=(i*38%97)+'%';
      leaf.style.animationDelay=-flight*(i+Math.random()*.5)/leafCount+'s';
      leaf.style.setProperty('--flight',flight+'s');
      leaf.style.setProperty('--sway',4+Math.random()*4+'s');
      return leaf;
    }));
  }else setSound(false);
  $('homeAdd').hidden=current.id!=='home';
  document.querySelectorAll('.views a').forEach(a=>{
    if(a.hash==='#'+current.id)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  if(current.id==='growth'){
    if(previousView!=='forest'){
      treeIndex=null;
      selectedWeek='';
      renderWeeklyHistory();
    }
    if(!starting)refreshExp();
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
  $('taskCourse').disabled=!coursesLoaded;
  if(!coursesLoaded&&task?.course_id)$('taskCourse').add(new Option(t('failed'),task.course_id));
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
    const label=$('reminderLabel').value.trim();
    if(batch)await api(editingGroup?'timetable-reminders/'+editingGroup:'timetable-reminders',editingGroup?'PUT':'POST',{label,course_ids:selected,minutes_before:Number($('lead').value)});
    else await api(editing?'reminders/'+editing:'reminders',editing?'PUT':'POST',{label,kind:$('kind').value,time:$('time').value,course_id:Number($('course').value),days});
    $('editor').close();
    try{await refresh();}
    catch(error){
      console.error('Reminder refresh failed',error);
      loaded=false;$('add').disabled=true;list();
      $('status').textContent=t('reminderSavedReload');
    }
  }catch(error){($('editor').open?$('error'):$('status')).textContent=t(error.code==='duplicateReminder'?'duplicateReminder':'failed');}finally{reminderBusy=false;controls.forEach(control=>control.disabled=false);}
};
function guide(title,keys){
  $('guideTitle').textContent=t(title);$('steps').replaceChildren(...keys.map((key,i)=>{
    const row=element('div');row.className='step';row.append(element('b',String(i+1)),element('p',t(key)));return row;
  }));
  $('guide').showModal();
}
function closeAccountMenu(){
  $('accountMenu').open=false;
  $('accountAvatar').focus();
}
$('help').onclick=()=>{
  closeAccountMenu();
  guide('guide',['purpose',...installation.installed?[]:installSteps,...pushReady?['pushHelp']:[],'usage','editHelp','checkHelp']);
};
for(const button of document.querySelectorAll('.exp-help'))
  button.onclick=()=>guide('expRules',['ruleOnTime','ruleLate','ruleCheck','ruleUndo','ruleLevel']);
$('closeGuide').onclick=()=>$('guide').close();
const lastHintKey='miteoko-last-hint';
function markHint(){
  localStorage.setItem(lastHintKey,String(Date.now()));
}
function paintPushSetting(){
  icon($('notify').firstElementChild,device?'bellOff':'bell');
  $('notifyLabel').textContent=t(device?'disablePush':'enable');
}
async function syncDevice(subscription,restoreOnly=false){
  const saved=await api('push/devices','POST',{subscription,lang,restoreOnly});
  device=saved.active===false?null:subscription;
  paintPushSetting();
  if(saved.new_badges?.length)await reward({...saved,exp_delta:0,level_up:null},'earned');
}
$('languageToggle').onclick=async()=>{
  toggleLanguage();$('status').textContent='';paint();
  if(device)try{await syncDevice(device,sampleMode);}catch{$('status').textContent=t('pushFailed');}
};
const statusNotice=$('status');
let statusTimer;
new MutationObserver(()=>{
  clearTimeout(statusTimer);
  if(statusNotice.textContent.trim())statusTimer=setTimeout(()=>statusNotice.textContent='',5000);
}).observe(statusNotice,{childList:true});
$('notify').onclick=async()=>{
  closeAccountMenu();
  markHint();
  $('pushHint')?.remove();
  const disabling=Boolean(device);
  if(appleMobile&&!standalone){guide('enable',['pushHome','pushLaunch']);return;}
  if(!pushReady){guide('enable',[demoMode?'pushDemo':supportsPush?'pushFailed':'pushUnsupported']);return;}
  if(!device&&Notification.permission==='denied'){guide('enable',['denied']);return;}
  $('notify').disabled=true;
  try{
    if(disabling){
      const unsubscribed=await device.unsubscribe();
      if(!unsubscribed){
        const registration=await pushRegistration;
        if(!registration||await registration.pushManager.getSubscription())throw new Error('Push subscription is still active');
      }
      device=null;
      paintPushSetting();
      $('status').textContent=t('pushDisabled');
      return;
    }
    if(await Notification.requestPermission()!=='granted'){$('status').textContent=t('denied');return;}
    const registration=await pushRegistration;
    if(!registration){$('status').textContent=t('pushFailed');return;}
    const {key}=await api('push/key');
    const applicationServerKey=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    await syncDevice(await registration.pushManager.getSubscription()??await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey}));
    $('status').textContent=t('enabled');
  }catch{$('status').textContent=t(disabling?'pushDisableFailed':'pushFailed');}
  finally{$('notify').disabled=false;}
};
async function poll(){
  try{items=await api('notifications/pending');reminderPollOk=true;updateReminderAlert();}
  catch{reminderPollOk=false;}
  if(lastHomeDate!==vietnamNow().toISOString().slice(0,10)){renderHome();if(!scheduleWeek)timetable();}
  if(timingSnapshot!==tasks.map(task=>taskTiming(task)).join('|'))taskList();
  next();setTimeout(poll,5000);
}
$('add').disabled=true;
const taskButtons=document.querySelectorAll('.new-task-button');
taskButtons.forEach(button=>button.disabled=true);
paint();
showView();
// Establish the guest cookie before parallel requests can create separate guests.
if(!demoMode)try{
  account=sampleMode?await api('auth/demo','POST'):await api('auth/session');showAccount();
  const [schedule,reminders,missions]=await Promise.allSettled([api('courses'),api('reminders'),api('tasks')]);
  if(schedule.status==='fulfilled'){courses=schedule.value;coursesLoaded=true;}
  if(reminders.status==='fulfilled'){rows=reminders.value;loaded=true;}
  if(missions.status==='fulfilled'){tasks=missions.value;tasksLoaded=true;}
}catch{$('status').textContent=t('failed');}
starting=false;
setCourseBusy(false);
$('add').disabled=!loaded||!coursesLoaded;
taskButtons.forEach(button=>button.disabled=!tasksLoaded);
timetable();taskList();list();
if(new URL(location.href).searchParams.get('auth')==='error'){$('status').textContent=t('googleError');history.replaceState(null,'',location.pathname+location.hash);}
if(demoMode||account)refreshExp();
if(account)poll();
if(account&&supportsPush){
  try{const registration=await pushRegistration;
    const subscription=await registration?.pushManager?.getSubscription();
    if(subscription)await syncDevice(subscription,sampleMode);
    pushReady=Boolean(registration?.pushManager);
  }catch{$('status').textContent=t('pushFailed');}
}
$('notify').disabled=false;
const introKey=appleMobile?'miteoko-home-push-intro':'miteoko-push-intro';
function showPushIntro(){
  if(!pushReady||device||Notification.permission==='denied'||document.querySelector('dialog[open]'))return;
  if(!sampleMode&&(localStorage.getItem(introKey)||Notification.permission!=='default'))return;
  const intro=$('pushIntro');
  $('enablePush').onclick=()=>{intro.close();if(!device)$('notify').click();};
  $('dismissPush').onclick=()=>intro.close();
  intro.showModal();
  markHint();
  if(!sampleMode)localStorage.setItem(introKey,'seen');
  const timer=setTimeout(()=>intro.close(),15000);
  intro.addEventListener('close',()=>clearTimeout(timer),{once:true});
}
showPushIntro();

// Alternate eligible reminders, with one shared cooldown across visits.
function remindSetup(){
  if(document.hidden||statusNotice.textContent||document.querySelector('dialog[open], #accountMenu[open]'))return;
  if(Date.now()-Number(localStorage.getItem(lastHintKey))<24*60*60*1000)return;
  const canInstall=installation.available;
  const canNotify=pushReady&&!device&&!$('notify').disabled&&Notification.permission!=='denied';
  if(!canNotify&&!canInstall)return;
  const install=canInstall&&(!canNotify||localStorage.getItem('miteoko-last-hint-type')!=='install');
  const type=install?'install':'push';
  const button=element('button',t(type+'Nudge'));
  button.id=type+'Hint';
  button.onclick=()=>{
    statusNotice.replaceChildren();
    if(install)installation.show();
    else if(Notification.permission==='denied')guide('enable',['denied']);
    else if(!device)$('notify').click();
  };
  statusNotice.replaceChildren(button);
  localStorage.setItem('miteoko-last-hint-type',type);
  markHint();
}
if(account&&!sampleMode)setInterval(remindSetup,60000);
