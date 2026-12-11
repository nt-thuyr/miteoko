const classCode=/\d{5,8}\s*[-–]\s*[A-Z]{2,5}\d{3,5}[A-Z0-9]*(?:\s*\([^()\n]{1,15}\))?/;
const weekdayText=String.raw`T(?:hứ)?\s*[2-7]|CN|Chủ\s+nhật`;
const slotStart=new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(?:(?:Sáng|Chiều|Tối)\s*)?(?:(${weekdayText})\s*,?\s*)?Tuần\s*:|(?:(?:Sáng|Chiều|Tối)\s*)?(${weekdayText})\s*,?\s*(?=Tiết|\[))`,'giu');
const slotTime=/^\s*([\d,\s–-]+?)\s*(?:Tiết\s*\d+(?:\s*[-–]\s*\d+)?\s*)?\[\s*(\d{1,2}:[0-5]\d)\s*[-–]\s*(\d{1,2}:[0-5]\d)\s*\]/iu;
const recordNumber=/^[1-9]\d{0,2}$/;
const footer=/^(?:Liên kết nhanh|Copyright\b|©\s*\d{4}|Thời khoá biểu\s*-\s*Cổng thông tin|ĐẠI HỌC BÁCH KHOA HÀ NỘI$)/iu;

function courseName(value=''){
  const name=value.trim();
  if(!name || name.length>120 || !/\p{L}/u.test(name) || classCode.test(name) ||
    /^(?:Học phần|Lịch học|STT|Offline|Online|Hybrid|Giảng viên|Vắng|Điểm)$|^(?:Tiết\s*\d|(?:Tuần|Thay đổi|Code)\s*:|Kỳ\s+(?:AB?$|B$|\d)|HD\s*\d|https?:|\d+[.)])/iu.test(name) ||
    name.search(slotStart)===0 ||
    /^[A-Z]{1,3}\d+[-.]\d+$/i.test(name) || footer.test(name))return '';
  return name;
}

function readWeeks(raw){
  const weeks=new Set();
  for(const range of raw.split(',')){
    const match=/^(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?$/.exec(range.trim());
    if(!match)return [];
    const first=Number(match[1]),last=Number(match[2]??match[1]);
    if(first<1||last>52||first>last)return [];
    for(let week=first;week<=last;week++)weeks.add(week);
  }
  return [...weeks].sort((a,b)=>a-b);
}

function textEntries(text){
  const fields=text.split(/[\n\t]/).map(field=>field.trim()).filter(Boolean);
  const header=fields.findIndex((field,index)=>field==='STT'&&fields.slice(index+1,index+8).includes('Học phần'));
  let start=header+1;
  // Without the header, leave the name immediately before the first class code available.
  if(header<0){
    const firstCode=fields.findIndex(field=>classCode.test(field));
    if(firstCode>=0)start=Math.max(0,firstCode-3);
  }
  const end=fields.findIndex((field,index)=>index>start&&footer.test(field));
  const content=fields.slice(start,end<0?fields.length:end);
  const markers=[],consumedCodes=new Set();
  for(const [index,field] of content.entries()){
    if(recordNumber.test(field)){
      const following=content[index+1]??'';
      const code=classCode.exec(following);
      const named=courseName(code?following.slice(0,code.index):following);
      const nearby=content.slice(index+2,index+5);
      const nextCode=nearby.findIndex(part=>classCode.test(part));
      if(code || named&&(nextCode===0 || nearby.some(part=>/^(?:Sáng|Chiều|Tối|Tuần|Tiết|Offline|Online|T\s*[2-7]|CN)(?:\s|,|:|$)/i.test(part)))){
        markers.push({index,name:named});
        if(code)consumedCodes.add(index+1);
        else if(nextCode===0)consumedCodes.add(index+2);
      }
      continue;
    }
    const code=classCode.exec(field);
    if(!code||consumedCodes.has(index))continue;
    const inline=courseName(field.slice(0,code.index).replace(/^\d+\s+/,''));
    const prior=inline?'':courseName(content[index-1]);
    markers.push({index:prior?index-1:index,name:inline||prior});
  }
  return markers.map(({index,name},i)=>({name,schedule:content.slice(index,markers[i+1]?.index).join('\n')}));
}

function htmlEntries(html){
  const template=document.createElement('template');
  template.innerHTML=html;
  // A template is inert. Only text from the matching cells is used.
  function cellText(node){
    const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT),parts=[];
    for(let child=walker.nextNode();child;child=walker.nextNode())parts.push(child.textContent);
    return parts.join(' ').normalize('NFC').replace(/\s+/g,' ').trim();
  }
  const records=[];
  const courseTables=new Set(Array.from(template.content.querySelectorAll('thead')).filter(head=>{
    const text=cellText(head);
    return text.includes('Học phần')&&text.includes('Lịch học');
  }).map(head=>head.closest('table')));
  for(const row of template.content.querySelectorAll('tr')){
    const cells=Array.from(row.cells,cellText);
    const identity=cells.findIndex(cell=>classCode.test(cell));
    const table=row.closest('table');
    if(identity>=0&&row.cells[identity].querySelector('table'))continue;
    if(identity>=0)courseTables.add(table);
    records.push({cells,identity,table});
  }
  return records.flatMap(({cells,identity,table})=>{
    if(identity>=0){
      const [before,after]=cells[identity].split(classCode);
      const name=courseName(before)||courseName(cells[identity-1]);
      return [{name,schedule:[after,...cells.slice(identity+1)].join(' ')}];
    }
    if(courseTables.has(table)&&recordNumber.test(cells[0])&&cells.length>2)
      return [{name:courseName(cells[1]),schedule:cells.slice(2).join(' ')}];
    return [];
  });
}

function collectSlots(entries){
  const sessions=new Map();
  const skipped=[];
  for(const {name,schedule} of entries){
    // A change notice is a one-off exception, separate from scheduled weeks.
    const regular=schedule.split(/Thay đổi\s*:/i)[0];
    const markers=[...regular.matchAll(slotStart)];
    if(!markers.length)skipped.push({name,reason:name?'importMissingSchedule':'importMissingName'});
    for(const [i,match] of markers.entries()){
      const [,day,dayWithoutWeeks]=match;
      const segment=regular.slice(match.index+match[0].length,markers[i+1]?.index);
      const time=slotTime.exec(segment);
      const weekText=time?.[1]??/^\s*([\d,\s–-]+)/.exec(segment)?.[1];
      const weeks=dayWithoutWeeks||!weekText?[]:readWeeks(weekText);
      const givenDay=day??dayWithoutWeeks;
      const weekday=givenDay?Number(givenDay.match(/[2-7]/)?.[0]??1)-1:null;
      const starts=time?.[2].padStart(5,'0'),ends=time?.[3].padStart(5,'0');
      let reason='';
      if(!name)reason='importMissingName';
      else if(weekday===null)reason='importMissingDay';
      else if(!weeks.length)reason='importMissingWeeks';
      else if(!starts||starts>=ends||ends>='24:00')reason='importMissingTime';
      if(reason){skipped.push({name,reason});continue;}
      const key=JSON.stringify([name,weekday,starts,ends]);
      const entry=sessions.get(key)??{name,weekday,starts,ends,weeks:new Set()};
      for(const week of weeks)entry.weeks.add(week);
      sessions.set(key,entry);
    }
  }
  const slots=Array.from(sessions.values(),entry=>({...entry,weeks:[...entry.weeks].sort((a,b)=>a-b)}));
  slots.sort((a,b)=>(a.weekday+6)%7-(b.weekday+6)%7||a.starts.localeCompare(b.starts));
  return {slots,skipped};
}

export function parseTimetable(text,html=''){
  const normalized=text.normalize('NFC').replace(/\r\n?/g,'\n').replace(/\u00a0/g,' ');
  const markup=html||(/^\s*</.test(normalized)?normalized:'');
  const plain=collectSlots(markup===normalized?[]:textEntries(normalized));
  if(!markup)return plain;
  const structured=collectSlots(htmlEntries(markup));
  return structured.slots.length>=plain.slots.length&&structured.slots.length+structured.skipped.length?structured:plain;
}
