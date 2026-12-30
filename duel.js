// Kamera Düello: oda sistemi + insan tespiti
(()=>{
const C=window.DUEL_CONFIG||{};
let sb,uid,code=null,room=null,players=[],channel,timer,model,people=[],seenAt=0,target=null,playing=false,lastHp=100;
const el=document.createElement('div');
el.innerHTML=`<style>
#lobby{position:fixed;inset:0;z-index:20;background:#06121ce8;color:#fff;display:none;flex-direction:column;justify-content:center;align-items:center;gap:10px;padding:20px;text-align:center}
#lobby input,#lobby button{width:min(280px,90%);padding:12px;border-radius:10px;border:0;font-size:16px}
#lobby button{background:#ff5a36;color:#fff;font-weight:700}
#hpbar{position:fixed;top:calc(8px + env(safe-area-inset-top));left:8px;right:8px;z-index:8;display:none;justify-content:space-between;color:#fff;font-weight:700;text-shadow:0 0 4px #000}
#warn{position:fixed;top:30%;left:0;right:0;z-index:8;text-align:center;font:700 22px sans-serif;color:#ffd23d;text-shadow:0 0 6px #000;pointer-events:none}
#tools{position:fixed;left:8px;top:40%;z-index:8;display:none;flex-direction:column;gap:8px}
</style>
<div id="hpbar"><span id="me"></span><span id="opp"></span></div><div id="warn"></div>
<div id="tools"><button id="learn">Rakibi tanıt</button><button id="quit">Ayrıl</button></div>
<div id="lobby"><h2>1v1 Düello</h2><p id="info"></p>
<div id="join" style="display:contents"><input id="nick" maxlength="16" placeholder="Takma adın"><button id="create">Oda kur</button><input id="rcode" maxlength="5" placeholder="Oda kodu"><button id="enter">Odaya katıl</button></div>
<div id="inroom" style="display:none"><button id="ready">Hazırım</button><button id="begin">Maçı başlat</button><button id="leave">Odadan ayrıl</button></div></div>`;
document.body.append(el);
const warn=(t,ms=1500)=>{$('warn').textContent=t;clearTimeout(warn.t);warn.t=setTimeout(()=>$('warn').textContent='',ms);};
const info=t=>$('info').textContent=t;
const me=()=>players.find(p=>p.uid===uid), foe=()=>players.find(p=>p.uid!==uid);
async function rpc(fn,args){const{data,error}=await sb.rpc(fn,args);if(error)throw new Error(error.message);return data;}
const safe=f=>async()=>{try{await f();}catch(e){info(e.message);warn(e.message);}};

async function connect(){
  if(sb&&uid)return;
  if(!C.url||C.url.includes('BURAYA'))throw new Error('config.js içine Supabase bilgilerini yaz.');
  sb=supabase.createClient(C.url,C.key,{auth:{storage:sessionStorage}});
  let{data:{session}}=await sb.auth.getSession();
  if(!session){const r=await sb.auth.signInAnonymously();if(r.error)throw r.error;session=r.data.session;}
  uid=session.user.id;
}
async function enterRoom(c){
  code=c;
  channel=sb.channel('room-'+c)
    .on('postgres_changes',{event:'*',schema:'public',table:'rooms',filter:'code=eq.'+c},refresh)
    .on('postgres_changes',{event:'*',schema:'public',table:'players',filter:'room_code=eq.'+c},refresh).subscribe();
  timer=setInterval(async()=>{await sb.rpc('ping',{p_code:code});refresh();},2000);
  await refresh();
}
async function leave(){
  if(!code)return;const c=code;code=null;clearInterval(timer);sb.removeChannel(channel);
  room=null;players=[];target=null;stop();await sb.rpc('leave_room',{p_code:c});show();
}
async function refresh(){
  const c=code;if(!c)return;
  const[r,p]=await Promise.all([sb.from('rooms').select().eq('code',c).maybeSingle(),sb.from('players').select().eq('room_code',c)]);
  if(c!==code||r.error||p.error)return;
  room=r.data;players=p.data;
  if(!room||!me()){await leave();info('Oda kapandı.');return;}
  show();
}
function stop(){playing=false;over=true;firing=false;$('tools').style.display=$('hpbar').style.display='none';}
function show(){
  $('join').style.display=code?'none':'contents';$('inroom').style.display=code?'contents':'none';
  if(!code){$('lobby').style.display='flex';info('Oda kur veya kodla katıl.');return;}
  const m=me(),o=foe();
  if(room.status==='playing'){
    if(!playing){playing=true;lastHp=100;target=null;startGame();$('lobby').style.display='none';$('tools').style.display=$('hpbar').style.display='flex';warn('Önce nişangâhı rakibine tutup "Rakibi tanıt"a bas',5000);}
    if(m.hp<lastHp){$('dmg').style.opacity=1;setTimeout(()=>$('dmg').style.opacity=0,250);navigator.vibrate?.(120);}
    lastHp=hp=m.hp;
    $('me').textContent='SEN '+m.hp;$('opp').textContent=(o?o.name+' '+o.hp:'');
    return;
  }
  stop();$('lobby').style.display='flex';
  const res=room.status==='finished'?(room.winner===uid?'KAZANDIN! ':'KAYBETTİN. '):'';
  info(`${res}Oda: ${code} | ${players.map(p=>p.name+(p.ready?' ✓':'')).join(' - ')}`);
  $('ready').textContent=m.ready?'Hazır değilim':'Hazırım';
  $('begin').style.display=room.host===uid?'':'none';
  $('begin').disabled=!(players.length===2&&players.every(p=>p.ready));
}

// --- insan tespiti ---
const cv=document.createElement('canvas'),cx=cv.getContext('2d',{willReadFrequently:true});
function signature(b){ // gövde rengi histogramı
  const[x,y,w,h]=b,d=cx.getImageData(Math.max(0,x+w*.3),Math.max(0,y+h*.22),Math.max(1,w*.4),Math.max(1,h*.45)).data;
  const hist=new Array(72).fill(0);let n=0;
  for(let i=0;i<d.length;i+=4){
    const r=d[i],g=d[i+1],bl=d[i+2],mx=Math.max(r,g,bl),dl=mx-Math.min(r,g,bl);let k;
    if(!mx||dl/mx<.2)k=64+Math.min(7,mx>>5);
    else{let hu=mx===r?((g-bl)/dl+6)%6:mx===g?(bl-r)/dl+2:(r-g)/dl+4;k=Math.floor(hu/6*16)*4+Math.min(3,mx>>6);}
    hist[k]++;n++;
  }
  return hist.map(v=>v/(n||1));
}
const similar=(a,b)=>a.reduce((s,v,i)=>s+Math.min(v,b[i]),0);
async function detect(){
  if(model&&playing&&video.videoWidth){
    cv.width=480;cv.height=Math.round(480*video.videoHeight/video.videoWidth);
    cx.drawImage(video,0,0,cv.width,cv.height);
    const found=await model.detect(cv,10,.5);
    people=found.filter(f=>f.class==='person').map(f=>({box:f.bbox,sig:signature(f.bbox)}));seenAt=performance.now();
  }
  setTimeout(detect,120);
}
function aimed(){ // nişangâh ekranın ve videonun ortasıdır
  if(performance.now()-seenAt>700)return null;
  const x=cv.width/2,y=cv.height/2;
  return people.filter(p=>{const[a,b,w,h]=p.box;return x>a+w*.1&&x<a+w*.9&&y>b&&y<b+h;})
    .sort((p,q)=>Math.abs(p.box[0]+p.box[2]/2-x)-Math.abs(q.box[0]+q.box[2]/2-x))[0]||null;
}
const baseShoot=shoot;
shoot=function(){
  const before=ammo;baseShoot();
  if(!playing||ammo>=before)return;
  const p=aimed();if(!p)return;
  if(!target)return warn('Önce rakibini tanıt!');
  if(similar(p.sig,target)<(C.match||.5))return warn('⚠ BU RAKİBİN DEĞİL! Başka birine ateş ettin.',2200);
  warn('İSABET!',600);
  sb.rpc('hit_opponent',{p_code:code,p_damage:Math.round(WP[wi].dmg*4)}).then(refresh);
};
scanRoom=async function(){ // eski oda taraması yerine lobi
  over=true;show();
  try{info('Yapay zekâ yükleniyor…');model=await cocoSsd.load({base:'lite_mobilenet_v2'});detect();await connect();show();}
  catch(e){info('Hata: '+e.message);}
};
$('learn').onclick=()=>{const p=aimed();if(!p)return warn('Nişangâhta insan yok.');target=p.sig;warn('Rakip kaydedildi ✓');};
const nick=()=>$('nick').value.trim()||'Oyuncu';
$('create').onclick=safe(async()=>{await connect();await enterRoom(await rpc('create_room',{p_name:nick()}));});
$('enter').onclick=safe(async()=>{await connect();const c=$('rcode').value.trim().toUpperCase();await rpc('join_room',{p_code:c,p_name:nick()});await enterRoom(c);});
$('ready').onclick=safe(async()=>{await rpc('set_ready',{p_code:code,p_ready:!me().ready});await refresh();});
$('begin').onclick=safe(async()=>{await rpc('start_match',{p_code:code});await refresh();});
$('leave').onclick=$('quit').onclick=safe(leave);
})();
