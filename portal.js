// Registration, login and member approval, plus the shared database, for the app's own web address.
window.PORTAL=(()=>{
if(!window.PORTAL_CONFIG?.url)return{open:()=>{document.getElementById('status').textContent='This map isn’t open yet. Come back soon.';return new Promise(()=>{})}};
const C=window.PORTAL_CONFIG,sb=supabase.createClient(C.url,C.key),$=i=>document.getElementById(i),RANK={viewer:1,commenter:2,editor:3,owner:4};
const ROLES={viewer:'Can view',commenter:'Can comment and rate',editor:'Can edit places'};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const css=document.createElement('style');css.textContent=`#gate{position:fixed;inset:0;z-index:2000;background:var(--sun);overflow:auto;display:grid;place-items:center;padding:24px 16px}
#gate>div{width:min(100%,400px)}#gate h1{color:var(--on-sun);text-align:center;margin-bottom:20px;white-space:nowrap;font-size:clamp(40px,14vw,60px)}#gate form,#gate .box{background:var(--bg);border-radius:18px;padding:20px;display:grid;gap:14px}#gate label{font-weight:600;font-size:15px;display:grid;gap:5px}#gate input{width:100%}#gate h2{margin:0}#gate p{margin:0}
#gate .two{display:grid;grid-template-columns:1fr 1fr;gap:6px;background:var(--fill);padding:5px;border-radius:14px}#gate .two button{border:0;background:none}#gate .two button[aria-pressed=true]{background:var(--bg);color:var(--ink)}#gate .err{color:var(--on-sun);font-weight:600}
#people{margin-bottom:22px}#people li{flex-wrap:wrap}#people .who{flex:1 1 180px;min-width:0;overflow-wrap:anywhere}#people select{width:auto;max-width:100%}#people .acts2{display:flex;gap:8px;flex-wrap:wrap}.dot{display:inline-block;min-width:20px;border-radius:99px;background:var(--restaurant);color:#fff;font-size:13px;padding:0 6px;margin-left:5px}`;document.head.append(css);
let me=null,members=[],requests=[],subs={},data={},lastPull=0,enter;
const gate=h=>{let g=$('gate');if(!g){g=document.createElement('div');g.id='gate';document.body.append(g)}g.innerHTML='<div><h1 lang="zh-Hant">民以食為天</h1>'+h+'</div>';return g};
const MSG={invalid_credentials:'That email and password don’t match.',user_already_exists:'That email is already registered. Log in instead.',email_exists:'That email is already registered. Log in instead.',weak_password:'Choose a longer or less common password.',over_request_rate_limit:'Too many tries. Wait a few minutes.',over_email_send_rate_limit:'Too many sign-ups right now. Try again in an hour.',email_address_invalid:'Check your email address.',email_not_confirmed:'Open the link in the email we sent you, then log in.',signup_disabled:'Registration is closed.'};
const say=e=>MSG[e?.code]||(e?.name==='AuthRetryableFetchError'?'Can’t connect. Check your internet and try again.':'That didn’t work. Try again.');
function forms(reg,msg='',keep={}){
  const g=gate(`<form><div class="two"><button type="button" data-m="1" aria-pressed="${reg}">Register</button><button type="button" data-m="0" aria-pressed="${!reg}">Log in</button></div>
  ${reg?`<label>Your name<input name="name" required maxlength="40" autocomplete="name" value="${esc(keep.name)}"></label>`:''}
  <label>Email<input name="email" type="email" required autocomplete="email" value="${esc(keep.email)}"></label>
  <label>Password<input name="password" type="password" required ${reg?'minlength="8"':''} autocomplete="${reg?'new':'current'}-password"></label>
  ${reg?`<p class="small" style="margin-top:-8px">At least 8 characters.</p><label>Message to the owner (optional)<input name="note" maxlength="200" placeholder="It’s Ka Yan from hiking" value="${esc(keep.note)}"></label>`:''}
  <p class="err" role="alert">${esc(msg)}</p><button class="go">${reg?'Ask to join':'Log in'}</button>${reg?'<p class="small">This is a private food map. The owner approves each person, and sees your email and message.</p>':''}</form>`);
  const f=g.querySelector('form'),vals=()=>Object.fromEntries(new FormData(f));
  g.querySelector('.two').onclick=e=>{const m=e.target.dataset.m;if(m)forms(m==='1','',vals())};
  f.onsubmit=async e=>{e.preventDefault();const v=vals(),b=f.querySelector('.go');if(reg&&!v.name.trim())return void(f.querySelector('.err').textContent='Add your name.');b.disabled=true;f.querySelector('.err').textContent='';
    const {data:d,error}=reg?await sb.auth.signUp({email:v.email.trim(),password:v.password,options:{data:{name:v.name.trim(),note:v.note.trim()}}}):await sb.auth.signInWithPassword({email:v.email.trim(),password:v.password});
    if(error){b.disabled=false;f.querySelector('.err').textContent=say(error);return}
    if(!d.session)return forms(false,'Check your email for a confirmation link, then log in.',{email:v.email});
    check()};
}
const logout=async()=>{await sb.auth.signOut({scope:'local'}).catch(()=>{});location.reload()};
function waiting(m){const g=gate(`<div class="box"><h2>${m.role==='blocked'?'You don’t have access':'Waiting for approval'}</h2><p>${m.role==='blocked'?'The owner has closed your access to this map.':`Thanks, ${esc(m.name)}. The owner needs to approve you. This page opens the map by itself once they do.`}</p><button id="gOut">Log out</button></div>`);$('gOut').onclick=logout;if(m.role==='pending')setTimeout(()=>$('gOut')&&(document.hidden?document.addEventListener('visibilitychange',()=>check(),{once:true}):check()),15000)}
async function check(){
  const {data:{session}}=await sb.auth.getSession();if(!session)return forms(true);
  const {data:m,error}=await sb.from('members').select('id,name,role').eq('id',session.user.id).maybeSingle();
  if(error){const g=gate('<div class="box"><h2>Can’t connect</h2><p>Check your internet and try again.</p><button id="gTry" class="go">Try again</button><button id="gOut">Log out</button></div>');$('gTry').onclick=check;$('gOut').onclick=logout;return}
  if(!m)return logout();
  if(!RANK[m.role])return waiting(m);
  me=m;$('gate')?.remove();enter();
}
// --- database, in the shape the app uses ---
const bad=r=>{if(r.error)throw r.error;return r.data};
async function pull(t){const all=new Map();for(let from=0;;from+=1000){const d=bad(await sb.from(t).select('id,data').order('id').range(from,from+999));d.forEach(x=>all.set(x.id,x.data));if(d.length<1000)break}data[t]=all;push(t)}
const push=t=>subs[t]?.({metadata:{fromCache:false},docs:[...data[t]].map(([id,v])=>({id,data:()=>v}))});
const put=(t,id,v)=>{if(!data[t])return;v===undefined?data[t].delete(id):data[t].set(id,v);push(t)};
const merge=(a,b)=>{const o={...a};for(const k in b)o[k]=b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])?merge(o[k]||{},b[k]):b[k];return o};
const db={collection:t=>({onSnapshot:(f,err)=>{subs[t]=f;pull(t).catch(err)}}),doc:p=>{const [t,id]=p.split('/');const save=async v=>{
    if(t==='scores'){bad(await sb.rpc('save_score',{patch:v}));put(t,id,merge(data.scores?.get(id)||{},v))}
    else{bad(t==='comments'||t==='photos'?await sb.from(t).insert({id,data:v}):await sb.from(t).upsert({id,data:v}));put(t,id,v)}};
  return{set:save,update:save,delete:async()=>{const d=bad(await sb.from(t).delete().eq('id',id).select('id'));if(!d.length&&data[t]?.has(id))throw Error('Not allowed');put(t,id)}}}};
// Photo files sit in a private bucket; only members get short-lived links to them.
const box=()=>sb.storage.from('photos'),file=x=>x.by+'/'+x.id+'.jpg';
const store={urls:async l=>{const d=bad(await box().createSignedUrls(l.map(file),3600));return Object.fromEntries(d.map((r,i)=>[l[i].id,r.signedUrl||'']))},
  add:async(id,v,blob)=>{const f=file({...v,id});bad(await box().upload(f,blob,{contentType:'image/jpeg',cacheControl:'31536000'}));try{await db.doc('photos/'+id).set(v)}catch(e){await box().remove([f]).catch(()=>{});throw e}},
  remove:async x=>{await db.doc('photos/'+x.id).delete();const r=await box().remove([file(x)]);if(r.error)console.error(r.error)}};
const user={profiles:async()=>Object.fromEntries(members.map(m=>[m.id,{name:m.name}]))};
// --- members ---
async function people(){members=bad(await sb.from('members').select('id,name,role').order('created_at'));if(me.role==='owner')requests=bad(await sb.from('requests').select('id,email,note'));draw()}
function draw(){
  let el=$('people');if(!el){el=document.createElement('div');el.id='people';$('fBody').before(el);el.onclick=act;el.onchange=act}
  const R=new Map(requests.map(r=>[r.id,r])),own=me.role==='owner',wait=members.filter(m=>m.role==='pending'),out=members.filter(m=>m.role==='blocked'),on=members.filter(m=>RANK[m.role]);
  const info=m=>`<div class="who"><b>${esc(m.name)}${m.id===me.id?' (you)':''}</b>${own&&R.has(m.id)?`<div class="small">${esc(R.get(m.id).email)}</div>`:''}${m.role==='pending'&&R.get(m.id)?.note?`<div>“${esc(R.get(m.id).note)}”</div>`:''}</div>`;
  const sel=(m,v,label)=>`<select data-${label}="${m.id}" aria-label="What ${esc(m.name)} can do">${Object.entries(ROLES).map(([k,n])=>`<option value="${k}" ${k===v?'selected':''}>${n}</option>`).join('')}</select>`;
  el.innerHTML=(own&&wait.length?`<h3>Asking to join</h3><ul class="rows">${wait.map(m=>`<li>${info(m)}<div class="acts2">${sel(m,'commenter','new')}<button class="go" data-ok="${m.id}">Approve</button><button data-no="${m.id}">Decline</button></div></li>`).join('')}</ul>`:'')+
  `<h3>Members</h3><ul class="rows">${on.map(m=>`<li>${info(m)}${m.role==='owner'?'<span class="small">Owner</span>':own?`<div class="acts2">${sel(m,m.role,'role')}<button data-no="${m.id}">Remove</button></div>`:`<span class="small">${ROLES[m.role]}</span>`}</li>`).join('')}</ul>`+
  (own&&out.length?`<h3>No access</h3><ul class="rows">${out.map(m=>`<li>${info(m)}<button data-back="${m.id}">Let back in</button></li>`).join('')}</ul>`:'')+
  `<div class="chips" style="margin-top:14px">${own?'<button class="go" data-copy="1">Copy link for friends</button><button data-imp="1">Import places</button><input type="file" id="impFile" accept=".json,application/json" hidden>':''}<button data-out="1">Log out</button></div><p class="small" id="impMsg" role="status"></p>`;
  const nav=document.querySelector('#nav [data-v=friends]');nav.innerHTML='Friends'+(own&&wait.length?`<span class="dot" aria-label="${wait.length} asking to join">${wait.length}</span>`:'');
}
async function bring(f){
  const file=f.files[0],m=$('impMsg');f.value='';if(!file)return;
  try{let o;try{o=JSON.parse(await file.text())}catch{}
    if(o?.foodmap!==1||!o.places||typeof o.places!=='object'){m.textContent='That isn’t a places file. Choose my-places.json.';return}
    const all=Object.entries(o.places),rows=all.filter(([id])=>!data.places.has(id)).map(([id,v])=>({id,data:{...v,by:me.id}}));
    for(let i=0;i<rows.length;i+=100){m.textContent=`Importing ${Math.min(i+100,rows.length)} of ${rows.length}…`;bad(await sb.from('places').insert(rows.slice(i,i+100)))}
    await pull('places');$('impMsg').textContent=`Imported ${rows.length} places.`+(all.length>rows.length?` ${all.length-rows.length} were already here.`:'');
  }catch(x){console.error(x);await pull('places').catch(()=>{});$('impMsg').textContent='The import stopped part way. Choose the file again to add the rest.'}
}
async function act(e){
  const d=e.target.dataset,click=e.type==='click';let id,role;
  if(click&&d.out)return logout();
  if(click&&d.copy){try{await navigator.clipboard.writeText(location.origin+location.pathname);e.target.textContent='Link copied'}catch{e.target.textContent=location.origin+location.pathname}return}
  if(click&&d.imp)return $('impFile').click();
  if(!click&&e.target.id==='impFile')return bring(e.target);
  if(click&&d.ok){id=d.ok;role=$('people').querySelector(`[data-new="${id}"]`).value}
  else if(click&&d.back){id=d.back;role='commenter'}
  else if(click&&d.no){const m=members.find(x=>x.id===d.no);if(!e.target.dataset.sure){e.target.dataset.sure=1;e.target.textContent=(m.role==='pending'?'Decline ':'Remove ')+m.name+'?';return}id=d.no;role='blocked'}
  else if(!click&&d.role){id=d.role;role=e.target.value}
  else return;
  e.target.disabled=true;
  try{if(!bad(await sb.from('members').update({role}).eq('id',id).select('id')).length)throw Error('Not allowed');await people()}catch(x){console.error(x);e.target.disabled=false;const p=document.createElement('p');p.className='small';p.setAttribute('role','alert');p.textContent='That wasn’t saved. Try again.';$('people').append(p)}
}
async function refresh(){if(Date.now()-lastPull<30000)return;lastPull=Date.now();const m=bad(await sb.from('members').select('id,name,role').eq('id',me.id).maybeSingle());if(!m||m.role!==me.role)return location.reload();await Promise.all([...Object.keys(subs).map(pull),people()])}
return{open:()=>new Promise(res=>{enter=async()=>{
  lastPull=Date.now();await people().catch(console.error);
  sb.channel('map').on('postgres_changes',{event:'*',schema:'public'},c=>{if(c.table==='members'){const r=c.new;if(r?.id===me.id&&r.role!==me.role)return location.reload();people().catch(console.error)}else if(['places','comments','scores','photos'].includes(c.table))put(c.table,(c.new?.id||c.old?.id),c.eventType==='DELETE'?undefined:c.new.data)}).subscribe();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh().catch(console.error)});
  res({db,user,store,me:me.id,edit:RANK[me.role]>=3,write:RANK[me.role]>=2})};check()})};
})();
