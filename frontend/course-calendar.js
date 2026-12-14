export const dayMs=86400000;

export function isEveReminder(row,course){
  return row.minutes_before!=null && row.time>course.starts;
}

export function reminderDay(row,course){
  return (course.weekday+(isEveReminder(row,course)?6:0))%7;
}

// Dates passed here use Vietnam calendar fields expressed in UTC.
export function mondayOf(date){
  const daysSinceMonday=(date.getUTCDay()+6)%7;
  return new Date(date.getTime()-daysSinceMonday*dayMs).toISOString().slice(0,10);
}

export function dateAfter(date,days){
  return new Date(Date.parse(date+'T00:00:00Z')+days*dayMs).toISOString().slice(0,10);
}

export function courseMeetsOnDate(course,date){
  const day=date.toISOString().slice(0,10);
  return (!course.start_date||day>=course.start_date) && (!course.end_date||day<=course.end_date) &&
    (!course.week_starts||course.week_starts.includes(mondayOf(date)));
}

export function courseMeetsInWeek(course,date){
  const classDate=new Date(date.getTime()+((course.weekday+6)%7)*dayMs);
  return courseMeetsOnDate(course,classDate);
}

export function coursesOverlap(a,b){
  if(a.weekday!==b.weekday||a.starts>=b.ends||b.starts>=a.ends)return false;
  const weeks=a.week_starts??b.week_starts;
  if(weeks)return weeks.some(week=>{
    const classDate=new Date(Date.parse(week+'T00:00:00Z')+((a.weekday+6)%7)*dayMs);
    return courseMeetsOnDate(a,classDate)&&courseMeetsOnDate(b,classDate);
  });
  const start=[a.start_date,b.start_date].filter(Boolean).sort().at(-1);
  const end=[a.end_date,b.end_date].filter(Boolean).sort()[0];
  if(start&&end&&start>end)return false;
  if(!start||!end)return true;
  const offset=(a.weekday-new Date(start+'T00:00:00Z').getUTCDay()+7)%7;
  return dateAfter(start,offset)<=end;
}
