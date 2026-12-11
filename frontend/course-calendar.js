export const dayMs=86400000;

// Dates passed here use Vietnam calendar fields expressed in UTC.
export function mondayOf(date){
  const daysSinceMonday=(date.getUTCDay()+6)%7;
  return new Date(date.getTime()-daysSinceMonday*dayMs).toISOString().slice(0,10);
}

export function dateAfter(date,days){
  return new Date(Date.parse(date+'T00:00:00Z')+days*dayMs).toISOString().slice(0,10);
}

export function courseMeetsInWeek(weekStarts,date){
  return !weekStarts || weekStarts.includes(mondayOf(date));
}

export function coursesOverlap(a,b){
  return a.weekday===b.weekday && a.starts<b.ends && b.starts<a.ends &&
    (!a.week_starts || !b.week_starts || a.week_starts.some(week=>b.week_starts.includes(week)));
}
