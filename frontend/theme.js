import {icon,t} from './ui.js';

export function bindTheme(button){
  const key='miteoko-theme';
  const system=matchMedia('(prefers-color-scheme: dark)');
  const root=document.documentElement;
  const meta=document.querySelector('meta[name="theme-color"]');
  const mark=button.querySelector('[aria-hidden]');
  const label=button.querySelector('.theme-label');

  function paint(){
    const dark=(localStorage.getItem(key)??(system.matches?'dark':'light'))==='dark';
    const action=t(dark?'light':'dark');
    root.dataset.theme=dark?'dark':'light';
    meta.content=dark?'#1b1923':'#f7f5f1';
    icon(mark,dark?'sun':'moon');
    button.title=action;
    button.setAttribute('aria-label',action);
    if(label)label.textContent=action;
  }

  button.onclick=()=>{
    localStorage.setItem(key,root.dataset.theme==='dark'?'light':'dark');
    paint();
  };
  system.addEventListener('change',paint);
  window.addEventListener('storage',event=>{
    if(event.key===key||event.key===null)paint();
  });
  window.addEventListener('pageshow',paint);
  return paint;
}
