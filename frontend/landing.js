import {appleMobile,bindInstall,bindGuide,icon,t,lang,toggleLanguage,paintLanguageToggle} from './ui.js';
import {bindTheme} from './theme.js';
const $=id=>document.getElementById(id);
const copy={
  vi:{title:'Từng ngày, từng việc một.',subtitle:'Lịch học, nhắc việc và tiến độ trong tầm tay.',google:'Đăng nhập bằng Google',guest:'Tiếp tục với chế độ khách',install:'Cài MiteOko',installSub:'Thêm vào màn hình chính.',unavailable:'Đăng nhập Google chưa khả dụng.',failed:'Không tải được trạng thái đăng nhập.',tags:['Lịch nhắc','Nhiệm vụ','Thành tựu']},
  ja:{title:'一日を、一つずつ。',subtitle:'時間割、タスク、進捗を手の中に。',google:'Googleでログイン',guest:'ゲストとして続ける',install:'MiteOkoをインストール',installSub:'ホーム画面に追加。',unavailable:'Googleログインは現在利用できません。',failed:'ログイン状態を確認できません。',tags:['リマインダー','タスク','実績']}
};
let available=true;
let signedOut=false;
const installation=bindInstall($('landingInstallButton'),()=>{
  if(signedOut)installation.suggest();
});
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{type:'module'}).catch(()=>{});
bindGuide(installation);
const updateTheme=bindTheme($('landingTheme'));
function paint(){
  icon($('help'),'help',t('guide'));
  icon($('closeGuide'),'close',t('close'));
  const c=copy[lang];document.documentElement.lang=lang;updateTheme();
  paintLanguageToggle($('landingLanguage'));
  $('landingTitle').textContent=c.title;$('landingSubtitle').textContent=c.subtitle;
  $('landingDemoText').textContent=lang==='vi'?'Khám phá tài khoản mẫu':'デモアカウントを試す';
  $('landingGoogleText').textContent=c.google;$('landingGuestText').textContent=c.guest;
  $('landingInstallTitle').textContent=appleMobile?t('homeTitle'):c.install;$('landingInstallSubtitle').textContent=appleMobile?t('installBenefit'):c.installSub;
  $('landingInstallButton').setAttribute('aria-label',c.install);
  for(let i=0;i<3;i++)$('landingTag'+['One','Two','Three'][i]).textContent=c.tags[i];
  $('landingGoogle').setAttribute('aria-disabled',String(!available));
  $('landingGoogle').title=available?'':c.unavailable;
}
$('landingLanguage').onclick=()=>{toggleLanguage();paint();};
$('landingGoogle').onclick=event=>{if(!available){event.preventDefault();$('landingStatus').textContent=copy[lang].unavailable;}};
$('landingInstall').hidden=installation.installed;
paint();
try{
  const response=await fetch('/api/auth/session',{cache:'no-store'});
  if(!response.ok)throw new Error('Session unavailable');
  const session=await response.json();
  if(session.authenticated)location.replace('/app.html');
  else{available=session.google_available;paint();signedOut=true;installation.suggest();}
}catch{$('landingStatus').textContent=copy[lang].failed;}
