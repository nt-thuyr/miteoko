const $=id=>document.getElementById(id);
const copy={
  vi:{title:'Từng ngày, từng việc một.',subtitle:'Lịch học, nhắc việc và tiến độ trong tầm tay.',google:'Đăng nhập bằng Google',guest:'Tiếp tục với chế độ khách',install:'Cài MiteOko',installSub:'Thêm vào màn hình chính.',installHelp:'iPhone: Chia sẻ → Thêm vào Màn hình chính. Android: menu → Cài đặt ứng dụng.',unavailable:'Đăng nhập Google chưa khả dụng.',failed:'Không tải được trạng thái đăng nhập.',tags:['Lịch nhắc','Nhiệm vụ','Thành tựu']},
  ja:{title:'一日を、一つずつ。',subtitle:'時間割、タスク、進捗を手の中に。',google:'Googleでログイン',guest:'ゲストとして続ける',install:'MiteOkoをインストール',installSub:'ホーム画面に追加。',installHelp:'iPhone: 共有 → ホーム画面に追加。Android: メニュー → アプリをインストール。',unavailable:'Googleログインは現在利用できません。',failed:'ログイン状態を確認できません。',tags:['リマインダー','タスク','実績']}
};
let language=localStorage.getItem('miteoko-lang')==='ja'?'ja':'vi';
let available=true;
let installPrompt=null;
const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{type:'module'}).catch(()=>{});
const dark=(localStorage.getItem('miteoko-theme')??(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'))==='dark';
document.documentElement.dataset.theme=dark?'dark':'light';
function paint(){
  const c=copy[language];document.documentElement.lang=language;
  document.querySelectorAll('.landing-language .flag-button').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.lang===language)));
  $('landingTitle').textContent=c.title;$('landingSubtitle').textContent=c.subtitle;
  $('landingGoogleText').textContent=c.google;$('landingGuest').firstChild.textContent=c.guest+' ';
  $('landingInstallTitle').textContent=c.install;$('landingInstallSubtitle').textContent=c.installSub;
  $('landingInstallButton').setAttribute('aria-label',c.install);
  if($('landingInstallHelp').textContent)$('landingInstallHelp').textContent=c.installHelp;
  for(let i=0;i<3;i++)$('landingTag'+['One','Two','Three'][i]).textContent=c.tags[i];
  $('landingGoogle').setAttribute('aria-disabled',String(!available));
  $('landingGoogle').title=available?'':c.unavailable;
}
for(const button of document.querySelectorAll('.landing-language .flag-button'))button.onclick=()=>{language=button.dataset.lang;localStorage.setItem('miteoko-lang',language);paint();};
$('landingGoogle').onclick=event=>{if(!available){event.preventDefault();$('landingStatus').textContent=copy[language].unavailable;}};
if(installed)$('landingInstall').hidden=true;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
window.addEventListener('appinstalled',()=>{$('landingInstall').hidden=true;});
$('landingInstallButton').onclick=async()=>{
  if(installPrompt){const prompt=installPrompt;installPrompt=null;await prompt.prompt();}
  else $('landingInstallHelp').textContent=copy[language].installHelp;
};
paint();
try{
  const response=await fetch('/api/auth/session',{cache:'no-store'});
  if(!response.ok)throw new Error('Session unavailable');
  const session=await response.json();
  if(session.authenticated)location.replace('/app.html');
  else{available=session.google_available;paint();}
}catch{$('landingStatus').textContent=copy[language].failed;}
