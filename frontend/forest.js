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

// Fill the low fork first on each side, even when the earlier week was missed.
const tips=[[234,251],[366,244],[252,169],[345,155]];
const pairedTips=[[252,256],[348,190],[252,169],[345,106]];
function branchSlots(weeks,count){
  // Any pair shares the low fork, including weeks 1+3 and 2+4.
  let earned=0,unused=count;
  return weeks.map(({points})=>points>=branchExp?earned++:unused++);
}

export function branchLayout(weeks){
  const count=branchesAt(weeks).length;
  return branchSlots(weeks,count).map(slot=>{
    const [x,y]=(count===2?pairedTips:tips)[slot];
    return {slot,x,y};
  });
}

// Date buttons stay in calendar order. Only earned weeks consume a growing tip.
export function weekLayout(weeks){
  const layout=branchLayout(weeks);
  if(!layout.length)return [];
  const labels=layout.map(({slot,y},i)=>({
    right:slot%2===1,
    y:weeks[i].points>=branchExp?y:300-i*65
  }));
  // Prefer alternating sides for empty dates when both crowns allow it.
  if(branchesAt(weeks).length===2 && layout.every(({slot},i)=>slot>=2||slot%2===i%2)){
    labels.forEach((label,i)=>label.right=i%2===1);
  }
  // Leave room for touch targets on the same side, even across a missed week.
  const gap=(a,b)=>a.right===b.right?94:12;
  for(let i=labels.length-1;i>=0;i--){
    const label=labels[i];
    for(const later of labels.slice(i+1))label.y=Math.max(label.y,later.y+gap(label,later));
  }
  labels[0].y=Math.min(labels[0].y,weeks[0].points>=branchExp?298:360);
  labels.forEach((label,i)=>{
    for(const earlier of labels.slice(0,i))label.y=Math.min(label.y,earlier.y-gap(label,earlier));
  });
  return labels;
}

const species=[
  // Outline, deep shade, midtone, sunlit leaves, highlights
  ['#476332','#54803a','#82b440','#b6d94a','#edf380'],
  ['#a45570','#ce7193','#ef97b1','#ffc5d4','#fff1e9'],
  ['#96512c','#c96931','#ec9037','#ffb957','#ffe599'],
  ['#255941','#357855','#57a365','#88cb70','#d0eb89'],
  ['#7c3943','#ac4341','#df6047','#ff9860','#ffe498'],
  ['#52467e','#735ba1','#9980c2','#cab0ee','#f7e5ff'],
  ['#946127','#c48b26','#e9b435','#ffdc65','#fff4ac'],
  ['#20584e','#317865','#51a887','#85d5a2','#dcf7b3']
];

const boughs=[[1.15,-12],[1.14,12],[1.13,-14],[1.08,9]];

// Horizontal spread, height and lean for each of the four growing tips.
const habits=[
  [[0,0,1,1,0],[0,0,1,1,0],[0,0,1,1,0],[0,0,1,1,0]],
  [[-5,-5,.94,.97,-13],[-3,4,1.08,1.03,5],[9,-6,.92,1.04,12],[5,7,.93,.95,15]],
];

const cloud='M-65 4Q-78-13-59-24Q-61-41-42-42Q-35-56-19-51Q-9-67 10-56Q31-63 38-43Q58-45 59-24Q78-17 65 2Q77 21 55 27Q52 46 29 39Q14 57-2 43Q-22 56-33 39Q-55 44-57 25Q-74 21-65 4Z';
const tuft='M-35 2Q-43-13-28-18Q-24-32-9-26Q4-40 14-25Q32-28 31-12Q46 0 30 10Q26 26 10 19Q-2 33-13 19Q-31 25-35 2Z';
const sprays=[
  [[-36,-4, .85],[14,5,1.18],[41,-14,.67],[-7,-30,1]],
  [[27,2,1],[-22,8,1.04],[-40,-16,.69],[3,-29,1.13]],
  [[-33,0,.96],[33,-10,.96],[7,8,.81],[-13,-26,1.08]],
  [[-29,7,1],[29,0,1.07],[-39,-14,.65],[-6,-28,1.14]]
];

function canopy(kind,i){
  const [edge,dark,mid,sun,glint]=species[kind];
  const spray=sprays[(kind+i)%4];
  const clusters=spray.map(([x,y,size],j)=>`
    <g transform="translate(${x} ${y}) rotate(${x/2+(i-j)*8}) scale(${size})">
      <path d="${tuft}" fill="${j<2?mid:sun}" stroke="${edge}" stroke-opacity=".44" stroke-width="2.4"/>
      <path d="M-31-6Q-25-24-12-20Q-2-34 10-21Q22-25 26-10Q16-16 10-6Q1-13-8-4Q-19-13-31-6" fill="${j<2?sun:glint}" opacity=".58"/>
      <path d="M-20 4q-1-9 10-10q0 10-10 10M-6 7Q-4-3 7 1Q5 9-6 7" fill="${j<2?sun:glint}"/>
    </g>`).join('');
  const detail=[
    '<path fill="#fff7b4" d="M-10 1Q-8-11 1-10Q0 0-10 1M-6 6Q2-4 9 3Q6 10-6 6"/>',
    '<path fill="#fff6ef" d="M0-4C-10-16 8-18 3-5C13-14 18 1 5 1C19 7 4 16 2 5C-3 18-15 8-5 2C-19 2-12-11 0-4"/><circle r="3.7" fill="#ffb949"/>',
    '<circle r="9" fill="#c34a22"/><circle cy="-2" r="8" fill="#ff742e"/><circle cx="-3" cy="-5" r="3" fill="#ffdb88"/><path fill="#678439" d="M0-9q3-11 13-7Q10-7 0-9"/>',
    '<path fill="#324c3c" d="M0 0Q-19-3-16-15Q-6-16 0-5Q5-19 16-16Q13-4 0 0"/><circle cy="8" r="9" fill="#563680"/><circle cx="-7" cy="-3" r="8" fill="#8961bf"/><circle cx="7" r="8" fill="#70489e"/><path stroke="#e8c8ff" stroke-width="3" stroke-linecap="round" d="M-10-6l2-1M4-3h2"/>',
    '<path fill="#ffe092" d="M0-14 4-5 12-8 9 0 14 3 3 8 0 14-2 8-14 3-9 0-12-8-4-5Z"/>',
    '<g fill="#f7dcff" stroke="#ab79cf"><circle cy="-6" r="6"/><circle cx="-6" r="6"/><circle cx="6" r="6"/><circle cy="7" r="5"/></g><circle fill="#ffc459" r="3"/>',
    '<path fill="#a06324" d="M-7-3Q-10 8 0 12Q10 8 7-3Z"/><path fill="#633f2a" d="M-10-2Q-9-11 0-10L3-15 5-14 4-9Q10-8 10-2Z"/>',
    '<path d="M-8 3Q-4-10 3-11L9 1" fill="none" stroke="#365c36" stroke-width="2"/><circle cx="-8" cy="6" r="7" fill="#be2343"/><circle cx="8" cy="4" r="7" fill="#f14652"/><path stroke="#ffd6c6" stroke-width="3" stroke-linecap="round" d="M-11 4l1-1M5 2l1-1"/>'
  ][kind];
  const accents=spray.slice(0,3).map(([x,y],j)=>
    `<g transform="translate(${x-5} ${y+9}) rotate(${i*27-j*42}) scale(${j===0?1:.73})">${detail}</g>`).join('');
  return `<path d="${cloud}" fill="${dark}" stroke="${edge}" stroke-width="3.4"/>
    <path fill="${mid}" d="M-62 0Q-72-19-49-23Q-49-44-21-44Q1-63 26-42Q55-41 58-17Q74 3 51 14Q46 34 24 24Q15 43-6 29Q-27 43-36 24Q-53 29-62 0"/>
    ${clusters}${accents}`;
}

function sproutLeaves(){
  const [edge,dark,mid,sun,glint]=species[0];
  const leaf=`<path fill="${dark}" stroke="${edge}" stroke-width="5" d="M0 0Q-12-31 7-54Q13-72 36-73Q54-88 77-75Q100-70 95-48Q96-32 77-24Q73-6 48-7Q28 10 0 0Z"/>
    <path fill="${mid}" d="M1-10Q-5-38 13-54Q21-70 40-68Q58-84 79-70Q98-60 85-42Q73-24 56-26Q33-3 1-10"/>
    <path fill="${sun}" d="M7-24Q7-48 26-53Q32-68 49-65Q66-80 83-61Q88-48 74-43Q63-35 49-41Q35-24 24-33Z"/>
    <path fill="${glint}" d="M38-49Q40-62 54-58Q54-46 38-49M59-57Q64-67 74-60Q69-50 59-57"/>
    <path fill="${dark}" d="M-2-2Q12-31 56-45Q25-27 8 0Z"/>`;
  return `<g stroke-linejoin="round">
    <g transform="translate(302 265) scale(-1.09 1.09) rotate(-12)">${leaf}</g>
    <g transform="translate(297 263) scale(1.19) rotate(-7)">${leaf}</g>
  </g>`;
}

function treeFace(count){
  const eyes='<ellipse cx="-12" cy="-3" rx="4" ry="5.5"/><ellipse cx="12" cy="-3" rx="4" ry="5.5"/>';
  const expressions=[
    `<path d="M-19-6q7 7 13-2M6-8q6 9 13 2" fill="none" stroke="#422a25" stroke-width="4"/>
     <path fill="#8dddff" d="M-14-2q-9 16 0 16t0-16M14-2q-9 16 0 16t0-16"/>
     <path fill="#fff" d="M-16 6h2v4h-2zM12 6h2v4h-2z"/>
     <path d="M-7 12Q0-5 7 12Q0 9-7 12"/> `,
    `${eyes}<path d="M-18-10l9-4M9-14l9 4M-6 10q6-8 12 0" fill="none" stroke="#422a25" stroke-width="3"/>`,
    `${eyes}<path d="M-5 7h10" stroke="#422a25" stroke-width="3"/>`,
    `${eyes}<path d="M-7 4q7 11 14 0" fill="none" stroke="#422a25" stroke-width="3.5"/>`,
    `<path d="M-19-2q6-12 12 0M7-2q6-12 12 0" fill="none" stroke="#422a25" stroke-width="4"/>
     <path d="M-10 3Q0 6 10 3C9 21-9 21-10 3"/>
     <path fill="#ff938d" d="M-6 12Q0 7 6 12Q0 18-6 12"/>`
  ];
  return `<g transform="translate(299 322) rotate(-5)" fill="#422a25" data-expression="${count}">
    <path d="M-22 4h5M17 4h5" stroke="#f3a080" stroke-width="5"/>
    ${expressions[count]}
  </g>`;
}

export function treeArt(weeks,index){
  const kind=index%species.length;
  const layout=branchLayout(weeks);
  const count=branchesAt(weeks).length;

  const crowns=weeks.map(({points},i)=>{
    if(points<branchExp)return '';
    const {slot,x,y}=layout[i];
    const [size,angle]=boughs[slot];
    const [sx,sy,width,height,tilt]=habits[Math.floor(kind/2)%habits.length][slot];
    let center=x;
    if(count===1 || (count===3 && slot>=2))center=300;
    const level=count===2?y:y+sy;
    const spread=count===1?1.24:1;
    return `<g transform="translate(${center+sx} ${level}) rotate(${angle+tilt}) scale(${size*width*spread} ${size*height})">
      <g class="crown" data-week="${i}">${canopy(kind,i)}</g>
    </g>`;
  }).join('');
  let trunk=count>=2
    ? 'C270 295 235 297 218 273L218 243Q277 288 301 252L364 202Q381 242 345 267Q318 282 323 310'
    : 'C275 290 275 278 281 250L318 250Q320 279 323 310';
  if(count===2){
    // Tuck the fork inside the two crowns, tapering toward the higher one.
    trunk='C270 295 248 288 233 269Q277 268 301 245L334 200Q338 225 327 249C316 273 319 294 323 310';
  }
  // Keep the roots anchored as the young trunk grows.
  const scale=count?1:.73;
  return `<g transform="translate(300 375) scale(${scale}) translate(-300 -375)">
    <ellipse cx="302" cy="373" rx="113" ry="27" fill="#3b582c" opacity=".18"/>
    <ellipse cx="303" cy="375" rx="70" ry="14" fill="#394621" opacity=".22"/>
    <g stroke-linecap="round" stroke-linejoin="round">
      <path fill="#966044" stroke="#573b30" stroke-width="4.5" d="
        M272 375 C259 382 237 373 249 363
        C266 350 275 338 272 314
        ${trunk}
        C325 336 333 349 354 362
        C369 376 343 382 322 375
        Q316 374 311 382 C301 397 281 390 278 379 Q277 373 272 375Z"/>
      <path fill="#734731" d="
        M319 293Q310 295 308 300Q311 324 308 348Q321 371 351 371
        Q359 370 348 362C323 348 319 320 321 300Z
        M277 365Q274 345 282 321Q266 357 253 362Q242 373 262 374Z
        M311 342Q314 371 294 387Q303 391 314 376Q318 371 331 375Z"/>
      <path fill="#b77b50" d="
        M281 373C279 353 296 340 293 308C306 336 286 359 294 383Q284 384 281 373"/>
      <path fill="none" stroke="#754632" stroke-width="3" d="M271 375Q281 369 282 353M319 374Q308 369 307 356M331 354L339 363M296 286Q299 291 295 301"/>
      <path fill="none" stroke="#df9f69" stroke-width="3" d="M287 366Q287 360 291 353M260 367L267 360"/>
      ${treeFace(count)}
    </g>
    <path fill="#659637" d="M232 375q-4-12-14-17q11-1 17 8q-3-14 5-20l3 19q6-9 15-8l-11 17ZM344 378q-4-12-11-15q11 0 16 6q1-12 10-15l-3 15q11-9 18-6l-13 14Z"/>
    <path fill="#bfdd52" d="M238 375l-10-10 12 6 9-9-4 13M349 378l-8-10 11 6 12-7-8 11Z"/>
    ${crowns || sproutLeaves()}</g>`;
}

export function playNature(onError){
  const audio=new Audio('/forest.mp3');
  audio.loop=true;
  let active=true;
  const failed=()=>{if(active)onError();};
  audio.onerror=failed;
  audio.play().catch(failed);
  return ()=>{
    active=false;
    audio.onerror=null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  };
}
