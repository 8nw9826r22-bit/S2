'use strict';
const $=id=>document.getElementById(id),cv=$('c'),c=cv.getContext('2d'),TAU=Math.PI*2,now=()=>performance.now();
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),ease=(dt,tau)=>1-Math.exp(-dt/tau),wrap=d=>((d+540)%360)-180;
const load=(k,d)=>{try{return JSON.parse(localStorage[k])}catch(e){return d}},save=(k,v)=>{try{localStorage[k]=JSON.stringify(v)}catch(e){}};
const THEMES=[['Green',155,65],['BMW Night Orange',18,100],['Ice Blue',200,85],['Red',0,85],['White',150,0],['Purple',270,70],['Amber',42,100],['Pink',330,80]];
let theme=load('theme',0),mph=load('mph',true),unit=mph?0:1;
const hsl=(l,s=1,a=1)=>`hsla(${THEMES[theme][1]},${THEMES[theme][2]*s}%,${l}%,${a})`;
const sides=load('modes',[0,1]).map(i=>({i,off:0,v:0,drag:false}));
let W,H,R,CX,speed=null,acc=null,gpsT=0,gpsMsg='',started=0,head=null,shown=0,mag=null,course=null;
function size(){const d=devicePixelRatio||1,s=getComputedStyle(document.body);W=innerWidth;H=innerHeight;cv.width=W*d;cv.height=H*d;cv.style.width=W+'px';cv.style.height=H+'px';c.setTransform(d,0,0,d,0,0);
 const l=parseFloat(s.paddingLeft)||0,r=parseFloat(s.paddingRight)||0,pad=Math.max(l,r,12),gap=36;R=Math.min((H-30)/2.14,(W-2*pad-gap)/4.14);CX=[W/2-gap/2-R*1.04,W/2+gap/2+R*1.04]}
addEventListener('resize',size);size();

/* G meter */
const G={state:'off',t0:0,last:0,evT:0,u:null,u0:null,bias:[0,0,0],sum:[0,0,0],n:0,buf:[[],[]],f:[{x:0,d:0},{x:0,d:0}],x:0,y:0,peak:0,trail:[],moved:0,msg:'',text:'--',textT:0};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],norm=a=>{const m=Math.hypot(...a)||1;return a.map(v=>v/m)},flat=(a,u)=>a.map((v,i)=>v-u[i]*dot(a,u));
const angle=()=>((screen.orientation?screen.orientation.angle:window.orientation)||0);
const IOS=/iPhone|iPad|iPod/.test(navigator.userAgent)||/Mac/.test(navigator.userAgent)&&navigator.maxTouchPoints>1;
function calibrate(){Object.assign(G,{state:'cal',t0:0,n:0,sum:[0,0,0],u:null,x:0,y:0,moved:0,trail:[],buf:[[],[]],f:[{x:0,d:0},{x:0,d:0}]})}
const lp=(fc,dt)=>1/(1+1/(TAU*fc*dt));
function euro(s,v,dt){s.d+=lp(1,dt)*((v-s.x)/dt-s.d);const n=s.x+lp(.9+1.5*Math.abs(s.d),dt)*(v-s.x);s.x+=clamp(n-s.x,-3*dt,3*dt);return s.x}
function motion(e,t=now()){
 const a0=e.acceleration,g0=e.accelerationIncludingGravity,r=e.rotationRate||{};
 if(!a0||a0.x==null||!g0||g0.x==null)return;
 const k=IOS?-1:1,a=[a0.x*k,a0.y*k,a0.z*k],raw=norm([g0.x*k-a[0],g0.y*k-a[1],g0.z*k-a[2]]),spin=Math.hypot(r.alpha||0,r.beta||0,r.gamma||0);
 const dt=clamp((t-(G.last||t-16))/1000,.005,.1);G.last=G.evT=t;
 G.u=G.u?norm(G.u.map((v,i)=>v+(raw[i]-v)*ease(dt,spin>10?.25:.9))):raw;
 if(G.state==='cal'){
  if(!G.t0){G.t0=t;G.u0=raw}
  if(Math.hypot(...a)>.8||spin>5||dot(raw,G.u0)<.999||(speed>2)){calibrate();return}
  G.sum=G.sum.map((v,i)=>v+a[i]);G.n++;
  if(t-G.t0>=3000){G.bias=G.sum.map(v=>v/G.n);G.u0=G.u.slice();G.state='run'}
  return}
 if(G.state!=='run')return;
 G.moved=dot(G.u,G.u0)<.95?G.moved+dt:0;
 if(spin>70||G.moved>1.5){G.state='moved';return}
 const u=G.u,q=angle()*Math.PI/180,back=flat([0,0,-1],u),top=u[2]<0?[0,0,0]:flat([Math.sin(q),Math.cos(q),0],u),f=norm(back.map((v,i)=>v+top[i]));
 const rt=[f[1]*u[2]-f[2]*u[1],f[2]*u[0]-f[0]*u[2],f[0]*u[1]-f[1]*u[0]],h=flat(a.map((v,i)=>v-G.bias[i]),u);
 const out=[dot(h,rt),dot(h,f)].map((v,i)=>{const b=G.buf[i];b.push(v/9.81);if(b.length>7)b.shift();return euro(G.f[i],[...b].sort((x,y)=>x-y)[b.length>>1],dt)});
 let m=Math.hypot(...out),s=m<.03?0:Math.min(1,1.5/m);G.x=out[0]*s;G.y=out[1]*s;G.peak=Math.max(G.peak,m*s)}

/* sensors */
function orient(e){if(e.webkitCompassHeading!=null&&e.webkitCompassAccuracy>=0)mag=(e.webkitCompassHeading+angle()+360)%360}
function gps(p){const k=p.coords;gpsT=now();acc=k.accuracy;gpsMsg='';
 speed=k.speed==null||k.speed<0||acc>65?null:k.speed<.8?0:k.speed;course=k.heading>=0&&speed?k.heading:null}
async function start(){
 const ask=n=>window[n]&&window[n].requestPermission?window[n].requestPermission().catch(()=>'denied'):Promise.resolve('granted');
 const p=[ask('DeviceMotionEvent'),ask('DeviceOrientationEvent')];$('start').hidden=true;started=now();wake();
 const [m,o]=await Promise.all(p);
 if(m==='granted'){addEventListener('devicemotion',e=>motion(e));calibrate()}else G.msg='Motion denied';
 if(o==='granted')addEventListener('deviceorientation',orient);
 if(navigator.geolocation)navigator.geolocation.watchPosition(gps,e=>{speed=acc=course=null;gpsMsg=e.code===1?'Location denied':'No GPS signal'},{enableHighAccuracy:true,maximumAge:0});else gpsMsg='No GPS'}
$('start').onclick=start;
const wake=()=>navigator.wakeLock&&navigator.wakeLock.request('screen').catch(()=>{});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&started){wake();G.last=0}});
addEventListener('orientationchange',()=>{if(G.state!=='off')G.state='moved'});

/* drawing */
const A=d=>(d-90)*Math.PI/180,P=(r,d)=>[r*Math.cos(A(d)),r*Math.sin(A(d))];
function arc(r,a,b,col,w){c.beginPath();c.arc(0,0,r,A(a),A(b));c.strokeStyle=col;c.lineWidth=w;c.stroke()}
function ring(a,b){c.beginPath();c.arc(0,0,R,A(a),A(b));c.arc(0,0,R*.55,A(b),A(a),true);c.closePath()}
function text(s,x,y,px,col='#fff',w=500){c.font=`${w} ${px}px -apple-system,system-ui,sans-serif`;c.fillStyle=col;c.textAlign='center';c.textBaseline='middle';c.fillText(s,x,y)}
function big(s){const px=R*(s.length>3?.33:.46),cell=px*.6;[...s].forEach((ch,i)=>text(ch,(i-(s.length-1)/2)*cell,-R*.06,px,'#fff',600))}
function scale(max,minor,major,col,alpha){if(alpha<.01)return;c.globalAlpha=alpha;
 for(let i=0;i<=Math.round(max/minor);i++){const v=i*minor,d=230+260*v/max,big=Math.abs(v/major-Math.round(v/major))<.01;
  c.beginPath();c.moveTo(...P(R*.98,d));c.lineTo(...P(R*(big?.88:.93),d));c.strokeStyle=col;c.lineWidth=big?1.6:.8;c.stroke();
  if(big)text(+v.toFixed(1),...P(R*.75,clamp(d,234,486)),R*.085,col)}c.globalAlpha=1}
let frac=[0,0];
function dial(side,mode,dt){
 const g=c.createLinearGradient(0,-R,0,R);g.addColorStop(0,hsl(4));g.addColorStop(1,hsl(21));ring(0,360);c.fillStyle=g;c.fill();
 arc(R+4,0,360,hsl(45,.25,.45),1.2);
 const t=(now()-started)/1400,sweep=started&&t<1?Math.sin(t*Math.PI):null;
 let val=0,sec=0,read='--',ic='⌖';
 const scales=col=>{if(mode===0){scale(220,5,20,col,1-unit);scale(360,10,40,col,unit)}else scale(1.5,.1,.5,col,1)};
 if(mode<2){
  if(mode===0){val=speed==null?0:speed*(2.23694+(3.6-2.23694)*unit)/(220+140*unit);sec=acc==null?0:clamp(1-(acc-5)/60,0,1);read=acc==null?(gpsMsg||'--'):'±'+Math.round(acc)+' m'}
  else{const m=Math.hypot(G.x,G.y);val=m/1.5;sec=G.peak/1.5;ic='G';read=G.state==='run'?`${G.text}  peak ${G.peak.toFixed(1)}`:(G.msg||'--')}
  if(sweep!=null)val=sweep;
  frac[side]+=(clamp(val,0,1)-frac[side])*ease(dt,.15);const end=230+260*frac[side];
  scales('#fff');
  if(frac[side]>.002){c.save();ring(230,end);c.clip();const s=c.createLinearGradient(-R,R,R,-R);s.addColorStop(0,hsl(97,.2));s.addColorStop(1,hsl(68,.4));c.fillStyle=s;c.fillRect(-R,-R,2*R,2*R);scales(hsl(9,.6));c.restore()}
 }else{ic='✦';read=head==null?'No compass':course!=null&&speed>2.2?'GPS course':'Magnetic';
  for(let h=0;h<360;h+=5){const d=h-shown,big=h%30===0;c.beginPath();c.moveTo(...P(R*.98,d));c.lineTo(...P(R*(big?.89:.93),d));c.strokeStyle='#fff';c.lineWidth=big?1.6:.7;c.stroke();
   if(big&&Math.abs(wrap(d-180))>30)text(h%90?h:'NESW'[h/90],...P(R*.76,d),R*(h%90?.075:.13),'#fff',h%90?500:700)}
  c.beginPath();c.moveTo(0,-R*.87);c.lineTo(-6,-R*1.02);c.lineTo(6,-R*1.02);c.fillStyle=hsl(65);c.fill()}
 arc(R*1.06,140,220,hsl(30,.4,.35),2);if(sec)arc(R*1.06,220-80*sec,220,hsl(85,.3),2.5);
 c.beginPath();c.arc(0,0,R*.53,0,TAU);c.fillStyle='#000';c.fill();arc(R*.53,0,360,hsl(22,.7),1.5);
 for(let i=0;i<24;i++)arc(R*.53,195+i*5,201+i*5,hsl(48,1,Math.sin(Math.PI*(i+1)/25)),2.5);
 text(ic+'  '+read,0,R*.77,R*(read.length>10?.08:.095));
 if(mode===0){big(speed==null?'--':String(Math.round(speed*(mph?2.23694:3.6))));text(mph?'mph':'km/h',0,R*.25,R*.12,'#8e8e93')}
 else if(mode===2){big(head==null?'--':Math.round(shown+360)%360+'°');text(head==null?'':['N','NE','E','SE','S','SW','W','NW'][Math.round((shown+360)/45)%8],0,R*.25,R*.12,'#8e8e93')}
 else{const k=R*.44/1.2;for(const r of[.5,1]){c.beginPath();c.arc(0,0,r*k,0,TAU);c.strokeStyle='#444';c.lineWidth=1;c.stroke();text(r,r*k*.72,r*k*.72,R*.06,'#777')}
  if(G.state==='run'){G.trail.forEach((p,i)=>{c.beginPath();c.arc(-p[0]*k,p[1]*k,3,0,TAU);c.fillStyle=hsl(60,1,i/60);c.fill()});c.beginPath();c.arc(-G.x*k,G.y*k,R*.05,0,TAU);c.fillStyle='#fff';c.fill()}
  else if(G.state==='cal'){const p=G.t0?clamp((G.last-G.t0)/3000,0,1):0;arc(R*.42,0,360*p,hsl(60),4);text('Hold still',0,0,R*.12)}
  else if(G.state==='moved'){text('Recalibrate',0,-R*.06,R*.12);text('Double-tap',0,R*.12,R*.085,'#8e8e93')}
  else text('--',0,0,R*.3)}}
let prev=now();
function frame(){const t=now(),dt=Math.min(.05,(t-prev)/1000);prev=t;
 unit+=((mph?0:1)-unit)*ease(dt,.14);
 if(gpsT&&t-gpsT>5000){speed=acc=course=null;gpsMsg='GPS lost'}
 if(G.evT&&t-G.evT>2000){G.state='off';G.msg='No sensor data'}else if(G.state==='off'&&started&&G.evT&&t-G.evT<200)calibrate();
 if(t-G.textT>=200){G.textT=t;G.text=Math.hypot(G.x,G.y).toFixed(1)+' g'}
 if(G.state==='run'){G.trail.push([G.x,G.y]);if(G.trail.length>36)G.trail.shift()}
 const w=course==null?0:clamp((speed*3.6-6)/4,0,1),target=mag==null?(w?course:null):(mag+wrap((course??mag)-mag)*w);
 head=target;if(head!=null)shown=(shown+wrap(head-shown)*ease(dt,.25)+360)%360;
 c.clearRect(0,0,W,H);const S=R*2.3;
 sides.forEach((s,n)=>{if(!s.drag){s.v+=(-260*s.off-28*s.v)*dt;s.off+=s.v*dt}
  c.save();c.translate(CX[n]+1.5*Math.sin(t/41000),H/2+1.5*Math.cos(t/53000));c.beginPath();c.arc(0,0,R*1.09,0,TAU);c.clip();
  for(const k of[-1,0,1]){const y=s.off+k*S;if(Math.abs(y)>=S-2)continue;c.save();c.translate(0,y);dial(n,(s.i+k+3)%3,dt);c.restore()}c.restore()});
 requestAnimationFrame(frame)}
frame();

/* gestures */
const touches=new Map(),lastTap=[0,0];let tapTimer=[0,0];
cv.addEventListener('pointerdown',e=>{const n=e.clientX<W/2?0:1,p={x:e.clientX,y:e.clientY,n,t:now(),kind:''};touches.set(e.pointerId,p);
 try{cv.setPointerCapture(e.pointerId)}catch(_){}
 p.timer=setTimeout(()=>{if(!p.kind){p.kind='long';$('themes').hidden=false}},500)});
cv.addEventListener('pointermove',e=>{const p=touches.get(e.pointerId);if(!p)return;const dx=e.clientX-p.x,dy=e.clientY-p.y,s=sides[p.n];
 if(!p.kind&&Math.hypot(dx,dy)>12){clearTimeout(p.timer);p.kind=Math.abs(dy)>Math.abs(dx)?'swipe':'none';if(p.kind==='swipe'){s.drag=true;p.base=s.off-dy}}
 if(p.kind==='swipe')s.off=clamp(p.base+dy,-R*2.2,R*2.2)});
function end(e){const p=touches.get(e.pointerId);if(!p)return;touches.delete(e.pointerId);clearTimeout(p.timer);const s=sides[p.n],n=p.n;
 if(p.kind==='swipe'){s.drag=false;s.v=0;const v=(e.clientY-p.y)/Math.max(1,now()-p.t);
  if(e.type==='pointerup'&&(Math.abs(s.off)>R*.6||Math.abs(v)>.45&&Math.abs(s.off)>20)){const dir=Math.sign(s.off);s.i=(s.i-dir+3)%3;s.off-=dir*R*2.3;save('modes',sides.map(q=>q.i))}}
 else if(!p.kind&&e.type==='pointerup'){const t=now();clearTimeout(tapTimer[n]);
  if(t-lastTap[n]<320){lastTap[n]=0;if(s.i===1&&G.state!=='off'){G.peak=0;calibrate()}}
  else{lastTap[n]=t;if(s.i===0)tapTimer[n]=setTimeout(()=>{mph=!mph;save('mph',mph)},330)}}}
cv.addEventListener('pointerup',end);cv.addEventListener('pointercancel',end);
THEMES.forEach(([name,h,s],i)=>{const b=document.createElement('button');b.textContent=name;b.style.background=`hsl(${h},${s}%,${s?28:40}%)`;b.onclick=()=>{theme=i;save('theme',i);$('themes').hidden=true};$('themes').append(b)});
['touchmove','gesturestart','gesturechange','contextmenu','dblclick'].forEach(n=>document.addEventListener(n,e=>e.preventDefault(),{passive:false}));
window.dbg={G,motion,calibrate,angle,sides,set:(s,h)=>{speed=s;mag=h;acc=6}};
