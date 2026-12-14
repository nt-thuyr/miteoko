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

// The same four branch tips anchor both the weekly badges and the forest crowns.
export const tips=[[210,245],[390,203],[242,134],[335,86]];
const species=[
  // Outline, deep shade, midtone, sunlit leaves, highlights
  ['#476332','#54803a','#82b440','#b6d94a','#edf380'],
  ['#a45570','#ce7193','#ef97b1','#ffc5d4','#fff1e9'],
  ['#96512c','#c96931','#ec9037','#ffb957','#ffe599'],
  ['#255941','#357855','#57a365','#88cb70','#d0eb89']
];

const boughs=[[19,-11,1.15,-12],[-20,0,1.14,12],[3,4,1.24,-18],[-8,3,1.13,9]];

// Horizontal spread, height and lean for each of the four growing tips.
const habits=[
  [[0,0,1,1,0],[0,0,1,1,0],[0,0,1,1,0],[0,0,1,1,0]],
  [[-5,-9,.94,.97,-13],[-3,15,1.08,1.13,5],[15,-19,.92,1.17,18],[13,15,.86,.95,21]],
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
    '<path fill="#324c3c" d="M0 0Q-19-3-16-15Q-6-16 0-5Q5-19 16-16Q13-4 0 0"/><circle cy="8" r="9" fill="#563680"/><circle cx="-7" cy="-3" r="8" fill="#8961bf"/><circle cx="7" r="8" fill="#70489e"/><path stroke="#e8c8ff" stroke-width="3" stroke-linecap="round" d="M-10-6l2-1M4-3h2"/>'
  ][kind];
  const accents=spray.slice(0,3).map(([x,y],j)=>
    `<g transform="translate(${x-5} ${y+9}) rotate(${i*27-j*42}) scale(${j===0?1:.73})">${detail}</g>`).join('');
  return `<path d="${cloud}" fill="${dark}" stroke="${edge}" stroke-width="3.4"/>
    <path fill="${mid}" d="M-62 0Q-72-19-49-23Q-49-44-21-44Q1-63 26-42Q55-41 58-17Q74 3 51 14Q46 34 24 24Q15 43-6 29Q-27 43-36 24Q-53 29-62 0"/>
    ${clusters}${accents}`;
}

export function treeArt(weeks,index){
  const kind=index%species.length;
  const crowns=weeks.map(({points},i)=>{
    if(points<branchExp)return '';
    const [x,y]=tips[i], [dx,dy,size,angle]=boughs[i];
    const [sx,sy,width,height,tilt]=habits[Math.floor(kind/2)][i];
    return `<g transform="translate(${x+dx+sx} ${y+dy+sy}) rotate(${angle+tilt}) scale(${size*width} ${size*height})">
      <g class="crown" data-week="${i}">${canopy(kind,i)}</g>
    </g>`;
  }).join('');
  return `<g>
    <ellipse cx="302" cy="373" rx="113" ry="27" fill="#3b582c" opacity=".18"/>
    <ellipse cx="303" cy="375" rx="70" ry="14" fill="#394621" opacity=".22"/>
    <g stroke-linecap="round" stroke-linejoin="round">
      <path fill="#966044" stroke="#573b30" stroke-width="4.5" d="
        M272 375 C259 382 237 373 249 363
        C266 350 275 338 272 314
        C270 295 235 297 218 273
        Q213 267 197 263 C188 260 191 250 200 252
        L212 255 Q199 238 208 236
        C220 232 222 267 258 273
        Q276 277 277 264
        C280 230 297 212 268 181
        Q252 162 233 157 C218 153 219 140 232 143
        L246 147 Q230 123 240 122
        C251 119 252 153 284 170
        Q299 178 301 156 Q302 142 296 122
        C294 111 305 109 310 124
        Q316 113 327 85 C331 73 346 79 340 92
        C310 149 323 163 316 203
        Q307 252 346 233
        Q369 221 382 200 C390 188 401 196 395 206
        L384 222 Q395 221 405 216
        C416 212 421 223 409 229
        C384 238 368 257 345 264
        Q320 271 323 310
        C325 336 333 349 354 362
        C369 376 343 382 322 375
        Q316 374 311 382 C301 397 281 390 278 379 Q277 373 272 375Z"/>
      <path fill="#734731" d="
        M338 88Q310 142 315 169Q314 206 300 225Q309 197 304 171Q309 132 338 88
        M412 222C378 232 362 256 326 255Q303 255 308 300
        Q311 324 308 348Q321 371 351 371
        Q359 370 348 362C323 348 319 320 321 291Q322 267 344 262Q363 257 386 237Z
        M198 257Q220 264 226 273Q244 292 267 295Q278 298 280 316Q280 291 263 287Q241 284 226 268Z
        M277 365Q274 345 282 321Q266 357 253 362Q242 373 262 374Z
        M311 342Q314 371 294 387Q303 391 314 376Q318 371 331 375Z"/>
      <path fill="#b77b50" d="
        M242 129Q254 157 277 171Q307 190 298 218C285 252 299 266 290 293
        Q282 276 285 251Q299 203 272 181Q249 161 242 129
        M211 242Q232 278 267 278Q246 288 225 266Z
        M281 373C279 353 296 340 293 308C306 336 286 359 294 383Q284 384 281 373
        M319 245Q354 242 388 203Q368 238 337 245Z"/>
      <path fill="none" stroke="#754632" stroke-width="3" d="M271 375Q281 369 282 353M319 374Q308 369 307 356M331 354L339 363M296 278Q299 291 295 301M312 194Q312 177 309 170"/>
      <path fill="none" stroke="#df9f69" stroke-width="3" d="M289 244Q293 232 293 225M287 366Q287 360 291 353M260 367L267 360"/>
      <g transform="translate(299 322) rotate(-5)" fill="#422a25">
        <ellipse cx="-12" cy="-3" rx="3.7" ry="5"/><ellipse cx="12" cy="-3" rx="3.7" ry="5"/>
        <path d="M-5 5Q0 12 5 5" stroke="#422a25" stroke-width="3" fill="none"/>
        <path d="M-22 4h5M17 4h5" stroke="#e09972" stroke-width="4"/>
      </g>
    </g>
    <path fill="#659637" d="M232 375q-4-12-14-17q11-1 17 8q-3-14 5-20l3 19q6-9 15-8l-11 17ZM344 378q-4-12-11-15q11 0 16 6q1-12 10-15l-3 15q11-9 18-6l-13 14Z"/>
    <path fill="#bfdd52" d="M238 375l-10-10 12 6 9-9-4 13M349 378l-8-10 11 6 12-7-8 11Z"/>
    ${crowns}</g>`;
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
