import {dateAfter} from './course-calendar.js';

export const weeksPerTree=4;
export const branchExp=30;

// Keep empty calendar weeks in their original slots even after a scheduler gap.
export function forestWeeks(records){
  const weeks=[];
  for(const record of records){
    let last=weeks.at(-1);
    while(last && dateAfter(last.week_start,7)<record.week_start){
      last={...last,week_start:dateAfter(last.week_start,7),points:0,tasks:0,checks:0};
      weeks.push(last);
    }
    weeks.push(record);
  }
  return weeks;
}

export function branchesAt(weeks,index=weeks.length-1){
  return weeks.slice(0,index+1).filter(week=>week.points>=branchExp);
}
