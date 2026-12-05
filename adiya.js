/* Tanpa penyimpanan browser: semua data hidup di memori halaman dan disimpan ke Supabase */
const memStore={d:{},getItem(k){return Object.prototype.hasOwnProperty.call(this.d,k)?this.d[k]:null},setItem(k,v){this.d[k]=String(v)},removeItem(k){delete this.d[k]},clear(){this.d={}}};
/* Pemberitahuan error di layar (supaya tidak white screen tanpa penjelasan) */
(function(){
  const show=(msg)=>{const a=document.getElementById("app");if(!a)return;if(a.querySelector(".boot-err"))return;const d=document.createElement("div");d.className="boot-err";d.style.cssText="margin:24px;padding:16px;border:1px solid #f0b4b4;background:#fff5f5;border-radius:14px;color:#7a1d1d;font:14px/1.6 system-ui,Arial;white-space:pre-wrap;word-break:break-word";d.textContent="Ada error di halaman:\n"+msg;a.prepend(d)};
  window.addEventListener("error",e=>show((e.message||"")+" (baris "+(e.lineno||"?")+")"));
  window.addEventListener("unhandledrejection",e=>show(String(e.reason&&e.reason.message||e.reason)));
})();
/* ===== SUPABASE ===== */
const SB_URL="https://xvepkdavgazzywuuplyy.supabase.co";
const SB_KEY="sb_publishable_vVnRDLgWYq1X3tdnN8JZlw_hD79r3ky";
const SB_ROW="adiya_v4";
let sb=window.supabase?window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:false}}):null;
let knownEv=new Set();
// Admin tidak boleh menyimpan state awal sebelum data server selesai dimuat.
window.adminDataLoaded=false;
async function epochOk(){
  if(!sb||window.myEpoch===undefined)return true;
  try{
    const r=await sb.from("app_state").select("data").eq("id","reset").maybeSingle();
    const at=r.data?.data?.at||"";
    if(at!==window.myEpoch){toast("Data sudah dihapus dari server. Muat ulang halaman ini.");return false}
    return true;
  }catch(e){return true}
}
/* ===== Panitia & peserta: login dicek di server, simpanan lewat server ===== */
if(window.ADMIN_PAGE)memStore.removeItem("adiya_staff");
window.staffTok=window.ADMIN_PAGE?"":(memStore.getItem("adiya_staff")||"");
(()=>{const p=(()=>{try{return JSON.parse(atob(window.staffTok.split(".")[0]))}catch(e){return null}})();if(window.staffTok&&(!p||!p.exp||p.exp<Date.now())){window.staffTok="";memStore.removeItem("adiya_staff")}})();
const tokPayload=t=>{try{return JSON.parse(atob(t.split(".")[0]))}catch(e){return null}};
async function staffLogin(role,code,key){
  try{
    const r=await fetch(STAFF_LOGIN_FN,{method:"POST",headers:APIH,body:JSON.stringify({role,code})}).then(x=>x.json());
    if(!r.token){console.error("staff-login",r);toast("Login gagal: "+(r.error||"kode tidak dikenali (server)"));return}
    const p=tokPayload(r.token);
    window.staffTok=r.token;memStore.setItem("adiya_staff",r.token);
    if(role==="panitia"){
      const d=await fetch(STAFF_API_FN,{method:"POST",headers:APIH,body:JSON.stringify({action:"read",token:r.token})}).then(x=>x.json());
      if(!d.data){toast("Data event tidak bisa dibuka: "+(d.error||"")); return}
      M.events=[d.data];
      ensure(d.data.db);
    }else{
      await sbLoad();
      M.events=M.events.filter(e=>e.id===p.eid);
    }
    ok(key);
    const finish=(r,id,x,md,pg)=>{signIn(r,id,x);mode=md;page=pg;lastKey=null;render()};
    if(role==="panitia") finish("panitia",p.id,{eid:p.eid},"admin","home");
    else finish("peserta",null,{eid:p.eid,tcode:p.tcode},"participant","dashboard");
  }catch(err){console.error("staff-login",err);toast("Gagal menghubungi server: "+err.message)}
}
async function staffSave(verifyTeamCode=""){
  const p=tokPayload(window.staffTok||"");
  if(!p)return false;
  let body={action:"save",token:window.staffTok};
  if(p.role==="panitia"){
    const ev=M.events.find(e=>e.id===p.eid);
    if(!ev)return false;
    body.data=ev;
  }else{
    const t=(M.events.find(e=>e.id===p.eid)?.db?.teams||[]).find(x=>x.code===p.tcode);
    if(!t)return false;
    body.unit=t.unit||"";body.thanksMsg=t.thanksMsg||"";
  }
  try{
    const r=await fetch(STAFF_API_FN,{method:"POST",headers:APIH,body:JSON.stringify(body)}).then(async x=>{const j=await x.json();if(!x.ok)throw new Error(j.error||("HTTP "+x.status));return j});
    if(r.error){if(/sesi/i.test(r.error)){window.staffTok="";memStore.removeItem("adiya_staff")}throw new Error(r.error)}
    // Untuk penambahan peserta, pastikan perubahan benar-benar sudah terbaca kembali dari server.
    if(verifyTeamCode&&p.role==="panitia"){
      const check=await fetch(STAFF_API_FN,{method:"POST",headers:APIH,body:JSON.stringify({action:"read",token:window.staffTok})}).then(async x=>{const j=await x.json();if(!x.ok)throw new Error(j.error||("HTTP "+x.status));return j});
      const teams=check.data?.db?.teams||[];
      if(check.error||!teams.some(t=>t.code===verifyTeamCode))throw new Error(check.error||"Data peserta belum terkonfirmasi tersimpan di server");
    }
    return true;
  }catch(err){console.error("staffSave",err);toast("Peserta belum tersimpan: "+(err.message||"Periksa koneksi lalu coba lagi"));return false}
}
async function sbSave(){
  if(!sb||!M||window.noSave)return;
  // M masih berisi nilai awal saat halaman baru dibuka; jangan sampai menimpa data Supabase.
  if(window.ADMIN_PAGE&&!window.adminDataLoaded)return;
  if(window.staffTok&&!window.ADMIN_PAGE){await staffSave();return}
  if(!(await epochOk()))return;
  // Admin: jangan menimpa data yang lebih baru dari perangkat lain
  if(window.ADMIN_PAGE&&window.loadedAt!==undefined){
    try{
      const cur=await sb.from("app_state").select("updated_at").eq("id",SB_ROW).maybeSingle();
      const tv=x=>x?Date.parse(x):0;
      if(tv(cur.data?.updated_at||"")!==tv(window.loadedAt)){
        toast("Ada data baru dari perangkat lain, sudah dimuat. Silakan ulangi aksimu.");
        await sbLoad();
        return;
      }
    }catch(e){}
  }
  const savedAt=new Date().toISOString();
  window.lastSaveAt=Date.now();
  const {events,...rest}=M;
  const evs=events||[];
  const now=new Date().toISOString();
  try{
    // Hanya halaman admin yang boleh menulis app_state (akun panitia, data umum, dll.).
    // Halaman publik bisa berjalan dengan M lokal yang belum memuat app_state;
    // jangan biarkan penyimpanan awal halaman publik menimpa accts menjadi [].
    if(window.ADMIN_PAGE){
      const r1=await sb.from("app_state").upsert({id:SB_ROW,data:rest,updated_at:savedAt});
      if(r1.error)return toast("Gagal simpan: "+r1.error.message);
    }
    if(evs.length){
      if(window.ADMIN_PAGE){
        try{
          const sr=await sb.from("events").select("id,data");
          const srv=Object.fromEntries((sr.data||[]).map(r=>[r.id,r.data]));
          evs.forEach(ev=>{const s=srv[ev.id]?.db;if(s&&ev.db){ev.db.rev=s.rev;ev.db.wallet=s.wallet;ev.db.tx=s.tx;if(s.voting&&ev.db.voting){ev.db.voting.votes=s.voting.votes||{}}}});
        }catch(e){}
      }
      const rows=evs.map(ev=>({id:ev.id,name:ev.db?.event?.name||"",data:ev,updated_at:now}));
      const r2=await sb.from("events").upsert(rows,{onConflict:"id"});
      if(r2.error)return toast("Gagal simpan event: "+r2.error.message);
    }
    const nowIds=new Set(evs.map(ev=>ev.id));
    for(const id of knownEv){
      if(!nowIds.has(id)){
        const r3=await sb.from("events").delete().eq("id",id);
        if(r3.error)return toast("Gagal hapus event: "+r3.error.message);
      }
    }
    knownEv=nowIds;
    window.loadedAt=savedAt;
  }catch(err){toast("Error Supabase: "+err.message)}
}
// ===== ADIYA LIVE SYNC: kirim sinyal perubahan, ambil snapshot terbaru, patch DOM =====
let adiyaEventsChannel=null, adiyaStateChannel=null, liveRefreshTimer=null, liveRefreshBusy=false, liveRefreshPending=false;
const liveBlocked=()=>!!document.querySelector("#modal")||!!document.querySelector(".form-wrap:not(.closed)")||!!document.activeElement?.matches?.("input,textarea,select,[contenteditable='true']")||!!window.scanStream;
function liveNodeKey(n){
  if(!n||n.nodeType!==1)return "";
  for(const a of ["id","data-live-key","data-id","data-code","data-eid"]){const v=n.getAttribute(a);if(v)return a+":"+v}
  return "";
}
function liveCompatible(a,b){return !!a&&!!b&&a.nodeType===b.nodeType&&(a.nodeType!==1||a.tagName===b.tagName)}
function liveMorphNode(oldNode,newNode){
  if(!liveCompatible(oldNode,newNode)){oldNode.replaceWith(newNode);return newNode}
  if(oldNode.nodeType===3||oldNode.nodeType===8){if(oldNode.nodeValue!==newNode.nodeValue)oldNode.nodeValue=newNode.nodeValue;return oldNode}
  if(oldNode.nodeType!==1)return oldNode;
  const tag=oldNode.tagName;
  const keepValue=/^(INPUT|TEXTAREA|SELECT)$/.test(tag),value=keepValue?oldNode.value:null,checked=tag==="INPUT"?oldNode.checked:null,scrollTop=oldNode.scrollTop,scrollLeft=oldNode.scrollLeft;
  const attrs=new Map([...newNode.attributes].map(a=>[a.name,a.value]));
  [...oldNode.attributes].forEach(a=>{if(!attrs.has(a.name))oldNode.removeAttribute(a.name)});
  attrs.forEach((v,k)=>{if(oldNode.getAttribute(k)!==v)oldNode.setAttribute(k,v)});
  // Pertahankan nilai input yang sedang digunakan agar sinkronisasi tidak menghapus ketikan.
  if(keepValue){try{oldNode.value=value;if(tag==="INPUT")oldNode.checked=checked}catch(e){}}
  // Handler yang dipasang melalui properti (onclick, onchange, dst.) ikut diperbarui.
  for(const k of ["onclick","onchange","oninput","onsubmit","onkeydown","onkeyup","onblur","onfocus","onload","onerror","onmouseenter","onmouseleave"]){
    if(oldNode[k]!==newNode[k])oldNode[k]=newNode[k];
  }
  liveMorphChildren(oldNode,newNode);
  oldNode.scrollTop=scrollTop;oldNode.scrollLeft=scrollLeft;
  return oldNode;
}
function liveMorphChildren(target,source){
  const old=[...target.childNodes],used=new Set(),next=[];
  const keyed=new Map();old.forEach(n=>{const k=liveNodeKey(n);if(k&&!keyed.has(k))keyed.set(k,n)});
  [...source.childNodes].forEach((fresh,i)=>{
    const k=liveNodeKey(fresh);let match=k?keyed.get(k):null;
    if(match&&used.has(match))match=null;
    if(!match&&old[i]&&!used.has(old[i])&&liveCompatible(old[i],fresh))match=old[i];
    if(!match){match=old.find(n=>!used.has(n)&&!liveNodeKey(n)&&liveCompatible(n,fresh))||null}
    if(match){used.add(match);next.push(liveMorphNode(match,fresh))}else next.push(fresh);
  });
  target.replaceChildren(...next);
}
function renderLivePatch(){
  const app=document.getElementById("app");if(!app)return;
  const oldChildren=[...app.childNodes];
  window._livePatchInProgress=true;
  try{
    render();
    const freshChildren=[...app.childNodes],oldBox=document.createElement("div"),newBox=document.createElement("div");
    oldBox.append(...oldChildren);newBox.append(...freshChildren);
    liveMorphChildren(oldBox,newBox);
    app.replaceChildren(...oldBox.childNodes);
  }finally{window._livePatchInProgress=false}
}
async function refreshRealtimeSnapshot(){
  if(liveRefreshBusy){liveRefreshPending=true;return}
  if(!sb||!window.bootDone||document.hidden)return;
  if(liveBlocked()){liveRefreshPending=true;return}
  if(IS_ADMIN&&!window.adminOk)return;
  liveRefreshBusy=true;
  try{
    let changed=false,oldEvents=M.events||[];
    if(IS_ADMIN){
      const [a,b]=await Promise.all([
        sb.from("app_state").select("data,updated_at").eq("id",SB_ROW).maybeSingle(),
        sb.from("events").select("id,data").order("updated_at",{ascending:true})
      ]);
      if(a.error||b.error)throw(a.error||b.error);
      const next={...(a.data?.data||{}),events:(b.data||[]).map(r=>r.data)};
      const before=JSON.stringify({state:M,events:M.events});
      const after=JSON.stringify({state:next,events:next.events});
      if(before!==after){M=next;changed=true}
      window.loadedAt=a.data?.updated_at||window.loadedAt;
      window.myEpoch=window.myEpoch??"";
      knownEv=new Set(M.events.map(e=>e.id));
    }else{
      let nextEvents=[];
      const tp=tokPayload(window.staffTok||"");
      if(tp?.role==="panitia"){
        const d=await fetch(STAFF_API_FN,{method:"POST",headers:APIH,body:JSON.stringify({action:"read",token:window.staffTok})}).then(r=>r.json());
        if(!d.data)throw new Error(d.error||"Data event panitia tidak dapat dimuat");
        nextEvents=[d.data];
      }else{
        const r=await sb.from("events_public").select("id,data").order("updated_at",{ascending:true});
        if(r.error)throw r.error;
        nextEvents=(r.data||[]).map(x=>x.data);
        if(tp?.eid)nextEvents=nextEvents.filter(e=>e.id===tp.eid);
      }
      const before=JSON.stringify(oldEvents),after=JSON.stringify(nextEvents);
      if(before!==after){
        const oldById=new Map(oldEvents.map(e=>[e.id,e]));
        nextEvents.forEach(e=>{
          const prior=oldById.get(e.id),seen=prior?.db?.voteLog?.length||0;
          (e.db?.voteLog||[]).slice(seen).forEach(v=>notif(`${v.by} memberi ${v.q} voting`,`${v.teamName} · ${e.db?.event?.name||"Event"}`));
          if(e.db)ensure(e.db);
        });
        M.events=nextEvents;changed=true;
      }
    }
    if(changed){
      M.events.forEach(e=>{if(e.db)ensure(e.db)});
      memStore.setItem("adiya_v4",JSON.stringify(M));
      renderLivePatch();
    }
  }catch(e){console.warn("Adiya Realtime sync:",e.message||e)}
  finally{
    liveRefreshBusy=false;
    if(liveRefreshPending&&!liveBlocked()){liveRefreshPending=false;scheduleRealtimeRefresh()}
  }
}
function scheduleRealtimeRefresh(){
  clearTimeout(liveRefreshTimer);
  liveRefreshTimer=setTimeout(refreshRealtimeSnapshot,180);
}
function startAdiyaRealtime(){
  if(!sb||!window.bootDone)return;
  if(!adiyaEventsChannel){
    adiyaEventsChannel=sb.channel("adiya:events")
      .on("broadcast",{event:"changed"},scheduleRealtimeRefresh)
      .subscribe();
  }
  if(IS_ADMIN&&!adiyaStateChannel){
    adiyaStateChannel=sb.channel("adiya:app-state")
      .on("broadcast",{event:"changed"},scheduleRealtimeRefresh)
      .subscribe();
  }
}
document.addEventListener("focusout",()=>setTimeout(()=>{if(liveRefreshPending&&!liveBlocked()){liveRefreshPending=false;scheduleRealtimeRefresh()}},180));

async function sbLoad(){
  if(!sb){toast("Supabase belum termuat. Cek koneksi internet.");return}
  if(!window.ADMIN_PAGE&&window.staffTok){
    const sp=tokPayload(window.staffTok);
    if(sp&&sp.role==="panitia"){
      try{
        const d=await fetch(STAFF_API_FN,{method:"POST",headers:APIH,body:JSON.stringify({action:"read",token:window.staffTok})}).then(x=>x.json());
        if(d.data){M.events=[d.data];ensure(d.data.db);memStore.setItem("adiya_v4",JSON.stringify(M));render();startAdiyaRealtime();return}
      }catch(e){}
    }
  }
  try{
    const [a,b,rr]=await Promise.all([
      sb.from("app_state").select("data,updated_at").eq("id",SB_ROW).maybeSingle(),
      sb.from(IS_ADMIN?"events":"events_public").select("id,data").order("updated_at",{ascending:true}),
      sb.from("app_state").select("data").eq("id","reset").maybeSingle()
    ]);
    const err=(IS_ADMIN?a.error:null)||b.error;
    if(err){if(!IS_ADMIN){M.events=[];memStore.setItem("adiya_v4",JSON.stringify(M));render();toast("Event belum bisa dimuat. Coba muat ulang.")}else{toast("Gagal baca Supabase: "+err.message)}return}
    const evRows=b.data||[];
    // Semua query utama berhasil. Mulai sekarang penyimpanan admin boleh dilakukan.
    if(IS_ADMIN)window.adminDataLoaded=true;
    if(!IS_ADMIN){M.events=evRows.map(r=>r.data);M.events.forEach(ev=>{if(ev.db)ensure(ev.db)});knownEv=new Set();memStore.setItem("adiya_v4",JSON.stringify(M));const first0=!window.bootDone;window.bootDone=true;if(first0)route();document.body.classList.toggle("quiet-render",!first0);render();document.body.classList.remove("quiet-render");startAdiyaRealtime();return}
    const general=IS_ADMIN?a.data?.data:null;
    window.loadedAt=IS_ADMIN?(a.data?.updated_at||""):undefined;
    if(IS_ADMIN){window.myEpoch=rr.data?.data?.at||""}
    if(evRows.length){
      M={...(general||{}),events:evRows.map(r=>r.data)};
    }else if(general?.events?.length){
      M=general;
    }else if(general){
      M={...general,events:[]};
    }else{
      // Server kosong: server adalah sumber utama, data lokal lama dikosongkan (tidak disimpan ulang)
      M={events:[],accts:[],users:[],pusers:[],wd:[],hist:[],sess:{},lock:{},root:{},org:null,rootIn:false};
      memStore.setItem("adiya_v4",JSON.stringify(M));
      render();
      startAdiyaRealtime();
      return;
    }
    M.events.forEach(ev=>{if(ev.db)ensure(ev.db)});
    knownEv=new Set(M.events.map(ev=>ev.id));
    memStore.setItem("adiya_v4",JSON.stringify(M));
    const first=!window.bootDone;window.bootDone=true;
    if(IS_ADMIN&&first){
      const tk="adm_"+uid(12);
      M.sess=M.sess||{};
      // Bersihkan sesi admin lama (yang sudah habis atau dari login sebelumnya)
      for(const k of Object.keys(M.sess)){if(M.sess[k]?.role==="root"||(M.sess[k]?.exp||0)<Date.now())delete M.sess[k]}
      M.sess[tk]={id:"root",role:"root",exp:Date.now()+43200000};
      memStore.setItem(SK,tk);
    }
    if(IS_ADMIN){window.adminOk=true;mode="root";if(first)page="events";}
    const quiet=!first;
    if(first)route();
    if(quiet)document.body.classList.add("quiet-render");
    render();
    if(quiet)document.body.classList.remove("quiet-render");
    startAdiyaRealtime();
  }catch(err){toast("Error Supabase: "+err.message)}
}
/* ADIYA — satu file JS (gabungan app + v4 + v5 + content, tanpa definisi ganda) */
const $=s=>document.querySelector(s), esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])), money=n=>"Rp "+(+n||0).toLocaleString("id-ID");
const icons={lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',event:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM20 8v6M23 11h-6"/>',ticket:'<path d="M2 9a3 3 0 0 0 0 6v4h20v-4a3 3 0 0 1 0-6V5H2zM13 5v2m0 4v2m0 4v2"/>',vote:'<path d="M12 21s-8-4.5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6.5-8 11-8 11Z"/>',score:'<path d="M4 19V5m0 14h17M8 15l3-4 3 2 5-7"/>',award:'<circle cx="12" cy="8" r="6"/><path d="m8.2 13-1 8 4.8-3 4.8 3-1-8"/>',scan:'<path d="M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4M4 12h16M8 9v6m4-6v6m4-6v6"/>',globe:'<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',edit:'<path d="m16 4 4 4L8 20H4v-4zM14 6l4 4"/>',check:'<path d="m5 12 4 4L19 6"/>',plus:'<path d="M12 5v14M5 12h14"/>',back:'<path d="m15 18-6-6 6-6"/>',next:'<path d="m9 18 6-6-6-6"/>',trash:'<path d="M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6m4 4v7m6-7v7"/>',camera:'<path d="M14 4h-4L8 7H4v13h16V7h-4z"/><circle cx="12" cy="13" r="3"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',logout:'<path d="M10 17l5-5-5-5m5 5H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/>',calendar:'<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',medal:'<circle cx="12" cy="8" r="5"/><path d="m8 12-2 9 6-3 6 3-2-9"/>',eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'};
const ic=(n)=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[n]||icons.event}</svg>`;
const LEVELS=["SD/MI/SEDERAJAT","SMP/MTS/SEDERAJAT","SMA/SMK/MA/SEDERAJAT","PURNA/UMUM"],LMAP={"SD":LEVELS[0],"SMP":LEVELS[1],"SMA/SMK":LEVELS[2],"Umum":LEVELS[3],"Perguruan Tinggi":LEVELS[3]};
const defaults={event:{name:"",owner:"",phone:"",start:"",end:"",tm:"",levels:[],access:""},teams:[],ticket:{on:false,types:[]},sponsors:[],voting:{on:false,price:0,end:"",votes:{}},categories:[],scores:{},awards:[],usedCodes:[]};
const tLabel=t=>t.school+(t.name?" — "+t.name:""),tSub=t=>[t.name,t.unit].filter(Boolean).join(" · "),waNum=p=>{let d=String(p).replace(/[^\d]/g,"");return d.startsWith("0")?"62"+d.slice(1):d},LV=(cat,m)=>{let b=m.mode==="patokan"?cat.materials[cat.base]:null;return b&&b!==m?b.levels:m.levels};
let db;
db=structuredClone(defaults);
let mode="public",page="home",participantIndex=null,gradeSelections={},pendingSpin=null,scanStream=null;
function toast(s){let t=$("#toast");t.textContent=s;t.classList.add("show");clearTimeout(window.toastTimer);window.toastTimer=setTimeout(()=>t.classList.remove("show"),2200)}
const navs={
admin:[["home","Ringkasan","home"],["event","Data event","event"],["teams","Peserta & kode akses","users"],["tm","Technical meeting","calendar"],["format","Format penilaian","settings"],["scoring","Input nilai","score"],["awards","Kategori juara","award"],["results","Rekap & leaderboard","score"],["tickets","Ticketing","ticket"],["voting","Pengaturan voting","vote"],["sponsors","Sponsor","medal"],["validate","Validasi tiket","scan"]],
public:[["home","Beranda event","home"],["tickets","Tiket event","ticket"],["voting","Voting peserta","vote"],["leaderboard","Leaderboard voting","award"],["rekap","Rekap nilai","score"]],
participant:[["login","Akses peserta","user"],["dashboard","Dashboard saya","home"],["recap","Rekap nilai","score"],["leaderboard","Leaderboard","award"]]};
const labels={home:"Ringkasan",event:"Data event",teams:"Peserta & kode akses",tm:"Technical meeting",format:"Format penilaian",scoring:"Input nilai",awards:"Kategori juara",results:"Rekap & leaderboard",tickets:"Ticketing",voting:"Voting peserta",validate:"Validasi tiket",login:"Akses peserta",dashboard:"Dashboard peserta",recap:"Rekap nilai",leaderboard:"Leaderboard"};
const UI_PREF_KEY="adiya_ui_preferences";
// Preferensi tampilan perlu bertahan lintas halaman (index.html <-> event.html).
// Hanya preferensi UI yang disimpan di localStorage; data akun/event tetap memakai alur penyimpanan aplikasi.
let uiPrefs=(()=>{try{return {lite:false,...JSON.parse(localStorage.getItem(UI_PREF_KEY)||memStore.getItem(UI_PREF_KEY)||"{}")}}catch(e){return {lite:false}}})();
function applyUiPrefs(){document.body.classList.remove("ui-dark");document.body.classList.toggle("ui-lite",!!uiPrefs.lite)}
function saveUiPrefs(){try{localStorage.setItem(UI_PREF_KEY,JSON.stringify(uiPrefs))}catch(e){}memStore.setItem(UI_PREF_KEY,JSON.stringify(uiPrefs));applyUiPrefs()}
function settingsPage(c){c.innerHTML=head("Pengaturan","Atur kenyamanan penggunaan Adiya. Pengaturan ini tidak mengubah data event atau akun.")+`<div class="card settings-card"><h3 class="section-title">Performa perangkat</h3><div class="settings-row"><div><b>Mode ringan</b><small>Kurangi animasi, efek blur, dan bayangan agar website lebih nyaman digunakan pada HP dengan spesifikasi rendah. Animasi geser voting cepat dan sponsor tetap berjalan.</small></div><label class="sw"><input type="checkbox" id="liteMode" ${uiPrefs.lite?"checked":""}><i></i></label></div><p class="tiny muted" style="margin:14px 0 0">Pengaturan tersimpan otomatis di perangkat ini.</p></div>`;$("#liteMode").onchange=e=>{uiPrefs.lite=e.target.checked;saveUiPrefs()}}
let fromPg=null;function go(p){if(window.EVENT_PAGE&&(p==="all"||STAT.includes(p))){location.href="index.html"+(p==="all"?"":"#/"+p);return}fromPg=(mode==="public"&&cur&&page==="tickets"&&p==="history")?"tickets":null;page=p;render()}
function head(title,desc,button=""){return `<div class="page-head card"><div><h1>${title}</h1><p>${desc}</p></div>${button}</div>`}
function stat(label,val,sub){return `<div class="card stat"><label>${label}</label><strong>${val}</strong><small>${sub||""}</small></div>`}
function empty(msg){return `<div class="empty">${msg}</div>`}
function savedPanel(title,desc,edit){return `<div class="saved-panel"><div><b>${ic("check")}${title}</b><small>${desc}</small></div><button class="btn light" onclick="${edit}">${ic("edit")} Ubah</button></div>`}
function adminHome(c){let sold=db.ticket.types.reduce((a,t)=>a+t.sold,0),scored=Object.keys(db.scores).length;c.innerHTML=head("Ringkasan event","Kelola kompetisi, peserta, penilaian, tiket, dan voting dari satu dashboard.")+`<div class="grid stats">${stat("Peserta terdaftar",db.teams.length,"Sekolah / satuan")}${stat("Nilai tersimpan",scored,"Peserta telah dinilai")}${stat("Tiket terjual",sold,"Semua kategori")}${stat("Kategori juara",db.awards.length,"Telah dibuat")}</div><div class="grid two"><div class="hero"><img class="logo-hero" src="logo-adiya.png"><h2>${esc(db.event.name||"Mulai kelola event kamu.")}</h2><p>${esc(db.event.owner||"Lengkapi data event, daftarkan peserta, lalu atur sistem penilaian dan ticketing.")}</p><div class="form-actions"><button class="btn light" onclick="go('event')">Atur data event</button><button class="btn" onclick="go('teams')">Kelola peserta</button></div></div><div class="card"><h3 class="section-title">Akses cepat</h3>${[["Peserta & kode akses","teams"],["Format penilaian","format"],["Input nilai","scoring"],["Kategori juara","awards"],["Validasi tiket","validate"]].map(([n,p])=>`<div class="row"><b>${n}</b><button class="icon-btn" onclick="go('${p}')">${ic("next")}</button></div>`).join("")}</div></div><div class="card" style="margin-top:15px"><h3 class="section-title">Status konfigurasi</h3>${[["Data event",!!db.event.name],["Peserta",db.teams.length>0],["Format penilaian",db.categories.length>0],["Kategori juara",db.awards.length>0],["Ticketing",db.ticket.on],["Voting",LVS().some(l=>VC(l).on)]].map(([n,v])=>`<div class="row"><b>${n}</b><span class="pill ${v?"dark":""}">${v?"Aktif / tersedia":"Belum diatur"}</span></div>`).join("")}</div>`}
function eventPage(c){let e=db.event;c.innerHTML=head("Data event","Informasi dasar event dan kode akses aktivasi.")+`<div class="card">${e.name?savedPanel("Data event tersimpan",`<span class="sv-name">${esc(e.name)}</span><span class="sv-grid"><span><em>PENANGGUNG JAWAB</em>${esc(e.owner||"—")}</span><span><em>TELEPON</em>${esc(e.phone||"—")}</span><span><em>PELAKSANAAN</em>${esc(e.start||"—")} s/d ${esc(e.end||"—")}</span><span><em>TECHNICAL MEETING</em>${esc(e.tm||"—")}</span><span><em>JENJANG</em>${esc(e.levels.join(", ")||"—")}</span></span>`,"$('#eventForm').classList.remove('closed')"):""}<div id="eventForm" class="form-wrap ${e.name?"closed":""}"><form id="eventFormEl"><div class="form-grid"><div class="field full"><label>Nama event</label><input name="name" required value="${esc(e.name)}"></div><div class="field"><label>Tempat pelaksanaan</label><input name="place" value="${esc(db.event.place||"")}"></div><div class="field"><label>Warna tema event</label><input type="color" name="theme" value="${db.event.theme||"#090909"}" style="height:46px;padding:4px;width:100%;border:1px solid #e4e4e4;border-radius:11px;background:#fff"></div><div class="field"><label>Penanggung jawab</label><input name="owner" value="${esc(e.owner)}"></div><div class="field"><label>Nomor telepon</label><input name="phone" value="${esc(e.phone)}"></div><div class="field"><label>Mulai pelaksanaan</label><input type="date" name="start" value="${e.start}"></div><div class="field"><label>Akhir pelaksanaan</label><input type="date" name="end" value="${e.end}"></div><div class="field"><label>Technical meeting</label><input type="date" name="tm" value="${e.tm}"></div><div class="field full"><label>Jenjang peserta</label><div class="levels">${LEVELS.map(x=>`<div class="row" style="padding:10px 0"><b>${x}</b><label class="sw"><input type="checkbox" name="levels" value="${x}" ${e.levels.includes(x)?"checked":""}><i></i></label></div>`).join("")}</div></div></div><div class="form-actions"><button class="btn">Simpan data event</button><button type="button" class="btn light" onclick="$('#eventForm').classList.add('closed')">Batal</button></div></form></div></div>`;$("#eventFormEl").onsubmit=e=>{e.preventDefault();let f=new FormData(e.target);db.event={name:f.get("name"),place:f.get("place")||"",theme:f.get("theme")||"",owner:f.get("owner"),phone:f.get("phone"),start:f.get("start"),end:f.get("end"),tm:f.get("tm"),access:db.event.access||"",levels:f.getAll("levels")};save();toast("Data event disimpan");render()};{c.insertAdjacentHTML("beforeend",`<div class="card" style="margin-top:15px"><h3 class="section-title">Poster event</h3>${db.poster?`<img class="poster-prev" src="${db.poster}">`:`<div class="notice">Belum ada poster. Poster bisa dilipat dan diperluas di beranda event.</div>`}<div class="form-actions"><label class="btn light">${ic("camera")} ${db.poster?"Ganti":"Pilih"} poster<input type="file" id="posterIn" accept="image/*" hidden></label>${db.poster?`<button class="btn danger" id="posterDel">Hapus</button>`:""}</div></div><div class="card" style="margin-top:15px"><h3 class="section-title">Logo event (1:1)</h3><p class="tiny muted" style="margin:0 0 10px">Logo kecil yang tampil di samping nama event.</p>${db.logo?`<img class="logo-prev" src="${db.logo}">`:`<div class="notice">Belum ada logo.</div>`}<div class="form-actions"><label class="btn light">${ic("camera")} ${db.logo?"Ganti":"Pilih"} logo<input type="file" id="logoIn" accept="image/*" hidden></label>${db.logo?`<button class="btn danger" id="logoDel">Hapus</button>`:""}</div></div>`);$("#posterIn").onchange=async e=>{let f=e.target.files[0];if(!f)return;toast("Memproses foto…");let url=await toData(f);if(!url){toast("Foto tidak bisa diproses, coba foto lain");return}let ev=M.events.find(x=>x.id===cur)||M.events.find(x=>x.db===db);if(ev)ev.db.poster=url;db.poster=url;save();toast("Poster disimpan");render()};$("#posterDel")?.addEventListener("click",()=>{db.poster="";save();render()});$("#logoIn").onchange=async e=>{let f=e.target.files[0];if(!f)return;toast("Memproses foto…");let url=await pickImage(f,1,1,400,200*1024);if(!url){toast("Foto tidak bisa diproses, coba foto lain");return}let ev=M.events.find(x=>x.id===cur)||M.events.find(x=>x.db===db);if(ev)ev.db.logo=url;db.logo=url;save();toast("Logo disimpan");render()};$("#logoDel")?.addEventListener("click",()=>{db.logo="";save();render()})}{c.insertAdjacentHTML("beforeend",`<div class="card" style="margin-top:15px"><h3 class="section-title">Wallpaper (9:16 portrait)</h3>${db.wallpaper?`<img class="banner-prev" src="${db.wallpaper}">`:`<div class="notice">Belum ada wallpaper. Wallpaper opsional, mengisi latar belakang beranda event.</div>`}<div class="form-actions"><label class="btn light">${ic("camera")} ${db.wallpaper?"Ganti":"Pilih"} wallpaper<input type="file" id="wallpaperIn" accept="image/*" hidden></label>${db.wallpaper?`<button class="btn danger" id="wallpaperDel">Hapus</button>`:""}</div></div>`);$("#wallpaperIn").onchange=async e=>{let f=e.target.files[0];if(!f)return;toast("Memproses foto…");let url=await pickImage(f,9,16,1080,400*1024);if(!url)return;let ev=M.events.find(x=>x.id===cur)||M.events.find(x=>x.db===db);if(ev)ev.db.wallpaper=url;db.wallpaper=url;save();toast("Wallpaper disimpan ("+Math.round(url.length/1024)+" KB)");render()};$("#wallpaperDel")?.addEventListener("click",()=>{db.wallpaper="";save();render()})}{c.insertAdjacentHTML("beforeend",juknisCard());bindJuknis()}}
function teamsPage(c){c.innerHTML=head("Peserta & kode akses","Tambahkan peserta beserta foto. Kode akses dibuat otomatis dan dapat dibagikan ke peserta.")+`<div class="card"><div class="form-actions" style="justify-content:space-between"><div><b style="font-size:14px">Daftar peserta</b><div class="tiny muted" style="margin-top:4px">${db.teams.length} peserta terdaftar</div></div><button class="btn" onclick="$('#teamForm').classList.toggle('closed')">${ic("plus")} Tambah peserta</button></div><div id="teamForm" class="form-wrap ${db.teams.length?"closed":""}"><div class="divider"></div><form id="teamFormEl">${db.event.levels.length?`<div class="notice">Jenjang yang bisa didaftarkan: ${esc(db.event.levels.join(", "))}.</div>`:`<div class="notice">Jenjang event belum dipilih. Pilih jenjang di Data event terlebih dahulu.</div>`}<div class="form-grid"><div class="field full"><label>Foto peserta / regu</label><input type="file" id="teamPhoto" accept="image/*"></div><div class="field"><label>Nama sekolah</label><input name="school" required placeholder="Nama sekolah"></div><div class="field"><label>Nama satuan (opsional)</label><input name="unit" placeholder="Nama satuan"></div><div class="field"><label>Nama pelatih / pembina</label><input name="coach" placeholder="Nama pelatih atau pembina"></div><div class="field"><label>Nomor pelatih / pembina</label><input name="cphone" type="tel" placeholder="08xxxxxxxxxx"></div><div class="field"><label>Jenjang</label><select name="level">${db.event.levels.map(x=>`<option>${x}</option>`).join("")}</select></div></div><div class="form-actions"><button class="btn">Simpan peserta</button><button type="button" class="btn light" onclick="$('#teamForm').classList.add('closed')">Batal</button></div></form></div><div class="divider"></div><div class="list">${db.teams.map((t,i)=>`<div class="list-item">${t.photo?`<img class="avatar-img" src="${t.photo}">`:`<div class="avatar-placeholder">${ic("users")}</div>`}<div class="grow"><b>${esc(tLabel(t))}</b><small>${esc(t.unit||"Tanpa nama satuan")} · ${esc(t.level)} · Nomor tampil ${t.order||"belum ditentukan"}<br>Pembina: ${esc(t.coach||"—")}${t.cphone?" · "+esc(t.cphone):""}<br>Kode akses: <strong>${t.code}</strong></small></div><div class="actions"><button class="icon-btn" title="Salin kode" onclick="copyCode(${i})">${ic("copy")}</button><button class="icon-btn" title="Hapus peserta" onclick="deleteTeam(${i})">${ic("trash")}</button></div></div>`).join("")||empty("Belum ada peserta yang didaftarkan.")}</div></div>`;$("#teamFormEl").onsubmit=async e=>{e.preventDefault();let f=new FormData(e.target);if(!db.event.levels.includes(f.get("level")))return toast("Jenjang tidak sesuai dengan jenjang event");let file=$("#teamPhoto").files[0],photo=file?await toData(file):"";let code="ADY-P-"+Math.random().toString(36).slice(2,9).toUpperCase();const newTeam={school:f.get("school"),name:"",unit:f.get("unit"),coach:f.get("coach").trim(),cphone:f.get("cphone").trim(),level:f.get("level"),order:null,photo,code};db.teams.push(newTeam);const submit=e.target.querySelector('button[type="submit"],button:not([type])');if(submit){submit.disabled=true;submit.textContent="Menyimpan…"}const saved=await staffSave(code);if(!saved){db.teams=db.teams.filter(t=>t.code!==code);if(submit){submit.disabled=false;submit.textContent="Simpan peserta"}return}memStore.setItem("adiya_v4",JSON.stringify(M));toast("Peserta berhasil disimpan ke server. Kode akses: "+code);render()}}
window.copyCode=i=>{let t=db.teams[i],txt=t.code;navigator.clipboard?.writeText(txt).then(()=>toast("Kode akses disalin")).catch(()=>toast(txt))};
window.deleteTeam=i=>{if(!confirm("Hapus peserta ini?"))return;db.teams.splice(i,1);save();render()};
function tmPage(c){c.innerHTML=head("Technical meeting","Nomor urut tampil diberikan terpisah untuk tiap jenjang. Setiap jenjang mulai dari nomor 1.")+`<div class="notice">Ketuk nama sekolah untuk memberi nomor (yang diketuk pertama jadi nomor 1 di jenjangnya). Ketuk lagi untuk membatalkan; nomor setelahnya di jenjang itu maju satu angka.</div>`+(LVS().map(l=>{let all=db.teams.map((t,i)=>({t,i})).filter(x=>x.t.level===l),un=all.filter(x=>!x.t.order),as=all.filter(x=>x.t.order).sort((a,b)=>a.t.order-b.t.order),next=Math.max(0,...as.map(x=>x.t.order))+1;return `<div class="card" style="margin-top:15px"><div class="row" style="padding-top:0"><h3 class="section-title" style="margin:0">${esc(l)}</h3><span class="pill dark">Berikutnya: ${next}</span></div><div class="lbl">Belum mendapat nomor (${un.length})</div><div class="tm-list">${un.map(x=>`<button class="tm-i" onclick="tmPick(${x.i})"><span><b>${esc(x.t.school)}</b><small>${esc(tSub(x.t)||x.t.level)}</small></span></button>`).join("")||empty(all.length?"Semua pasukan sudah bernomor.":"Belum ada peserta.")}</div><div class="lbl" style="margin-top:14px">Sudah mendapat nomor (${as.length})</div><div class="tm-list">${as.map(x=>`<button class="tm-i on" onclick="tmUndo(${x.i})"><em>${x.t.order}</em><span><b>${esc(x.t.school)}</b><small>${esc(tSub(x.t)||x.t.level)}</small></span></button>`).join("")||empty("Belum ada nomor yang diberikan.")}</div></div>`}).join("")||`<div class="card" style="margin-top:15px">${empty("Tambahkan peserta terlebih dahulu.")}</div>`)}
window.tmPick=i=>{let t=db.teams[i];if(!t||t.order)return;t.order=Math.max(0,...db.teams.filter(x=>x.level===t.level).map(x=>x.order||0))+1;save();render()};
window.tmUndo=i=>{let t=db.teams[i];if(!t||!t.order)return;let n=t.order;t.order=null;db.teams.forEach(x=>{if(x.level===t.level&&x.order>n)x.order--});save();render()};
function formatPage(c){c.innerHTML=head("Format penilaian","Buat kategori dan materi. Tiap materi bisa dipilih: input nomor predikat manual, atau ikuti satu materi patokan.")+`<div class="card"><div class="form-actions"><b>Daftar kategori penilaian</b><button class="btn" onclick="$('#newCat').classList.toggle('closed')">${ic("plus")} Tambah kategori</button></div><div id="newCat" class="form-wrap closed"><div class="inline-field field" style="margin-top:14px"><label>Nama kategori</label><input id="catName" placeholder="Contoh: PBB di tempat"><button class="btn" onclick="addCategory()">Simpan kategori</button></div></div><div class="divider"></div>${db.categories.map((cat,i)=>{let bs=cat.materials[cat.base];return `<div class="card" style="margin:12px 0"><div class="row"><b>${esc(cat.name)}</b><button class="btn light" onclick="addMaterial(${i})">${ic("plus")} Tambah materi</button></div>${!bs&&cat.materials.length?`<div class="notice" style="margin-top:12px">Pilih satu materi sebagai patokan nilai.</div>`:""}${cat.materials.map((m,j)=>{let isBase=cat.base===j,want=!isBase&&m.mode==="patokan",pat=want&&!!bs,lv=LV(cat,m);return `<div class="material"><div class="row" style="padding:0 0 4px"><b>${esc(m.name)}</b>${isBase?`<span class="pill dark">Patokan nilai</span>`:`<button class="btn light sm" onclick="setBase(${i},${j})">Jadikan patokan nilai</button>`}</div>${isBase?`<small class="muted">Materi ini menjadi patokan, nomor predikat diisi manual.</small>`:`<div class="seg"><button class="${want?"":"on"}" onclick="setMatMode(${i},${j},'manual')">Input manual</button><button class="${want?"on":""}" onclick="setMatMode(${i},${j},'patokan')">Ikuti materi patokan</button></div>`}${pat?`<small class="muted" style="display:block;margin-top:8px">Mengikuti nilai dari ${esc(bs.name)}</small>`:""}<div class="grid grade-grid" style="margin-top:10px">${["KS","K","C","B","BS"].map(g=>`<div class="field"><label>${g}</label><input class="${pat?"ro":""}" ${pat?"readonly":""} value="${esc((lv[g]||[]).join(","))}" placeholder="${pat?"—":"Nomor dipisah koma"}" onchange="setNums(${i},${j},'${g}',this.value)"></div>`).join("")}</div></div>`}).join("")||empty("Belum ada materi.")}</div>`}).join("")||empty("Belum ada kategori penilaian.")}</div>`}
window.setMatMode=(i,j,md)=>{let cat=db.categories[i],m=cat.materials[j],b=cat.materials[cat.base];if(md==="patokan"){if(!b||b===m)return toast("Pilih satu materi sebagai patokan dulu");m.mode="patokan"}else{if(m.mode==="patokan"&&b&&b!==m&&!Object.values(m.levels).some(a=>a.length))m.levels=structuredClone(b.levels);m.mode="manual"}save();render()};
window.setBase=(i,j)=>{let cat=db.categories[i];cat.base=j;cat.materials[j].mode="manual";save();toast("Materi dijadikan patokan nilai");render()};
window.addCategory=()=>{let n=$("#catName").value.trim();if(!n)return;db.categories.push({name:n,materials:[]});save();render()};
window.addMaterial=i=>{let cat=db.categories[i],hasB=cat.base!=null&&!!cat.materials[cat.base],md="manual";let s=modal(`<button class="x">${ic("close")}</button><h2 class="mh">Tambah materi</h2><p class="ms">${esc(cat.name)}</p><div class="lbl">Nama materi</div><input id="mn" placeholder="Contoh: Kerapian" autocomplete="off"><div class="lbl">Pengisian nomor predikat</div>${hasB?`<div class="seg" id="mseg" style="margin-top:0"><button class="on" data-m="manual">Input manual</button><button data-m="patokan">Ikuti materi patokan</button></div><small class="hint" id="mh">Nomor predikat KS sampai BS diisi sendiri.</small>`:`<div class="notice">Ini materi pertama, jadi otomatis menjadi patokan nilai. Nomor predikat diisi manual.</div>`}<button class="btn pay" id="ma">Simpan materi</button>`,"",true);
s.querySelectorAll("#mseg button").forEach(b=>b.onclick=()=>{md=b.dataset.m;s.querySelectorAll("#mseg button").forEach(x=>x.classList.toggle("on",x===b));$("#mh").textContent=md==="patokan"?"Nomor predikat mengikuti materi patokan ("+cat.materials[cat.base].name+").":"Nomor predikat KS sampai BS diisi sendiri."});
$("#ma").onclick=()=>{let n=$("#mn").value.trim();if(!n)return toast("Isi nama materi");cat.materials.push({name:n,mode:hasB?md:"manual",levels:{KS:[],K:[],C:[],B:[],BS:[]}});if(!hasB)cat.base=cat.materials.length-1;save();closeModal();render()}};
window.setNums=(i,j,g,v)=>{db.categories[i].materials[j].levels[g]=v.split(",").map(x=>x.trim()).filter(Boolean);save();toast("Nomor predikat tersimpan")};
function scoringPage(c){if(!db.teams.length){c.innerHTML=head("Input nilai","Pilih peserta lomba dan input penilaian per materi.")+`<div class="card">${empty("Belum ada peserta. Tambahkan peserta terlebih dahulu.")}</div>`;return}let lv=curLv(),L=db.teams.map((x,i)=>i).filter(i=>!lv||db.teams[i].level===lv);if(!L.length){c.innerHTML=head("Input nilai","Pilih jenjang, lalu input penilaian per materi.")+lvChips()+`<div class="card">${empty("Belum ada peserta di jenjang ini.")}</div>`;return}let idx=L.includes(window.scoreIndex)?window.scoreIndex:L[0],pos=L.indexOf(idx),t=db.teams[idx],done=!!db.scores[idx];window.scoreIndex=idx;c.innerHTML=head("Input nilai","Nilai diinput terpisah per jenjang. Pilih predikat dengan satu sentuhan.")+lvChips()+`<div class="card"><div class="row"><div><span class="pill dark">NOMOR TAMPIL ${t.order||"—"}</span> <span class="pill">${esc(t.level)} · ${pos+1}/${L.length}</span><h2 style="font-size:19px;margin:9px 0 4px">${esc(tLabel(t))}</h2><small class="muted">${esc(t.unit||"Tanpa satuan")}</small></div><span class="pill">${done?"Nilai sudah disimpan":"Belum disimpan"}</span></div><div class="divider"></div>${db.categories.map((cat,ci)=>`<div class="card" style="margin:12px 0"><b style="font-size:14px">${esc(cat.name)}</b>${cat.materials.map((m,mi)=>{let key=ci+"-"+mi,selected=gradeSelections[idx]?.[key]||db.scores[idx]?.[key]?.grade||"";return `<div class="material"><b style="font-size:13px">${esc(m.name)}</b><div class="grade-grid" style="margin-top:9px">${["KS","K","C","B","BS"].map(g=>`<button class="grade ${selected===g?"active":""}" onclick="selectGrade(${idx},'${key}','${g}',this)">${g}</button>`).join("")}</div><small class="muted" id="gn-${key}">Nomor: ${selected?(LV(cat,m)[selected]||[]).join(", ")||"Belum diatur":"Pilih predikat"}</small></div>`}).join("")}</div>`).join("")||empty("Format penilaian belum dibuat.")}<div class="form-actions"><button class="btn" id="saveScores">${ic("check")} Simpan nilai</button><span class="pill" id="scoreSaved" style="${done?"":"display:none"}">Nilai sudah disimpan</span></div><div class="divider"></div><div class="form-actions" style="justify-content:space-between"><button class="btn light" id="prev" ${pos===0?"disabled":""}>${ic("back")} Sebelumnya</button><button class="btn light" id="next" ${pos===L.length-1?"disabled":""}>Peserta berikutnya ${ic("next")}</button></div></div>`;$("#saveScores").onclick=()=>{let sel=gradeSelections[idx]||{};if(!Object.keys(sel).length)return toast("Pilih minimal satu predikat");let out={};Object.entries(sel).forEach(([k,g])=>{let [a,b]=k.split("-").map(Number),m=db.categories[a]?.materials[b];if(m)out[k]={category:db.categories[a].name,material:m.name,grade:g,numbers:LV(db.categories[a],m)[g]||[]}});db.scores[idx]=out;save();toast("Nilai tersimpan");render()};$("#prev").onclick=()=>{window.scoreIndex=L[pos-1];render()};$("#next").onclick=()=>{window.scoreIndex=L[pos+1];render()}}
window.selectGrade=(idx,key,g,el)=>{gradeSelections[idx]=gradeSelections[idx]||{};gradeSelections[idx][key]=g;el.parentElement.querySelectorAll("button").forEach(b=>b.classList.toggle("active",b===el));let [a,b]=key.split("-").map(Number);$("#gn-"+key).textContent="Nomor: "+((LV(db.categories[a],db.categories[a].materials[b])[g]||[]).join(", ")||"Belum diatur")};
const reflow=()=>{let p=1;db.awards.forEach(a=>{if(!a.count){let m=String(a.range).match(/(\d+)\s*[-–]\s*(\d+)/);a.count=m?+m[2]-+m[1]+1:1}a.range=p+" - "+(p+a.count-1);p+=a.count})},awTxt=a=>{let m=a.range.match(/(\d+) - (\d+)/),n=+m[2]-+m[1]+1;return (n===1?"Juara 1":"Juara 1 - "+n)+" · peringkat "+(m[1]===m[2]?m[1]:m[1]+" - "+m[2])};
function awardsPage(c){reflow();c.innerHTML=head("Kategori juara","Kategori yang diinput pertama adalah juara tertinggi. Nomor juara dihitung otomatis berurutan dari atas ke bawah.")+`<div class="card"><div class="form-grid"><div class="field"><label>Nama kategori juara</label><input id="awardCategory" placeholder="Contoh: Utama"></div><div class="field"><label>Jumlah juara</label><input id="awardCount" type="number" min="1" value="3"></div></div><div class="form-actions"><button class="btn" onclick="addAward()">${ic("plus")} Simpan kategori juara</button></div><div class="divider"></div><div class="list">${db.awards.map((a,i)=>`<div class="list-item"><div class="avatar-placeholder"><b>${i+1}</b></div><div class="grow"><b>${esc(a.name)}</b><small>${awTxt(a)} · ${i===0?"Tertinggi":i===db.awards.length-1&&i>0?"Terendah":"Tingkat "+(i+1)}</small></div><div class="actions"><button class="icon-btn" ${i===0?"disabled":""} onclick="moveAward(${i},-1)" style="transform:rotate(90deg)">${ic("back")}</button><button class="icon-btn" ${i===db.awards.length-1?"disabled":""} onclick="moveAward(${i},1)" style="transform:rotate(-90deg)">${ic("back")}</button><button class="icon-btn" onclick="deleteAward(${i})">${ic("trash")}</button></div></div>`).join("")||empty("Belum ada kategori juara. Contoh: Utama 3 juara, lalu Harapan 3 juara.")}</div></div>`}
window.addAward=()=>{let name=$("#awardCategory").value.trim(),count=Math.max(1,parseInt($("#awardCount").value)||0);if(!name||!count)return toast("Isi nama kategori dan jumlah juara");db.awards.push({name,count});reflow();save();toast("Kategori juara disimpan");render()};
window.moveAward=(i,d)=>{let j=i+d;if(j<0||j>=db.awards.length)return;[db.awards[i],db.awards[j]]=[db.awards[j],db.awards[i]];reflow();save();render()};
window.deleteAward=i=>{db.awards.splice(i,1);reflow();save();render()};
function ranking(lv){return db.teams.map((t,i)=>({t,i,total:Object.values(db.scores[i]||{}).reduce((s,v)=>s+(v.numbers||[]).reduce((a,n)=>a+(+n||0),0),0),count:Object.keys(db.scores[i]||{}).length})).filter(r=>!lv||r.t.level===lv).sort((a,b)=>b.total-a.total)}
function winnerLabel(pos){for(let a of db.awards){let m=a.range.match(/(\d+)\s*[-–]\s*(\d+)/);if(m&&pos>=+m[1]&&pos<=+m[2])return `${a.name} ${pos-+m[1]+1}`;if(+a.range===pos)return `${a.name} 1`}return "—"}
function scoreTable(){return `<div class="vboard" data-k="s">${scoreInner()}</div>`}
function scoreInner(){let lv=curLv();if(!db.awards.length)return `<div class="notice">Leaderboard nilai belum tersedia. Panitia harus mengatur kategori juara beserta nomor juaranya terlebih dahulu.</div><button class="btn" onclick="go('awards')">Atur kategori juara</button>`;return lvChips()+`<div class="table-wrap"><table><thead><tr><th>Peringkat</th><th>Juara</th><th>No. tampil</th><th>Sekolah</th><th>Satuan</th><th>Materi dinilai</th><th>Total</th></tr></thead><tbody>${ranking(lv).map((r,i)=>`<tr><td>${i+1}</td><td><span class="pill">${esc(winnerLabel(i+1))}</span></td><td>${r.t.order||"—"}</td><td>${esc(r.t.school)}</td><td>${esc(tSub(r.t)||"—")}</td><td>${r.count}</td><td><b>${r.total}</b></td></tr>`).join("")||'<tr><td colspan="7" class="empty">Belum ada data nilai.</td></tr>'}</tbody></table></div>`}
function voteRank(lv){return db.teams.filter(t=>!lv||t.level===lv).map(t=>({t,total:db.voting.votes[t.code]||0})).sort((a,b)=>b.total-a.total)}
function resultsPage(c){c.innerHTML=head("Rekap & leaderboard","Tinjau nilai peserta, kategori juara, dan hasil voting.")+`<div class="tabbar"><button class="active" data-tab="scores">Leaderboard nilai</button><button data-tab="recap">Rekap detail nilai</button><button data-tab="votes">Leaderboard voting</button></div><div class="card" id="resultBody">${scoreTable()}</div>`;document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));$("#resultBody").innerHTML=b.dataset.tab==="scores"?scoreTable():b.dataset.tab==="votes"?voteTable():detailScores()})}
function detailScores(){return `<div class="vboard" data-k="d">${detailInner()}</div>`}
function detailInner(){let lv=curLv();return lvChips()+`<div class="table-wrap"><table><thead><tr><th>Sekolah</th><th>Satuan</th><th>Kategori</th><th>Materi</th><th>Predikat</th><th>Nomor nilai</th></tr></thead><tbody>${db.teams.flatMap((t,i)=>t.level!==lv&&lv?[]:Object.values(db.scores[i]||{}).map(s=>`<tr><td>${esc(t.school)}</td><td>${esc(tSub(t)||"—")}</td><td>${esc(s.category)}</td><td>${esc(s.material)}</td><td>${s.grade}</td><td>${(s.numbers||[]).join(", ")}</td></tr>`)).join("")||'<tr><td colspan="6" class="empty">Belum ada rekap nilai.</td></tr>'}</tbody></table></div>`}
function ticketsPage(c){c.innerHTML=head("Ticketing","Kelola kategori tiket, harga, kuota, kode tiket, dan jumlah penjualan.")+`<div class="card"><div class="row"><div><b style="font-size:14px">Penjualan tiket</b><small class="muted">Aktifkan agar tiket dijual online. Bila dimatikan, portal menampilkan “Tiket tersedia hanya secara offline”.</small></div><label class="sw"><input type="checkbox" id="ticketOn" ${db.ticket.on?"checked":""}><i></i></label></div><div class="form-actions"><button class="btn" onclick="$('#ticketForm').classList.toggle('closed')">${ic("plus")} Tambah kategori tiket</button></div><div id="ticketForm" class="form-wrap ${db.ticket.types.length?"closed":""}"><div class="divider"></div><div class="form-grid"><div class="field"><label>Nama kategori tiket</label><input id="ticketName" placeholder="Contoh: Tiket + minum gratis"></div><div class="field"><label>Harga tiket</label><input id="ticketPrice" type="number" min="0"></div><div class="field"><label>Kuota (0 = tanpa batas)</label><input id="ticketQuota" type="number" min="0"></div></div><div class="form-actions"><button class="btn" onclick="addTicket()">Simpan kategori</button></div></div><div class="divider"></div><div class="list">${db.ticket.types.map((t,i)=>`<div class="list-item"><div class="avatar-placeholder">${ic("ticket")}</div><div class="grow"><b>${esc(t.name)}</b><small>${money(t.price)} · Terjual ${t.sold}${t.quota?" / kuota "+t.quota:""} · ${t.codes.length} kode diterbitkan</small></div><button class="icon-btn" onclick="deleteTicket(${i})">${ic("trash")}</button></div>`).join("")||empty("Belum ada kategori tiket. Tambahkan kategori tiket terlebih dahulu.")}</div><div class="form-actions"><button class="btn" id="saveTicketSettings">${ic("check")} Simpan pengaturan</button></div></div><div class="card" style="margin-top:15px"><h3 class="section-title">Daftar tiket terjual dan kode</h3><div class="list">${db.ticket.types.flatMap(t=>t.codes.map(x=>`<div class="list-item"><div class="avatar-placeholder">${ic("ticket")}</div><div class="grow"><b>${x.code}</b><small>${esc(t.name)} · ${x.stamped?"Sudah dicap":"Belum digunakan"}</small></div><span class="pill">${x.stamped?"Digunakan":"Aktif"}</span></div>`)).join("")||empty("Belum ada tiket terjual.")}</div></div>`;$("#ticketOn").onchange=e=>{db.ticket.on=e.target.checked;save();toast(db.ticket.on?"Penjualan tiket dibuka":"Penjualan tiket ditutup")};$("#saveTicketSettings").onclick=()=>{db.ticket.on=$("#ticketOn").checked;save();toast("Pengaturan ticketing disimpan");render()}}
window.addTicket=()=>{let name=$("#ticketName").value.trim();if(!name)return toast("Isi nama kategori tiket");db.ticket.types.push({name,price:+$("#ticketPrice").value||0,quota:+$("#ticketQuota").value||0,sold:0,codes:[]});save();toast("Kategori tiket ditambahkan");render()};
window.deleteTicket=i=>{if(db.ticket.types[i].sold&&!confirm("Kategori ini sudah terjual. Tetap hapus?"))return;db.ticket.types.splice(i,1);save();render()};
function votingAdmin(c){let L=LVS();c.innerHTML=head("Pengaturan voting","Voting dipisah per jenjang. Tiap jenjang punya status buka/tutup, harga per voting, periode, dan leaderboard sendiri.")+(L.length?L.map(l=>{let v=VC(l),ts=db.teams.filter(t=>t.level===l),tot=ts.reduce((a,t)=>a+(db.voting.votes[t.code]||0),0);return `<div class="card" style="margin-top:15px" data-lv="${esc(l)}"><div class="form-actions" style="justify-content:space-between"><div><b style="font-size:15px">Voting ${esc(l)}</b><small class="muted" style="display:block;margin-top:4px">${ts.length} peserta · ${tot} voting</small></div><label class="sw"><input class="vOn" type="checkbox" ${v.on?"checked":""}><i></i></label></div><div class="form-grid" style="margin-top:15px"><div class="field"><label>Harga per voting (Rp)</label><input class="vPrice" type="number" min="1000" value="${v.price}"></div><div class="field"><label>Periode voting berakhir</label><input class="vEnd" type="datetime-local" value="${esc(v.end)}"></div></div><div class="form-actions"><button class="btn vSave">Simpan voting ${esc(l)}</button></div><div class="divider"></div><h3 class="section-title">Pratinjau kartu peserta ${esc(l)}</h3><div class="vote-grid">${ts.map(t=>`<div class="candidate">${t.photo?`<img src="${t.photo}">`:`<div class="avatar-placeholder" style="height:130px;width:100%">${ic("users")}</div>`}<span class="ord">No. ${t.order||"—"}</span><h3>${esc(t.school)}</h3><p>${esc(tSub(t))}</p><span class="price">${money(v.price)} / voting</span></div>`).join("")||empty("Belum ada peserta di jenjang ini.")}</div></div>`}).join(""):`<div class="card" style="margin-top:15px">${empty("Pilih jenjang di Data event dan tambahkan peserta terlebih dahulu.")}</div>`);
c.querySelectorAll("[data-lv]").forEach(card=>{let l=card.dataset.lv,v=VC(l);card.querySelector(".vOn").onchange=e=>{if(e.target.checked&&(v.price||0)<1000){e.target.checked=false;return toast("Simpan harga voting minimal Rp 1.000 terlebih dahulu")}v.on=e.target.checked;save();toast("Voting "+l+(v.on?" dibuka":" ditutup"))};card.querySelector(".vSave").onclick=()=>{let np=Math.floor(+card.querySelector(".vPrice").value||0);if(np<1000)return toast("Harga voting minimal Rp 1.000");v.on=card.querySelector(".vOn").checked;v.price=np;v.end=card.querySelector(".vEnd").value;save();toast("Pengaturan voting "+l+" disimpan");render()}})}
function validatePage(c){c.innerHTML=head("Validasi tiket","Periksa kode tiket atau pindai QR. Cap tiket setelah pengunjung masuk.")+`<div class="grid two"><div class="card"><h3 class="section-title">Pindai QR tiket</h3><video id="camera" playsinline style="width:100%;border-radius:10px;background:#111;display:none"></video><div class="notice">Pemindaian kamera membutuhkan browser yang mendukung BarcodeDetector dan akses kamera. Jika tidak tersedia, masukkan kode secara manual.</div><button class="btn light" id="cameraStart">Aktifkan kamera</button> <button class="btn light" id="cameraStop" style="display:none">Matikan kamera</button></div><div class="card"><h3 class="section-title">Input kode tiket</h3><div class="field"><label>Kode tiket</label><input id="checkCode" placeholder="ADY-T-XXXXXX"></div><div class="form-actions"><button class="btn" id="checkCodeBtn">Periksa tiket</button></div><div id="ticketCheckResult"></div></div></div>`;$("#checkCodeBtn").onclick=()=>checkTicket($("#checkCode").value);let stream=null;$("#cameraStart").onclick=async()=>{if(!("BarcodeDetector"in window))return toast("Browser tidak mendukung scan otomatis");try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}});scanStream=stream;let v=$("#camera");v.srcObject=stream;v.style.display="block";await v.play();$("#cameraStop").style.display="inline-block";let det=new BarcodeDetector({formats:["qr_code"]});let loop=async()=>{if(!stream)return;let found=await det.detect(v);if(found.length){$("#checkCode").value=found[0].rawValue;checkTicket(found[0].rawValue);return}requestAnimationFrame(loop)};loop()}catch(e){toast("Kamera tidak dapat diakses")}};$("#cameraStop").onclick=()=>{stream?.getTracks().forEach(t=>t.stop());stream=null;scanStream=null;$("#camera").style.display="none"}}
function findTicket(code){for(let i=0;i<db.ticket.types.length;i++){let t=db.ticket.types[i],j=t.codes.findIndex(x=>x.code.toLowerCase()===code.toLowerCase());if(j>=0)return {t,i,j,x:t.codes[j]}}return null}
function checkTicket(code){let box=$("#ticketCheckResult");if(!code)return;let f=findTicket(code.trim());if(!f){box.innerHTML='<div class="notice">Kode tidak terdaftar. Tiket tidak ditemukan.</div>';return}box.innerHTML=`<div class="saved-panel"><div><b>${esc(f.t.name)}</b><small>${f.x.code} · ${money(f.t.price)}<br>Status: ${f.x.stamped?"Sudah dicap":"Belum digunakan"}</small></div><span class="pill ${f.x.stamped?"":"dark"}">${f.x.stamped?"Terpakai":"Valid"}</span></div>${f.x.stamped?"":'<button class="btn" style="margin-top:12px" id="stampTicket">Cap tiket / tandai masuk</button>'}`;if($("#stampTicket"))$("#stampTicket").onclick=()=>{f.x.stamped=true;save();checkTicket(code);toast("Tiket berhasil dicap")}}
function publicHomeBase(c){c.innerHTML=head("Portal event","Temukan informasi kompetisi, beli tiket, dan dukung peserta favorit.")+`<div class="hero"><img class="logo-hero" src="logo-adiya.png"><h2>${esc(db.event.name||"Selamat datang di Adiya")}</h2><p>${esc(db.event.owner?"Diselenggarakan oleh "+db.event.owner:"Portal informasi dan partisipasi event.")} ${db.event.start?"• "+db.event.start:""}</p></div><div class="grid three" style="margin-top:15px">${stat("Peserta",db.teams.length,"Terdaftar")}${stat("Tiket",db.ticket.types.reduce((a,t)=>a+t.sold,0),"Terjual")}${stat("Voting",Object.values(db.voting.votes).reduce((a,v)=>a+v,0),"Terkumpul")}</div><div class="grid two" style="margin-top:15px"><div class="card"><h3 class="section-title">Informasi event</h3>${db.logo?`<div class="ev-logo-row"><img class="ev-logo" src="${db.logo}" alt=""><b>${esc(db.event.name||"")}</b></div>`:""}${[["Nama event",db.event.name||"—"],["Tempat",db.event.place||"—"],["Tanggal",db.event.start||"—"],["Penanggung jawab",db.event.owner||"—"],["Nomor panitia",db.event.phone||"—"],["Periode",`${db.event.start||"—"} sampai ${db.event.end||"—"}`],["Technical meeting",db.event.tm||"—"],["Jenjang",db.event.levels.join(", ")||"—"]].map(([a,b])=>`<div class="row"><b>${a}</b><small>${esc(b)}</small></div>`).join("")}</div><div class="card"><h3 class="section-title">Jelajahi portal</h3>${[["Ticketing","tickets","ticket"],["Voting peserta","voting","vote"],["Leaderboard voting","leaderboard","award"]].map(([a,b,i])=>`<div class="row"><b>${a}</b><button class="icon-btn" onclick="go('${b}')">${ic("next")}</button></div>`).join("")}</div></div>`;{if(db.poster){let open=!!window.posterOpen,I=(d)=>`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`,EX='M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',CO='M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5';c.insertAdjacentHTML("afterbegin",`<div class="poster-wrap${open?"":" collapsed"}"><img class="poster-big" src="${db.poster}"><button type="button" class="poster-toggle">${open?I(CO)+" Lipat":I(EX)+" Perluas"}</button></div>`);let pw=c.querySelector(".poster-wrap"),pb=pw.querySelector(".poster-toggle");pb.onclick=()=>{window.posterOpen=pw.classList.toggle("collapsed")?false:true;pb.innerHTML=window.posterOpen?I(CO)+" Lipat":I(EX)+" Perluas"}}};{let h=c.querySelector(".hero");if(h){h.insertAdjacentHTML("afterend",quickBlock());h.insertAdjacentHTML("afterend",joinCard());h.insertAdjacentHTML("afterend",ctaDuo())}}c.insertAdjacentHTML("beforeend",juknisBtn());c.insertAdjacentHTML("beforeend",sponsorBlock());c.insertAdjacentHTML("beforeend",`<div class="form-actions" style="justify-content:center;margin:16px 0"><button class="btn rekap-cta" onclick="go('rekap')">${ic("eye")} Intip rekap nilai</button></div>`);}
function publicLeaderboard(c){c.innerHTML=head("Leaderboard voting","Peringkat voting peserta secara sementara.")+`<div class="card">${voteTable()}</div>`}
function participantGuard(c){if(participantIndex===null||!db.teams[participantIndex]){page="login";participantLogin(c);return false}return true}
function participantDashboard(c){if(!participantGuard(c))return;let t=db.teams[participantIndex],e=db.event,rw=(a,b)=>`<div class="row"><b>${a}</b><small>${esc(b||"—")}</small></div>`;c.innerHTML=head("Dashboard saya","Informasi peserta dan event. Data yang diizinkan untuk diubah dapat diedit melalui tombol Ubah.")+`<div class="card"><div class="list-item" style="border:0;padding:0">${t.photo?`<img class="avatar-img" src="${t.photo}">`:`<div class="avatar-placeholder">${ic("users")}</div>`}<div class="grow"><b>${esc(tLabel(t))}</b><small>${esc(t.unit||"Tanpa nama satuan")} · ${esc(t.level)} · Nomor tampil ${t.order||"—"}</small></div></div><div class="form-actions"><span class="pill">Kode akses ${t.code}</span><button class="btn light" onclick="participantLogout()">Keluar</button></div></div><div class="card" style="margin-top:15px"><h3 class="section-title">Data peserta</h3>${rw("Nama sekolah",t.school)}${rw("Jenjang",t.level)}${rw("Nomor tampil",t.order?String(t.order):"Belum ditentukan")}${rw("Pelatih / pembina",t.coach)}${rw("Nomor pelatih / pembina",t.cphone)}<div class="saved-panel" style="margin-top:12px"><div><small>Nama satuan</small><b>${esc(t.unit||"Belum diisi")}</b></div><button class="btn light sm" id="unitEdit">${ic("edit")} Ubah</button></div><div id="unitEditor" class="form-wrap closed"><div class="field" style="margin-top:12px"><label>Nama satuan</label><input id="unitIn" value="${esc(t.unit||"")}" placeholder="Masukkan nama satuan"></div><div class="form-actions"><button class="btn" id="unitSave">${ic("check")} Simpan</button><button class="btn light" type="button" id="unitCancel">Batal</button></div></div></div><div class="card" style="margin-top:15px"><h3 class="section-title">Informasi event</h3>${rw("Nama event",e.name)}${rw("Penyelenggara",e.owner)}${rw("Pelaksanaan",(e.start||"—")+" s/d "+(e.end||"—"))}${rw("Technical meeting",e.tm)}${rw("Kontak panitia",e.phone)}</div><div class="grid two" style="margin-top:15px"><div class="card"><h3 class="section-title">Rekap nilai</h3><p class="tiny muted">${Object.keys(db.scores[participantIndex]||{}).length} materi sudah dinilai</p><button class="btn light" onclick="go('recap')">Lihat rekap nilai</button></div><div class="card"><h3 class="section-title">Leaderboard</h3><p class="tiny muted">Peringkat nilai dan voting terbaru</p><button class="btn light" onclick="go('leaderboard')">Lihat leaderboard</button></div></div>`;c.insertAdjacentHTML("beforeend",`<div class="card" style="margin-top:15px"><h3 class="section-title">Pesan ucapan untuk pendukung</h3><p class="tiny muted" style="margin:0 0 10px;line-height:1.5">Pesan ini tampil setelah pendukung memberi voting ke kamu. Kosongkan untuk memakai pesan default.</p><div class="saved-panel"><div><small>Pesan saat ini</small><b>${esc(t.thanksMsg||"Terimakasih, sukses selalu (pesan default)")}</b></div><button class="btn light sm" id="msgEdit">${ic("edit")} Ubah</button></div><div id="msgEditor" class="form-wrap closed"><div class="field" style="margin-top:12px"><label>Pesan ucapan (maks. 200 karakter)</label><textarea id="msgIn" rows="3" maxlength="200" placeholder="Terimakasih, sukses selalu">${esc(t.thanksMsg||"")}</textarea></div><div class="form-actions"><button class="btn" id="msgSave">${ic("check")} Simpan</button><button class="btn light" type="button" id="msgCancel">Batal</button></div></div></div>`);
$("#unitEdit").onclick=()=>{$("#unitEditor").classList.remove("closed");$("#unitIn").focus()};$("#unitCancel").onclick=()=>$("#unitEditor").classList.add("closed");
$("#unitSave").onclick=()=>{t.unit=$("#unitIn").value.trim();save();toast("Nama satuan tersimpan");render()};
$("#msgEdit").onclick=()=>{$("#msgEditor").classList.remove("closed");$("#msgIn").focus()};$("#msgCancel").onclick=()=>$("#msgEditor").classList.add("closed");
$("#msgSave").onclick=()=>{t.thanksMsg=$("#msgIn").value.trim().slice(0,200);save();toast("Pesan tersimpan");render()}}
function participantRecap(c){if(!participantGuard(c))return;let t=db.teams[participantIndex];c.innerHTML=head("Rekap nilai","Hasil penilaian yang telah disimpan panitia.")+`<div class="card"><b style="font-size:14px">${esc(tLabel(t))}</b><div class="divider"></div>${detailForTeam(participantIndex)}</div>`}
function detailForTeam(i){return `<div class="list">${Object.values(db.scores[i]||{}).map(s=>`<div class="list-item"><div class="grow"><b>${esc(s.category)} / ${esc(s.material)}</b><small>Nomor nilai: ${(s.numbers||[]).join(", ")||"—"}</small></div><span class="pill dark">${s.grade}</span></div>`).join("")||empty("Nilai belum tersedia.")}</div>`}
function participantLeaderboard(c){if(!participantGuard(c))return;vLv=db.teams[participantIndex].level;c.innerHTML=head("Leaderboard sementara","Peringkat nilai dan voting yang dapat dilihat peserta.")+`<div class="tabbar"><button class="active" data-tab="scores">Leaderboard nilai</button><button data-tab="votes">Leaderboard voting</button></div><div class="card" id="pBoard">${scoreTable()}</div>`;document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));$("#pBoard").innerHTML=b.dataset.tab==="scores"?scoreTable():voteTable()})}
const uid=(n=6)=>Math.random().toString(36).slice(2,2+n).toUpperCase().padEnd(n,"X");
const PM=["QRIS"],FEE_RATE=.1,MIN_WD=50000,feeOf=a=>Math.round(a*FEE_RATE);
let M;
try{M=JSON.parse(memStore.adiya_v4)}catch(e){}
if(!M||typeof M!=="object"){M={events:[],accts:[],root:{},wd:[],hist:[],org:null,rootIn:false}}
const ensure=d=>{d.poster??="";d.logo??="";d.sponsors??=[];d.wallet??=0;d.tx??=[];if(!d.rev){d.rev={ticket:0,vote:0};d.tx.forEach(x=>{if(x.amt>0)d.rev[/^Voting/.test(x.desc)?"vote":"ticket"]+=x.amt})}d.voteLog??=[];d.event.levels??=[];d.ticket.types.forEach(t=>t.codes??=[]);{let mp=l=>LMAP[l]||l;d.event.levels=[...new Set(d.event.levels.map(mp))];d.teams.forEach(t=>t.level=mp(t.level));if(d.voting.levels&&Object.keys(d.voting.levels).some(k=>LMAP[k])){let o={};Object.entries(d.voting.levels).forEach(([k,v])=>{if(!o[mp(k)]||k!=="Perguruan Tinggi")o[mp(k)]=v});d.voting.levels=o}}if(!d.voting.levels){let o={},v=d.voting;[...new Set([...d.event.levels,...d.teams.map(t=>t.level)])].filter(Boolean).forEach(l=>o[l]={on:!!v.on,price:+v.price||0,end:v.end||""});d.voting.levels=o}d.categories.forEach(c=>{c.materials.forEach((m,j)=>{if(!m.mode)m.mode=c.mode==="patokan"&&c.base!==j?"patokan":"manual"});delete c.mode});return d};
const LVS=()=>[...new Set([...(db.event.levels||[]),...db.teams.map(t=>t.level)])].filter(Boolean),VC=l=>db.voting.levels[l]??={on:false,price:0,end:""};
let vLv=null;const curLv=()=>{let a=LVS();if(!a.includes(vLv))vLv=a[0]||null;return vLv};
const lvChips=()=>{let a=LVS();return a.length>1?`<div class="chips lvc">${a.map(l=>`<button class="chip ${l===curLv()?"on":""}" data-l="${esc(l)}" onclick="setVLv(this.dataset.l,this)">${esc(l)}</button>`).join("")}</div>`:""};
window.setVLv=(l,el)=>{vLv=l;let b=el.closest(".vboard");if(b)b.innerHTML=b.dataset.k==="s"?scoreInner():b.dataset.k==="d"?detailInner():voteInner();else render()};
M.events.forEach(e=>ensure(e.db));
let save=()=>{if(window.noSave)return true;try{memStore.setItem("adiya_v4",JSON.stringify(M));sbSave();return true}catch(e){toast("Penyimpanan penuh atau diblokir. Hapus foto/poster yang tidak perlu.");return false}};
async function persistPanitiaAccount(account){
  try{
    memStore.setItem("adiya_v4",JSON.stringify(M));
    await sbSave();
    const {data,error}=await sb.from("app_state").select("data").eq("id",SB_ROW).maybeSingle();
    const list=data?.data?.accts||[];
    const saved=!error&&list.some(x=>x.id===account.id&&x.eid===account.eid&&x.ch===account.ch&&x.cs===account.cs);
    if(!saved){
      M.accts=M.accts.filter(x=>x.id!==account.id);
      memStore.setItem("adiya_v4",JSON.stringify(M));
      toast("Akun belum tersimpan di Supabase. Coba buat ulang setelah koneksi/admin diperiksa.");
      return false;
    }
    return true;
  }catch(err){
    M.accts=M.accts.filter(x=>x.id!==account.id);
    memStore.setItem("adiya_v4",JSON.stringify(M));
    toast("Gagal memastikan akun tersimpan: "+(err.message||err));
    return false;
  }
}
const evOf=id=>M.events.find(e=>e.id===id);
const slugify=s=>(s||"event").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"")||"event";
const slugOf=e=>{const base=slugify(e.db?.event?.name);const same=M.events.filter(x=>slugify(x.db?.event?.name)===base);return same.length>1?base+"-"+e.id.toLowerCase():base};
const evBySlug=s=>M.events.find(e=>slugOf(e)===s);
const PG={tickets:"tiket",voting:"voting",leaderboard:"leaderboard",history:"riwayat",rekap:"rekap"};
const PG_REV=Object.fromEntries(Object.entries(PG).map(([a,b])=>[b,a]));
let cur=null,imp=null,pEid=null,authTab="login";
icons.settings='<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>';
Object.assign(icons,{wallet:'<path d="M20 7H5a2 2 0 0 1 0-4h13v4Zm0 0v13H5a2 2 0 0 1-2-2V5M16 14h.01"/>',shield:'<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',info:'<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',file:'<path d="M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6"/>',tag:'<path d="M3 12V3h9l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1"/>',close:'<path d="M6 6l12 12M18 6 6 18"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',qr:'<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v7h-3"/>'});
Object.assign(labels,{history:"Riwayat tiket",about:"Tentang Adiya",pricing:"Harga layanan",terms:"Syarat & ketentuan",wallet:"Pendapatan",dash:"Ringkasan admin",events:"Kelola event",accts:"Akun panitia",wd:"Penarikan panitia",set:"Pengaturan admin",purge:"Hapus data"});
const av=t=>t.photo?`<img class="avatar-img" src="${t.photo}">`:`<div class="avatar-placeholder">${ic("users")}</div>`;
const fdt=t=>new Date(t).toLocaleString("id-ID",{dateStyle:"medium",timeStyle:"short"});
const credit=(amt,desc,k)=>{db.wallet+=amt;if(k)db.rev[k]+=amt;db.tx.unshift({ts:Date.now(),amt,desc})};
const newEvent=(name,owner)=>{let d=ensure(structuredClone(defaults));d.event.name=name;d.event.owner=owner||"";let e={id:"E"+uid(5),db:d};M.events.push(e);return e};
// V18: semua gambar unggahan (poster, foto peserta, logo sponsor) dikompres otomatis
// ke maks. ±200 KB pada dataURL yang disimpan di memStore. Kualitas diturunkan
// bertahap; bila masih lebih besar, ukuran gambar diperkecil. Gambar kecil tetap dipertahankan kualitasnya.
const IMG_MAX=200*1024;
let toData=file=>new Promise((resolve,reject)=>{let r=new FileReader();r.onerror=()=>reject(r.error);r.onload=()=>{let im=new Image();im.onerror=()=>resolve(r.result);im.onload=()=>{let s=Math.min(1,1600/Math.max(im.width,im.height)),w=Math.max(1,Math.round(im.width*s)),h=Math.max(1,Math.round(im.height*s));let draw=q=>new Promise(res=>{let cv=document.createElement("canvas");cv.width=w;cv.height=h;let ctx=cv.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);ctx.drawImage(im,0,0,w,h);if(typeof cv.toBlob!=="function")return res({url:cv.toDataURL("image/jpeg",q)});cv.toBlob(b=>{if(!b)return res(null);let rd=new FileReader();rd.onload=()=>res({url:rd.result});rd.readAsDataURL(b)},"image/jpeg",q)});(async()=>{let best=null;for(const q of [.85,.72,.6,.5,.4,.3,.22,.15]){let d=await draw(q);if(!d)continue;if(!best||d.url.length<best.url.length)best=d;if(d.url.length<=IMG_MAX)break}let guard=0;while(best&&best.url.length>IMG_MAX&&guard<6){guard++;w=Math.max(320,Math.round(w*.8));h=Math.max(240,Math.round(h*.8));let d=await draw(.55);if(d&&(!best||d.url.length<best.url.length))best=d;if(d&&d.url.length<=IMG_MAX)break}resolve(best?best.url:r.result)})()};im.src=r.result};r.readAsDataURL(file)});
function modal(h,cls="",quiet){
  let had=!!$("#modal");
  let m=$("#modal");
  if(m){
    m.innerHTML=`<div class="sheet ${cls} quiet">${h}</div>`;
  }else{
    m=document.createElement("div");
    m.id="modal";m.className="ov";
    m.innerHTML=`<div class="sheet ${cls} ${quiet?"quiet":""}">${h}</div>`;
    m.onclick=e=>{if(e.target===m)closeModal()};
    document.body.appendChild(m);
  }
  let x=m.querySelector(".x");if(x)x.onclick=closeModal;
  if(!had&&!modalPushed&&!window.noPush){try{history.pushState({modal:1},"",location.href)}catch(e){}modalPushed=true}
  return m.firstChild
}
function closeModal(){let m=$("#modal");if(!m)return;let cb=window.onPayClosed;window.onPayClosed=null;m.id="";m.classList.add("out");setTimeout(()=>m.remove(),180);if(modalPushed){modalPushed=false;ignorePop++;history.back()}if(cb)setTimeout(cb,320);setTimeout(()=>{if(liveRefreshPending&&!liveBlocked()){liveRefreshPending=false;scheduleRealtimeRefresh()}},240)}
function notif(t,s){let n=document.createElement("div");n.className="nt";n.innerHTML=`<i>${ic("vote")}</i><div><b>${esc(t)}</b><small>${esc(s)}</small></div>`;$("#notifs").appendChild(n);setTimeout(()=>{n.classList.add("out");setTimeout(()=>n.remove(),300)},4800)}
const qr=t=>{try{let q=qrcode(0,"M");q.addData(t);q.make();return q.createSvgTag(5,0)}catch(e){return `<div class="noqr">QR butuh internet untuk memuat pustaka.<br>Kode: ${esc(t)}</div>`}};
addEventListener("storage",e=>{if(e.key==="adiya_v4"&&e.newValue)scheduleRealtimeRefresh()});
function checkout(o){let q=o.min||1,m=PM[0],nm=window.myName?myName():"",busy=false;const draw=()=>{window._ck=o;window._cq=q;let s=modal(`<button class="x">${ic("close")}</button><h2 class="mh">${o.title}</h2><p class="ms">${esc(o.sub)}</p>${o.live?`<div class="live" id="lv">${o.live(q)}</div>`:""}<div class="lbl">${o.qtyLabel}</div>${o.presets?`<div class="chips" style="margin-bottom:10px">${o.presets.map(p=>`<button class="chip ${q===p?"on":""}" data-p="${p}">${p}</button>`).join("")}</div>`:""}<div class="stepper"><button data-d="-1" aria-label="Kurangi">−</button><input id="cq" class="qty-in" type="number" inputmode="numeric" min="${o.min||1}" max="${o.max}" value="${q}" aria-label="${o.qtyLabel}"><button data-d="1" aria-label="Tambah">+</button></div><small class="hint">Ketik jumlah langsung · maks. ${o.max}</small><div class="lbl">Nama</div><input id="cnm" placeholder="Nama kamu (opsional)" value="${esc(nm)}"><div class="lbl">Metode pembayaran</div><div class="chips">${PM.map(p=>`<button class="chip ${m===p?"on":""}" data-m="${p}">${p}</button>`).join("")}</div><div class="sum"><span id="sl">${q} × ${money(o.price)}</span><b id="st">${money(q*o.price)}</b></div><button class="btn pay" id="cpay">Bayar ${money(q*o.price)} via ${m}</button>`,"",true),keep=()=>nm=$("#cnm").value,clamp=v=>Math.max(o.min||1,Math.min(o.max,v));
s.querySelectorAll("[data-d]").forEach(b=>b.onclick=()=>{keep();q=clamp(q+ +b.dataset.d);draw()});s.querySelectorAll("[data-p]").forEach(b=>b.onclick=()=>{keep();q=clamp(+b.dataset.p);draw()});s.querySelectorAll("[data-m]").forEach(b=>b.onclick=()=>{keep();m=b.dataset.m;draw()});let qi=$("#cq"),upd=()=>{$("#sl").textContent=q+" × "+money(o.price);$("#st").textContent=money(q*o.price);if(!busy)$("#cpay").textContent="Bayar "+money(q*o.price)+" via "+m;if(o.live&&$("#lv"))$("#lv").innerHTML=o.live(q);s.querySelectorAll("[data-p]").forEach(b=>b.classList.toggle("on",q===+b.dataset.p));window._cq=q};qi.oninput=()=>{let v=parseInt(qi.value);if(isNaN(v)||v<1)return;q=clamp(v);if(q!==v)qi.value=q;upd()};qi.onblur=()=>{qi.value=q};qi.onfocus=()=>qi.select();
$("#cpay").onclick=()=>{if(busy)return;busy=true;keep();$("#cpay").innerHTML='<span class="spin"></span> Memproses…';setTimeout(()=>o.pay(q,m,nm.trim()||"Pengunjung"),1000)}};draw()}
const tkStatus=(eid,code)=>{let e=evOf(eid);if(!e)return"Event dihapus";for(let t of e.db.ticket.types){let x=t.codes.find(c=>c.code===code);if(x)return x.stamped?"Sudah digunakan":"Aktif"}return"Tidak ditemukan"};
function showTickets(o,i=0,dir=0){let n=o.codes.length,code=o.codes[i],e=evOf(o.eid),st=tkStatus(o.eid,code),ds=e?.db.event.start;
let s=modal(`<button class="x">${ic("close")}</button><div class="tk-wrap">${n>1?`<button class="arr" id="tl">${ic("back")}</button>`:""}<div class="tk ${dir>0?"inr":dir<0?"inl":"pop"}" id="tk"><div class="tk-top">${e?.db.poster?`<img src="${e.db.poster}">`:""}<div><small>E-TICKET</small><h3>${esc(o.ev)}</h3><p>${esc(o.type)}</p></div></div><div class="tk-body"><div class="tk-grid"><div><small>PEMILIK</small><b>${esc(o.buyer)}</b></div><div><small>TANGGAL EVENT</small><b>${esc(ds||"—")}</b></div><div><small>HARGA</small><b>${money(o.price)}</b></div><div><small>TIKET</small><b>${i+1} dari ${n}</b></div></div><div class="tk-cut"></div><div class="qr">${qr(code)}</div><div class="code">${code}</div><span class="pill ${st==="Aktif"?"dark":""}">${st}</span><div class="tiny muted" style="margin-top:9px">Bayar via ${esc(o.method)} · ${fdt(o.ts)}</div></div></div>${n>1?`<button class="arr" id="tr">${ic("next")}</button>`:""}</div>${n>1?`<div class="dots">${o.codes.map((_,k)=>`<i class="${k===i?"on":""}"></i>`).join("")}</div>`:""}`,"tks",dir!==0);
if(n>1){let go2=d=>showTickets(o,(i+d+n)%n,d);$("#tl").onclick=()=>go2(-1);$("#tr").onclick=()=>go2(1);let x0=0,tk=$("#tk");tk.ontouchstart=e=>x0=e.touches[0].clientX;tk.ontouchend=e=>{let d=e.changedTouches[0].clientX-x0;if(Math.abs(d)>45)go2(d<0?1:-1)}}}
function buyTicket(i,q,m,nm,silent){let t=db.ticket.types[i],oid="ORD-"+uid(),codes=[];for(let k=0;k<q;k++){let code="ADY-T-"+uid(7);codes.push(code);t.codes.push({code,stamped:false,order:oid,buyer:nm})}t.sold+=q;credit(q*t.price,`Tiket ${t.name} ×${q} (${nm})`,"ticket");let o={id:oid,eid:cur,ev:db.event.name,type:t.name,price:t.price,buyer:nm,method:m,ts:Date.now(),codes};M.hist.unshift(o);save();render();if(!silent)showTickets(o);return o}
// ===== PEMBAYARAN ONLINE (QRIS aktif) =====
const PAY_FN=SB_URL+"/functions/v1/create-payment";
const CHECK_FN=SB_URL+"/functions/v1/check-payment";
function confirmPay(title,detail,amount,onOk){
  modal(`<button class="x">${ic("close")}</button><div class="cf"><div class="cf-ico">${ic("check")}</div><h2 class="mh" style="text-align:center">Konfirmasi pembelian</h2><div class="cf-box"><small>${esc(title)}</small><b>${esc(detail)}</b><div class="cf-total"><span>Total</span><strong>${money(amount)}</strong></div></div><div class="cf-actions"><button class="btn light" id="cfNo">Batalkan</button><button class="btn pay" id="cfYes">Konfirmasi dan bayar</button></div></div>`,"",true);
  $("#cfNo").onclick=closeModal;
  $("#cfYes").onclick=()=>{$("#cfYes").disabled=true;onOk()};
}
function payOnline(i,q,m,nm){const t=db.ticket.types[i];confirmPay("Tiket "+t.name,q+" tiket",t.price*q,()=>doPayOnline(i,q,m,nm))}
function payVote(t,q,m,nm){confirmPay("Voting untuk "+tLabel(t),q+" voting ("+t.level+")",VC(t.level).price*q,()=>doPayVote(t,q,m,nm))}
function payRekap(){confirmPay("Rekap nilai","Akses rekap nilai event ini",REKAP_PRICE,doPayRekap)}
function doPayOnline(i,q,m,nm){
  const t=db.ticket.types[i],amount=t.price*q;
  if(amount<1000)return toast("Minimal pembayaran Rp1.000 per transaksi");
  const H={"Content-Type":"application/json",apikey:SB_KEY,Authorization:"Bearer "+SB_KEY};
  toast("Membuat pembayaran…");
  fetch(PAY_FN,{method:"POST",headers:H,body:JSON.stringify({order_id:"TIKET-"+cur+"-"+uid(),amount,expires_minutes:15})})
    .then(x=>x.json()).then(r=>{
      if(!r.payment_id){toast("Pembayaran gagal dibuat");console.error(r);return}
      closeModal();setTimeout(()=>showPayWait(r,i,q,m,nm,H),80);
    }).catch(()=>toast("Gagal menghubungi server pembayaran"));
}
const pendingGet=()=>{try{return JSON.parse(memStore.getItem("adiya_pending")||"[]")}catch(e){return[]}};
const pendingSet=a=>memStore.setItem("adiya_pending",JSON.stringify(a));
function openPayModal(h){window.noPush=true;try{modal(h,"pw-sheet",true)}finally{window.noPush=false}}
function payWaitHtml(total,uc,url,qr){
  const qrBlock=qr?`<div class="pw-qrbox"><img class="pw-qr" src="${esc(qr)}" alt="QR pembayaran"></div>`:"";
  return `<button class="x">${ic("close")}</button><div class="pw"><div class="pw-ring" id="pwRing"><span class="tick">✓</span></div><h2 class="pw-title">Selesaikan pembayaran</h2><div class="pw-amount"><small>Total yang harus dibayar</small><b>${money(total)}</b><small>Sudah termasuk kode unik ${uc}</small></div>${qrBlock}<div class="pw-bar"></div><p class="pw-status" id="pst"><span class="pw-dot"></span>Menunggu pembayaran…</p><ol class="pw-steps"><li><span>1</span>Scan QR di atas dengan aplikasi bank atau e-wallet</li><li><span>2</span>Bayar sesuai total</li><li><span>3</span>Tunggu konfirmasi pembayaran</li></ol><a class="pw-link" href="${esc(url)}" target="_blank" rel="noopener" onclick="memStore.setItem('adiya_return','1')">Atau buka halaman pembayaran</a></div>`;
}
function showPayWait(r,i,q,m,nm,H){
  const t=db.ticket.types[i];
  pendingSet([...pendingGet().filter(p=>p.pid!==r.payment_id),{pid:r.payment_id,eid:cur,tname:t.name,q,m,nm,total:r.total_amount,uc:r.unique_code,url:r.checkout_url,qr:r.qr_url,exp:r.expires_at}]);
  openPayModal(payWaitHtml(r.total_amount,r.unique_code,r.checkout_url,r.qr_url));
  checkPending(false);
}
// reopen=true saat aplikasi kembali dibuka dari halaman pembayaran: tampilkan lagi popup tunggu
function failPay(p,kind){
  pendingSet(pendingGet().filter(x=>x.pid!==p.pid));
  const exp=kind==="expired";
  const msg=exp?"Waktu pembayaran habis. Silakan pesan ulang.":"Pembayaran gagal atau dibatalkan.";
  const ring=$("#pwRing"),st=$("#pst");
  if(!ring||!st){toast(msg);return}
  ring.classList.add(exp?"expire":"fail");
  ring.querySelector(".tick").textContent=exp?"⌛":"✕";
  st.innerHTML=msg;
  st.style.color=exp?"#b45309":"#dc2626";
  const w=ring.closest(".pw");if(w&&!exp)w.classList.add("shake");
  const btn=$("#modal .pw-btn");
  if(btn){btn.textContent="Tutup";btn.removeAttribute("href");btn.onclick=e=>{e.preventDefault();closeModal()}}
}
function doPayVote(t,q,m,nm){
  if(!votingOpen(t.level))return toast("Voting sudah ditutup");
  const vc=VC(t.level),amount=vc.price*q;
  if(amount<1000)return toast("Minimal pembayaran Rp1.000 per transaksi");
  const H={"Content-Type":"application/json",apikey:SB_KEY,Authorization:"Bearer "+SB_KEY};
  toast("Membuat pembayaran…");
  fetch(PAY_FN,{method:"POST",headers:H,body:JSON.stringify({order_id:"VOTE-"+cur+"-"+uid(),amount,expires_minutes:15})})
    .then(x=>x.json()).then(r=>{
      if(!r.payment_id){toast("Pembayaran gagal dibuat");console.error(r);return}
      closeModal();
      setTimeout(()=>showVotePayWait(r,t,q,m,nm),80);
    }).catch(()=>toast("Gagal menghubungi server pembayaran"));
}
function showVotePayWait(r,t,q,m,nm){
  pendingSet([...pendingGet().filter(p=>p.pid!==r.payment_id),{kind:"vote",pid:r.payment_id,eid:cur,tcode:t.code,tlevel:t.level,q,m,nm,total:r.total_amount,uc:r.unique_code,url:r.checkout_url,qr:r.qr_url,exp:r.expires_at}]);
  openPayModal(payWaitHtml(r.total_amount,r.unique_code,r.checkout_url,r.qr_url));
  checkPending(false);
}
function applyVote(p){
  const t=db.teams.find(x=>x.code===p.tcode);
  if(!t)return;
  const vc=VC(t.level);
  db.voting.votes[t.code]=(db.voting.votes[t.code]||0)+p.q;
  const v={id:uid(),team:t.code,teamName:tLabel(t),by:p.nm,q:p.q,ts:Date.now()};
  db.voteLog.push(v);
  credit(p.q*vc.price,`Voting ${t.level} · ${tLabel(t)} ×${p.q} (${p.nm})`,"vote");
  save();
  notif(`${p.nm} memberi ${p.q} voting`,`${v.teamName} · pembayaran lunas`);
  render();
}
const sleep=ms=>new Promise(z=>setTimeout(z,ms));
const payBusy=new Set();
const REKAP_PRICE=25000;
const RESET_FN=SB_URL+"/functions/v1/reset-test-data";
const APPLY_FN=SB_URL+"/functions/v1/apply-payment";
const STAFF_LOGIN_FN=SB_URL+"/functions/v1/staff-login";
const STAFF_API_FN=SB_URL+"/functions/v1/staff-api";
const REKAP_VIEW_FN=SB_URL+"/functions/v1/rekap-view";
const REKAP_CODE_FN=SB_URL+"/functions/v1/rekap-code";
const APIH={"Content-Type":"application/json",apikey:SB_KEY,Authorization:"Bearer "+SB_KEY};
function renderRekapTable(d){
  const cols=[];d.categories.forEach((c,ci)=>c.materials.forEach((m,mi)=>cols.push({key:ci+"-"+mi,label:m.name})));
  const hd=`<tr><th>Peserta</th>${cols.map(c=>`<th>${esc(c.label)}</th>`).join("")}</tr>`;
  const rows=d.teams.map((t,i)=>`<tr><td><b>${esc(t.school||"")}</b>${t.unit?`<br><small>${esc(t.unit)}</small>`:""}</td>${cols.map(c=>{const g=(d.scores||{})[i]?.[c.key];return `<td>${g?esc(g.grade):"—"}</td>`}).join("")}</tr>`).join("");
  return `<div class="rk-wrap"><table class="rk-table"><thead>${hd}</thead><tbody>${rows}</tbody></table></div>`;
}
function publicRekap(c){
  if(!cur){c.innerHTML=head("Rekap nilai","")+`<div class="card">${empty("Pilih event terlebih dahulu.")}</div>`;return}
  c.innerHTML=head("Rekap nilai","Masukkan kode rekap untuk membuka hasil penilaian.")+`<div class="card" style="padding:24px 20px"><div class="row" style="justify-content:flex-start;gap:10px"><span class="lock-ico">${ic("lock")}</span><b>Rekap nilai terkunci</b></div><div class="field" style="margin-top:14px"><input id="rkIn" placeholder="REKAP-XXXX-XXXX" autocomplete="off" style="text-transform:uppercase"></div><div class="form-actions"><button class="btn" id="rkOpen">Buka rekap</button></div><div class="divider"></div><p class="muted" style="margin:0 0 12px;font-size:13px;line-height:1.6">Belum punya kode? Beli rekap nilai untuk event ini.</p><div class="form-actions"><button class="btn light" id="rkBuy">Beli rekap · ${money(REKAP_PRICE)}</button></div><div id="rkResult"></div></div>`;
  $("#rkBuy").onclick=confirmRekap;
  $("#rkOpen").onclick=()=>openRekapWith($("#rkIn").value.trim().toUpperCase());
  $("#rkIn").onkeydown=e=>{if(e.key==="Enter")openRekapWith($("#rkIn").value.trim().toUpperCase())};
}
async function openRekapWith(code){
  const box=$("#rkResult");
  if(!code){toast("Masukkan kode rekap");return}
  if(box)box.innerHTML=`<p class="muted" style="margin:14px 0 0;font-size:13px">Memeriksa kode…</p>`;
  try{
    const d=await fetch(REKAP_VIEW_FN+"?code="+encodeURIComponent(code)+"&eid="+encodeURIComponent(cur),{headers:APIH}).then(x=>x.json());
    if(d.error){if(box)box.innerHTML=`<p style="margin:14px 0 0;font-size:13px;color:#dc2626">${esc(d.error)}</p>`;return}
    if(box)box.innerHTML=`<div class="divider"></div><b style="font-size:15px">${esc(d.event?.name||"")}</b>`+renderRekapTable(d);
  }catch(err){if(box)box.innerHTML=`<p style="margin:14px 0 0;font-size:13px;color:#dc2626">Gagal memeriksa kode. Coba lagi.</p>`}
}
function confirmRekap(){
  const ev=evOf(cur),nm=ev?.db?.event?.name||"event ini";
  modal(`<button class="x">${ic("close")}</button><h2 class="mh">Konfirmasi pembelian</h2><p class="ms">Rekap nilai ${esc(nm)}</p><div class="sum" style="margin-top:14px"><span>Harga</span><b>${money(REKAP_PRICE)}</b></div><p class="tiny muted" style="margin:10px 0 0;line-height:1.6">Kode rekap berlaku sampai event selesai. Kode tidak bisa dikembalikan.</p><div class="form-actions" style="margin-top:16px"><button class="btn light" id="rkNo" style="flex:1">Batalkan</button><button class="btn" id="rkOk" style="flex:1">Konfirmasi</button></div>`,"",true);
  $("#rkNo").onclick=closeModal;
  $("#rkOk").onclick=payRekap;
}
function payRekap(){
  toast("Membuat pembayaran…");
  fetch(PAY_FN,{method:"POST",headers:APIH,body:JSON.stringify({order_id:"REKAP-"+cur+"-"+uid(),amount:REKAP_PRICE,expires_minutes:15})})
    .then(x=>x.json()).then(r=>{
      if(!r.payment_id){toast("Pembayaran gagal dibuat");console.error(r);return}
      closeModal();
      setTimeout(()=>{
        pendingSet([...pendingGet().filter(p=>p.pid!==r.payment_id),{kind:"unlock",pid:r.payment_id,eid:cur,q:1,m:"QRIS",nm:"",total:r.total_amount,uc:r.unique_code,url:r.checkout_url,qr:r.qr_url,exp:r.expires_at}]);
        openPayModal(payWaitHtml(r.total_amount,r.unique_code,r.checkout_url,r.qr_url));
        checkPending(false);
      },80);
    }).catch(()=>toast("Gagal menghubungi server pembayaran"));
}
function showRekapCode(rc){
  if(!rc||!rc.code){toast("Kode belum bisa dibuat: "+((rc&&rc.error)||"tidak ada respons dari server"));console.error("rekap-code",rc);return}
  modal(`<button class="x">${ic("close")}</button><div class="thx"><div class="thx-ico">✓</div><h2>Kode rekap kamu</h2><div class="rk-code" id="rkCode">${esc(rc.code)}</div><p class="rk-warn"><b>Wajib screenshot atau salin kode ini.</b> Kode dibutuhkan setiap kali membuka rekap. Kami tidak bertanggung jawab jika kode hilang atau lupa. Kode berlaku sampai event selesai.</p><div class="thx-actions"><button class="btn pay" id="rkCopy">Salin kode</button><button class="btn light" onclick="closeModal()">Tutup</button></div></div>`,"thx-sheet",true);
  $("#rkCopy").onclick=()=>{navigator.clipboard?.writeText(rc.code).then(()=>toast("Kode disalin"),()=>toast("Salin manual: "+rc.code))};
}
async function applyPaidTicket(p){
  const r=await fetch(APPLY_FN,{method:"POST",headers:APIH,body:JSON.stringify({payment_id:p.pid,kind:"ticket",eid:p.eid,name:p.tname,q:p.q,buyer:p.nm})}).then(x=>x.json());
  if(r.error){toast("Tiket belum tercatat: "+r.error);return null}
  const ev=evOf(p.eid);
  const o={id:r.order_id,eid:p.eid,ev:ev?.db?.event?.name||"",type:r.type,price:r.price,buyer:p.nm,method:p.m,ts:Date.now(),codes:r.codes};
  M.hist=M.hist||[];M.hist.unshift(o);
  memStore.setItem("adiya_v4",JSON.stringify(M));
  await sbLoad();
  return o;
}
async function applyPaidVote(p){
  saveRankSnapshot(p.tlevel);
  const r=await fetch(APPLY_FN,{method:"POST",headers:APIH,body:JSON.stringify({payment_id:p.pid,kind:"vote",eid:p.eid,name:p.tcode,q:p.q,buyer:p.nm})}).then(x=>x.json());
  if(r.error){toast("Voting belum tercatat: "+r.error);return}
  await sbLoad();
  notif(`${p.nm} memberi ${p.q} voting`,"pembayaran lunas");
}
function showPaySuccess(){
  const ring=$("#pwRing"),st=$("#pst");
  if(!ring||!st)return;
  ring.className="pw-ring ok";
  const w=ring.closest(".pw");if(w)w.classList.remove("shake");
  ring.querySelector(".tick").textContent="✓";
  const title=document.querySelector("#modal .pw-title");if(title)title.textContent="Pembayaran berhasil";
  st.innerHTML="Sudah lunas, terima kasih ✓";
  st.style.color="#15803d";
  ["pw-bar","pw-qrbox","pw-steps","pw-link"].forEach(c=>{const el=document.querySelector("#modal ."+c);if(el)el.remove()});
}
function showThanks(p,o){
  const ev=evOf(p.eid);
  const evName=ev?.db?.event?.name||"event ini";
  let html;
  if(p.kind==="vote"){
    const t=db.teams.find(x=>x.code===p.tcode);
    const nmT=t?tLabel(t):"peserta pilihanmu";
    const msg=(t&&t.thanksMsg)?t.thanksMsg:"Terimakasih, sukses selalu";
    html=`<button class="x">${ic("close")}</button><div class="thx"><div class="thx-ico">✓</div><h2>Kamu sudah berhasil memberikan ${p.q} voting ke ${esc(nmT)}</h2><div class="thx-msg"><small>Pesan dari ${esc(nmT)}:</small><p>${esc(msg)}</p></div><button class="btn pay" onclick="closeModal()">Tutup</button></div>`;
  }else{
    html=`<button class="x">${ic("close")}</button><div class="thx"><div class="thx-ico">✓</div><h2>Terima kasih, ${esc(p.nm)}!</h2><p>Kamu sudah membeli <b>${p.q} tiket ${esc(p.tname)}</b> untuk <b>${esc(evName)}</b>.</p><p class="thx-sub">Sampai jumpa di acara!</p><div class="thx-actions">${o?`<button class="btn pay" onclick="closeModal();setTimeout(()=>showTickets(window._lastTk),280)">Lihat tiket saya</button>`:""}<button class="btn light" onclick="closeModal()">Tutup</button></div></div>`;
    if(o)window._lastTk=o;
  }
  modal(html,"thx-sheet",true);
}
async function checkPending(reopen=false){
  const all=pendingGet();
  if(reopen&&memStore.getItem("adiya_return")==="1"&&all.length&&!$("#pst")){
    memStore.removeItem("adiya_return");
    const p=all[all.length-1];
    if(p.url&&db&&evOf(p.eid)){
      mode="public";cur=p.eid;page=p.kind==="vote"?"voting":p.kind==="unlock"?"rekap":"tickets";render();
      openPayModal(payWaitHtml(p.total,p.uc,p.url,p.qr));
    }
  }
  if(mode!=="public"||!cur)return;
  for(const p of pendingGet().filter(x=>x.eid===cur)){
    if(payBusy.has(p.pid))continue;
    payBusy.add(p.pid);
    try{
      const s=await fetch(CHECK_FN+"?payment_id="+encodeURIComponent(p.pid),{headers:{apikey:SB_KEY,Authorization:"Bearer "+SB_KEY}}).then(x=>x.json());
      if(!s.paid){
        if(s.status==="CANCELLED"||s.status==="FAILED"){failPay(p,"cancel");continue}
        if(s.status==="EXPIRED"||(p.exp&&Date.parse(p.exp)<Date.now())){failPay(p,"expired");continue}
        continue;
      }
      // Lunas: hapus dari daftar tunggu dulu, lalu catat datanya
      pendingSet(pendingGet().filter(x=>x.pid!==p.pid));
      showPaySuccess();
      if(p.kind==="unlock"){
        let rc=s.code?{code:s.code}:null;
        if(!rc){try{rc=await fetch(REKAP_CODE_FN,{method:"POST",headers:APIH,body:JSON.stringify({payment_id:p.pid,eid:p.eid})}).then(x=>x.json())}catch(err){rc={error:"Gagal menghubungi server: "+err.message}}}
        window.onPayClosed=()=>{page="rekap";render();showRekapCode(rc)};
        continue;
      }
      if(p.kind==="vote"){
        await applyPaidVote(p);
        window.onPayClosed=()=>showThanks(p);
      }else{
        const o=await applyPaidTicket(p);
        if(o)window.onPayClosed=()=>showThanks(p,o);
      }
    }catch(err){}
    finally{payBusy.delete(p.pid)}
  }
}
setInterval(()=>checkPending(false),1200);
document.addEventListener("visibilitychange",()=>{if(!document.hidden)checkPending(true)});
window.addEventListener("pageshow",()=>setTimeout(()=>checkPending(true),300));
setTimeout(()=>checkPending(true),800);
window.buy=i=>{if(!db.ticket.on)return toast("Tiket tersedia hanya secara offline");let t=db.ticket.types[i],left=t.quota?t.quota-t.sold:10;checkout({title:"Beli tiket",sub:t.name,price:t.price,qtyLabel:"Jumlah tiket",max:Math.min(10,left),pay:(q,m,nm)=>payOnline(i,q,m,nm)})};
window.openHist=i=>showTickets(M.hist[i],0);
let publicTickets=c=>{c.innerHTML=head("Tiket event","Pilih kategori, jumlah, dan metode pembayaran.",`<button class="btn light" onclick="go('history')">${ic("clock")} Riwayat tiket</button>`)+(!db.ticket.on||!db.ticket.types.length?offlineCard():`<div class="list">${db.ticket.types.map((t,i)=>{let left=t.quota?t.quota-t.sold:null;return `<div class="list-item"><div class="avatar-placeholder">${ic("ticket")}</div><div class="grow"><b>${esc(t.name)}</b><small>${left===null?"Kuota tersedia":"Sisa kuota "+left}</small><b style="margin-top:6px">${money(t.price)}</b></div><button class="btn sm" onclick="buy(${i})" ${left!==null&&left<=0?"disabled":""}>Beli</button></div>`}).join("")}</div>`)};
function publicHistory(c){c.innerHTML=head("Riwayat tiket","Tiket yang dibeli di perangkat ini. Ketuk untuk menampilkan tiket dan kode QR.",cur?`<button class="btn light" onclick="go('tickets')">${ic("back")} Beli tiket</button>`:"")+`<div class="list">${M.hist.map((h,i)=>`<div class="list-item tap" onclick="openHist(${i})"><div class="avatar-placeholder">${ic("qr")}</div><div class="grow"><b>${esc(h.ev)}</b><small>${esc(h.type)} · ${h.codes.length} tiket · ${esc(h.method)}<br>${fdt(h.ts)}</small></div><b>${money(h.price*h.codes.length)}</b></div>`).join("")||`<div class="card">${empty("Belum ada pembelian tiket.")}</div>`}</div>`}
const rankKey=lv=>"adiya_prev_"+cur+"_"+lv;
function saveRankSnapshot(lv){try{memStore.setItem(rankKey(lv),JSON.stringify(voteRank(lv).map(x=>x.t.code)))}catch(e){}}
function moveOf(lv,code,idx){
  let prev=null;try{prev=JSON.parse(memStore.getItem(rankKey(lv))||"null")}catch(e){}
  if(!prev||!code)return "";
  const p=prev.indexOf(code);if(p<0)return "";
  const d=p-idx;
  if(d>0)return `<span class="mv up" title="Naik ${d}">&#9650;${d}</span>`;
  if(d<0)return `<span class="mv down" title="Turun ${-d}">&#9660;${-d}</span>`;
  return "";
}
podium=r=>{if(!r.length)return empty("Belum ada peserta di jenjang ini.");let H=[0,150,110,84],pod=[1,0,2].map(p=>{let x=r[p];if(!x)return `<div class="pod"></div>`;let k=p+1;return `<div class="pod p${k}"><div class="pa">${k===1?`<span class="crown" aria-label="Peringkat 1"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 7l4.5 4L12 5l4.5 6L21 7l-2 11H5z"/><rect x="5" y="19" width="14" height="2" rx="1"/></svg></span>`:""}${x.t.photo?`<img src="${x.t.photo}">`:ic("users")}<i>${k}</i></div><b>${esc(x.t.school)}</b>${moveOf(curLv(),x.t.code,p)}<small>${esc(tSub(x.t))}</small><em>${x.total} voting</em><div class="step" style="height:${H[k]}px">${k}</div></div>`}).join(""),rest=r.slice(3).map((x,i)=>`<div class="list-item"><b style="width:22px;font-size:15px">${i+4}</b>${av(x.t)}<div class="grow"><b>${esc(x.t.school)}</b>${moveOf(curLv(),x.t.code,i+3)}<small>${esc(tSub(x.t))}</small></div><b>${x.total}</b></div>`).join("");return `<div class="podium">${pod}</div>${rest?`<div class="list" style="margin-top:18px">${rest}</div>`:""}`};
const voteInner=()=>lvChips()+podium(voteRank(curLv())),voteTable=()=>`<div class="vboard">${voteInner()}</div>`;
const ecard=e=>{let d=e.db;return `<div class="ecard" onclick="openEvent('${e.id}')">${d.poster?`<img src="${d.poster}">`:`<div class="ph">${ic("event")}</div>`}<div class="ei"><b>${esc(d.event.name||"Event tanpa nama")}</b><small>${esc(d.event.owner||"Panitia")}${d.event.start?" · "+esc(d.event.start):""}</small><span class="pill">${d.teams.length} peserta</span></div></div>`};
icons.bell='<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4"/>';
function aboutPage(c){const P=(t,items)=>`<h3>${t}</h3>`+items.map(x=>`<p>${x}</p>`).join("");
c.innerHTML=head("Tentang Adiya","Sistem manajemen kompetisi yang rapi, cepat, dan transparan.")+`<div class="card prose about">`
+P("Apa itu Adiya",["Adiya Competition System adalah platform untuk menyelenggarakan perlombaan dari awal sampai akhir. Pendataan peserta, technical meeting, penilaian, pengumuman juara, penjualan tiket, voting publik, tampilan sponsor, sampai pencatatan pendapatan dan penarikan panitia semuanya ada dalam satu website. Cukup dibuka lewat browser di HP atau laptop, tanpa instal aplikasi.","Adiya dikembangkan untuk membantu penyelenggaraan kompetisi dan event, terutama lomba baris-berbaris (LKBB), paskibra, kejuaraan pelajar, pramuka, festival seni, kompetisi olahraga, dan acara komunitas yang membutuhkan pengelolaan peserta, penilaian, tiket, atau voting secara terpusat."])
+P("Mengapa Adiya dibuat",["Di banyak lomba, nilai masih ditulis di kertas, rekap dihitung dengan kalkulator, tiket dijual lewat kuitansi, dan hasil diumumkan lewat pesan berantai. Cara seperti ini lambat, mudah salah hitung, dan sulit dipertanggungjawabkan ketika ada peserta yang bertanya.","Adiya memindahkan semua pekerjaan itu ke satu tempat. Data tersimpan rapi, perhitungan berjalan otomatis, dan hasilnya bisa dilihat oleh pihak yang berhak melihatnya. Waktu panitia jadi lebih banyak dipakai untuk menjalankan acara, bukan mengurus berkas."])
+P("Siapa saja yang memakai Adiya",["<b>Pengunjung</b> tidak perlu login. Dari halaman utama mereka bisa melihat daftar event yang terdaftar, membuka satu event, lalu melihat beranda event, membeli tiket, memberi voting untuk peserta favorit, memantau leaderboard voting, mengintip rekap nilai, dan membuka kembali tiket yang pernah dibeli lewat Riwayat tiket.","<b>Peserta</b> (sekolah, regu, atau satuan) masuk dengan kode akses yang diberikan panitia. Di dashboard mereka melihat nomor tampil, rekap nilai, dan leaderboard.","<b>Panitia</b> masuk dengan kode akses yang dibuat Admin. Dari sana panitia mengatur seluruh event: data event, peserta, technical meeting, format dan input penilaian, kategori juara, rekap, ticketing, pengaturan voting, sponsor, validasi tiket, pendapatan, dan akses akun.","<b>Admin Adiya</b> memakai halaman terpisah dengan email dan password. Admin membuat akun panitia, mengelola event, memantau penarikan panitia, dan membantu menjawab kendala lewat WhatsApp."])
+P("Cara kerjanya dari awal sampai akhir",["Semuanya dimulai dari pemesanan lewat WhatsApp Admin. Setelah biaya paket layanan dibayarkan sesuai instruksi Admin dan pembayarannya diverifikasi, Admin membuat akun panitia dengan nama dan nomor telepon, lalu sistem menghasilkan kode akses acak. Pembayaran paket layanan ini perlu dibedakan dari pembayaran tiket dan voting di dalam event yang menggunakan alur QRIS otomatis. Tidak ada email atau password yang perlu dibuat panitia; cukup memasukkan kode itu untuk masuk.","Panitia kemudian mengisi data event: nama event, penanggung jawab, nomor telepon, tanggal pelaksanaan, tanggal technical meeting, jenjang peserta, dan poster. Setelah itu peserta didaftarkan dan setiap peserta langsung mendapat kode aksesnya sendiri. Menjelang acara panitia menyusun format penilaian serta mengatur tiket dan voting. Saat acara berlangsung panitia memasukkan nilai, memindai tiket di pintu masuk, dan memantau voting. Setelah acara, rekap, juara, dan pendapatan sudah siap dilihat."])
+P("Data event dan pendaftaran peserta",["Halaman Data event berisi informasi yang tampil di halaman publik, termasuk poster yang muncul di landing page, beranda event, dan e-ticket. Jenjang event menentukan jenjang yang bisa dipilih saat mendaftarkan peserta. Contohnya, event untuk SMP dan SMA/SMK tidak akan menerima peserta SD.","Saat mendaftarkan peserta, panitia mengisi nama sekolah, satuan (bila ada), nama dan nomor pelatih atau pembina, jenjang, serta foto. Kode akses peserta dibuat otomatis dan bisa dibuat ulang bila hilang atau bocor; kode lama langsung tidak berlaku."])
+P("Technical meeting dan hitung mundur",["Pembagian nomor tampil dilakukan di menu Technical meeting. Panitia cukup mengetuk nama sekolah satu per satu: yang diketuk pertama mendapat nomor 1, berikutnya nomor 2, dan ketukan ulang membatalkan pilihan. Karena nomor diberikan berurutan dan dipisah per jenjang, tidak ada dua peserta dengan nomor yang sama.","Halaman event juga menampilkan hitung mundur untuk technical meeting, hari pelaksanaan, dan periode voting tiap jenjang, sehingga semua pihak tahu kapan tiap tahap dimulai."])
+P("Penilaian, juara, dan leaderboard",["Panitia menyusun format penilaian berupa kategori dan materi, lalu menentukan nomor untuk setiap predikat: KS, K, C, B, dan BS. Supaya tidak mengetik berulang, satu materi dalam sebuah kategori bisa dijadikan patokan dan materi lain mengikutinya, atau semuanya boleh diisi manual.","Saat lomba berjalan, juri atau panitia memilih predikat dengan satu sentuhan untuk setiap materi. Nilai tersimpan per peserta dan masih bisa diperbarui. Menu Kategori juara mengatur urutan dan jumlah juara, lalu peringkat dihitung otomatis per jenjang dan tampil di Rekap & leaderboard. Peserta bisa melihat rekap dan peringkatnya sendiri, dan pengunjung dapat mengintip rekap nilai dari halaman event."])
+P("Tiket QR",["Panitia membuat jenis tiket lengkap dengan harga dan kuota; kuota 0 berarti tanpa batas, dan harga Rp 0 berarti tiket gratis. Pembeli memilih jenis dan jumlah tiket, membayar, lalu tiket langsung tampil sebagai e-ticket berisi nama event, jenis tiket, nama pemilik, tanggal, harga, nomor tiket, status, dan kode QR unik. Pembelian lebih dari satu tiket bisa digeser satu per satu, dan semua pembelian tersimpan di Riwayat tiket.","Di pintu masuk, panitia memindai QR dengan kamera atau mengetik kode di menu Validasi tiket, lalu mencap tiket. Tiket yang sudah dicap tidak bisa dipakai lagi. Bila panitia belum membuka penjualan online, halaman tiket menampilkan “Tiket tersedia hanya secara offline” dan pengunjung bisa menghubungi panitia lewat tombol yang tersedia."])
+P("Voting publik",["Voting dipisah per jenjang. Penonton memilih jenjang dan peserta favorit, menentukan jumlah voting, lalu membayar. Selain lewat halaman Voting, tersedia juga Vote cepat langsung dari beranda event. Leaderboard voting tampil dalam bentuk podium dan diperbarui langsung, sementara panitia menerima notifikasi setiap ada voting masuk berisi nama pemberi dan jumlahnya.","Panitia bisa membuka atau menutup voting dan mengatur periodenya untuk tiap jenjang; voting di luar periode ditolak sistem. Voting dicatat lengkap sehingga bisa ditinjau bila ada yang mencurigakan. Secara umum voting adalah dukungan publik yang terpisah dari penilaian juri, kecuali panitia menetapkan lain."])
+P("Sponsor dan ajakan ikut serta",["Panitia dapat menambahkan sponsor lengkap dengan logo, nama brand, dan nama produk. Semuanya tampil bergeser di bagian Disponsori oleh pada beranda event. Di bawahnya ada kartu Ikut serta di event ini, tempat calon peserta dan calon sponsor bisa melihat, menyalin, atau langsung menghubungi nomor panitia lewat WhatsApp untuk mendaftarkan pasukan atau menawarkan sponsor."])
+P("Pendapatan dan penarikan",["Setiap pembayaran tiket online dan voting yang berhasil dikonfirmasi oleh sistem akan diproses untuk menerbitkan tiket atau mencatat voting, kemudian dicatat pada menu Pendapatan. Pendapatan dipisahkan antara tiket dan voting, lengkap dengan riwayat transaksi dan dana yang dapat diajukan untuk ditarik. Panitia dapat mengajukan penarikan ke bank atau e-wallet mulai Rp 50.000. Biaya admin sebesar 10% dari nominal dipotong dari dana yang diterima; misalnya pengajuan Rp 500.000 menghasilkan biaya Rp 50.000 dan dana diterima Rp 450.000.","Pengajuan masuk ke Admin dengan status Diajukan. Setelah diperiksa, statusnya menjadi Berhasil bila Admin sudah mentransfer, atau Ditolak disertai alasan dan nominalnya kembali penuh ke dana yang dapat ditarik. Penarikan bukan pencairan otomatis dari gateway: Admin mentransfer secara manual lalu memperbarui statusnya."])
+P("Biaya layanan",["Paket Event dibayar sekali untuk satu event. Saat ini berlaku harga promo perkenalan Rp 3.500.000 dari harga normal Rp 4.500.000, dan ketersediaan promo dikonfirmasi ke Admin sebelum membayar. Tidak ada langganan bulanan dan tidak ada komisi saat tiket atau voting terjual. Biaya lanjutan hanya satu, yaitu biaya admin 10% saat penarikan pendapatan. Pembayaran tiket dan voting minimal Rp 1.000 per transaksi dan memakai QRIS."])
+P("Tampilan dan kenyamanan",["Tampilan dirancang minimalis hitam putih dan responsif, baik di HP maupun laptop. Menu samping bisa dibuka dari tombol di pojok layar, animasi dibuat lembut dan otomatis dikurangi pada perangkat yang mengaktifkan pengurangan gerakan. Tombol Back di HP berperilaku sewajarnya: menutup popup yang terbuka, atau kembali ke halaman sebelumnya, bukan langsung keluar dari website. Tombol WhatsApp Hubungi kami selalu ada di pojok kanan bawah untuk bertanya langsung ke Admin."])
+P("Keamanan dan data",["Kode akses dibuat secara acak dan digunakan khusus untuk masuk ke peran atau event terkait. Sistem membatasi percobaan masuk yang salah dan memeriksa hak akses sebelum halaman tertentu ditampilkan. Data utama aplikasi dan event dikelola melalui Supabase, sementara sejumlah informasi sementara seperti transaksi yang masih menunggu juga disimpan di penyimpanan lokal browser. Karena sebagian riwayat sementara terikat pada browser/perangkat, gunakan perangkat pribadi, jangan menghapus data browser saat transaksi masih berjalan, dan simpan bukti pembayaran sampai pesanan selesai. Foto yang diunggah diproses di browser dan dikompres menjadi JPEG dengan target ukuran sekitar 200 KB. Jangan mengunggah data pribadi yang tidak diperlukan dan segera laporkan jika menduga kode akses disalahgunakan."])
+P("Kondisi Adiya saat ini",[
"Adiya merupakan platform yang terus dipelihara dan dikembangkan. Fitur pembayaran online untuk pembelian tiket dan voting telah aktif menggunakan QRIS. Pembayaran diproses melalui layanan pembayaran yang terhubung ke backend Adiya. Sistem memeriksa status pembayaran secara berkala dan melanjutkan proses ketika transaksi dinyatakan berhasil. Untuk tiket, sistem memproses penerbitan e-ticket dan kode QR. Untuk voting, sistem mencatat jumlah voting ke peserta yang dipilih. Pembayaran yang belum berhasil, dibatalkan, atau kedaluwarsa tidak diperlakukan sebagai transaksi lunas.",
"Pembayaran otomatis tersebut berlaku untuk transaksi tiket dan voting di event yang mengaktifkan fitur terkait. Pembayaran paket layanan Adiya untuk pemesanan event tetap mengikuti instruksi pembayaran yang disampaikan Admin. Pencairan pendapatan panitia juga bukan otomatis: panitia mengajukan penarikan, kemudian Admin memeriksa pengajuan dan melakukan transfer secara manual.",
"Adiya adalah penyedia platform, bukan penyelenggara event. Pelaksanaan acara, izin, isi informasi event, keputusan juri, hasil kompetisi, pemenuhan tiket, dan komunikasi kepada peserta tetap menjadi tanggung jawab panitia. Adiya tidak menjanjikan jumlah penonton, penjualan, voting, atau keuntungan tertentu."
])
+P("Mulai dari mana",["Lihat halaman Harga layanan untuk paket dan manfaatnya, buka Pusat bantuan untuk jawaban pertanyaan umum, atau tekan tombol Hubungi kami di pojok kanan bawah untuk memesan dan berdiskusi tentang kebutuhan event Anda lewat WhatsApp Admin."])
+`<div class="form-actions">${waBtn("Hubungi Admin")}<button class="btn light" onclick="go('pricing')">Lihat harga layanan</button><button class="btn light" onclick="go('faq')">Pusat bantuan</button></div></div>`}
const WST={diajukan:"Diajukan",berhasil:"Berhasil",ditolak:"Ditolak"},stPill=s=>`<span class="pill st-${s}">${WST[s]||esc(s)}</span>`;
function walletPage(c){let eid=orgEid(),mine=M.wd.filter(w=>w.eid===eid),pend=mine.filter(w=>w.status==="diajukan").reduce((a,w)=>a+w.amt,0),tot=db.rev.ticket+db.rev.vote,can=me()?.role==="panitia";
c.innerHTML=head("Pendapatan","Pendapatan dari penjualan tiket dan voting. Dana yang terkumpul bisa diajukan untuk ditarik.")
+`<div class="grid stats">${stat("Total pendapatan",money(tot),"Tiket + voting")}${stat("Dari tiket",money(db.rev.ticket),"Penjualan tiket online")}${stat("Dari voting",money(db.rev.vote),"Penjualan voting")}${stat("Dapat ditarik",money(db.wallet),pend?money(pend)+" sedang diajukan":"Siap diajukan")}</div>`
+`<div class="grid two"><div class="card"><h3 class="section-title">Ajukan penarikan</h3>`+(can?`<div class="wd-flow"><span><i>1</i>Diajukan</span><em></em><span><i>2</i>Diperiksa Admin</span><em></em><span><i>3</i>Berhasil / Ditolak</span></div><div class="form-grid"><div class="field full"><label>Nominal (min ${money(MIN_WD)})</label><input id="wAmt" type="number" inputmode="numeric" min="${MIN_WD}" max="${db.wallet}" placeholder="${MIN_WD}"></div><div class="field"><label>Tujuan</label><select id="wDest">${DESTS.map(x=>`<option>${x}</option>`).join("")}</select></div><div class="field"><label>No. rekening / HP</label><input id="wAcc" inputmode="numeric" autocomplete="off"></div><div class="field full"><label>Atas nama</label><input id="wName" autocomplete="off"></div></div><div class="sum"><span>Nominal diajukan</span><b id="wGross">Rp 0</b></div><div class="sum"><span>Biaya admin ${Math.round(FEE_RATE*100)}%</span><b id="wFee">Rp 0</b></div><div class="sum"><span>Dana diterima</span><b id="wNet">Rp 0</b></div><div class="form-actions"><button class="btn light" id="wAll" type="button">Semua dana</button><button class="btn" id="wGo">Ajukan penarikan</button></div>`:`<div class="notice">Pengajuan penarikan hanya bisa dibuat oleh akun panitia.</div>`)+`</div><div class="card"><h3 class="section-title">Riwayat penarikan</h3>${wdList(mine,false)}</div></div>`
+`<div class="card" style="margin-top:15px"><h3 class="section-title">Riwayat pendapatan</h3><div class="list">${db.tx.slice(0,40).map(x=>`<div class="list-item"><div class="grow"><b>${esc(x.desc)}</b><small>${fdt(x.ts)}</small></div><b style="color:${x.amt<0?"#b42318":"#067647"}">${x.amt<0?"−":"+"}${money(Math.abs(x.amt))}</b></div>`).join("")||empty("Belum ada pendapatan.")}</div></div>`;
if(!can)return;
const upd=()=>{let a=Math.max(0,Math.floor(+$("#wAmt").value||0));$("#wGross").textContent=money(a);$("#wFee").textContent=a?"− "+money(feeOf(a)):"Rp 0";$("#wNet").textContent=money(a-feeOf(a))};
$("#wAmt").oninput=upd;$("#wAll").onclick=()=>{$("#wAmt").value=db.wallet;upd()};
$("#wGo").onclick=()=>{let a=Math.floor(+$("#wAmt").value||0),acc=$("#wAcc").value.trim(),an=$("#wName").value.trim(),d=$("#wDest").value;if(a<MIN_WD)return toast("Minimal penarikan "+money(MIN_WD));if(a>db.wallet)return toast("Dana yang dapat ditarik tidak cukup");if(acc.length<5||!an)return toast("Lengkapi rekening tujuan dan nama pemilik");let fee=feeOf(a);if(!confirm(`Ajukan penarikan ${money(a)}?\nBiaya admin ${money(fee)} (10%), dana diterima ${money(a-fee)}.\nTujuan: ${d} ${acc} a.n. ${an}`))return;db.wallet-=a;db.tx.unshift({ts:Date.now(),amt:-a,desc:`Pengajuan penarikan ke ${d} ${acc} (biaya admin ${money(fee)})`});M.wd.unshift({id:uid(),eid,ev:db.event.name,amt:a,fee,net:a-fee,dest:`${d} ${acc} a.n. ${an}`,ts:Date.now(),status:"diajukan"});save();toast("Pengajuan dikirim. Menunggu diperiksa Admin");render()}}
function rootDash(c){let q=M.wd.filter(w=>w.status==="diajukan");c.innerHTML=head("Ringkasan admin","Pantau seluruh platform dan proses pengajuan penarikan panitia.")+`<div class="grid stats">${stat("Event",M.events.length,"Terdaftar")}${stat("Akun panitia",M.accts.length,"Aktif")}${stat("Menunggu diproses",q.length,q.length?money(q.reduce((a,w)=>a+w.net,0))+" perlu ditransfer":"Tidak ada antrean")}${stat("Penarikan berhasil",M.wd.filter(w=>w.status==="berhasil").length,"Total selesai")}</div><div class="card"><div class="row" style="padding-top:0"><h3 class="section-title" style="margin:0">Pengajuan terbaru</h3><button class="btn light sm" onclick="go('wd')">Lihat semua</button></div>${wdList(M.wd.slice(0,6),true)}</div>`}
const wdList=(a,adm)=>`<div class="list">${a.map(w=>`<div class="list-item wd-i"><div class="avatar-placeholder">${ic("wallet")}</div><div class="grow"><b>${adm?esc(w.ev||"Event")+" · ":""}${money(w.amt)} ${stPill(w.status||"berhasil")}</b><small>Biaya admin ${money(w.fee)} · diterima ${money(w.net)}<br>${esc(w.dest)}<br>${fdt(w.ts)}${w.done?" · diproses "+fdt(w.done):""}${w.status==="ditolak"&&w.reason?`<br>Alasan: ${esc(w.reason)}`:""}</small>${adm&&w.status==="diajukan"?`<div class="form-actions" style="margin-top:10px"><button class="btn sm" onclick="wdSet('${w.id}','berhasil')">${ic("check")} Berhasil</button><button class="btn danger sm" onclick="wdSet('${w.id}','ditolak')">${ic("close")} Tolak</button></div>`:""}</div></div>`).join("")||empty("Belum ada penarikan.")}</div>`;
window.wdSet=(id,st)=>{if(me()?.role!=="root")return;let w=M.wd.find(x=>x.id===id);if(!w||w.status!=="diajukan")return;
if(st==="berhasil"){if(!confirm(`Tandai BERHASIL?\nPastikan dana ${money(w.net)} sudah ditransfer ke:\n${w.dest}`))return;w.status="berhasil";w.done=Date.now()}
else{let r=prompt("Alasan penolakan (opsional). Nominal akan dikembalikan ke pendapatan panitia.");if(r===null)return;w.status="ditolak";w.done=Date.now();w.reason=(r||"").trim();let e=evOf(w.eid);if(e){e.db.wallet+=w.amt;e.db.tx.unshift({ts:Date.now(),amt:w.amt,desc:"Penarikan ditolak, dana dikembalikan"+(w.reason?" ("+w.reason+")":"")})}}
save();toast(st==="berhasil"?"Penarikan ditandai berhasil":"Penarikan ditolak, dana dikembalikan");render()};
function rootEvents(c){c.innerHTML=head("Kelola event","Masuk ke event mana pun untuk mengelolanya.",`<button class="btn" onclick="rootNew()">${ic("plus")} Event baru</button>`)+`<div class="list">${M.events.map(e=>`<div class="list-item">${e.db.poster?`<img class="avatar-img" src="${e.db.poster}">`:`<div class="avatar-placeholder">${ic("event")}</div>`}<div class="grow"><b>${esc(e.db.event.name||"Tanpa nama")}</b><small>${esc(e.db.event.owner||"—")} · ${e.db.teams.length} peserta · ${M.accts.filter(a=>a.eid===e.id).length} panitia · pendapatan ${money(e.db.rev.ticket+e.db.rev.vote)}</small></div><div class="actions"><button class="icon-btn" title="Akun panitia" onclick="rootPanitia('${e.id}')">${ic("users")}</button><button class="icon-btn" title="Kelola" onclick="rootManage('${e.id}')">${ic("settings")}</button><button class="icon-btn" title="Lihat portal" onclick="openEvent('${e.id}')">${ic("eye")}</button><button class="icon-btn" title="Hapus" onclick="rootDel('${e.id}')">${ic("trash")}</button></div></div>`).join("")||`<div class="card">${empty("Belum ada event.")}</div>`}</div>`}
window.rootNew=()=>{let n=prompt("Nama event:");if(!n)return;newEvent(n);save();render()};
window.rootManage=id=>{imp=id;mode="admin";page="home";render()};
window.rootDel=id=>{if(!confirm("Hapus event beserta akun panitianya?"))return;M.events=M.events.filter(e=>e.id!==id);M.accts=M.accts.filter(a=>a.eid!==id);save();render()};
window.rootDelAcc=id=>{if(!confirm("Hapus akun ini?"))return;M.accts=M.accts.filter(a=>a.id!==id);save();render()};
let purgeScope="all";
window.setPurgeScope=v=>{purgeScope=v;render()};
function rootPurge(c){
if(purgeScope!=="all"&&!evOf(purgeScope))purgeScope="all";
let all=purgeScope==="all",E=all?M.events:[evOf(purgeScope)],ids=E.map(e=>e.id),inE=x=>ids.includes(x.eid),sum=f=>E.reduce((a,e)=>a+f(e.db),0),
dropSess=(r,aids)=>Object.keys(M.sess).forEach(k=>{let s=M.sess[k];if(s.role===r&&(r==="peserta"?ids.includes(s.eid):r==="panitia"&&aids?aids.includes(s.id):true))delete M.sess[k]});
const G={
srvRekap:{t:"Kode rekap",d:"Semua kode rekap yang sudah dibuat. Pembeli harus beli ulang untuk membuka rekap",n:()=>"kode rekap di server",srv:"rekap",f:()=>{}},
srvPay:{t:"Riwayat pembayaran",d:"Catatan pembayaran lunas (tiket, voting, rekap)",n:()=>"pembayaran di server",srv:"pay",f:()=>{}},
srvHook:{t:"Log webhook",d:"Catatan notifikasi yang masuk dari onlyjee",n:()=>"log webhook di server",srv:"hook",f:()=>{}},
srvAll:{t:"Seluruh data server",d:"Semua data server: pembayaran, kode rekap, dan log webhook",n:()=>"seluruh data server",srv:"all",f:()=>{}},
teams:{t:"Seluruh peserta",d:"Peserta, nomor tampil, nilai, dan jumlah voting mereka",n:()=>sum(d=>d.teams.length)+" peserta",f:()=>{E.forEach(e=>{e.db.teams=[];e.db.scores={};e.db.voting.votes={}});dropSess("peserta")}},
tm:{t:"Nomor tampil (technical meeting)",d:"Mengosongkan nomor urut tampil semua peserta",n:()=>sum(d=>d.teams.filter(t=>t.order).length)+" bernomor",f:()=>E.forEach(e=>e.db.teams.forEach(t=>t.order=null))},
scores:{t:"Seluruh nilai penilaian",d:"Nilai tiap peserta; format penilaian tetap ada",n:()=>sum(d=>Object.keys(d.scores).length)+" peserta bernilai",f:()=>E.forEach(e=>e.db.scores={})},
format:{t:"Format penilaian & kategori juara",d:"Kategori, materi, patokan, kategori juara (nilai ikut terhapus)",n:()=>sum(d=>d.categories.length)+" kategori · "+sum(d=>d.awards.length)+" juara",f:()=>E.forEach(e=>{e.db.categories=[];e.db.awards=[];e.db.scores={}})},
sponsors:{t:"Seluruh sponsor",d:"Logo, nama sponsor, dan produk",n:()=>sum(d=>d.sponsors.length)+" sponsor",f:()=>E.forEach(e=>e.db.sponsors=[])},
votes:{t:"Seluruh voting",d:"Jumlah voting semua jenjang; pengaturan voting tetap",n:()=>sum(d=>Object.values(d.voting.votes).reduce((a,v)=>a+v,0))+" voting",f:()=>E.forEach(e=>e.db.voting.votes={})},
tickets:{t:"Seluruh tiket terjual",d:"Kode tiket dan jumlah terjual direset; kategori tiket tetap",n:()=>sum(d=>d.ticket.types.reduce((a,t)=>a+t.sold,0))+" tiket",f:()=>{E.forEach(e=>e.db.ticket.types.forEach(t=>{t.sold=0;t.codes=[]}));M.hist=M.hist.filter(h=>!ids.includes(h.eid))}},
poster:{t:"Poster event",d:"Gambar poster di landing dan tiket",n:()=>E.filter(e=>e.db.poster).length+" poster",f:()=>E.forEach(e=>{e.db.poster="";e.db.logo=""})},
hist:{t:"Riwayat pembelian tiket",d:"Riwayat tiket yang tersimpan di perangkat (kode tiket tetap valid)",n:()=>M.hist.filter(inE).length+" riwayat",f:()=>{M.hist=M.hist.filter(h=>!ids.includes(h.eid))}},
vlog:{t:"Riwayat voting",d:"Log siapa memberi berapa voting (jumlah voting tetap)",n:()=>sum(d=>d.voteLog.length)+" catatan",f:()=>E.forEach(e=>e.db.voteLog=[])},
tx:{t:"Riwayat pendapatan",d:"Daftar pemasukan dan penarikan di pendapatan event (jumlah tetap)",n:()=>sum(d=>d.tx.length)+" transaksi",f:()=>E.forEach(e=>e.db.tx=[])},
wd:{t:"Riwayat penarikan",d:"Catatan pengajuan penarikan (Diajukan, Berhasil, Ditolak) di admin dan panitia",n:()=>M.wd.filter(inE).length+" penarikan",f:()=>{M.wd=M.wd.filter(w=>!ids.includes(w.eid))}},
wallet:{t:"Pendapatan event",d:"Mengosongkan pendapatan tiket, pendapatan voting, dan dana yang dapat ditarik menjadi Rp 0",n:()=>money(sum(d=>d.rev.ticket+d.rev.vote)),f:()=>E.forEach(e=>{e.db.wallet=0;e.db.rev={ticket:0,vote:0}})},
accts:{t:"Akun panitia",d:"Akun dan kode akses panitia",n:()=>M.accts.filter(inE).length+" akun",f:()=>{let ai=M.accts.filter(inE).map(a=>a.id);M.accts=M.accts.filter(a=>!ids.includes(a.eid));dropSess("panitia",ai)}},
users:{t:"Seluruh akun umum",d:"Akun email pengunjung (semua event)",n:()=>M.users.length+" akun",f:()=>{M.users=[];dropSess("umum")}},
event:{t:all?"Seluruh event":"Event ini",d:"Event beserta semua isinya, akun panitia, riwayat tiket, dan riwayat penarikannya",n:()=>E.length+" event",f:()=>{let ai=M.accts.filter(inE).map(a=>a.id);M.events=M.events.filter(e=>!ids.includes(e.id));M.accts=M.accts.filter(a=>!ids.includes(a.eid));M.hist=M.hist.filter(h=>!ids.includes(h.eid));M.wd=M.wd.filter(w=>!ids.includes(w.eid));dropSess("panitia",ai);dropSess("peserta");purgeScope="all"}}
};
const row=k=>{let g=G[k];return `<div class="list-item"><div class="grow"><b>${g.t}</b><small>${g.d}<br><strong>${g.n()}</strong></small></div><button class="btn danger sm" data-p="${k}">${ic("trash")} Hapus</button></div>`},
sec=(t,ks)=>`<div class="card" style="margin-top:15px"><h3 class="section-title">${t}</h3><div class="list">${ks.map(row).join("")}</div></div>`;
c.innerHTML=head("Hapus data","Hapus data per bagian atau keseluruhan. Penghapusan tidak bisa dibatalkan.")
+`<div class="card"><div class="field"><label>Cakupan event</label><select onchange="setPurgeScope(this.value)"><option value="all" ${all?"selected":""}>Semua event (${M.events.length})</option>${M.events.map(e=>`<option value="${e.id}" ${e.id===purgeScope?"selected":""}>${esc(e.db.event.name||"Event tanpa nama")}</option>`).join("")}</select></div><div class="notice" style="margin-top:12px">${all?"Tombol di bawah berlaku untuk semua event.":"Tombol di bawah hanya berlaku untuk event terpilih."}</div></div>`
+sec("Data event",["teams","tm","scores","format","sponsors","votes","tickets","poster"])
+sec("Riwayat",["hist","vlog","tx","wd"])
+sec("Pendapatan & akun",["wallet","accts"].concat(all?["users"]:[]))
+(all?sec("Data server",["srvRekap","srvPay","srvHook","srvAll"]):"")+sec(all?"Hapus event":"Hapus event ini",["event"])
+`<div class="card" style="margin-top:15px;border-color:#f0d6d4"><h3 class="section-title" style="color:#b42318">Hapus data keseluruhan</h3><p class="tiny muted" style="margin:0 0 12px;line-height:1.6">Menghapus semua event, peserta, sponsor, nilai, voting, tiket, riwayat, akun panitia, akun umum, dan pendapatan di perangkat ini. Akun admin (email, password, kunci akses) tetap ada.</p><button class="btn danger" id="pAll">${ic("trash")} Hapus semua data</button></div>`;
const ask=m=>prompt(m+"\n\nKetik HAPUS untuk melanjutkan.")==="HAPUS";
c.querySelectorAll("[data-p]").forEach(b=>b.onclick=async()=>{let g=G[b.dataset.p];if(!ask(`Hapus: ${g.t}\nCakupan: ${all?"semua event":(E[0].db.event.name||"event ini")}\n${g.n()}`))return;if(g.srv){let key=prompt("Masukkan kunci reset:");if(!key)return;try{let r=await fetch(RESET_FN,{method:"POST",headers:APIH,body:JSON.stringify({key,scope:g.srv})}).then(x=>x.json());if(!r.ok){toast("Gagal: "+(r.error||"tidak diketahui"));return}toast(g.t+" dihapus")}catch(err){toast("Gagal menghubungi server")}return}g.f();save();toast(g.t+" dihapus");render()});
$("#pAll").onclick=async()=>{
  if(!ask("Hapus SEMUA data: event, peserta, nilai, voting, tiket, pembayaran, dan kode rekap, baik di perangkat maupun di server. Tidak bisa dikembalikan. Lanjutkan?"))return;
  const key=prompt("Masukkan kunci reset:");
  if(!key)return;
  try{
    const r=await fetch(RESET_FN,{method:"POST",headers:APIH,body:JSON.stringify({key})}).then(x=>x.json());
    if(!r.ok){toast("Gagal: "+(r.error||"tidak diketahui"));return}
    window.noSave=true;
    memStore.clear();
    sb?.auth.signOut();window.logout();
  }catch(err){toast("Gagal menghubungi server")}
}};
let wdF="all";window.setWdF=v=>{wdF=v;render()};
function rootWd(c){let cnt=s=>M.wd.filter(w=>w.status===s).length,L=wdF==="all"?M.wd:M.wd.filter(w=>w.status===wdF);c.innerHTML=head("Penarikan panitia","Periksa pengajuan penarikan pendapatan panitia. Tandai Berhasil setelah dana ditransfer, atau Tolak bila ada masalah.")+`<div class="grid stats3">${stat("Diajukan",cnt("diajukan"),money(M.wd.filter(w=>w.status==="diajukan").reduce((a,w)=>a+w.net,0))+" perlu ditransfer")}${stat("Berhasil",cnt("berhasil"),"Sudah ditransfer")}${stat("Ditolak",cnt("ditolak"),"Dana dikembalikan ke panitia")}</div><div class="chips" style="margin-bottom:12px">${[["all","Semua"],["diajukan","Diajukan"],["berhasil","Berhasil"],["ditolak","Ditolak"]].map(([k,l])=>`<button class="chip ${wdF===k?"on":""}" onclick="setWdF('${k}')">${l}</button>`).join("")}</div><div class="card">${wdList(L,true)}</div>`}
let participantLogin=c=>{c.innerHTML=`<div class="login-box card"><img class="logo" src="logo-adiya.png"><h1 style="font-size:23px;margin:8px 0">Dashboard peserta</h1><p class="muted tiny">Masukkan kode akses dari panitia untuk melihat rekap dan leaderboard.</p><div class="field" style="margin-top:18px"><label>Kode akses peserta</label><input id="participantCode" placeholder="ADY-P-XXXXXXX"></div><div class="form-actions"><button class="btn" id="participantEnter">Masuk dashboard</button></div></div>`;$("#participantEnter").onclick=()=>{let code=$("#participantCode").value.trim().toUpperCase();for(const e of M.events){let i=e.db.teams.findIndex(t=>t.code===code);if(i>=0){pEid=e.id;participantIndex=i;page="dashboard";return render()}}toast("Kode akses tidak valid")}};
const sha=s=>{s=unescape(encodeURIComponent(s));const K=new Uint32Array(64),h=new Uint32Array(8);let n=0,p=2;while(n<64){let ok=1;for(let d=2;d*d<=p;d++)if(p%d==0){ok=0;break}if(ok){if(n<8)h[n]=Math.sqrt(p)%1*4294967296;K[n]=Math.cbrt(p)%1*4294967296;n++}p++}const L=s.length,m=new Uint8Array((L+9+63>>6<<6)),dv=new DataView(m.buffer),w=new Uint32Array(64),r=(x,k)=>x>>>k|x<<32-k;for(let i=0;i<L;i++)m[i]=s.charCodeAt(i);m[L]=128;dv.setUint32(m.length-4,L*8>>>0);dv.setUint32(m.length-8,Math.floor(L*8/4294967296));for(let o=0;o<m.length;o+=64){for(let i=0;i<16;i++)w[i]=dv.getUint32(o+i*4);for(let i=16;i<64;i++){let a=w[i-15],b=w[i-2];w[i]=w[i-16]+(r(a,7)^r(a,18)^a>>>3)+w[i-7]+(r(b,17)^r(b,19)^b>>>10)}let[a,b,c,d,e,f,g,q]=h;for(let i=0;i<64;i++){let t1=q+(r(e,6)^r(e,11)^r(e,25))+(e&f^~e&g)+K[i]+w[i],t2=(r(a,2)^r(a,13)^r(a,22))+(a&b^a&c^b&c);q=g;g=f;f=e;e=d+t1;d=c;c=b;b=a;a=t1+t2}h[0]+=a;h[1]+=b;h[2]+=c;h[3]+=d;h[4]+=e;h[5]+=f;h[6]+=g;h[7]+=q}return[...h].map(x=>x.toString(16).padStart(8,"0")).join("")};
const IS_ADMIN=!!window.ADMIN_PAGE;
const pwh=(p,s)=>{let x=s+"|"+p;for(let i=0;i<1500;i++)x=sha(x+s);return x};
const SK=IS_ADMIN?"adiya_ta":"adiya_t",SESS_MS=30*864e5,rnd=n=>{let a=new Uint8Array(n);crypto.getRandomValues(a);return[...a].map(x=>x.toString(16).padStart(2,"0")).join("")};
M.pusers??=[];
M.users??=[];
M.sess??={};
M.lock??={};
M.events??=[];M.accts??=[];M.users??=[];M.pusers??=[];M.wd??=[];M.hist??=[];M.sess??={};M.lock??={};M.root??={};
delete M.root.bal;delete M.root.wl;M.wd??=[];M.wd.forEach(w=>{w.status??="berhasil"});
M.accts.forEach(a=>{if(a.p){a.s=uid(10);a.h=pwh(a.p,a.s);delete a.p}});
Object.keys(M.sess).forEach(k=>{if(M.sess[k].exp<Date.now())delete M.sess[k]});
save();
function me(){let t=memStore.getItem(SK),s=t&&M.sess[t];if(!s)return null;if(s.exp<Date.now()){delete M.sess[t];return null}return s}
function signIn(role,id,x={}){let t=rnd(16);M.sess[t]={role,id,exp:Date.now()+SESS_MS,...x};memStore.setItem(SK,t);save()}
window.logout=()=>{if(window.ADMIN_PAGE){
  memStore.removeItem(SK);
  window.adminOk=false;window.bootDone=false;
  sb?.auth.signOut();
  $("#app").innerHTML="";
  document.getElementById("adminLogin")?.remove();
  showAdminLogin();
  return}let t=memStore.getItem(SK);if(t)delete M.sess[t];memStore.removeItem(SK);imp=null;save();mode=IS_ADMIN?"root":"public";cur=null;page=IS_ADMIN?"dash":"home";render()};
let AU={role:"panitia",method:"email",tab:"masuk"};
const gate=k=>{let l=M.lock[k];if(l&&l.until>Date.now()){toast(`Terlalu banyak percobaan. Coba lagi ${Math.ceil((l.until-Date.now())/1000)} detik`);return false}return true};
const fail=k=>{let l=M.lock[k]??={n:0,until:0};if(++l.n>=5){l.until=Date.now()+6e4;l.n=0}save();toast("Data masuk tidak cocok")};
const ok=k=>{delete M.lock[k];save()};
let orgEid=()=>{let s=me();if(!s)return;if(s.role==="root"&&imp)return imp;if(s.role==="panitia")return s.eid||M.accts.find(a=>a.id===s.id)?.eid};
const STAT=["about","pricing","faq","tou","terms","refund","contact","settings"];
let lastKey=null,modalPushed=false,ignorePop=0;
function route(){let h=location.hash.replace(/^#\/?/,"").split("/"),k=h[0];const directEventId=new URLSearchParams(location.search).get("event");if(!IS_ADMIN&&directEventId&&evOf(directEventId)){mode="public";cur=directEventId;page=PG_REV[h[1]]||(["tickets","voting","leaderboard","history"].includes(h[1])?h[1]:"home");return}if(IS_ADMIN){mode="root";page=(k==="admin"&&h[1])||"dash";return}if(k==="event"&&evOf(h[1])){mode="public";cur=h[1];page=["tickets","voting","leaderboard","history"].includes(h[2])?h[2]:"home"}else if(k==="peserta"){mode="participant";page=["dashboard","recap","leaderboard"].includes(h[1])?h[1]:"dashboard"}else if(k==="panitia"){mode="admin";page=h[1]||"home"}else if(k==="masuk"){page="auth";if(["panitia","peserta"].includes(h[1])){AU.role=h[1];AU.chosen=true}}else if([...STAT,"history"].includes(k)){mode="public";cur=null;page=k}else if(evBySlug(k)){mode="public";cur=evBySlug(k).id;page=PG_REV[h[1]]||"home"}else{mode="public";cur=null;page="home"}}
function keyOf(){if(page==="auth")return"#/masuk/"+AU.role;if(STAT.includes(page))return"#/"+page;if(mode==="public"){if(cur){let ev=evOf(cur);return "#/"+(ev?slugOf(ev):"event/"+cur)+(page==="home"?"":"/"+(PG[page]||page))}return page==="history"?"#/history":"#/"}if(mode==="admin")return"#/panitia/"+page;if(mode==="participant")return"#/peserta/"+page;return"#/admin/"+page}
function homeOf(m){return m==="public"?{mode:"public",cur:null,page:"home"}:m==="participant"?{mode:"participant",cur:null,page:"dashboard"}:m==="root"?{mode:"root",cur:null,page:"dash"}:{mode:"admin",cur:null,page:"home"}}
/* Induk halaman: null = beranda mode (back berikutnya keluar dari website) */
function parentOf(){let h=homeOf(mode);
if(page==="auth")return mode==="public"&&cur?{mode,cur,page:"home"}:h;
if(STAT.includes(page))return h;
if(mode==="public"){if(!cur)return page==="home"?null:h;if(page==="home")return h;if(page==="history"&&fromPg==="tickets")return{mode,cur,page:"tickets"};return{mode,cur,page:"home"}}
if(mode==="admin"){if(page!=="home")return{mode,cur:null,page:"home"};return imp?{mode:"root",cur:null,page:"events"}:null}
if(mode==="root")return page==="dash"?null:h;
return page==="dashboard"||page==="login"?null:h}
function curState(){return{adiya:1,mode,cur,page,from:fromPg,AU:{...AU}}}
function applyState(s){mode=s.mode;cur=s.cur||null;page=s.page;fromPg=s.from||null;if(mode==="root")imp=null;if(s.AU)Object.assign(AU,s.AU)}
function sync(){let k=keyOf(),st=curState(),hs=history.state;try{if(hs&&hs.modal){lastKey=k;return}
if(lastKey===null&&!(hs&&hs.adiya&&!hs.guard)){history.replaceState({adiya:1,guard:1},"",k);history.pushState(st,"",k)}
else if(hs&&hs.guard)history.pushState(st,"",k);else history.replaceState(st,"",k)}catch(e){}lastKey=k}
addEventListener("popstate",e=>{if(ignorePop>0){ignorePop--;return}let m=$("#modal");if(m){m.remove();modalPushed=false;let cb=window.onPayClosed;window.onPayClosed=null;if(cb)setTimeout(cb,320);return}let s=e.state;
if(s&&s.guard){let p=parentOf();if(p){applyState(p);let k=keyOf();try{history.pushState(curState(),"",k)}catch(x){}lastKey=k;render()}else{try{history.back()}catch(x){}}return}
if(s&&s.adiya){applyState(s)}else route();lastKey=keyOf();render()});
window.openAuth=r=>{if(IS_ADMIN){AU={role:"admin",method:"email",tab:"masuk",chosen:true};page="auth";return render()}if(["panitia","peserta"].includes(r)){AU={role:r,method:"email",tab:"masuk",chosen:true};page="auth";return render()}chooseAuth()};
window.nav=m=>{if(IS_ADMIN&&m!=="admin")m="root";mode=m;if(m==="public"){cur=null}page=m==="root"?"dash":m==="participant"?"dashboard":"home";render()};
window.goRole=()=>{let r=me()?.role;nav(r==="root"?"root":r==="peserta"?"participant":r==="panitia"?"admin":"public")};
window.myName=()=>{let s=me();return s?.role==="umum"?(M.users.find(u=>u.id===s.id)?.u||"").split("@")[0]:""};
function navFor(){let s=me(),N=[["about","Tentang","info"],["pricing","Harga layanan","tag"],["faq","Pusat bantuan","info"],["tou","Terms of Use","file"],["terms","Syarat & Ketentuan","file"],["refund","Kebijakan Refund","file"],["contact","Kontak","info"],["settings","Pengaturan","settings"]];
if(page==="auth"||mode==="public"){return cur&&mode==="public"?[["all","Semua event","back"],["home","Beranda event","home"],["tickets","Tiket event","ticket"],["voting","Voting peserta","vote"],["leaderboard","Leaderboard voting","award"],["rekap","Rekap nilai","score"],["history","Riwayat tiket","clock"],...N]:[["home","Event terdaftar","globe"],["history","Riwayat tiket","clock"],...N]}
if(mode==="admin")return orgEid()?[...navs.admin,["wallet","Pendapatan","wallet"],["account","Akun & akses","shield"]]:[["home","Masuk panitia","user"]];
if(mode==="root")return s?.role==="root"?[["dash","Ringkasan","home"],["events","Kelola event","event"],["accts","Akun panitia","users"],["wd","Penarikan panitia","wallet"],["purge","Hapus data","trash"]]:[["dash","Masuk admin","shield"]];
return s?.role==="peserta"?navs.participant.filter(x=>x[0]!=="login"):[["login","Masuk peserta","user"]]}
Object.assign(labels,{settings:"Pengaturan",refund:"Kebijakan Refund",contact:"Kontak",terms:"Syarat & Ketentuan",sponsors:"Sponsor",faq:"Pusat bantuan",tou:"Terms of Use",account:"Akun & akses",auth:"Masuk"});
let shell=()=>{let s=me(),tag=page==="auth"?"Masuk":{admin:imp?"Panitia · via Admin":"Mode panitia",public:cur?"Portal event":"Landing",participant:"Portal peserta",root:"Mode admin"}[mode],bt=imp&&mode==="admin"?`<button class="sb-btn" onclick="sbx(()=>{imp=null;nav('root')})">${ic("back")}<span>Kembali ke Admin</span></button>`:"";bt+=s?`<button class="sb-btn" onclick="sbx(logout)">${ic("logout")}<span>Keluar</span></button>`:IS_ADMIN?"":`<button class="sb-btn" onclick="sbx(openAuth)">${ic("user")}<span>Masuk</span></button>`;
return `<div class="shell"><div class="scrim" id="scrim" onclick="closeSide()"></div><aside class="side" id="side"><img class="logo" src="logo-adiya.png" alt="Adiya"><div class="mode-tag">${tag}</div><div class="nav-title">NAVIGASI</div>${navFor().map(([id,l,i])=>`<button class="nav ${page===id?"active":""}" onclick="sgo('${id}')">${ic(i)}<span>${l}</span></button>`).join("")}<div class="side-bottom">${bt}</div></aside><main class="main"><header class="top"><button class="hamb" id="hamb" aria-label="Menu" onclick="toggleSide()"><i></i><i></i><i></i></button><img class="top-logo" src="logo-adiya.png" alt="Adiya"><div class="top-copy"><small>${mode==="public"&&cur&&db&&page!=="auth"?esc(db.event.name).toUpperCase():"COMPETITION MANAGEMENT SYSTEM"}</small><b>${labels[page]||"Adiya"}</b></div><div class="top-right">${IS_ADMIN?(s?`<button class="btn light sm" onclick="logout()">Keluar</button>`:""):s?`${s.role==="umum"?`<span class="pill">${esc(myName())}</span>`:`<button class="btn sm" onclick="goRole()">Dashboard</button>`}<button class="btn light sm" onclick="logout()">Keluar</button>`:`<button class="btn sm" onclick="openAuth()">Masuk</button>`}</div></header><div class="content" id="content"></div>${footer()}</main></div>`};
let ctx=()=>{let s=me(),e=null;if(mode==="public")e=cur;else if(mode==="admin")e=orgEid();else if(mode==="participant"&&s?.role==="peserta")e=s.eid;db=e&&evOf(e)?ensure(evOf(e).db):null;if(mode==="public"&&cur&&!db)cur=null;participantIndex=null;if(mode==="participant"&&db){let i=db.teams.findIndex(t=>t.code===s.tcode);if(i<0)db=null;else participantIndex=i}};
let pageFn=()=>{if(IS_ADMIN&&!window.adminOk)return ()=>{};if(IS_ADMIN&&page==="auth")page="dash";if(page==="auth")return authPage;let s=me(),S={about:aboutPage,pricing:pricingPage,terms:termsPage,faq:faqPage,tou:touPage,refund:refundPage,contact:contactPage,settings:settingsPage};if(S[page]&&!IS_ADMIN)return S[page];if(mode==="public"){if(page==="history")return publicHistory;if(!cur)return landing;return {home:publicHome,tickets:publicTickets,voting:publicVoting,leaderboard:publicLeaderboard,rekap:publicRekap}[page]||publicHome}
if(mode==="admin"){if(!db)return lpPanitia;return {home:adminHome,event:eventPage,teams:teamsPage,tm:tmPage,format:formatPage,scoring:scoringPage,awards:awardsPage,results:resultsPage,tickets:ticketsPage,voting:votingAdmin,validate:validatePage,sponsors:sponsorPage,wallet:walletPage,account:accountPage}[page]||adminHome}
if(mode==="root"){if(s?.role!=="root"&&!(IS_ADMIN&&window.adminOk))return lpAdmin;return {dash:rootDash,events:rootEvents,accts:rootAccts,wd:rootWd,purge:rootPurge,set:rootSet}[page]||rootDash}
if(s?.role!=="peserta"||participantIndex===null||!db)return lpPeserta;return {dashboard:participantDashboard,recap:participantRecap,leaderboard:participantLeaderboard}[page]||participantDashboard};
/* Tema warna event: satu warna pilihan, warna lain dihitung otomatis supaya serasi */
function hexToHsl(hex){let r=parseInt(hex.slice(1,3),16)/255,g=parseInt(hex.slice(3,5),16)/255,b=parseInt(hex.slice(5,7),16)/255;let mx=Math.max(r,g,b),mn=Math.min(r,g,b),h=0,s=0,l=(mx+mn)/2;if(mx!==mn){let d=mx-mn;s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}return{h,s:s*100,l:l*100}}
/* Palet tema: satu warna pilihan panitia -> seluruh warna halaman event ikut senada */
function themePalette(hex){
  const o=hexToHsl(hex),h=Math.round(o.h),S=o.s,L=o.l;
  const lin=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)},rl=.2126*lin(parseInt(hex.slice(1,3),16))+.7152*lin(parseInt(hex.slice(3,5),16))+.0722*lin(parseInt(hex.slice(5,7),16)),lum=rl>.179?1:0;
  const c=(x,a,b)=>Math.max(a,Math.min(b,x)),q=(hh,ss,ll)=>`hsl(${Math.round((hh+360)%360)} ${Math.round(ss)}% ${Math.round(ll)}%)`;
  const t=S<6?0:c(S*.85,30,68);
  return{
    "--glow":q(h,c(Math.max(S,70),70,100),64),
    "--accent":hex,
    "--accent-soft":q(h,c(S,0,60),86),
    "--accent-deep":q(h,c(S,0,75),38),
    "--accent-text":q(h,c(S,0,75),22),
    "--cta-end":lum?q(h,c(S,0,85),Math.min(90,L+16)):q(h,c(S,0,75),Math.max(14,L-14)),
    "--deep-ink":"#ffffff",
    "--side-ink-auto":lum?"#111111":"#ffffff",
    "--accent-ink":lum?"#111111":"#ffffff",
    "--accent2":q(h+32,c(S,Math.min(S,25),65),c(L,42,58)),
    "--bg":q(h,t,84),
    "--paper":q(h,t*.8,93),
    "--soft":q(h,t,89),
    "--tint":q(h,t,80),
    "--line":q(h,t*.95,72),
    "--ink":q(h,c(S,0,40),9),
    "--muted":q(h,c(S*.3,0,15),27),
    "--side":q(h,c(S,0,50),11),
    "--side-2":q(h,c(S,0,45),20),
    "--side-line":q(h,c(S,0,40),25),
    "--side-ink":q(h,c(S*.5,0,25),78),
    "--side-dim":q(h,c(S*.4,0,25),52)
  };
}
const THEME_VARS=["--glow","--accent-text","--cta-end","--deep-ink","--side-ink-auto","--accent","--accent-soft","--accent-deep","--accent-ink","--accent2","--bg","--paper","--soft","--tint","--line","--ink","--muted","--side","--side-2","--side-line","--side-ink","--side-dim"];
function applyTheme(){
  const b=document.body,r=document.documentElement.style;
  const hex=(mode==="public"&&cur&&db&&db.event&&db.event.theme&&(IS_ADMIN||window.bootDone))?db.event.theme:"";
  b.classList.add("theme-updating");
  if(!/^#[0-9a-f]{6}$/i.test(hex)){
    b.classList.remove("themed");THEME_VARS.forEach(v=>r.removeProperty(v));
  }else{
    b.classList.add("themed");
    Object.entries(themePalette(hex)).forEach(([k,v])=>r.setProperty(k,v));
  }
  requestAnimationFrame(()=>requestAnimationFrame(()=>b.classList.remove("theme-updating")));
}
/* ===== Hitung mundur: technical meeting, pelaksanaan, dan voting per jenjang ===== */
const cdReg=[];
function cdUnits(ms){const s=Math.max(0,Math.floor(ms/1000));return{d:Math.floor(s/86400),h:Math.floor(s%86400/3600),m:Math.floor(s%3600/60),s:s%60}}
function cdBig(title,ms,doneText){
  if(!Number.isFinite(ms))return "";
  const id="cdb"+(cdReg.filter(x=>!x.mini).length+1);
  cdReg.push({id,t:ms,doneText,mini:false});
  const diff=ms-Date.now();
  if(diff<=0)return `<div class="cd-card"><small>${esc(title)}</small><div class="cd-val" id="${id}" data-done="1">${esc(doneText)}</div></div>`;
  const u=cdUnits(diff);
  return `<div class="cd-card"><small>${esc(title)}</small><div class="cd-val" id="${id}"><span data-unit="d">${u.d}<i>hari</i></span><span data-unit="h">${String(u.h).padStart(2,"0")}<i>jam</i></span><span data-unit="m">${String(u.m).padStart(2,"0")}<i>menit</i></span><span data-unit="s">${String(u.s).padStart(2,"0")}<i>detik</i></span></div></div>`;
}
function cdMini(title,ms,doneText){
  if(!Number.isFinite(ms))return "";
  const id="cdm"+(cdReg.filter(x=>x.mini).length+1);
  cdReg.push({id,t:ms,doneText,mini:true});
  const diff=ms-Date.now(),u=cdUnits(diff);
  const value=diff<=0?doneText:(u.d?u.d+"h ":"")+String(u.h).padStart(2,"0")+":"+String(u.m).padStart(2,"0")+":"+String(u.s).padStart(2,"0");
  return `<div class="cd-mini"><span class="cd-mini-t">${esc(title)}</span><b id="${id}"${diff<=0?' data-done="1"':""}>${esc(value)}</b></div>`;
}
function cdTick(){
  const now=Date.now();
  cdReg.forEach(c=>{
    const el=document.getElementById(c.id);if(!el)return;
    const diff=c.t-now;
    if(diff<=0){if(el.dataset.done!=="1"){el.textContent=c.doneText;el.dataset.done="1"}return}
    const u=cdUnits(diff);
    if(c.mini){const value=(u.d?u.d+"h ":"")+String(u.h).padStart(2,"0")+":"+String(u.m).padStart(2,"0")+":"+String(u.s).padStart(2,"0");if(el.textContent!==value)el.textContent=value;return}
    const values={d:String(u.d),h:String(u.h).padStart(2,"0"),m:String(u.m).padStart(2,"0"),s:String(u.s).padStart(2,"0")};
    for(const [unit,value] of Object.entries(values)){const part=el.querySelector(`[data-unit="${unit}"]`);if(part&&part.firstChild.nodeValue!==value)part.firstChild.nodeValue=value;}
  });
}
setInterval(cdTick,1000);
function countdownsHtml(){
  cdReg.length=0;
  const e=db.event||{};
  const tm=e.tm?Date.parse(e.tm+"T00:00:00+07:00"):NaN;
  const st=e.start?Date.parse(e.start+"T00:00:00+07:00"):NaN;
  const big=cdBig("Technical meeting",tm,"Sudah berlangsung")+cdBig("Pelaksanaan event",st,"Sudah dimulai / selesai");
  const lv=db.voting?.levels||{};
  const mini=Object.entries(lv).filter(([k,v])=>v&&v.end).map(([k,v])=>cdMini("Voting "+k,Date.parse(v.end+"+07:00"),"Voting ditutup")).join("");
  let html="";
  if(big)html+=`<section class="cd-wrap">${big}</section>`;
  if(mini)html+=`<section class="cd-mini-wrap">${mini}</section>`;
  return html;
}
let render=()=>{
  if(window.EVENT_PAGE&&STAT.includes(page)){location.replace("index.html#/"+page);return}
  if(!IS_ADMIN&&window.bootDone&&mode==="public"){
    if(window.EVENT_PAGE&&!cur){location.replace("index.html");return}
    if(!window.EVENT_PAGE&&cur){location.replace("event.html?event="+encodeURIComponent(cur)+keyOf());return}
  }
  applyUiPrefs();if(IS_ADMIN){if(mode!=="root"&&!(mode==="admin"&&imp))mode="root";if(STAT.includes(page)||page==="history")page="dash";AU.role="admin"}else{if(mode==="root"){mode="public";cur=null;page="home"}if(AU.role==="admin")AU.role="panitia"}if(page==="all"){if(window.EVENT_PAGE){location.href="index.html";return}cur=null;page="home"}ctx();applyTheme();let rk=keyOf()+"|"+(cur||"")+"|"+(me()?.role||""),chg=rk!==window._rk;document.body.classList.remove("noscroll");let oldLogo=document.querySelector(".top-logo");document.getElementById("app").innerHTML=shell();{let nl=document.querySelector(".top-logo");if(oldLogo&&nl)nl.replaceWith(oldLogo)}if(chg){$("#content").classList.add("pg");if(window._rk&&!window._livePatchInProgress)scrollTo(0,0);window._rk=rk}pageFn()($("#content"));wpSync();document.querySelectorAll(".lvc").forEach(e=>{e.scrollLeft=0});if(mode==="public"&&cur&&page==="home"){const h=document.querySelector("#content .hero");if(h){h.insertAdjacentHTML("afterend",countdownsHtml());cdTick()}}sync();afterRender(chg)};
let participantLogout=logout;
const showCode=(t,code)=>{modal(`<button class="x">${ic("close")}</button><h2 class="mh">${t}</h2><p class="ms">Simpan atau bagikan kode ini sekarang. Kode hanya ditampilkan sekali; jika hilang, buat ulang kodenya.</p><div class="code-box">${code}</div><button class="btn pay" id="cc">${ic("copy")} Salin kode</button>`);$("#cc").onclick=()=>navigator.clipboard?.writeText(code).then(()=>toast("Kode disalin")).catch(()=>toast(code))};
const fld=(id,l,t="text")=>`<div class="field" style="margin-top:12px"><label>${l}</label><input id="${id}" type="${t}" autocomplete="off"></div>`;
function authPage(c){if(!IS_ADMIN){if(!AU.chosen)return authChooser(c);if(AU.role==="panitia")return lpPanitia(c,true);if(AU.role==="peserta")return lpPeserta(c,true)}let {role}=AU,adm=role==="admin",setup=adm&&!M.root.h,m=AU.method,tab=AU.tab,form="",seg="";
if(adm){seg=setup?"":`<div class="seg">${[["email","Email"],["code","Kunci akses"]].map(([k,l])=>`<button class="${m===k?"on":""}" onclick="AU.method='${k}';page='auth';render()">${l}</button>`).join("")}</div>`;form=setup?fld("aE","Email admin","email")+fld("aP","Password (min. 8 karakter)","password")+fld("aP2","Ulangi password","password")+`<div class="notice" style="margin-top:12px">Pertama kali: buat akun admin. Tidak ada kredensial bawaan.</div><div class="form-actions"><button class="btn" id="aGo">Buat akun admin</button></div>`:m==="code"?fld("aC","Kunci akses admin")+`<div class="form-actions"><button class="btn" id="aGo">Masuk</button></div>`:fld("aE","Email","email")+fld("aP","Password","password")+`<div class="notice" style="margin-top:12px">Gunakan email dan password yang kamu buat saat pertama kali membuka halaman ini, atau pilih Kunci akses.</div><div class="form-actions"><button class="btn" id="aGo">Masuk</button></div>`}
else{seg=`<div class="form-actions" style="margin-top:6px"><button class="btn light sm" onclick="chooseAuth()">${ic("back")} Kembali ke pilihan masuk/daftar</button></div>`;
if(role==="umum")form=`<div class="tabbar" style="margin:14px 0 0"><button class="${tab==="masuk"?"active":""}" onclick="AU.tab='masuk';page='auth';render()">Masuk</button><button class="${tab==="daftar"?"active":""}" onclick="AU.tab='daftar';page='auth';render()">Daftar</button></div>`+fld("aE","Email","email")+fld("aP","Password"+(tab==="daftar"?" (min. 8 karakter)":""),"password")+`<div class="notice" style="margin-top:12px">Tidak perlu login. Kamu bisa langsung membeli tiket dan voting.</div><div class="form-actions"><button class="btn" id="aGo">${tab==="daftar"?"Daftar":"Masuk"}</button></div>`;
else form=fld("aC","Kode akses "+role)+`<div class="notice" style="margin-top:12px">${role==="panitia"?"Kode akses diberikan oleh Admin Adiya setelah pemesanan layanan.":"Kode akses diberikan oleh panitia event."}</div><div class="form-actions"><button class="btn" id="aGo">Masuk</button></div>`}
c.innerHTML=`<div class="login-box card"><img class="logo" src="logo-adiya.png"><h1 style="font-size:23px;margin:8px 0">${adm?"Masuk Admin":"Masuk"}</h1><p class="muted tiny">${adm?"Khusus pengelola Adiya.":"Masuk atau daftar sebagai pengunjung umum."}</p>${seg}${form}</div>`;
$("#aGo")&&($("#aGo").onclick=doAuth)}
function doAuth(){let {role,method,tab}=AU,v=id=>($("#"+id)?.value||"").trim(),em=v("aE").toLowerCase(),pw=$("#aP")?.value||"",code=v("aC").toUpperCase();
const done=(r,id,x,md,pg)=>{signIn(r,id,x);mode=md;page=pg;lastKey=null;render()},mail=/^\S+@\S+\.\S+$/;
if(role==="panitia"||role==="peserta"||(role==="admin"&&method==="code"&&M.root.h)){let key=role+":code";if(!code||!gate(key))return;
if(role==="panitia"){staffLogin("panitia",code,key);return}
if(role==="peserta"){staffLogin("peserta",code,key);return}
return M.root.kh===pwh(code,M.root.ks)?(ok(key),done("root","root",{},"root","dash")):fail(key)}
if(role==="admin"){if(!M.root.h){if(!mail.test(em)||pw.length<8||pw!==$("#aP2").value)return toast("Email valid, password min. 8 karakter & harus sama");M.root.u=em;M.root.s=rnd(8);M.root.h=pwh(pw,M.root.s);let k="ADY-A-"+uid(10);M.root.ks=rnd(8);M.root.kh=pwh(k,M.root.ks);save();done("root","root",{},"root","dash");return showCode("Kunci akses admin",k)}
let key="admin:email";if(!em||!pw||!gate(key))return;return M.root.u===em&&M.root.h===pwh(pw,M.root.s)?(ok(key),done("root","root",{},"root","dash")):fail(key)}
if(!mail.test(em)||pw.length<8)return toast("Email valid & password min. 8 karakter");
if(tab==="daftar"){if(M.users.some(u=>u.u===em))return toast("Email sudah terdaftar");let u={id:"U"+uid(5),u:em,s:rnd(8)};u.h=pwh(pw,u.s);M.users.push(u);save();return done("umum",u.id,{},"public","home")}
let key="umum:"+em;if(!gate(key))return;let u=M.users.find(x=>x.u===em);if(pwh(pw,u?.s||"x")!==u?.h)return fail(key);ok(key);done("umum",u.id,{},"public","home")}
let accountPage=c=>{let a=M.accts.find(x=>x.id===me()?.id)||M.accts.find(x=>x.eid===orgEid());c.innerHTML=head("Akun & akses","Data akun panitia dan kode akses.")+`<div class="card"><div class="row"><b>Nama</b><small>${esc(a?.name||"—")}</small></div><div class="row"><b>Nomor telepon</b><small>${esc(a?.phone||"—")}</small></div><div class="row"><b>Kode akses</b><small>Tersimpan terenkripsi, tidak bisa dilihat ulang</small></div><div class="form-actions"><button class="btn light" id="rc">Buat ulang kode akses</button></div></div>`;$("#rc").onclick=()=>{if(confirm("Kode lama tidak akan berlaku lagi. Lanjutkan?"))regenCode(a?.id)}};
window.regenCode=id=>{let a=M.accts.find(x=>x.id===id);if(!a)return;let k="ADY-O-"+uid(8);a.cs=rnd(8);a.ch=pwh(k,a.cs);save();showCode("Kode akses baru",k)};
let rootAccts=c=>{c.innerHTML=head("Akun panitia","Buat akun panitia, lalu bagikan kode akses acaknya.")+`<div class="card"><h3 class="section-title">Buat akun panitia</h3><div class="form-grid"><div class="field"><label>Nama</label><input id="pn" autocomplete="off"></div><div class="field"><label>Nomor telepon</label><input id="pt" type="tel" autocomplete="off"></div><div class="field full"><label>Event</label><select id="pe"><option value="">Buat event baru</option>${M.events.map(e=>`<option value="${e.id}">${esc(e.db.event.name||"Event tanpa nama ("+(e.db.event.owner||"—")+")")}</option>`).join("")}</select></div></div><div class="form-actions"><button class="btn" id="pc">${ic("plus")} Buat akun panitia</button></div></div><div class="list" style="margin-top:15px">${M.accts.map(a=>`<div class="list-item"><div class="avatar-placeholder">${ic("user")}</div><div class="grow"><b>${esc(a.name||a.u||"—")}</b><small>${esc(a.phone||"—")} · ${esc(evOf(a.eid)?.db.event.name||"event belum diberi nama")}</small></div><div class="actions"><button class="btn light sm" onclick="regenCode('${a.id}')">Kode baru</button><button class="icon-btn" onclick="rootDelAcc('${a.id}')">${ic("trash")}</button></div></div>`).join("")||`<div class="card">${empty("Belum ada akun panitia.")}</div>`}</div>`;
$("#pc").onclick=()=>{let n=$("#pn").value.trim(),t=$("#pt").value.trim();if(!n||!/^[0-9+\-\s]{8,}$/.test(t))return toast("Isi nama dan nomor telepon yang valid");let sel=$("#pe").value;if(!sel||!evOf(sel))return toast("Pilih event dulu sebelum menambah panitia");let e=evOf(sel);let k="ADY-O-"+uid(8),a={id:"A"+uid(5),name:n,phone:t,eid:e.id,cs:rnd(8)};a.ch=pwh(k,a.cs);M.accts.push(a);render();const btn=$("#pc");if(btn)btn.disabled=true;persistPanitiaAccount(a).then(ok=>{if(ok){render();showCode("Kode akses untuk "+n,k)}else render()})}};
let rootSet=c=>{c.innerHTML=head("Pengaturan admin","Kredensial dan kunci akses admin.")+`<div class="card"><div class="form-grid"><div class="field"><label>Email admin</label><input id="su" value="${esc(M.root.u||"")}"></div><div class="field"><label>Password baru</label><input id="sp" type="password" placeholder="Kosongkan jika tidak diubah"></div></div><div class="form-actions"><button class="btn" id="sg">Simpan</button><button class="btn light" id="sk">Buat ulang kunci akses</button></div></div>`;$("#sg").onclick=()=>{let u=$("#su").value.trim().toLowerCase(),p=$("#sp").value;if(!/^\S+@\S+\.\S+$/.test(u))return toast("Email tidak valid");if(p&&p.length<8)return toast("Password min. 8 karakter");M.root.u=u;if(p){M.root.s=rnd(8);M.root.h=pwh(p,M.root.s)}save();toast("Tersimpan")};$("#sk").onclick=()=>{let k="ADY-A-"+uid(10);M.root.ks=rnd(8);M.root.kh=pwh(k,M.root.ks);save();showCode("Kunci akses admin baru",k)}};
const votingOpen=l=>{let v=l?VC(l):null;return !!v&&v.on&&!(v.end&&new Date(v.end)<new Date())};
window.refreshLive=()=>{let l=$("#lv");if(l&&window._ck?.live)l.innerHTML=window._ck.live(window._cq)};
let openVote=i=>{let t=db.teams[i];if(!t)return;let vc=VC(t.level);if(!votingOpen(t.level))return toast("Voting "+t.level+" sedang tidak dibuka");checkout({title:"Beli voting",sub:`${tLabel(t)} · ${t.level}`,price:vc.price,qtyLabel:"Jumlah voting",presets:[1,5,10,25,50],max:1000,live:q=>{let r=voteRank(t.level),k=r.findIndex(x=>x.t.code===t.code),n=db.voting.votes[t.code]||0;return `<span class="dot"></span><b>LIVE</b> · Voting ${n} → <b>${n+q}</b> · Peringkat #${k+1}`},pay:(q,m,nm)=>payVote(t,q,m,nm)})};
let publicVoting=c=>{let l=curLv(),v=l?VC(l):null,ts=db.teams.map((t,i)=>({t,i})).filter(x=>x.t.level===l);c.innerHTML=head("Voting peserta","Pilih jenjang, peserta, jumlah voting, dan metode pembayaran.")+lvChips()+(!l||!db.teams.length?`<div class="card">${empty("Peserta belum tersedia.")}</div>`:!v.on?`<div class="card">${empty("Voting "+esc(l)+" belum dibuka oleh panitia.")}</div>`:!votingOpen(l)?`<div class="card">${empty("Periode voting "+esc(l)+" telah berakhir.")}</div>`:`<div class="vsearch"><input id="vsearch" type="search" placeholder="Cari sekolah, satuan, atau nomor tampil…" autocomplete="off"></div><div class="vote-grid">${ts.map(({t,i})=>`<div class="candidate" data-q="${esc((t.school+" "+(t.unit||"")+" "+tLabel(t)+" no "+(t.order||"")).toLowerCase())}">${t.photo?`<img src="${t.photo}">`:`<div class="avatar-placeholder" style="height:150px;width:100%">${ic("users")}</div>`}<span class="ord">No. ${t.order||"—"}</span><h3>${esc(t.school)}</h3><p>${esc(tSub(t))}</p><p><span class="dot"></span><b>${db.voting.votes[t.code]||0}</b> voting</p><div class="crow"><span class="price">${money(v.price)}<small class="muted"> /voting</small></span><button class="btn sm" onclick="openVote(${i})">Vote</button></div></div>`).join("")||empty("Belum ada peserta di jenjang ini.")}</div><div class="card" id="vnone" style="display:none">${empty("Peserta tidak ditemukan.")}</div>`);let vs=$("#vsearch"),vg=c.querySelector(".vote-grid");if(vg){let items=[...vg.querySelectorAll(".candidate")],vis=items.slice(),raf=0,lastN=0;vg.classList.add("masonry");let layout=()=>{let w=vg.clientWidth||c.clientWidth||320,n=Math.max(1,Math.min(4,Math.floor((w+14)/(160+14))));let cols=Array.from({length:n},()=>{let d=document.createElement("div");d.className="vm-col";return d});vg.replaceChildren(...cols);vis.forEach(el=>{let m=cols[0];cols.forEach(k=>{if(k.offsetHeight<m.offsetHeight)m=k});m.appendChild(el)});lastN=n},sched=()=>{cancelAnimationFrame(raf);raf=requestAnimationFrame(layout)};layout();items.forEach(el=>{let im=el.querySelector("img");if(im&&!im.complete)im.addEventListener("load",sched)});if(window.vmRO)window.vmRO.disconnect();if(window.ResizeObserver){window.vmRO=new ResizeObserver(()=>{if(!vg.isConnected)return;let w=vg.clientWidth,n=Math.max(1,Math.min(4,Math.floor((w+14)/(160+14))));if(n!==lastN)sched()});window.vmRO.observe(vg)}if(vs)vs.oninput=()=>{let q=vs.value.trim().toLowerCase();vis=items.filter(el=>!q||el.dataset.q.includes(q));$("#vnone").style.display=vis.length?"none":"";layout()}}};
function quickBlock(){let l=curLv(),on=!!l&&votingOpen(l),ts=db.teams.map((t,i)=>({t,i})).filter(x=>!l||x.t.level===l),n=ts.length,k=Math.ceil(2000/(118*Math.max(n,1))),qd=Math.max(24,Math.round(n*k*3)),grp=`<span class="mq-g">${Array.from({length:k},()=>`<span class="mq-r">${ts.map(({t,i})=>`<button class="qv-i" ${on?`onclick="openVote(${i})"`:"disabled"}>${t.photo?`<img src="${t.photo}">`:`<span class="qa">${ic("users")}</span>`}<b>${esc(t.school)}</b><small>${esc(tSub(t))}</small></button>`).join("")}</span>`).join("")}</span>`,r=voteRank(l),mx=Math.max(1,r[0]?.total||0);
return (db.teams.length?`<div class="qv-wrap card"><div class="qv-h"><b>Vote cepat</b><small>${on?"Ketuk peserta untuk vote":"Voting "+esc(l||"")+" belum dibuka"}</small></div>${lvChips()}${n?`<div class="qv"><div class="qv-track" style="animation-duration:${qd}s">${grp}${grp}</div></div>`:empty("Belum ada peserta di jenjang ini.")}</div>`:"")+(n?`<div class="card" style="margin-top:15px"><div class="row" style="padding-top:0"><h3 class="section-title" style="margin:0"><span class="dot"></span>Status leaderboard${l?" · "+esc(l):""}</h3><button class="btn light sm" onclick="go('leaderboard')">Lihat semua</button></div>${r.slice(0,5).map((x,i)=>`<div class="lbr"><b>${i+1}</b><div class="lbn"><span>${esc(tLabel(x.t))}</span><div class="bar"><i style="width:${x.total/mx*100}%"></i></div></div><em>${x.total}</em></div>`).join("")}</div>`:"")}
window.openEvent=IS_ADMIN?(id=>window.rootManage(id)):(id=>{mode="public";cur=id;page="home";render();scrollTo(0,0)});
const WA_NUM="6283898859813",WA_SHOW="083898859813",OWNER_NUM="6281318972589",OWNER_SHOW="081318972589",WA_TXT="Halo Admin Adiya, saya ingin memesan layanan Adiya Competition System (Paket Event: harga normal Rp 4.500.000, promo Rp 3.500.000). Mohon info langkah selanjutnya.";
const WA_URL=`https://wa.me/${WA_NUM}?text=${encodeURIComponent(WA_TXT)}`;
const WA_ICON='<svg viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>';
const waBtn=(label="Pesan via WhatsApp")=>`<a class="btn wa" href="${WA_URL}" target="_blank" rel="noopener noreferrer">${WA_ICON}${label}</a>`;
let landing=c=>{let list=M.events.filter(e=>e.db.event.name);c.innerHTML=`<img class="banner" src="banner.png" alt="Banner" onerror="this.remove()"><div class="hero"><img class="logo-hero" src="logo-adiya.png"><h2>Temukan event & dukung peserta favoritmu.</h2><p>Pilih event yang terdaftar, beli tiket dengan kode QR, dan berikan voting untuk peserta terbaik.</p><div class="form-actions"><button class="btn light" onclick="document.getElementById('evlist').scrollIntoView({behavior:'smooth'})">Lihat event</button>${waBtn("Pesan layanan")}</div></div><h3 class="section-title" id="evlist" style="margin:26px 0 12px">Event terdaftar</h3>${list.length?`<div class="egrid">${list.map(ecard).join("")}</div>`:`<div class="card">${empty("Belum ada event terdaftar. Panitia dapat memesan layanan lewat WhatsApp.")}</div>`}`+landingMore();requestAnimationFrame(reveal)};
const BENEFIT_GROUPS=[
["Manajemen event & peserta",[
["event","Data event lengkap","Atur nama event, penyelenggara, tanggal, lokasi, kontak, dan deskripsi dalam satu formulir yang rapi, lalu tampilkan otomatis di halaman publik."],
["users","Pendataan peserta","Catat sekolah, regu, kategori, nomor urut, dan foto tim. Tidak ada batas tetap yang ditetapkan pada formulir; kapasitas aktual tetap mengikuti kuota dan batas layanan database."],
["shield","Kode akses peserta otomatis","Setiap peserta mendapat kode akses unik. Cukup masukkan kode, tanpa email dan password yang merepotkan."],
["home","Dashboard peserta pribadi","Peserta melihat nilai, rekap, dan peringkatnya sendiri kapan saja dari HP, tanpa harus menunggu pengumuman."],
["clock","Modul Technical Meeting","Kelola Technical Meeting digital untuk mengatur urutan dan nomor tampil peserta secara adil dan terdokumentasi."],
["settings","Format & kategori fleksibel","Atur jenjang, kategori lomba, dan aspek penilaian sesuai kebutuhan event, tidak terkunci pada satu template."],
["camera","Poster & identitas event","Unggah poster event untuk ditampilkan di landing page, beranda event, dan tiket elektronik agar tampil profesional."]]],
["Penilaian & hasil",[
["score","Penilaian digital","Juri atau panitia menginput predikat (KS, K, C, B, BS) langsung di sistem. Tidak ada lagi rekap kertas yang rawan salah."],
["settings","Skema penilaian kustom","Susun aspek, bobot, dan aturan penilaian sendiri lewat menu Penilaian sehingga cocok untuk berbagai jenis lomba."],
["award","Rekap & peringkat otomatis","Nilai dihitung dan diurutkan otomatis, sehingga hasil akhir muncul cepat dan konsisten."],
["award","Penghargaan & juara","Tetapkan kategori penghargaan dan tampilkan juara dengan jelas tanpa menyalin data berulang."],
["eye","Transparansi hasil","Peserta dapat melihat rekap nilainya sendiri sehingga mengurangi protes dan kesalahpahaman."]]],
["Tiket elektronik",[
["qr","Tiket dengan kode QR","Setiap tiket punya kode QR unik berisi nomor tiket, nama pemilik, dan informasi event dalam tampilan seperti tiket sungguhan."],
["ticket","Banyak kategori & kuota","Buat beberapa jenis tiket (misalnya Reguler, VIP) dengan harga dan kuota berbeda, stok berkurang otomatis."],
["check","Validasi & cap anti ganda","Panitia memindai atau memasukkan kode, lalu mencap tiket. Tiket yang sudah dipakai langsung ditolak."],
["wallet","Pilih jumlah & metode bayar","Pembeli memilih jumlah tiket dan metode pembayaran QRIS dalam satu popup yang mudah."],
["next","Popup tiket geser","Beli lebih dari satu tiket? Geser kiri-kanan atau tekan panah untuk melihat tiket berikutnya dengan animasi halus."],
["clock","Riwayat pembelian","Pembeli dapat membuka kembali tiket dan kode QR kapan saja lewat menu Riwayat tiket."]]],
["Voting publik",[
["vote","Voting berbayar","Penonton membeli voting untuk peserta favorit. Harga per voting ditentukan panitia, dan seluruhnya menjadi pemasukan event."],
["tag","Paket voting cepat","Pilih jumlah voting 1, 5, 10, 25, 50 atau atur sendiri, lengkap dengan total harga dan metode pembayaran."],
["award","Leaderboard podium real-time","Peringkat 1, 2, 3 tampil seperti podium dengan animasi, sedangkan peringkat berikutnya tampil sebagai daftar."],
["bell","Notifikasi voting masuk","Setiap ada voting baru muncul popup bergaya notifikasi sehingga suasana event terasa hidup."],
["vote","Vote cepat di beranda","Deretan peserta bergerak di beranda event, sekali ketuk penonton langsung masuk ke popup voting."],
["clock","Periode voting terjadwal","Buka dan tutup voting sesuai jadwal, sistem otomatis menolak voting di luar periode."]]],
["Keuangan panitia",[
["wallet","Pendapatan otomatis","Pendapatan tiket dan voting langsung tercatat terpisah di halaman Pendapatan, tanpa potongan komisi saat penjualan."],
["file","Riwayat transaksi lengkap","Setiap pemasukan dan penarikan tercatat lengkap dengan waktu dan keterangan untuk laporan pertanggungjawaban."],
["wallet","Ajukan penarikan kapan saja","Ajukan penarikan ke bank atau e-wallet mulai Rp 50.000. Biaya admin 10% dan status pengajuan (Diajukan, Berhasil, Ditolak) bisa dipantau."]]],
["Keamanan, akses & pendampingan",[
["shield","Akses cukup dengan kode","Panitia dan peserta masuk hanya memakai kode akses acak yang dibuat Admin, tanpa kata sandi yang mudah lupa atau bocor."],
["shield","Perlindungan berlapis","Kode dan password disimpan terenkripsi (hash), percobaan salah dibatasi, dan setiap halaman dicek ulang saat dibuka."],
["globe","Landing page event publik","Event Anda tampil di halaman utama, lengkap dengan poster, sehingga mudah ditemukan dan dibagikan."],
["home","Responsif di HP","Tampilan dirancang untuk layar ponsel dengan tombol back yang benar-benar kembali ke halaman sebelumnya."],
["user","Pendampingan via WhatsApp","Admin membantu pembuatan akun, konfigurasi awal, dan menjawab kendala teknis langsung lewat WhatsApp."],
["tag","Tanpa langganan bulanan","Cukup satu kali bayar per event. Tidak ada biaya bulanan dan tidak ada komisi saat penjualan tiket dan voting."]]]];
const STEPS=[["Hubungi Admin","Tekan tombol Pesan via WhatsApp dan sampaikan nama, nomor telepon, nama event, dan perkiraan jumlah peserta."],["Konfirmasi & pembayaran","Admin mengonfirmasi detail paket, lalu Anda membayar Rp 3.500.000 sesuai instruksi resmi dari nomor WhatsApp Admin."],["Akun & kode akses","Admin membuat akun panitia dan mengirim kode akses acak. Tidak ada email atau password yang perlu dibuat."],["Konfigurasi event","Masuk dengan kode, isi data event, unggah poster, daftarkan peserta, atur tiket dan voting."],["Event berjalan","Bagikan kode ke peserta, jual tiket, buka voting, nilai peserta, dan ajukan penarikan pendapatan saat dibutuhkan."]];
const FIT=["Lomba baris-berbaris dan variasi formasi","Kejuaraan pelajar, pramuka, dan paskibra","Festival seni, band, dan paduan voting","Kompetisi olahraga dan e-sport tingkat sekolah atau komunitas","Pentas seni dengan penjualan tiket dan voting favorit","Event kampus, ormas, dan komunitas dengan banyak peserta"];
let pricingPage=c=>{c.innerHTML=head("Harga layanan","Satu paket lengkap untuk satu event, tanpa biaya tersembunyi.")+`<div class="price-card"><small>PAKET EVENT · PROMO PERKENALAN</small><div class="tiny muted" style="text-decoration:line-through">Harga normal Rp 4.500.000</div><div class="big">Rp 3.500.000</div><p><b>Hemat Rp 1.000.000 (±22,2%).</b> Harga promo karena Adiya masih baru dan sedang membangun rekam penggunaan. Berlaku untuk pemesanan baru; konfirmasi ketersediaan promo kepada Admin sebelum membayar. Sekali bayar per event. Tidak ada langganan bulanan dan tidak ada komisi penjualan tiket/voting. Penarikan pendapatan dikenai biaya admin 10% dari nominal pengajuan.</p><div class="form-actions">${waBtn("Pesan via WhatsApp")}<button class="btn" onclick="openAuth('panitia')">Sudah punya kode? Masuk</button></div></div>
<div class="card" style="margin-top:16px"><h3 class="section-title">Informasi pembayaran dan alur dana</h3><div class="list"><div class="list-item"><div class="avatar-placeholder">QR</div><div class="grow"><b>Pembayaran tiket dan voting</b><small>Sudah aktif melalui QRIS. Pembeli menyelesaikan pembayaran pada halaman checkout, lalu sistem memeriksa status transaksi dan memproses tiket atau voting setelah pembayaran dinyatakan berhasil.</small></div></div><div class="list-item"><div class="avatar-placeholder">Rp</div><div class="grow"><b>Minimum transaksi</b><small>Pembayaran tiket dan voting memiliki minimum Rp 1.000 per transaksi. Harga tiket dan voting ditentukan oleh panitia dan ditampilkan sebelum pembayaran.</small></div></div><div class="list-item"><div class="avatar-placeholder">✓</div><div class="grow"><b>Pembayaran paket layanan Adiya</b><small>Pemesanan Paket Event dilakukan melalui Admin. Cara pembayaran paket dan rincian pesanan akan disampaikan secara langsung oleh Admin sebelum pembayaran dilakukan.</small></div></div><div class="list-item"><div class="avatar-placeholder">↗</div><div class="grow"><b>Penarikan pendapatan panitia</b><small>Penarikan tidak otomatis. Panitia mengajukan penarikan minimal Rp 50.000, dikenai biaya admin 10%, lalu Admin memeriksa dan mentransfer dana secara manual.</small></div></div></div></div>
<div class="card" style="margin-top:16px"><h3 class="section-title">Ringkasan nilai paket</h3><div class="row"><b>Harga normal</b><small><s>Rp 4.500.000</s></small></div><div class="row"><b>Harga promo perkenalan</b><small><b>Rp 3.500.000 per event</b> · hemat Rp 1.000.000</small></div><div class="row"><b>Biaya langganan</b><small>Tidak ada</small></div><div class="row"><b>Komisi tiket & voting</b><small>Tidak ada komisi Adiya; biaya penyedia pembayaran (jika ada) mengikuti ketentuan gateway</small></div><div class="row"><b>Biaya penarikan</b><small>Biaya admin 10% per penarikan (min. penarikan Rp 50.000)</small></div><div class="row"><b>Jumlah peserta</b><small>Tidak ada batas tetap di formulir; kapasitas mengikuti layanan database</small></div><div class="row"><b>Pendampingan</b><small>Via WhatsApp Admin</small></div></div>
<h3 class="section-title" style="margin:24px 0 6px">Manfaat & benefit yang Anda dapatkan</h3><p class="muted tiny" style="margin:0 0 6px">Daftar kemampuan yang tersedia pada platform. Pembayaran tiket dan voting melalui QRIS telah aktif; panitia tetap perlu mengatur harga, kuota, periode, dan status penjualan sebelum transaksi dibuka.</p>${BENEFIT_GROUPS.map(([t,l])=>`<h4 class="bgroup">${t}</h4><div class="benefits">${l.map(([i,a,b])=>`<div class="ben">${ic(i)}<div><b>${a}</b><small>${b}</small></div></div>`).join("")}</div>`).join("")}
<h3 class="section-title" style="margin:24px 0 10px">Alur pemesanan</h3><div class="steps">${STEPS.map(([a,b],i)=>`<div class="step-i"><i>${i+1}</i><div><b>${a}</b><small>${b}</small></div></div>`).join("")}</div>
<h3 class="section-title" style="margin:24px 0 10px">Cocok untuk</h3><div class="card"><div class="list">${FIT.map(x=>`<div class="list-item"><div class="avatar-placeholder">${ic("check")}</div><div class="grow"><b>${x}</b></div></div>`).join("")}</div></div>
<div class="card" style="margin-top:16px;text-align:center"><h3 class="section-title">Siap menyelenggarakan event yang lebih rapi?</h3><p class="muted tiny">Hubungi Admin di ${WA_SHOW} untuk memesan atau bertanya lebih dulu.</p><div class="form-actions" style="justify-content:center">${waBtn("Pesan via WhatsApp")}</div></div>`};
const legal=(t,s,intro,secs)=>c=>{c.innerHTML=head(t,s)+`<div class="card prose legal"><p class="tiny muted">Terakhir diperbarui: 3 Desember 2026</p><p>${intro}</p>${secs.map(([h,items])=>`<section><h3>${h}</h3><ul>${items.map(i=>`<li><span>${i}</span></li>`).join("")}</ul></section>`).join("")}<div class="divider"></div><p>Pertanyaan tentang dokumen ini dapat disampaikan melalui WhatsApp Admin di <b>${WA_SHOW}</b>.</p><div class="form-actions">${waBtn("Hubungi Admin")}</div></div>`};
const TOU=[
["Definisi",["<b>Adiya</b> atau <b>Platform</b> adalah Adiya Competition System beserta seluruh halaman, fitur, dan layanan pendukungnya.","<b>Admin</b> adalah pengelola Adiya yang berwenang membuat akun panitia, mengelola event, serta memproses pengajuan penarikan pendapatan.","<b>Panitia</b> adalah penyelenggara event yang diberi akses oleh Admin melalui kode akses.","<b>Peserta</b> adalah tim, regu, atau individu yang terdaftar dalam suatu event dan memiliki kode akses peserta.","<b>Pengguna Umum</b> adalah pengunjung yang melihat event, membeli tiket, atau memberi voting, baik dengan maupun tanpa akun.","<b>Event</b> adalah kompetisi atau acara yang dikelola melalui Platform.","<b>Kode Akses</b> adalah deretan karakter acak yang berfungsi sebagai pengganti kata sandi bagi panitia, peserta, dan admin.","<b>Pendapatan</b> adalah total penjualan tiket online dan voting milik suatu event yang tercatat di Platform, dipisahkan menjadi pendapatan tiket dan pendapatan voting.","<b>Penarikan</b> adalah pengajuan panitia untuk mencairkan pendapatan ke rekening atau e-wallet, yang diproses Admin dengan status Diajukan, Berhasil, atau Ditolak.","<b>Biaya Admin</b> adalah potongan sebesar 10% dari nominal setiap penarikan.","<b>Konten</b> adalah teks, poster, foto, nama tim, dan data lain yang dimasukkan atau diunggah pengguna.","<b>Pengguna</b> adalah siapa pun yang mengakses atau memakai Platform dalam peran apa pun."]],
["Penerimaan Ketentuan",["Dengan mengakses atau menggunakan Platform, Pengguna menyatakan telah membaca, memahami, dan menyetujui Terms of Use ini.","Jika Pengguna tidak setuju dengan sebagian atau seluruh ketentuan, Pengguna wajib menghentikan penggunaan Platform.","Terms of Use ini berlaku bersama Syarat & Ketentuan layanan. Bila terdapat perbedaan, ketentuan yang lebih khusus yang berlaku.","Pengguna yang bertindak atas nama organisasi, sekolah, atau lembaga menyatakan berwenang mengikat pihak tersebut.","Adiya dapat memperbarui ketentuan sewaktu-waktu. Versi terbaru ditampilkan di halaman ini beserta tanggal pembaruannya.","Penggunaan Platform setelah ketentuan diperbarui dianggap sebagai persetujuan atas perubahan tersebut."]],
["Kelayakan Pengguna",["Pengguna harus cakap hukum, atau didampingi orang tua/wali bagi yang belum dewasa.","Panitia wajib mewakili penyelenggara event yang sah dan bertanggung jawab atas penyelenggaraan event tersebut.","Untuk peserta di bawah umur, tanggung jawab pendampingan berada pada panitia, sekolah, atau orang tua/wali.","Pengguna wajib memberikan informasi yang benar, lengkap, dan terkini.","Adiya berhak meminta verifikasi tambahan apabila terdapat indikasi data tidak sesuai atau penyalahgunaan."]],
["Jenis Akun dan Hak Akses",["Akun Admin memiliki akses pengelolaan menyeluruh dan hanya diperuntukkan bagi pengelola resmi Adiya.","Akun Panitia dibuat oleh Admin berdasarkan nama dan nomor telepon, dan hanya dapat mengelola event miliknya sendiri.","Peserta mengakses dashboard melalui kode akses peserta dan hanya dapat melihat data tim miliknya sendiri.","Pengunjung dapat memakai Platform tanpa login.","Hak akses bersifat pribadi dan tidak boleh dialihkan, dijual, atau disewakan tanpa persetujuan Admin.","Admin dapat mengubah atau mencabut hak akses kapan pun bila diperlukan untuk keamanan atau karena pelanggaran."]],
["Keamanan Akun dan Kode Akses",["Kode akses bersifat rahasia. Pemegang kode bertanggung jawab atas seluruh aktivitas yang dilakukan menggunakan kode tersebut.","Kode panitia tidak boleh dibagikan kepada pihak yang tidak berwenang.","Kode ditampilkan hanya sekali saat dibuat. Jika hilang, mintalah pembuatan kode baru; kode lama otomatis tidak berlaku.","Platform membatasi percobaan masuk yang salah. Setelah beberapa kali gagal, akses ditunda sementara.","Segera laporkan kepada Admin jika terdapat dugaan kode bocor atau akun disalahgunakan.","Dilarang menebak kode, memakai alat otomatis, atau memanipulasi tautan, penyimpanan peramban, maupun skrip untuk memperoleh akses yang bukan haknya.","Pengguna dianjurkan keluar (logout) setelah memakai perangkat bersama atau perangkat umum.","Mengakses halaman melalui tautan langsung tidak memberi akses tanpa proses masuk yang sah."]],
["Penggunaan yang Diperbolehkan",["Mengelola event, peserta, penilaian, tiket, dan voting sesuai peran masing-masing.","Menggunakan Platform hanya untuk tujuan yang sah dan sesuai hukum yang berlaku.","Menghormati hak, privasi, dan kenyamanan pengguna lain.","Mengikuti petunjuk resmi dari Admin terkait penggunaan Platform.","Menggunakan data peserta dan pembeli hanya untuk keperluan operasional event.","Melaporkan kendala, celah keamanan, atau penyalahgunaan yang ditemukan kepada Admin secara bertanggung jawab."]],
["Penggunaan yang Dilarang",["Memakai bot, skrip, atau cara otomatis untuk menambah voting, memesan tiket, atau mengakses data.","Memalsukan, menggandakan, atau memperjualbelikan tiket dan kode QR secara tidak sah.","Memberi voting dengan identitas palsu untuk menipu atau memanipulasi hasil.","Mengakses akun, event, atau data milik pihak lain tanpa izin.","Mengunggah konten ilegal, mengandung SARA, pornografi, kekerasan, ujaran kebencian, atau melanggar hak pihak lain.","Mengganggu kinerja Platform, termasuk serangan, pengambilan data berlebihan, atau eksploitasi celah.","Menyalin, merekayasa balik, atau menjual kembali Platform tanpa izin tertulis.","Menggunakan Platform untuk penipuan, pencucian uang, atau kegiatan melawan hukum lainnya.","Menyesatkan pengunjung mengenai event, harga, atau hasil kompetisi."]],
["Konten Pengguna",["Pengguna menyatakan memiliki hak atau izin atas konten yang dimasukkan, termasuk poster dan foto peserta.","Pengguna memberi Adiya lisensi non-eksklusif dan terbatas untuk menampilkan konten tersebut di dalam Platform sesuai fungsinya.","Panitia bertanggung jawab memperoleh izin orang tua/wali untuk foto peserta di bawah umur.","Adiya dapat menghapus atau menyembunyikan konten yang melanggar ketentuan tanpa pemberitahuan terlebih dahulu.","Foto yang diunggah dapat dikompresi otomatis demi kecepatan dan penghematan penyimpanan.","Adiya tidak mengklaim kepemilikan atas konten pengguna."]],
["Tiket",["Penjualan tiket online hanya tersedia bila panitia telah membukanya. Bila belum dibuka, halaman tiket menampilkan “Tiket tersedia hanya secara offline” dan tiket diperoleh langsung melalui panitia.","Tiket online diterbitkan dalam bentuk elektronik dengan kode QR yang unik.","Satu kode tiket hanya berlaku untuk satu kali masuk. Tiket yang sudah dicap tidak dapat dipakai kembali.","Pembeli bertanggung jawab menjaga tiket dan tidak membagikan kode QR kepada pihak lain.","Riwayat tiket tersimpan pada perangkat pembeli. Pembeli disarankan mencatat kode tiket penting.","Panitia berhak menolak tiket yang tidak valid, rusak, atau terindikasi palsu.","Kuota, harga, dan jenis tiket ditentukan sepenuhnya oleh panitia.","Perubahan jadwal, lokasi, atau pembatalan event menjadi tanggung jawab panitia sebagai penyelenggara.","Adiya hanya menyediakan sistem dan bukan penyelenggara event."]],
["Voting",["Voting dibeli sesuai harga per voting yang ditetapkan panitia.","Voting yang sudah dibeli bersifat final dan tidak dapat ditarik kembali, kecuali voting dibatalkan oleh panitia.","Periode voting ditentukan panitia. Voting di luar periode ditolak oleh sistem.","Leaderboard bersifat langsung dan dapat berubah sewaktu-waktu selama voting berlangsung.","Voting yang terindikasi curang dapat ditandai atau dibatalkan oleh Admin atau panitia.","Hasil voting publik merupakan dukungan penonton dan tidak otomatis menentukan juara penilaian juri, kecuali ditetapkan lain oleh panitia.","Notifikasi voting masuk ditampilkan sebagai informasi dan tidak menjadi bukti hukum."]],
["Pembayaran dan Pendapatan",["Harga tiket dan voting ditetapkan oleh panitia dan ditampilkan sebelum pembayaran.","Pengguna wajib membayar sesuai total yang tertera dengan metode pembayaran yang dipilih.","Pendapatan tiket dan voting dicatat pada halaman Pendapatan milik panitia, dipisahkan antara pendapatan tiket dan pendapatan voting.","Panitia dapat mengajukan penarikan dengan minimum Rp 50.000 per pengajuan. Biaya admin sebesar 10% dari nominal penarikan dipotong dari dana yang diterima.","Setiap pengajuan penarikan berstatus Diajukan, Berhasil, atau Ditolak.","Bukti transaksi dapat dilihat pada riwayat tiket (pembeli) serta riwayat pendapatan dan riwayat penarikan (panitia).","Kewajiban pajak atas pendapatan event menjadi tanggung jawab masing-masing pihak.","Adiya dapat menahan sementara penarikan jika terdapat dugaan penipuan atau sengketa yang sedang diverifikasi."]],
["Privasi dan Data Pribadi",["Data yang diproses meliputi nama dan nomor telepon panitia, email akun umum, nama pembeli, data peserta yang dimasukkan panitia, serta data rekening atau e-wallet tujuan yang diisi panitia saat mengajukan penarikan.","Data digunakan untuk operasional Platform, keamanan, dan layanan event, serta tidak dijual kepada pihak ketiga.","Password dan kode akses pada mekanisme autentikasi yang tersedia diproses oleh sistem; keamanan tetap bergantung pada konfigurasi server dan kebijakan akses.","Akses terhadap data dibatasi sesuai peran pengguna.","Data event dan konfigurasi disimpan melalui Supabase. Beberapa data sementara, termasuk status transaksi yang menunggu, disimpan di browser. Pengguna bertanggung jawab menjaga perangkat dan kode aksesnya.","Permintaan koreksi atau penghapusan data dapat disampaikan kepada Admin.","Data disimpan selama diperlukan untuk operasional event dan kewajiban hukum yang berlaku."]],
["Hak Kekayaan Intelektual",["Platform, nama, logo, desain, dan kode program adalah milik Adiya dan dilindungi hukum.","Pengguna memperoleh hak penggunaan yang terbatas, non-eksklusif, dan tidak dapat dialihkan.","Dilarang menyalin, memodifikasi, atau mendistribusikan Platform tanpa izin tertulis.","Merek dan logo Adiya tidak boleh digunakan tanpa persetujuan Admin.","Konten yang dibuat pengguna tetap menjadi milik pengguna yang bersangkutan.","Masukan dan saran pengguna boleh dipakai Adiya untuk memperbaiki layanan tanpa kewajiban imbalan."]],
["Ketersediaan Layanan",["Adiya berupaya menjaga Platform tetap tersedia, namun tidak menjamin layanan bebas gangguan setiap saat.","Pemeliharaan dapat dilakukan sewaktu-waktu dan akan diinformasikan bila memungkinkan.","Fitur tertentu, seperti pembuatan kode QR dan font, bergantung pada koneksi internet dan layanan pihak ketiga.","Gangguan di luar kendali Adiya, seperti jaringan, perangkat, atau layanan pihak ketiga, bukan tanggung jawab Adiya.","Panitia disarankan mencatat data penting seperti hasil akhir sebagai cadangan.","Adiya dapat menambah, mengubah, atau menghentikan fitur demi peningkatan layanan."]],
["Pembatasan Tanggung Jawab",["Platform disediakan sebagaimana adanya sesuai kemampuan terbaik Adiya.","Adiya tidak bertanggung jawab atas kerugian tidak langsung, kehilangan keuntungan, atau kerusakan reputasi.","Adiya tidak bertanggung jawab atas keputusan juri atau hasil lomba yang ditetapkan panitia.","Sengketa antara panitia dengan peserta, pembeli, atau pihak lain menjadi tanggung jawab panitia.","Tanggung jawab Adiya, bila ada, terbatas pada biaya layanan yang dibayarkan untuk event terkait.","Adiya tidak bertanggung jawab atas kerugian akibat kelalaian pengguna menjaga kode akses atau perangkatnya.","Pembatasan ini tidak menghapus hak yang menurut hukum tidak dapat dikesampingkan."]],
["Penangguhan dan Penghentian",["Admin dapat menangguhkan akun atau event yang melanggar ketentuan.","Pemberitahuan diberikan bila memungkinkan; pelanggaran berat dapat langsung ditindak.","Pengajuan penarikan dapat ditolak atau ditahan selama verifikasi apabila terdapat dugaan penipuan.","Pengguna dapat meminta penghentian akun melalui Admin.","Ketentuan yang karena sifatnya harus berlanjut tetap berlaku setelah akun dihentikan."]],
["Pelaporan dan Keluhan",["Keluhan dan laporan pelanggaran disampaikan melalui WhatsApp Admin, dapat lewat tombol Hubungi kami di pojok kanan bawah setiap halaman atau kontak di footer.","Sertakan bukti pendukung seperti tangkapan layar, kode tiket, atau waktu kejadian.","Adiya menindaklanjuti laporan dalam waktu yang wajar.","Keputusan Admin atas pelanggaran di dalam Platform bersifat final tanpa menghilangkan hak hukum pengguna.","Laporan palsu atau menyesatkan dapat dikenai pembatasan akses."]],
["Hukum yang Berlaku",["Terms of Use ini tunduk pada hukum Republik Indonesia.","Perselisihan diselesaikan terlebih dahulu secara musyawarah untuk mufakat.","Jika musyawarah tidak berhasil, perselisihan diselesaikan melalui pengadilan yang berwenang.","Dokumen ini dibuat dalam bahasa Indonesia sebagai versi yang berlaku."]]];
const SNK=[
["Ruang Lingkup Layanan",["Adiya menyediakan layanan sistem manajemen kompetisi yang mencakup data event, peserta, penilaian, tiket QR, voting, serta pencatatan pendapatan dan pengajuan penarikan panitia.","Satu paket layanan berlaku untuk satu event.","Adiya bukan penyelenggara event dan tidak ikut menentukan hasil kompetisi.","Layanan tidak mencakup penyediaan tempat, juri, panggung, perlengkapan, atau pencetakan.","Syarat & Ketentuan ini mengikat Pemesan sejak pemesanan dikonfirmasi oleh Admin."]],
["Paket dan Harga",["Harga normal Paket Event adalah <b>Rp 4.500.000</b> per event. Harga promo perkenalan saat ini <b>Rp 3.500.000</b> (hemat Rp 1.000.000 atau sekitar 22,2%), dibayar satu kali untuk satu event. Promo diberikan karena Adiya masih dalam tahap awal pengembangan; periode dan kuota promo dikonfirmasi Admin sebelum pembayaran.","Tidak ada biaya langganan bulanan dan tidak ada komisi layanan Adiya saat tiket atau voting terjual. Biaya dari penyedia pembayaran, jika ada, mengikuti ketentuan gateway.","Satu-satunya biaya lanjutan adalah biaya admin sebesar 10% dari nominal setiap penarikan pendapatan.","Harga dinyatakan dalam Rupiah dan belum termasuk pajak apabila berlaku.","Promo atau penyesuaian harga berlaku sesuai pengumuman Admin dan tidak berlaku surut untuk pesanan yang sudah dibayar.","Permintaan fitur khusus di luar paket dapat dikenai biaya terpisah sesuai kesepakatan."]],
["Cara Pemesanan",["Pemesanan dilakukan dengan menekan tombol Pesan yang terhubung ke WhatsApp Admin di 083898859813.","Pemesan menyampaikan nama, nomor telepon, nama event, tanggal pelaksanaan, dan perkiraan jumlah peserta.","Admin mengonfirmasi ketersediaan dan rincian layanan.","Pemesanan dianggap sah setelah dikonfirmasi Admin dan biaya layanan dibayar.","Admin berhak menolak pesanan untuk event yang melanggar hukum atau ketentuan Platform.","Komunikasi dan instruksi pembayaran resmi hanya melalui nomor WhatsApp Admin. Waspadai pihak yang mengatasnamakan Adiya dari nomor lain."]],
["Pembayaran Biaya Layanan",["Pembayaran dilakukan sesuai instruksi resmi yang diberikan Admin.","Pemesan mengirim bukti pembayaran kepada Admin untuk diverifikasi.","Aktivasi dilakukan setelah pembayaran terverifikasi.","Pembayaran bertahap hanya berlaku apabila disepakati secara tertulis.","Biaya transfer atau biaya pihak ketiga ditanggung Pemesan.","Selisih kurang atau lebih bayar diselesaikan antara Pemesan dan Admin."]],
["Aktivasi dan Akun Panitia",["Admin membuat akun panitia berdasarkan nama dan nomor telepon Pemesan, lalu memberikan kode akses acak.","Kode akses dikirim melalui nomor WhatsApp yang terdaftar.","Panitia masuk ke akunnya hanya dengan kode akses tersebut.","Apabila kode hilang atau bocor, Admin atau panitia dapat membuat kode baru; kode lama otomatis tidak berlaku.","Satu akun panitia terhubung dengan satu event dan satu penanggung jawab.","Perubahan penanggung jawab disampaikan kepada Admin.","Aktivasi diupayakan dalam waktu wajar setelah pembayaran terverifikasi."]],
["Masa Layanan",["Layanan berlaku untuk satu event, sejak aktivasi hingga event selesai dan penarikan pendapatan diselesaikan.","Rincian periode disepakati bersama Admin saat pemesanan.","Setelah masa layanan berakhir, data event dapat diarsipkan.","Event tambahan atau perpanjangan merupakan pemesanan baru.","Perubahan jadwal event wajib diinformasikan kepada Admin."]],
["Kewajiban Panitia",["Menyediakan data event dan peserta yang benar dan sah.","Menjaga kerahasiaan kode akses dan akun.","Menetapkan harga tiket dan voting yang wajar serta mengumumkannya dengan jelas.","Menyampaikan syarat dan aturan event kepada peserta dan pengunjung.","Menjalankan validasi tiket sesuai prosedur dan menjaga kelancaran pintu masuk.","Menjalankan penilaian secara jujur, adil, dan transparan.","Memenuhi hak peserta dan pembeli, termasuk bila event diubah atau dibatalkan.","Mematuhi hukum yang berlaku, termasuk perizinan keramaian bila diperlukan.","Bertanggung jawab penuh atas poster, foto, dan konten yang diunggah.","Melaporkan kendala atau dugaan penyalahgunaan kepada Admin sesegera mungkin."]],
["Kewajiban Adiya",["Menyediakan akses ke fitur Platform sesuai paket.","Membuat akun dan kode akses panitia.","Memberikan dukungan teknis dasar melalui WhatsApp.","Menjaga kerahasiaan data pengguna sesuai Terms of Use.","Mencatat transaksi, pendapatan, dan biaya admin penarikan secara transparan.","Memproses pengajuan penarikan dan memperbarui statusnya menjadi Berhasil atau Ditolak.","Memproses laporan pelanggaran dengan wajar.","Menginformasikan perubahan penting terkait layanan."]],
["Pendapatan Tiket dan Voting",["Pembeli membayar sesuai harga yang ditetapkan panitia.","Setelah transaksi tercatat, jumlahnya masuk penuh ke pendapatan event tanpa potongan komisi, dan dipisahkan menjadi pendapatan tiket dan pendapatan voting.","Setiap pemasukan tercatat dalam riwayat pendapatan lengkap dengan waktu dan keterangan.","Koreksi atas transaksi yang keliru dilakukan melalui Admin.","Pendapatan adalah hak panitia, kecuali ditahan karena sengketa atau dugaan penyalahgunaan.","Penjualan tiket online hanya tersedia bila panitia membukanya. Bila belum dibuka, tiket tersedia hanya secara offline, dan tiket yang dijual langsung oleh panitia di luar Platform tidak tercatat sebagai pendapatan Platform."]],
["Penarikan Pendapatan dan Biaya Admin",["Panitia dapat mengajukan penarikan dari halaman Pendapatan dengan minimum Rp 50.000 per pengajuan.","Setiap penarikan dikenai biaya admin sebesar 10% dari nominal yang diajukan, dipotong dari dana yang diterima panitia.","Contoh: pengajuan Rp 500.000 dikenai biaya admin Rp 50.000, sehingga dana yang diterima Rp 450.000.","Proses penarikan memiliki tiga status: <b>Diajukan</b> (menunggu diperiksa Admin), <b>Berhasil</b> (Admin telah mentransfer dana), dan <b>Ditolak</b> (pengajuan tidak disetujui).","Saat pengajuan dibuat, nominal tersebut langsung dikunci dari dana yang dapat ditarik. Jika pengajuan Ditolak, nominal dikembalikan penuh dan tidak dikenai biaya admin.","Admin dapat menolak pengajuan, misalnya karena data rekening tidak lengkap atau terdapat dugaan penyalahgunaan, dan dapat mencantumkan alasannya.","Panitia wajib memastikan data rekening atau e-wallet tujuan benar. Kesalahan data menjadi tanggung jawab panitia.","Tidak ada batas jumlah pengajuan selama dana yang dapat ditarik mencukupi.","Setiap pengajuan dan perubahan statusnya tercatat dalam riwayat penarikan panitia dan rekap Admin."]],
["Pajak dan Kewajiban Lain",["Panitia bertanggung jawab atas pajak yang timbul dari penyelenggaraan event dan pendapatan yang diterima.","Adiya tidak memberikan nasihat pajak atau hukum.","Biaya perizinan, keamanan, dan operasional event menjadi tanggung jawab panitia."]],
["Pembatalan Event dan Pengembalian Dana Pengunjung",["Jika event dibatalkan atau ditunda, panitia bertanggung jawab atas kebijakan pengembalian dana kepada pembeli tiket dan voting.","Panitia wajib mengumumkan kebijakan tersebut secara jelas.","Adiya membantu menyediakan data transaksi untuk keperluan verifikasi. Adiya sendiri tidak memproses pengembalian dana.","Tiket yang sudah dicap tidak dapat dikembalikan dananya.","Voting pada dasarnya tidak dapat dikembalikan, kecuali voting dibatalkan oleh panitia.","Adiya dapat menahan sementara penarikan pendapatan apabila terdapat kewajiban pengembalian dana yang belum diselesaikan."]],
["Pengembalian Biaya Layanan",["Pembatalan sebelum aktivasi dapat diajukan untuk diperiksa dan diproses sesuai biaya yang benar-benar sudah timbul serta telah diinformasikan.","Setelah akun diaktifkan atau layanan digunakan, biaya pada dasarnya tidak dikembalikan untuk perubahan keputusan Pemesan. Hak Pemesan jika layanan gagal diberikan sebagaimana kesepakatan tetap berlaku.","Jika layanan tidak dapat disediakan karena kesalahan Adiya dan tidak dapat diperbaiki dalam waktu yang disepakati, Pemesan dapat meminta penyelesaian wajar termasuk pengembalian proporsional.","Pemindahan jadwal event dalam masa layanan dapat dibicarakan dengan Admin. Rincian lengkap ada di halaman Kebijakan Refund."]],
["Sengketa Transaksi Pengunjung",["Keluhan pembeli disampaikan lebih dahulu kepada panitia sebagai penyelenggara.","Adiya dapat membantu memverifikasi data transaksi bila diminta.","Riwayat tiket dan transaksi dapat dijadikan dasar pembuktian.","Adiya tidak bertanggung jawab atas kualitas, kelancaran, atau isi event."]],
["Penyalahgunaan dan Sanksi",["Pelanggaran dapat dikenai peringatan, pembatasan fitur, penangguhan, penahanan pendapatan, hingga penghentian layanan.","Manipulasi voting, pemalsuan tiket, atau penipuan dapat langsung dikenai sanksi berat.","Penghentian karena pelanggaran tidak disertai pengembalian biaya layanan.","Adiya dapat melaporkan tindak pidana kepada pihak berwenang."]],
["Dukungan Teknis",["Dukungan diberikan melalui WhatsApp Admin pada jam kerja, dapat dihubungi lewat tombol Hubungi kami yang tersedia di setiap halaman.","Dukungan mencakup bantuan konfigurasi awal dan penggunaan fitur.","Kendala diselesaikan dengan upaya terbaik dalam waktu yang wajar.","Permintaan pengembangan fitur khusus dapat dikenai biaya terpisah.","Panduan singkat dapat diberikan kepada panitia sebelum event berlangsung."]],
["Perubahan Fitur dan Ketentuan",["Adiya dapat memperbarui fitur dan ketentuan demi peningkatan layanan dan kepatuhan hukum.","Perubahan penting diinformasikan melalui WhatsApp atau halaman ini.","Pesanan yang sedang berjalan mengikuti ketentuan saat pemesanan, kecuali perubahan diperlukan demi keamanan atau kewajiban hukum."]],
["Status Integrasi, Penyimpanan, dan Penarikan",["Aplikasi menggunakan Supabase untuk menyimpan data aplikasi dan event. Browser juga menyimpan beberapa data lokal seperti riwayat sementara/pending transaksi; karena itu jangan mengandalkan satu perangkat sebagai satu-satunya salinan data penting.","Pembayaran tiket dan voting online telah aktif menggunakan QRIS melalui integrasi layanan pembayaran yang terhubung ke backend Adiya. Sistem membuat pesanan pembayaran, menampilkan QR atau halaman pembayaran, memeriksa status transaksi ke server, dan memproses tiket atau voting setelah transaksi dikonfirmasi berhasil. Transaksi yang tertunda, gagal, dibatalkan, atau kedaluwarsa tidak boleh dianggap lunas. Bila terjadi perbedaan antara status pembayaran dan pesanan, pengguna harus menyimpan ID transaksi serta bukti pembayaran dan menghubungi Admin untuk pemeriksaan.","Metode pembayaran yang tertera pada konfigurasi frontend saat ini adalah QRIS. Metode lain tidak boleh dijanjikan sebelum benar-benar tersedia dan diuji.","Penarikan pendapatan dilakukan manual oleh Admin, bukan pencairan otomatis dari gateway. Admin mentransfer ke rekening/e-wallet tujuan lalu memperbarui status pengajuan.","Panitia wajib melakukan uji coba sebelum event nyata dan menyepakati prosedur penanganan transaksi tertunda, gagal, atau ganda."]],
["Keadaan Memaksa",["Pihak yang terdampak keadaan memaksa, seperti bencana alam, gangguan listrik atau internet, kebijakan pemerintah, atau serangan siber, tidak bertanggung jawab atas keterlambatan atau kegagalan layanan.","Pihak terdampak wajib memberi tahu pihak lain secepatnya.","Para pihak bersama mencari solusi terbaik atas dampak yang timbul."]],
["Penyelesaian Sengketa dan Hukum yang Berlaku",["Sengketa diselesaikan terlebih dahulu melalui musyawarah untuk mufakat.","Bila tidak tercapai, sengketa diselesaikan melalui pengadilan yang berwenang.","Syarat & Ketentuan ini tunduk pada hukum Republik Indonesia."]],
["Penutup",["Dengan memesan layanan, Pemesan menyatakan telah membaca dan menyetujui Syarat & Ketentuan ini beserta Terms of Use.","Hal-hal yang belum diatur akan dibicarakan bersama dengan Admin secara itikad baik."]]];
let touPage=legal("Terms of Use","Aturan penggunaan platform Adiya.","Dokumen ini mengatur hak dan kewajiban setiap pengguna Adiya Competition System. Mohon dibaca dengan saksama sebelum menggunakan Platform.",TOU);
let termsPage=legal("Syarat & Ketentuan","Ketentuan pemesanan dan penggunaan layanan.","Syarat & Ketentuan ini mengatur pemesanan, pembayaran, aktivasi, dan penggunaan layanan Adiya oleh Panitia selaku Pemesan.",SNK);
const FAQ2=[
["Umum",[["Apa itu Adiya?","Adiya Competition System adalah sistem manajemen kompetisi: pendataan peserta, penilaian digital, tiket elektronik QR, voting publik berbayar, leaderboard, serta pencatatan pendapatan dan penarikan panitia dalam satu aplikasi."],["Untuk siapa Adiya?","Untuk panitia lomba dan event, seperti lomba baris-berbaris, kejuaraan pelajar, festival seni, kompetisi olahraga, dan acara komunitas yang memiliki banyak peserta."],["Apakah perlu instal aplikasi?","Tidak. Adiya berjalan di peramban (browser) HP maupun laptop. Cukup buka tautannya."],["Apakah butuh internet?","Ya. Koneksi internet dibutuhkan, antara lain untuk memuat font dan pembuat kode QR."],["Bisa dipakai di HP?","Bisa. Tampilan dirancang responsif untuk layar ponsel."],["Siapa saja yang bisa memakai Adiya?","Admin, panitia, peserta, dan pengunjung umum. Masing-masing punya halaman dan hak akses yang berbeda."],["Bagaimana cara menghubungi Adiya?","Tekan tombol Hubungi kami di pojok kanan bawah, di halaman mana pun. Tombol itu langsung membuka WhatsApp Admin di 083898859813."]]],
["Harga & pemesanan",[["Berapa biaya layanan?","Rp 3.500.000 per event selama promo (harga normal Rp 4.500.000), sekali bayar. Tidak ada langganan bulanan dan tidak ada komisi saat tiket atau voting terjual. Biaya admin 10% hanya dikenakan saat panitia menarik pendapatan."],["Apa saja yang termasuk dalam paket?","Fitur yang tersedia di aplikasi meliputi data event, peserta, kode akses, Technical Meeting, format dan input penilaian, kategori juara/hasil, tiket QR dan validasi, voting, leaderboard, sponsor, pencatatan pendapatan, serta pengajuan penarikan. Pembayaran tiket dan voting tersedia melalui QRIS otomatis. Kebutuhan khusus di luar fitur standar perlu dibicarakan dengan Admin."],["Bagaimana cara memesan?","Tekan tombol Pesan via WhatsApp. Anda akan terhubung ke Admin di 083898859813 dengan pesan yang sudah terisi."],["Bagaimana cara membayar?","Pembayaran paket layanan dilakukan sesuai instruksi resmi yang diberikan Admin melalui WhatsApp. Ini berbeda dari pembayaran tiket dan voting di dalam event, yang dapat dibayar secara otomatis melalui QRIS pada halaman checkout. Pastikan instruksi pembayaran paket hanya berasal dari kontak resmi Adiya."],["Berapa lama akun diaktifkan?","Setelah pembayaran terverifikasi, Admin membuat akun dan mengirim kode akses dalam waktu yang wajar pada jam kerja."],["Apakah ada biaya lain?","Biaya admin 10% dari nominal setiap penarikan pendapatan. Permintaan fitur khusus, layanan pihak ketiga, atau kebutuhan di luar paket harus disepakati dan diinformasikan terpisah sebelum pemesanan."],["Bisakah memesan untuk beberapa event?","Bisa. Satu paket berlaku untuk satu event, sehingga setiap event tambahan adalah pesanan baru. Tanyakan kemungkinan penawaran khusus kepada Admin."],["Apakah biaya layanan bisa dikembalikan?","Pembatalan sebelum aktivasi dapat diajukan untuk diperiksa. Setelah aktivasi atau layanan digunakan, biaya pada dasarnya tidak dikembalikan untuk perubahan keputusan Pemesan, tetapi hak atas layanan yang gagal diberikan tetap berlaku. Lihat Kebijakan Refund."],["Bisa meminta fitur khusus?","Bisa. Permintaan di luar paket dibicarakan dengan Admin dan dapat dikenai biaya terpisah."]]],
["Akun & akses",[["Bagaimana panitia mendapat akun?","Admin membuat akun panitia dengan nama dan nomor telepon, lalu memberikan kode akses acak. Panitia cukup memasukkan kode itu untuk masuk."],["Mengapa panitia tidak memakai email dan password?","Agar lebih sederhana dan aman. Kode acak sulit ditebak dan tidak bisa dipakai ulang di layanan lain."],["Bagaimana peserta masuk?","Dengan kode akses peserta (ADY-P-…) yang diberikan panitia. Tidak perlu email atau password."],["Kode akses hilang, bagaimana?","Minta Admin atau buat ulang di menu Akun & akses. Kode lama otomatis tidak berlaku."],["Kode saya bocor, apa yang harus dilakukan?","Segera buat kode baru. Kode lama langsung tidak berlaku dan hanya kode baru yang dapat dipakai."],["Apakah pengunjung wajib login?","Tidak. Pengunjung tidak perlu login untuk membeli tiket dan voting."],["Apa yang terjadi jika salah memasukkan kode berkali-kali?","Akses ditunda sementara untuk mencegah tebak-tebakan kode. Coba lagi setelah beberapa saat."],["Bisakah halaman admin dibuka lewat tautan langsung?","Tidak. Tautan langsung hanya membuka halaman masuk. Akses terbuka setelah proses masuk yang sah."],["Mengapa tombol back HP aman dipakai?","Tombol back akan kembali ke halaman sebelumnya, atau menutup popup yang sedang terbuka, bukan keluar dari website."]]],
["Event & penilaian",[["Bagaimana mengatur event?","Masuk sebagai panitia, buka Data event, isi nama, tanggal, lokasi, dan kontak, lalu unggah poster."],["Bagaimana mendaftarkan peserta?","Di menu Peserta & kode akses, isi nama sekolah, satuan (opsional), nama dan nomor pelatih/pembina, jenjang, serta foto. Jenjang yang tersedia mengikuti jenjang yang dipilih di Data event. Kode akses peserta dibuat otomatis."],["Bagaimana nomor tampil diberikan?","Di menu Technical meeting, ketuk nama sekolah satu per satu: yang diketuk pertama mendapat nomor 1, berikutnya nomor 2. Ketuk lagi untuk membatalkan. Nomor tampil dipisah per jenjang sehingga tidak ada nomor kembar."],["Bagaimana sistem penilaiannya?","Panitia menyusun kategori dan materi, lalu memilih predikat KS, K, C, B, atau BS untuk tiap materi. Nilai dihitung dan diurutkan otomatis per jenjang."],["Apakah peserta bisa melihat nilainya?","Bisa. Peserta masuk dengan kode akses dan melihat rekap serta peringkatnya sendiri."],["Apakah ada kategori juara?","Ada. Menu Kategori juara menentukan urutan dan jumlah juara; peringkat dan juara dihitung otomatis dari nilai tiap jenjang."],["Apakah poster tampil di mana saja?","Di landing page, beranda event, dan tiket elektronik."],["Bagaimana menampilkan sponsor?","Di menu Sponsor, panitia menambahkan nama, logo, dan produk. Sponsor tampil bergeser di bagian Disponsori oleh pada beranda event."]]],
["Tiket",[["Mengapa tertulis “Tiket tersedia hanya secara offline”?","Artinya panitia belum membuka penjualan tiket online. Tiket dapat dibeli langsung di lokasi event atau dengan menghubungi panitia lewat tombol di halaman tiket."],["Bagaimana cara membeli tiket?","Buka event, tekan tombol Beli Tiket, tekan Beli pada kategori yang diinginkan, pilih jumlah dan metode pembayaran, lalu bayar. Tiket langsung tampil dalam popup."],["Apa isi tiket?","Nama event, jenis tiket, nama pemilik, tanggal, harga, nomor tiket, status, dan kode QR unik."],["Bagaimana jika membeli lebih dari satu tiket?","Gunakan panah kiri/kanan atau geser layar untuk melihat setiap tiket."],["Di mana melihat tiket yang sudah dibeli?","Di menu Riwayat tiket. Ketuk pembelian untuk menampilkan kembali tiket dan QR."],["Bagaimana tiket divalidasi?","Panitia memindai atau memasukkan kode di menu Validasi, lalu mencap tiket. Tiket yang sudah dicap tidak bisa dipakai lagi."],["Bagaimana jika tiket hilang?","Riwayat tiket tersimpan di perangkat pembelian. Jika perangkat berganti, hubungi panitia dengan menyebutkan kode tiket."],["Bolehkah tiket dibagikan?","Satu kode hanya berlaku sekali masuk. Siapa yang masuk lebih dulu memakai kode tersebut, jadi jangan sebarkan QR."],["Apakah tiket bisa gratis?","Bisa. Panitia dapat menetapkan harga Rp 0 untuk jenis tiket tertentu."]]],
["Voting",[["Bagaimana cara voting?","Buka event, tekan tombol Voting, pilih jenjang dan peserta, lalu tentukan jumlah voting dan metode pembayaran. Vote cepat di beranda juga bisa dipakai."],["Berapa harga satu voting?","Ditentukan panitia dan ditampilkan sebelum pembayaran."],["Apakah jumlah voting bisa dilihat langsung?","Bisa. Popup voting menampilkan voting saat ini dan peringkat terbaru, dan leaderboard diperbarui langsung."],["Apakah panitia mendapat notifikasi?","Ya. Setiap voting masuk menampilkan popup notifikasi berisi nama pemberi dan jumlah voting."],["Apakah voting bisa dibatasi waktunya?","Bisa. Panitia membuka atau menutup voting dan mengatur periodenya untuk tiap jenjang. Sistem menolak voting di luar periode."],["Bagaimana mencegah kecurangan?","Voting dicatat lengkap. Panitia dan Admin dapat meninjau dan menandai voting yang mencurigakan. Penggunaan bot dilarang."],["Apakah hasil voting menentukan juara?","Hanya jika ditetapkan panitia. Secara umum voting adalah dukungan publik, terpisah dari penilaian juri."]]],
["Pendapatan & penarikan",[["Di mana saya melihat pendapatan event?","Di menu Pendapatan pada mode panitia. Halaman itu menampilkan total pendapatan, pendapatan dari tiket, pendapatan dari voting, dan dana yang dapat ditarik."],["Kapan pendapatan tercatat?","Segera setelah transaksi tiket online atau voting tercatat."],["Apakah ada potongan komisi?","Tidak ada komisi saat penjualan. Biaya admin 10% hanya dikenakan pada saat penarikan."],["Bagaimana cara menarik pendapatan?","Buka Pendapatan, isi nominal, tujuan, nomor rekening/HP, dan nama pemilik, lalu tekan Ajukan penarikan."],["Berapa minimal penarikan?","Rp 50.000 per pengajuan."],["Berapa biaya admin penarikan?","10% dari nominal penarikan, dipotong dari dana yang diterima."],["Contoh perhitungannya?","Ajukan Rp 500.000, biaya admin Rp 50.000, dana yang diterima Rp 450.000."],["Apa arti status penarikan?","Diajukan: menunggu diperiksa Admin. Berhasil: Admin sudah mentransfer dana ke tujuanmu. Ditolak: pengajuan tidak disetujui dan nominalnya dikembalikan penuh ke dana yang dapat ditarik."],["Berapa lama prosesnya?","Admin memproses pengajuan pada jam kerja. Pantau statusnya di Riwayat penarikan."],["Mengapa pengajuan saya ditolak?","Alasan dicantumkan Admin pada riwayat penarikan, misalnya data rekening kurang lengkap. Setelah ditolak, nominal kembali dan kamu dapat mengajukan ulang."],["Apakah ada batas jumlah penarikan?","Tidak ada, selama dana yang dapat ditarik mencukupi."]]],
["Keamanan & teknis",[["Apakah data saya aman?","Aplikasi memiliki pembatasan percobaan masuk dan pemeriksaan akses, tetapi keamanan juga bergantung pada konfigurasi Supabase, kebijakan database, dan fungsi backend. Jangan membagikan kode akses atau mengunggah data yang tidak diperlukan. Penjelasan lengkap ada di Terms of Use."],["Di mana data disimpan?","Data event dan konfigurasi disimpan melalui Supabase. Beberapa data sementara, seperti transaksi yang sedang menunggu, disimpan di browser."],["Apakah pembayarannya nyata?","Ya. Pembayaran tiket dan voting online telah aktif melalui QRIS. Setelah pembeli membuat pesanan, sistem menampilkan QR atau halaman pembayaran, memantau status transaksi ke server, dan memproses pesanan setelah pembayaran dikonfirmasi berhasil. Jika pembayaran masih tertunda, pembeli perlu menunggu dan tidak perlu langsung membayar ulang. Jika saldo terpotong tetapi pesanan belum diproses, hubungi Admin dengan ID transaksi dan bukti pembayaran."],["Mengapa QR tidak muncul?","Pembuat QR memerlukan internet. Periksa koneksi lalu muat ulang halaman."],["Peramban apa yang disarankan?","Peramban terbaru seperti Chrome, Safari, Edge, atau Firefox."],["Ke mana melaporkan masalah?","Tekan tombol Hubungi kami di pojok kanan bawah (terhubung ke WhatsApp Admin 083898859813) dan sertakan tangkapan layar."]]]];
let faqPage=c=>{
const total=HELP.reduce((n,t)=>n+t[3].reduce((m,s)=>m+s[1].length,0),0),
qa=(a,b,cls)=>`<details class="${cls||"hc-q"}"><summary>${a}</summary><p>${b}</p></details>`,
topic=([t,i,d,subs],k)=>{const n=subs.reduce((m,s)=>m+s[1].length,0);return `<details class="hc-t"><summary class="hc-h"><span class="hc-i">${ic(i)}</span><span class="hc-tx"><b>${t}</b><small>${d}</small></span><span class="hc-n">${n}</span></summary><div class="hc-b">${subs.map(([s,q])=>`<div class="hc-s"><h5>${s}</h5>${q.map(([a,b])=>qa(a,b)).join("")}</div>`).join("")}</div></details>`};
c.innerHTML=head("Pusat bantuan",`Pilih topik, buka subtopiknya, lalu ketuk pertanyaan untuk melihat jawabannya. Tersedia ${total} pertanyaan dalam ${HELP.length} topik.`)
+`<div class="hc-search"><input id="hcQ" type="search" placeholder="Cari pertanyaan, mis. tiket, voting, penarikan" autocomplete="off" aria-label="Cari pertanyaan"></div>`
+`<div id="hcList" class="hc-list">${HELP.map(topic).join("")}</div><div id="hcRes" class="hc-res" hidden></div>`
+`<div class="card" style="margin-top:16px;text-align:center"><h3 class="section-title">Pertanyaanmu belum terjawab?</h3><div class="form-actions" style="justify-content:center">${waBtn("Tanya Admin")}<button class="btn light" onclick="go('contact')">${ic("info")} Halaman kontak</button></div></div>`;
const tops=[...c.querySelectorAll("details.hc-t")];
tops.forEach(d=>d.addEventListener("toggle",()=>{if(d.open)tops.forEach(o=>{if(o!==d)o.open=false})}));
const inp=c.querySelector("#hcQ"),list=c.querySelector("#hcList"),res=c.querySelector("#hcRes"),flat=[];
HELP.forEach(([t,,,subs])=>subs.forEach(([s,q])=>q.forEach(([a,b])=>flat.push({t,s,a,b,k:(a+" "+b+" "+s+" "+t).toLowerCase()}))));
inp.addEventListener("input",()=>{const v=inp.value.trim().toLowerCase();
if(v.length<2){res.hidden=true;list.hidden=false;return}
const m=flat.filter(x=>v.split(/\s+/).every(w=>x.k.includes(w)));
list.hidden=true;res.hidden=false;
res.innerHTML=m.length?`<p class="hc-cnt">${m.length} hasil ditemukan</p>`+m.map(x=>`<div class="hc-r"><small>${x.t} · ${x.s}</small>${qa(x.a,x.b)}</div>`).join(""):`<div class="card" style="text-align:center"><b>Tidak ada hasil</b><p class="muted tiny" style="margin:6px 0 0">Coba kata kunci lain atau tanyakan langsung ke Admin lewat tombol di bawah.</p></div>`});
};
/* ===== v14: landing tiap mode + tarik saldo admin ===== */
Object.assign(icons,{lock:'<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',key:'<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9m-3 3 3 3"/>'});
const DESTS=["BCA","BRI","Mandiri","BNI","GoPay","OVO","DANA"];
const lpTop=t=>{let b=document.querySelector(".top-copy b");if(b)b.textContent=t};
const lpIn=(role,title,desc,help)=>`<aside class="lp-access card"><h3>${title}</h3><p>${desc}</p>${fld("aC","Kode akses "+role)}<div class="form-actions"><button class="btn" id="aGo">Masuk</button></div><small class="help">${help}</small></aside>`;
function lpBind(c){let g=c.querySelector("#aGo"),i=c.querySelector("#aC");if(g)g.onclick=doAuth;if(i)i.addEventListener("keydown",e=>{if(e.key==="Enter")doAuth()})}
const lpTags=a=>`<div class="lp-tags">${a.map(([i,t])=>`<span>${ic(i)}${t}</span>`).join("")}</div>`;
const lpSteps=a=>`<div class="lp-st" style="--c:${a.length}">${a.map(([t,d],k)=>`<div class="lp-s"><i>${k+1}</i><div><b>${t}</b><small>${d}</small></div></div>`).join("")}</div>`;

/* ---------- Landing peserta ---------- */
function lpPeserta(c,back){AU.role="peserta";lpTop("Masuk peserta");
const gr=g=>`<span class="lp-gr">${["KS","K","C","B","BS"].map(x=>`<i class="${x===g?"on":""}">${x}</i>`).join("")}</span>`,
R=[["Sikap sempurna","PBB di tempat","B","31, 32"],["Langkah tegap","PBB di tempat","BS","44"],["Perpindahan formasi","Variasi & formasi","B","38, 39"],["Kekompakan","Variasi & formasi","C","21"],["Aba-aba","Komandan","BS","47"]],
L=[["SMPN 1 Harapan",268],["SMPN 3 Contoh",252,1],["MTsN 2 Nusantara",241],["SMPN 5 Cendekia",226],["SMP Bina Karya",203]],
F=[["user","Dashboard peserta","Data sekolah, pelatih, jenjang, dan nomor tampil dari panitia."],["score","Rekap nilai","Predikat dan nomor nilai tiap materi, tampil setelah panitia menyimpannya."],["award","Leaderboard per jenjang","Peringkat nilai dan voting dihitung terpisah di tiap jenjang."],["edit","Nama satuan","Satu-satunya data yang bisa kamu ubah sendiri."]];
c.innerHTML=`<div class="lp lp-p">${back?lpBack():""}<section class="lp-hero"><div class="lp-copy"><h1>Nilai tampilmu tercatat per materi, dan bisa dicek kapan saja.</h1><p>Masuk dengan kode akses dari panitia untuk melihat nomor tampil, predikat tiap materi, dan posisi pasukanmu di leaderboard.</p>${lpTags([["calendar","Nomor tampil"],["score","Rekap nilai"],["award","Leaderboard"]])}</div>${lpIn("peserta","Masuk dengan kode akses","Kode berformat ADY-P-… dan diberikan panitia saat pendaftaran.","Belum punya kode? Minta ke panitia event kamu.")}</section>
<section><div class="sec-h"><div><h2 class="lp-h">Pratinjau dashboard peserta</h2><p class="lp-sub">Tampilan setelah masuk. Nama sekolah dan angkanya hanya contoh.</p></div><span class="pill">Data contoh</span></div>
<div class="lp-two"><div class="card"><div class="lp-sh"><div class="lp-no">07</div><div><b>SMPN 3 Contoh</b><small>SMP/MTS/SEDERAJAT · Satuan Garuda</small></div><span class="pill dark lp-award-pill">Utama 2</span></div>${R.map(([m,k,g,n])=>`<div class="lp-r"><div><b>${m}</b><small>${k}</small></div><div class="lp-rr">${gr(g)}<small>Nomor nilai ${n}</small></div></div>`).join("")}<div class="lp-tot"><span>Total nomor nilai</span><b>252</b></div></div>
<div class="card"><h3 class="section-title">Leaderboard nilai</h3><p class="lp-sub lp-lbs">SMP/MTS/SEDERAJAT</p>${L.map(([n,t,me],i)=>`<div class="lbr ${me?"me":""}"><b>${i+1}</b><div class="lbn"><span>${n}${me?" (kamu)":""}</span><div class="bar"><i style="width:${t/268*100}%"></i></div></div><em>${t}</em></div>`).join("")}</div></div></section>
<section><h2 class="lp-h">Yang bisa kamu lakukan</h2><div class="feat">${F.map(([i,t,d])=>`<div class="card feat-i"><i>${ic(i)}</i><b>${t}</b><small>${d}</small></div>`).join("")}</div></section>
<section><h2 class="lp-h">Dari pendaftaran sampai juara</h2>${lpSteps([["Pendaftaran","Panitia mendaftarkan pasukan dan memberi kode akses."],["Technical meeting","Nomor tampil diberikan terpisah untuk tiap jenjang."],["Tampil dan dinilai","Juri memilih predikat tiap materi: KS, K, C, B, atau BS."],["Rekap dan juara","Nomor nilai dijumlahkan, peringkat dan juara muncul otomatis."]])}</section></div>`;lpBind(c)}

/* ---------- Landing panitia ---------- */
function lpPanitia(c,back){AU.role="panitia";lpTop("Masuk panitia");
const D={home:"Status konfigurasi dan angka penting event.",event:"Nama, jadwal, jenjang, dan poster event.",teams:"Daftar peserta beserta kode masuk tiap pasukan.",tm:"Nomor tampil per jenjang, cukup ketuk nama sekolah.",format:"Kategori, materi, dan patokan nilai.",scoring:"Pilih predikat sekali sentuh untuk tiap materi.",awards:"Urutan kategori juara dan jumlah penerimanya.",results:"Leaderboard nilai, rekap detail, dan voting.",tickets:"Kategori, harga, kuota, dan kode tiket.",voting:"Buka atau tutup, harga, dan periode per jenjang.",sponsors:"Logo dan produk yang tampil di portal event.",validate:"Pindai QR atau ketik kode, lalu cap tiket."},
MD=navs.admin.map(([id,l,i],k)=>[l,i,D[id],k<7]),ready=MD.filter(x=>x[3]).length,
K=[["Peserta","48"],["Tiket terjual","312"],["Voting masuk","1.204"],["Pendapatan","Rp 4.860.000"]],
FD=[["08.12","Nomor tampil 5 diberikan","SMPN 2 Contoh · SMP/MTS"],["08.20","Nilai tersimpan","SDN Harapan 1 · 5 materi"],["08.41","Tiket dicap masuk","ADY-T-4K8Q2LM · Reguler"],["08.43","Voting masuk ×10","MTsN 2 Nusantara"],["09.05","Penarikan diajukan","Rp 1.500.000 ke BCA · menunggu Admin"]];
c.innerHTML=`<div class="lp lp-o">${back?lpBack():""}<section class="lp-hero"><div class="lp-copy"><h1>Seluruh hari-H event, dikendalikan dari satu konsol.</h1><p>Atur data event, peserta, penilaian, tiket, voting, dan pendapatan tanpa berpindah aplikasi. Akun panitia dibuat oleh Admin Adiya.</p>${lpTags([["users","Jenjang terpisah"],["qr","Tiket QR"],["vote","Voting live"],["wallet","Pendapatan & penarikan"]])}</div>${lpIn("panitia","Masuk panitia","Masukkan kode akses acak yang dikirim Admin setelah pemesanan.","Belum punya kode? Pesan layanan lewat WhatsApp Admin.")}</section>
<section class="lp-con"><div class="lp-con-h"><div><h2>Konsol event</h2><p>Pratinjau ruang kerja panitia dengan data contoh.</p></div><span class="lp-live"><i></i>Contoh langsung</span></div>
<div class="lp-kpi">${K.map(([a,b])=>`<div><small>${a}</small><b>${b}</b></div>`).join("")}</div>
<div class="lp-ready"><div class="lp-ready-h"><b>Kesiapan event</b><span>${ready} dari ${MD.length} modul siap</span></div><div class="lp-seg">${MD.map((m,k)=>`<i class="${m[3]?"on":""}" style="--n:${k}"></i>`).join("")}</div></div>
<div class="lp-con-b"><div class="lp-mods">${MD.map(([l,i,d,on])=>`<div class="lp-mod"><div class="lp-mod-t">${ic(i)}<b>${l}</b></div><small>${d}</small><em class="${on?"":"off"}">${on?"Siap":"Belum diatur"}</em></div>`).join("")}</div>
<div class="lp-feed"><h3>Aktivitas terbaru</h3>${FD.map(([t,a,b])=>`<div class="lp-fr"><time>${t}</time><div><b>${a}</b><small>${b}</small></div></div>`).join("")}</div></div></section>
<section><h2 class="lp-h">Urutan kerja panitia</h2>${lpSteps([["Data event","Isi nama, jadwal, jenjang, dan unggah poster."],["Peserta dan nomor tampil","Daftarkan pasukan, bagikan kode, beri nomor di technical meeting."],["Penilaian dan juara","Susun format nilai, input predikat, atur kategori juara."],["Tiket dan voting","Buka penjualan tiket, voting per jenjang, tambah sponsor."],["Pendapatan dan penarikan","Pantau pendapatan tiket & voting, lalu ajukan penarikan (min. Rp 50.000, biaya admin 10%)."]])}</section></div>`;lpBind(c)}

/* ---------- Landing admin ---------- */
function lpAdmin(c){AU.role="admin";let setup=!M.root.h;lpTop(setup?"Siapkan admin":"Masuk admin");
const LG=[["28 Nov","Festival Baris-berbaris Nusantara",2500000,"diajukan"],["27 Nov","Lomba Paskibra Se-Kota",1200000,"diajukan"],["25 Nov","Pentas Seni Bina Karya",800000,"berhasil"],["22 Nov","Kejuaraan Pelajar Tunas Bangsa",3100000,"ditolak"]],
SC=[["lock","Kode akses dan password disimpan sebagai hash, bukan teks asli."],["clock","Sesi berakhir otomatis setelah 3 jam."],["shield","Lima kali salah memasukkan data mengunci percobaan selama 60 detik."],["eye","Setiap halaman dicek ulang tiap kali dibuka."]],
CT=[["event","Kelola event","Buat, buka, atau hapus event, dan masuk ke event mana pun."],["users","Akun panitia","Terbitkan kode akses acak untuk panitia tiap event."],["wallet","Penarikan panitia","Periksa pengajuan, lalu tandai Berhasil atau Tolak."],["trash","Hapus data","Hapus per bagian atau keseluruhan, dengan konfirmasi ketik HAPUS."],["settings","Pengaturan admin","Ubah email dan password admin."],["key","Kunci akses","Buat ulang kunci akses admin kapan saja."]],
FL=[["Pembeli","Tiket dan voting dibeli pengunjung."],["Pendapatan event","Tercatat terpisah: pendapatan tiket dan voting."],["Pengajuan panitia","Panitia mengajukan penarikan (min. Rp 50.000), biaya admin 10%."],["Admin memeriksa","Admin mentransfer dana lalu menandai Berhasil, atau menolak."],["Hasil","Berhasil: dana terkirim. Ditolak: nominal kembali ke panitia."]];
c.innerHTML=`<div class="lp lp-a"><section class="lp-hero"><div class="lp-copy"><h1>Kendali penuh atas seluruh platform Adiya.</h1><p>Kelola event, akun panitia, penarikan, dan keamanan dari satu tempat. Halaman ini khusus pengelola.</p>${lpTags([["event","Semua event"],["users","Akun panitia"],["wallet","Penarikan panitia"],["shield","Akses terkunci"]])}</div>
<aside class="lp-pn lp-gate"><h3>${setup?"Siapkan akun admin":"Akses pengelola"}</h3><p class="sub">${setup?"Belum ada akun admin di perangkat ini. Buat akun pertama, lalu simpan kunci akses yang muncul.":"Masuk dengan email dan password, atau gunakan kunci akses admin."}</p><button class="btn light" onclick="openAuth()">${ic("shield")} ${setup?"Buat akun admin":"Masuk admin"}</button></aside></section>
<section class="lp-g2"><div class="lp-pn"><div class="lp-ph"><div><h3>Antrean penarikan</h3><p class="sub">Pengajuan panitia dengan biaya admin 10% beserta statusnya.</p></div><span class="lp-chip">Data contoh</span></div><div class="table-wrap"><table class="lp-tb"><thead><tr><th>Tanggal</th><th>Event</th><th class="n">Penarikan</th><th class="n">Biaya 10%</th><th>Status</th></tr></thead><tbody>${LG.map(([d,e,a,st])=>`<tr><td>${d}</td><td>${e}</td><td class="n">${money(a)}</td><td class="n">${money(feeOf(a))}</td><td>${stPill(st)}</td></tr>`).join("")}</tbody></table></div><div class="lp-ft"><span>Menunggu diproses <b>${LG.filter(x=>x[3]==="diajukan").length} pengajuan</b></span><span class="lp-chip">Proses pengajuan tersedia setelah masuk</span></div></div>
<div class="lp-pn"><h3>Lapisan keamanan</h3><p class="sub">Berlaku untuk semua akses admin.</p><div class="lp-sc">${SC.map(([i,t])=>`<div>${ic(i)}<span>${t}</span></div>`).join("")}</div></div></section>
<section><h2 class="lp-h">Alur uang di platform</h2><div class="lp-fl">${FL.map(([t,d],k)=>(k?`<div class="lp-ar">${ic("next")}</div>`:"")+`<div class="lp-nd ${k>=3?"hl":""}"><b>${t}</b><small>${d}</small></div>`).join("")}</div></section>
<section><h2 class="lp-h">Kontrol yang tersedia</h2><div class="lp-ctl">${CT.map(([i,t,d])=>`<div class="lp-pn lp-c"><i>${ic(i)}</i><b>${t}</b><small>${d}</small></div>`).join("")}</div></section></div>`}

/* ===== v15: pilihan masuk/daftar (popup) ===== */
const AUTH_OPTS=[["panitia","settings","Panitia","Kelola event dengan kode akses dari Admin."],["peserta","users","Peserta","Lihat nilai dan leaderboard dengan kode dari panitia."]];
const authOpts=()=>AUTH_OPTS.map(([k,i,t,d])=>`<div class="list-item tap" onclick="pickAuth('${k}')"><div class="avatar-placeholder">${ic(i)}</div><div class="grow"><b>${t}</b><small>${d}</small></div><span class="ch-go">${ic("next")}</span></div>`).join("");
const lpBack=()=>`<div class="lp-back"><button class="btn light sm" onclick="chooseAuth()">${ic("back")} Kembali ke pilihan masuk/daftar</button></div>`;
function authChooser(c){lpTop("Masuk");c.innerHTML=`<div class="login-box card"><img class="logo" src="logo-adiya.png"><h1 style="font-size:23px;margin:8px 0">Masuk</h1><p class="muted tiny">Pilih jenis akun untuk melanjutkan.</p><div class="list" style="margin-top:16px">${authOpts()}</div></div>`}
window.chooseAuth=()=>{if(IS_ADMIN)return;modal(`<button class="x">${ic("close")}</button><h2 class="mh">Masuk</h2><p class="ms">Pilih jenis akun untuk melanjutkan.</p><div class="list" style="margin-top:16px">${authOpts()}</div>`)};
window.pickAuth=r=>{const go=()=>{AU={role:r,method:"email",tab:"masuk",chosen:true};page="auth";render();scrollTo(0,0)};if($("#modal")){closeModal();setTimeout(go,260)}else go()};


/* ===== v16: CTA tiket/voting, tiket offline, footer, tombol Hubungi kami, animasi ===== */
const WA_CHAT=`https://wa.me/${WA_NUM}?text=${encodeURIComponent("Halo Admin Adiya, saya ingin bertanya tentang Adiya Competition System.")}`;
const ticketOnline=()=>!!db&&!!db.ticket.on&&db.ticket.types.length>0, voteOnline=()=>!!db&&LVS().some(l=>votingOpen(l));
const ctaDuo=()=>{let to=ticketOnline(),vo=voteOnline();return `<div class="cta-duo"><button class="cta cta-t ${to?"":"off"}" onclick="go('tickets')"><span class="cta-ic">${ic("ticket")}</span><span class="cta-tx"><b>Beli Tiket</b><small>${to?"Tiket QR langsung di HP kamu":"Tiket tersedia hanya secara offline"}</small></span><span class="cta-go">${ic("next")}</span></button><button class="cta cta-v ${vo?"":"off"}" onclick="go('voting')"><span class="cta-ic">${ic("vote")}</span><span class="cta-tx"><b>Voting</b><small>${vo?"Dukung peserta favoritmu":"Voting belum dibuka"}</small></span><span class="cta-go">${ic("next")}</span></button></div>`};
const offlineCard=()=>`<div class="card off-card"><div class="off-ic">${ic("ticket")}</div><b>Tiket tersedia hanya secara offline</b><small>Penjualan tiket online belum dibuka. Silakan beli langsung di lokasi event atau tanyakan ke panitia.</small><button class="btn" onclick="contactPanitia('tiket')">${ic("users")} Hubungi panitia</button></div>`;
const footer=()=>`<footer class="footer"><div class="ft-grid"><div class="ft-brand"><img src="logo-adiya.png" alt="Adiya"><p>Sistem manajemen kompetisi: penilaian digital, tiket QR, dan voting publik dalam satu tempat.</p></div>${IS_ADMIN?"":`<div class="ft-col"><h5>Informasi</h5>${[["about","Tentang Adiya"],["pricing","Harga layanan"],["faq","Pusat bantuan"],["tou","Terms of Use"],["terms","Syarat & Ketentuan"],["refund","Kebijakan Refund"],["contact","Kontak"],["settings","Pengaturan"]].map(([p,l])=>`<a href="#/${p}" onclick="event.preventDefault();go('${p}')">${l}</a>`).join("")}</div>`}<div class="ft-col"><h5>Hubungi kami</h5><a class="ft-wa" href="${WA_CHAT}" target="_blank" rel="noopener noreferrer">${WA_ICON}<span>WhatsApp ${WA_SHOW}</span></a>${contactLines()}<small>Pemesanan layanan, bantuan teknis, dan laporan masalah.</small></div></div><div class="ft-bar"><span>© 2026 Adiya Competition System. Hak cipta dilindungi.</span><span>PROFESSIONAL • ORGANIZED • RESPONSIVE</span></div></footer>`;
function afterRender(chg){ /* V20: hitung naik singkat ~0,45 dtk, lembut; mati otomatis bila perangkat reduce motion */
  if(window._livePatchInProgress)return;
  if(matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)return;
  if(uiPrefs.lite)return;
  document.querySelectorAll(".stat strong").forEach(el=>{
    let raw=el.textContent.trim(),isRp=/^Rp/i.test(raw),num=parseInt(raw.replace(/[^\d]/g,""),10);
    if(isNaN(num))return;
    let t0=null;const dur=450;
    function step(ts){if(!t0)t0=ts;let p=Math.min(1,(ts-t0)/dur),e=1-Math.pow(1-p,3),v=Math.round(num*e);
      el.textContent=isRp?money(v):v.toLocaleString("id-ID");
      if(p<1)requestAnimationFrame(step)}
    requestAnimationFrame(step);
  });
}
(()=>{let a=document.createElement("a");a.className="fab-wa";a.href=WA_CHAT;a.target="_blank";a.rel="noopener noreferrer";a.setAttribute("aria-label","Hubungi kami via WhatsApp");a.innerHTML=WA_ICON+"<span>Hubungi kami</span>";document.body.appendChild(a)})();

/* ===== v17: Kebijakan Refund, Kontak, FAQ refund ===== */
/* ISI DATA USAHA DI SINI */
const CONTACT={email:"adiya.my.id@gmail.com",phone:WA_SHOW,ownerPhone:OWNER_SHOW,address:"Karangtengah, Kec. Cibadak, Kab. Sukabumi, Jawa Barat, Indonesia",map:"https://maps.app.goo.gl/7zYfBK9NG56BKzG47"};
const okMail=/^\S+@\S+\.\S+$/.test(CONTACT.email),telHref="tel:+"+WA_NUM;
Object.assign(icons,{mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',phone:'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',pin:'<path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>'});
const contactLines=()=>`<div class="ft-lines"><span class="ft-line">${ic("mail")}${okMail?`<a href="mailto:${esc(CONTACT.email)}">${esc(CONTACT.email)}</a>`:`<span>${esc(CONTACT.email)}</span>`}</span><span class="ft-line">${ic("phone")}<span>Admin: <a href="https://wa.me/${WA_NUM}" target="_blank" rel="noopener noreferrer">${WA_SHOW}</a></span></span><span class="ft-line">${ic("phone")}<span>Developer / Owner: <a href="https://wa.me/${OWNER_NUM}" target="_blank" rel="noopener noreferrer">${OWNER_SHOW}</a></span></span><span class="ft-line">${ic("pin")}<a href="${CONTACT.map}" target="_blank" rel="noopener noreferrer">${esc(CONTACT.address)}</a></span></div>`;
const REFUND=[
["Ruang Lingkup",["Kebijakan ini menjelaskan penanganan pengembalian dana untuk biaya layanan Adiya, tiket, dan voting. Pembayaran tiket dan voting event dilakukan melalui QRIS otomatis. Pengajuan refund diperiksa berdasarkan jenis transaksi, status pembayaran, bukti pendukung, penggunaan layanan, serta tanggung jawab pihak terkait.","Pengajuan diperiksa berdasarkan bukti transaksi, status pembayaran, penggunaan layanan, serta ketentuan hukum perlindungan konsumen yang berlaku."]],
["Biaya Layanan Adiya",["Jika Pemesan membatalkan sebelum akun/event diaktifkan dan pekerjaan konfigurasi belum dimulai, Pemesan dapat mengajukan pembatalan dan pengembalian dana kepada Admin. Pengembalian dapat dikurangi biaya pihak ketiga yang benar-benar sudah timbul dan dapat dibuktikan, jika sebelumnya telah diinformasikan.","Setelah akun diaktifkan atau layanan mulai digunakan, biaya layanan pada dasarnya tidak dapat dikembalikan untuk perubahan keputusan Pemesan. Namun, ketentuan ini tidak menghapus hak Pemesan apabila layanan tidak diberikan sebagaimana kesepakatan atau terdapat kegagalan material yang menjadi tanggung jawab Adiya.","Jika layanan tidak dapat disediakan karena kesalahan Adiya dan tidak dapat diperbaiki dalam waktu yang disepakati, Pemesan dapat meminta penyelesaian yang wajar, termasuk pengembalian dana secara proporsional atas bagian layanan yang tidak diberikan."]],
["Pembelian Tiket",["Permintaan pembatalan atau pengembalian tiket disampaikan kepada panitia penyelenggara karena Adiya hanya menyediakan platform dan bukan penyelenggara event.","Jika event dibatalkan atau berubah secara material, panitia bertanggung jawab mengumumkan pilihan penyelesaian kepada pembeli, termasuk pengembalian dana bila berlaku. Adiya dapat membantu menyediakan informasi transaksi.","Jika pembayaran berhasil tetapi tiket tidak terbit/tercatat, hubungi Admin dan panitia dengan bukti transaksi. Kasus ini diperiksa sebagai kegagalan pemenuhan transaksi."]],
["Pembelian Voting",["Voting yang sudah berhasil diproses pada dasarnya tidak dapat dibatalkan hanya karena pembeli berubah pikiran atau salah memilih setelah konfirmasi.","Jika terjadi pembayaran ganda, transaksi tidak sah, voting tidak tercatat karena kesalahan sistem, atau event dibatalkan, ajukan pemeriksaan kepada Admin dan panitia dengan bukti transaksi."]],
["Pembayaran Gagal, Ganda, atau Tidak Dikenali",["Jangan melakukan pembayaran ulang sebelum memeriksa status transaksi sebelumnya.","Jika saldo terpotong tetapi status tetap tertunda/gagal, atau terjadi pembayaran ganda, hubungi Admin melalui WhatsApp dan sertakan ID transaksi, waktu, nominal, serta bukti pembayaran. Jangan mengirim PIN, OTP, atau kata sandi.","Admin akan memeriksa catatan gateway/webhook dan berkoordinasi dengan penyedia pembayaran bila diperlukan. Pengembalian dana dilakukan apabila hasil pemeriksaan menunjukkan transaksi memang tidak seharusnya dibebankan atau tidak dapat dipenuhi."]],
["Cara Mengajukan",["Hubungi WhatsApp Admin di 083898859813 dengan subjek 'Pengajuan Refund'. Sertakan nama pemesan/pembeli, nama event, jenis transaksi, nominal, waktu transaksi, ID transaksi/kode tiket jika ada, alasan, dan bukti pembayaran.","Admin akan mengonfirmasi penerimaan pengajuan dan memberi kabar setelah pemeriksaan. Lama penyelesaian dapat bergantung pada bank atau penyedia pembayaran.","Kebijakan ini tidak membatasi hak konsumen yang tidak dapat dikesampingkan berdasarkan peraturan perundang-undangan Indonesia."]]];
let refundPage=legal("Kebijakan Refund","Ketentuan pengajuan pengembalian dana.","Baca kebijakan ini sebelum membayar. Pengajuan refund diperiksa berdasarkan status transaksi, layanan yang telah diberikan, bukti pendukung, dan hukum perlindungan konsumen yang berlaku.",REFUND);
let contactPage=c=>{const it=(i,t,v,a)=>`<div class="list-item"><div class="avatar-placeholder">${ic(i)}</div><div class="grow"><b>${t}</b><small>${v}</small></div>${a||""}</div>`;
c.innerHTML=head("Kontak","Hubungi Adiya untuk pemesanan layanan, bantuan teknis, atau laporan masalah.")+`<div class="card"><div class="list">${it("mail","Email",okMail?`<a href="mailto:${esc(CONTACT.email)}">${esc(CONTACT.email)}</a>`:esc(CONTACT.email))}${it("phone","Admin",`<a href="https://wa.me/${WA_NUM}" target="_blank" rel="noopener noreferrer">${WA_SHOW}</a> · Pertanyaan umum, pemesanan, bantuan, dan refund`)}${it("phone","Developer / Owner",`<a href="https://wa.me/${OWNER_NUM}" target="_blank" rel="noopener noreferrer">${OWNER_SHOW}</a> · Pengelola dan pengembangan Adiya`)}${it("pin","Alamat",`<a href="${CONTACT.map}" target="_blank" rel="noopener noreferrer">${esc(CONTACT.address)}</a>`)}</div><div class="divider"></div><div class="form-actions">${waBtn("Chat WhatsApp")}<a class="btn light" href="${telHref}">${ic("phone")} Telepon</a><a class="btn light" href="${CONTACT.map}" target="_blank" rel="noopener noreferrer">${ic("pin")} Buka di Maps</a>${okMail?`<a class="btn light" href="mailto:${esc(CONTACT.email)}">${ic("mail")} Kirim email</a>`:""}</div></div>`};
FAQ2.push(["Kesiapan sistem & pembayaran",[["Apakah Adiya sudah siap dipakai untuk event besar/berbayar?","Adiya dapat digunakan untuk pengelolaan event sesuai fitur yang tersedia. Sebelum hari pelaksanaan, panitia dianjurkan melakukan simulasi pengaturan peserta, penilaian, tiket, voting, dan validasi agar seluruh petugas memahami alurnya. Pembayaran QRIS tiket dan voting telah aktif, sedangkan penarikan pendapatan tetap melalui pemeriksaan dan transfer manual oleh Admin."],["Apakah pembayaran tiket dan voting otomatis?","Ya. Pembayaran tiket dan voting menggunakan QRIS dan konfirmasi transaksi terhubung dengan sistem. Setelah pembayaran terverifikasi, sistem melanjutkan penerbitan tiket atau pencatatan voting. Status yang masih menunggu belum berarti pembayaran berhasil. Jika terjadi kendala, simpan ID transaksi dan bukti pembayaran lalu hubungi Admin."],["Apakah dana panitia cair otomatis?","Tidak. Pengajuan penarikan diproses Admin secara manual. Biaya admin yang tertulis di aplikasi adalah 10% dari nominal pengajuan; minimum pengajuan Rp 50.000."],["Di mana data disimpan?","Aplikasi menggunakan Supabase untuk menyimpan data event dan data aplikasi. Beberapa riwayat sementara di browser juga menggunakan penyimpanan lokal. Gunakan perangkat pribadi dan jangan membagikan kode akses."]]]);
FAQ2.push(["Refund & pembatalan",[["Apakah biaya layanan bisa dikembalikan?","Bisa diajukan untuk diperiksa, terutama jika pembatalan dilakukan sebelum aktivasi atau layanan gagal diberikan karena kesalahan Adiya. Setelah layanan diaktifkan/digunakan, biaya pada dasarnya tidak dikembalikan kecuali ada dasar yang disepakati atau diwajibkan hukum."],["Apakah tiket atau voting bisa di-refund?","Perubahan pikiran setelah transaksi berhasil pada dasarnya tidak menjadi alasan refund. Namun transaksi ganda, pembayaran berhasil tanpa layanan/tiket, atau pembatalan event dapat diajukan untuk pemeriksaan."],["Bagaimana jika event dibatalkan?","Panitia sebagai penyelenggara bertanggung jawab atas penyelesaian pembeli. Adiya dapat membantu memeriksa catatan transaksi. Lihat Kebijakan Refund."],["Pembayaran berhasil tapi tiket tidak muncul, apa yang harus dilakukan?","Buka Riwayat tiket di perangkat yang sama, lalu hubungi Admin lewat WhatsApp dengan bukti pembayaran agar dibantu."]]]);
/* ===== Pusat bantuan: topik > subtopik > pertanyaan (sumber: FAQ2) ===== */
const HQ=(g,...i)=>i.map(n=>FAQ2[g][1][n]).filter(Boolean);
const HELP=[
["Mengenal Adiya","info","Dasar tentang Adiya, siapa yang memakainya, dan cara menghubungi kami.",[["Tentang Adiya",HQ(0,0,1)],["Perangkat & koneksi",HQ(0,2,3,4)],["Pengguna & kontak",HQ(0,5,6)]]],
["Harga & pemesanan","tag","Biaya paket, cara memesan, dan cara membayar.",[["Biaya & isi paket",HQ(1,0,1,5)],["Memesan & membayar",HQ(1,2,3,4)],["Pesanan lanjutan",HQ(1,6,8)]]],
["Akun & akses","shield","Kode akses panitia dan peserta, serta keamanan masuk.",[["Akun panitia & peserta",HQ(2,0,1,2)],["Kode akses",HQ(2,3,4,6)],["Pengunjung & halaman",HQ(2,5,7,8)]]],
["Event & penilaian","event","Mengatur event, nomor tampil, penilaian, dan juara.",[["Mengatur event & peserta",HQ(3,0,1)],["Technical meeting & penilaian",HQ(3,2,3)],["Hasil & juara",HQ(3,4,5)],["Poster & sponsor",HQ(3,6,7)]]],
["Tiket","ticket","Membeli, menyimpan, dan memvalidasi tiket QR.",[["Membeli tiket",HQ(4,0,1,8)],["Setelah membeli",HQ(4,2,3,4,6)],["Validasi & keamanan tiket",HQ(4,5,7)]]],
["Voting","vote","Cara voting, hasil langsung, dan aturan periode.",[["Cara voting",HQ(5,0,1)],["Hasil & notifikasi",HQ(5,2,3,6)],["Periode & keadilan",HQ(5,4,5)]]],
["Pendapatan & penarikan","wallet","Melihat pendapatan, mengajukan penarikan, dan arti statusnya.",[["Pendapatan event",HQ(6,0,1,2)],["Mengajukan penarikan",HQ(6,3,4,5,6,10)],["Status & proses",HQ(6,7,8,9)]]],
["Pembayaran & refund","wallet","Pembayaran QRIS, transaksi tertunda, pembatalan, dan pengembalian dana.",[["Kesiapan pembayaran",HQ(8,0,1,2).concat(HQ(7,2))],["Refund & pembatalan",HQ(9,0,1,2,3)]]],
["Keamanan & kendala teknis","shield","Keamanan data dan solusi kendala yang sering muncul.",[["Keamanan data",HQ(7,0,1)],["Kendala teknis",HQ(7,3,4,5)]]]
];


/* ===== boot: masuk lagi = beranda mode masing-masing, sesi tetap ===== */
route();
{let nt=(performance.getEntriesByType&&performance.getEntriesByType("navigation")[0]||{}).type,sx=me();
if(sx){sx.exp=Date.now()+SESS_MS;save();
if(nt!=="reload"){imp=null;fromPg=null;cur=null;if(IS_ADMIN){mode="root";page="dash"}
else if(sx.role==="panitia"){mode="admin";page="home"}
else if(sx.role==="peserta"){mode="participant";page="dashboard"}
else{mode="public";page="home"}}}}
render();
function showAdminLogin(){
  const wrap=document.createElement("div");
  wrap.id="adminLogin";
  wrap.style.cssText="position:fixed;inset:0;background:#f4f4f2;display:flex;align-items:center;justify-content:center;padding:20px;z-index:9999;overflow:auto";
  wrap.innerHTML=`<div style="width:100%;max-width:380px;background:#fff;border:1px solid #e8e8e6;border-radius:22px;padding:26px 22px"><img src="logo-adiya.png" style="height:60px;object-fit:contain;display:block;margin:0 auto 10px"><h2 style="margin:0 0 4px;text-align:center;font-size:20px">Masuk admin</h2><p style="margin:0 0 16px;text-align:center;color:#888;font-size:13px">Khusus panitia pengelola</p><div class="field"><label>Email</label><input id="alEmail" type="email" autocomplete="username"></div><div class="field" style="margin-top:10px"><label>Password</label><input id="alPass" type="password" autocomplete="current-password"></div><button class="btn" id="alGo" style="width:100%;margin-top:16px">Masuk</button><p id="alMsg" style="margin:10px 0 0;color:#dc2626;font-size:13px;min-height:18px"></p></div>`;
  document.body.appendChild(wrap);
  const go=async()=>{
    const email=$("#alEmail").value.trim(),password=$("#alPass").value;
    $("#alMsg").textContent="";
    const {error}=await sb.auth.signInWithPassword({email,password});
    if(error){$("#alMsg").textContent="Email atau password salah";return}
    wrap.remove();
    sbLoad();
  };
  $("#alGo").onclick=go;
  $("#alPass").onkeydown=e=>{if(e.key==="Enter")go()};
}
if(IS_ADMIN&&sb){
  (async()=>{
    const {data}=await sb.auth.getSession();
    if(!data.session){showAdminLogin();return}
    const {data:ad}=await sb.from("admins").select("user_id").eq("user_id",data.session.user.id).maybeSingle();
    if(ad){sbLoad();return}
    await sb.auth.signOut();
    showAdminLogin();
    const m=$("#alMsg");if(m)m.textContent="Akun ini bukan admin. Masuk dengan akun admin.";
  })();
}else{
  let tries=0;
  const boot=async()=>{
    if(!sb&&window.supabase)sb=window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:false}});
    if(sb){await sbLoad();if(window.bootDone)return}
    if(++tries<10)setTimeout(boot,Math.min(4000,tries*600));
  };
  boot();
  window.addEventListener("online",()=>{if(!window.bootDone)boot()});
}

/* ===== v9 ===== */
window.openSide=()=>{$("#side")?.classList.add("open");$("#scrim")?.classList.add("show");$("#hamb")?.classList.add("on");document.body.classList.add("noscroll")};
window.closeSide=()=>{$("#side")?.classList.remove("open");$("#scrim")?.classList.remove("show");$("#hamb")?.classList.remove("on");document.body.classList.remove("noscroll")};
window.toggleSide=()=>{$("#side")?.classList.contains("open")?closeSide():openSide()};
window.sbx=f=>{let o=$("#side")?.classList.contains("open");closeSide();o?setTimeout(f,170):f()};
window.sgo=id=>sbx(()=>go(id));
addEventListener("keydown",e=>{if(e.key==="Escape")closeSide()});
addEventListener("resize",()=>{if(innerWidth>900)closeSide()});
let rvIO=null; /* V20: reveal tetap lembut (offset kecil, transisi pendek), bukan langsung muncul */
function reveal(){
  let els=document.querySelectorAll(".rv:not(.in)");
  if(!els.length)return;
  if(!("IntersectionObserver" in window)){els.forEach(e=>e.classList.add("in"));return}
  rvIO=rvIO||new IntersectionObserver(es=>{es.forEach(en=>{if(en.isIntersecting){en.target.classList.add("in");rvIO.unobserve(en.target)}})},{rootMargin:"0px 0px -6% 0px",threshold:.05});
  els.forEach(e=>rvIO.observe(e));
}
function landingMore(){
const FE=[["score","Penilaian digital","Input predikat sekali sentuh, rekap dan juara otomatis."],["ticket","Tiket QR","Beli online, tampil di HP, dicap saat masuk."],["vote","Voting live","Voting masuk langsung ke leaderboard."],["wallet","Pendapatan panitia","Pendapatan tiket & voting bisa diajukan untuk ditarik."]],
more=(p,l)=>`<button class="lnk" onclick="go('${p}')">${l||"Selengkapnya"}${ic("next")}</button>`,
sec=(id,t,l,b)=>`<section class="sec rv" id="${id}"><div class="sec-h"><h3>${t}</h3>${l}</div>${b}</section>`,
doc=(i,t,p,arr,intro)=>`<div class="card doc"><div class="doc-i">${ic(i)}</div><b class="doc-t">${t}</b><small>${intro}</small><ul>${arr.slice(0,4).map(x=>`<li>${x[0]}</li>`).join("")}</ul><button class="btn light sm" onclick="go('${p}')">Baca selengkapnya</button></div>`;
return sec("tentang","Tentang Adiya",more("about"),`<div class="card prose"><p style="margin:0">Adiya adalah platform pengelolaan kompetisi untuk lomba baris-berbaris, kejuaraan pelajar, dan event sejenis: dari data peserta, penilaian, tiket, sampai voting publik dalam satu tempat.</p></div><div class="feat">${FE.map(([i,t,d])=>`<div class="card feat-i"><i>${ic(i)}</i><b>${t}</b><small>${d}</small></div>`).join("")}</div>`)
+sec("akses","Masuk sesuai peran","",`<div class="docs"><div class="card doc"><div class="doc-i">${ic("user")}</div><b class="doc-t">Portal peserta</b><small>Lihat nomor tampil, rekap nilai, dan leaderboard dengan kode akses dari panitia.</small><button class="btn light sm" onclick="nav('participant')">Buka portal peserta</button></div><div class="card doc"><div class="doc-i">${ic("settings")}</div><b class="doc-t">Portal panitia</b><small>Kelola peserta, penilaian, tiket, voting, dan pendapatan event dengan kode dari Admin.</small><button class="btn light sm" onclick="nav('admin')">Buka portal panitia</button></div></div>`)
+sec("harga","Harga layanan",more("pricing","Lihat manfaat"),`<div class="price-card"><small>PAKET EVENT · PROMO PERKENALAN</small><div class="tiny muted" style="text-decoration:line-through">Harga normal Rp 4.500.000</div><div class="big">Rp 3.500.000</div><p>Hemat Rp 1.000.000 karena Adiya masih baru. Konfirmasi promo ke Admin sebelum membayar. Sekali bayar per event; biaya admin 10% hanya saat penarikan pendapatan.</p><div class="form-actions">${waBtn("Pesan via WhatsApp")}</div></div>`)
+sec("faq","Pusat bantuan",more("faq","Buka pusat bantuan"),FAQ2[0][1].slice(0,4).map(([a,b])=>`<details><summary>${a}</summary><p>${b}</p></details>`).join(""))
+sec("aturan","Aturan & ketentuan","",`<div class="docs">${doc("file","Terms of Use","tou",TOU,"Aturan penggunaan platform bagi admin, panitia, peserta, dan pengunjung.")}${doc("shield","Syarat & Ketentuan","terms",SNK,"Ketentuan pemesanan, pembayaran, aktivasi, dan penggunaan layanan.")}${doc("file","Kebijakan Refund","refund",REFUND,"Baca prosedur pengajuan refund dan pengecualian sebelum membayar.")}</div>`)
+`<section class="sec rv"><div class="card" style="text-align:center"><h3 class="section-title">Ada pertanyaan lain?</h3><p class="muted tiny">Hubungi Admin di ${WA_SHOW}.</p><div class="form-actions" style="justify-content:center">${waBtn("Tanya Admin")}<button class="btn light" onclick="go('contact')">${ic("info")} Halaman kontak</button></div></div></section>`}
window.rootPanitia=(eid,nk)=>{let e=evOf(eid);if(!e)return;let L=M.accts.filter(a=>a.eid===eid);
let s=modal(`<button class="x">${ic("close")}</button><h2 class="mh">Akun panitia</h2><p class="ms">${esc(e.db.event.name||"Event tanpa nama")}</p>${nk?`<div class="lbl">Kode akses baru untuk ${esc(nk[0])}</div><div class="code-box">${nk[1]}</div><p class="tiny muted" style="margin:0 0 10px">Salin sekarang. Kode hanya ditampilkan sekali.</p><button class="btn pay" id="pcc">${ic("copy")} Salin kode</button>`:""}<div class="lbl">Daftar panitia (${L.length})</div><div class="list">${L.map(a=>`<div class="list-item"><div class="avatar-placeholder">${ic("user")}</div><div class="grow"><b>${esc(a.name||"—")}</b><small>${esc(a.phone||"—")}</small></div><div class="actions"><button class="btn light sm" data-k="${a.id}">Kode baru</button><button class="icon-btn" data-x="${a.id}">${ic("trash")}</button></div></div>`).join("")||empty("Belum ada panitia.")}</div><div class="lbl">Tambah panitia</div><input id="pn2" placeholder="Nama panitia" autocomplete="off"><input id="pt2" type="tel" placeholder="Nomor telepon" autocomplete="off" style="margin-top:8px"><button class="btn pay" id="pa2" style="margin-top:12px">${ic("plus")} Tambah akun panitia</button>`,"",true);
$("#pa2").onclick=()=>{let n=$("#pn2").value.trim(),t=$("#pt2").value.trim();if(!n||!/^[0-9+\-\s]{8,}$/.test(t))return toast("Isi nama dan nomor telepon yang valid");let k="ADY-O-"+uid(8),a={id:"A"+uid(5),name:n,phone:t,eid,cs:rnd(8)};a.ch=pwh(k,a.cs);M.accts.push(a);const b=$("#pa2");if(b)b.disabled=true;persistPanitiaAccount(a).then(ok=>{if(ok){render();rootPanitia(eid,[n,k])}else rootPanitia(eid)})};
s.querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{let a=M.accts.find(x=>x.id===b.dataset.k);if(!a)return;let k="ADY-O-"+uid(8);a.cs=rnd(8);a.ch=pwh(k,a.cs);save();rootPanitia(eid,[a.name,k])});
s.querySelectorAll("[data-x]").forEach(b=>b.onclick=()=>{if(!confirm("Hapus akun panitia ini?"))return;M.accts=M.accts.filter(x=>x.id!==b.dataset.x);save();render();rootPanitia(eid)});
$("#pcc")?.addEventListener("click",()=>navigator.clipboard?.writeText(nk[1]).then(()=>toast("Kode disalin")).catch(()=>toast(nk[1])))};

/* ===== v10 ===== */
function sponsorPage(c){c.innerHTML=head("Sponsor","Tambahkan sponsor beserta logo dan nama produk. Tampil di halaman publik event sebagai Disponsori oleh.")+`<div class="card"><div class="form-grid"><div class="field full"><label>Logo sponsor (1:1, bisa di-crop)</label><input type="file" id="spLogo" accept="image/*"></div><div class="field"><label>Nama sponsor / brand</label><input id="spName" placeholder="Contoh: Kopi Nusantara"></div><div class="field"><label>Nama produk (opsional)</label><input id="spProd" placeholder="Contoh: Kopi Susu Aren"></div></div><div class="form-actions"><button class="btn" id="spAdd">${ic("plus")} Tambah sponsor</button></div></div><div class="card" style="margin-top:15px"><h3 class="section-title">Daftar sponsor (${db.sponsors.length})</h3><div class="list">${db.sponsors.map((s,i)=>`<div class="list-item">${s.logo?`<img class="avatar-img sp-logo" src="${s.logo}" alt="">`:`<div class="avatar-placeholder">${ic("medal")}</div>`}<div class="grow"><b>${esc(s.name)}</b><small>${esc(s.product||"Tanpa nama produk")}</small></div><button class="icon-btn" onclick="delSponsor(${i})">${ic("trash")}</button></div>`).join("")||empty("Belum ada sponsor.")}</div></div>`;
$("#spAdd").onclick=async()=>{let n=$("#spName").value.trim();if(!n)return toast("Isi nama sponsor");let f=$("#spLogo").files[0],logo="";if(f){logo=await pickImage(f,1,1,512,200*1024);if(!logo)return}db.sponsors.push({name:n,product:$("#spProd").value.trim(),logo});save();toast("Sponsor ditambahkan");render()}}
window.delSponsor=i=>{if(!confirm("Hapus sponsor ini?"))return;db.sponsors.splice(i,1);save();render()};
function sponsorBlock(){let S=db.sponsors;if(!S.length)return "";let k=Math.max(1,Math.ceil(2000/(144*S.length))),it=S.map(s=>`<div class="spi"><div class="spi-img">${s.logo?`<img src="${s.logo}" alt="${esc(s.name)}" loading="lazy">`:ic("medal")}</div><b>${esc(s.name)}</b><small>${esc(s.product||"")}</small></div>`).join(""),grp=`<span class="mq-g">${`<span class="mq-r">${it}</span>`.repeat(k)}</span>`,dur=Math.max(16,Math.round(S.length*k*3.2));return `<div class="card" style="margin-top:15px"><h3 class="section-title">Disponsori oleh</h3><div class="spm"><div class="spm-track" style="animation-duration:${dur}s">${grp}${grp}</div></div></div>`}
function joinCard(){return `<div class="card join" style="margin-top:15px"><div><b>Ikut serta di event ini</b><small>Hubungi panitia untuk mendaftarkan pasukan atau menjadi sponsor.</small></div><div class="form-actions"><button class="btn" onclick="contactPanitia('pasukan')">${ic("users")} Daftarkan pasukanmu</button><button class="btn light" onclick="contactPanitia('sponsor')">${ic("medal")} Sponsori brandmu</button></div></div>`}
window.contactPanitia=kind=>{let ac=M.accts.find(a=>a.eid===cur),ph=String(db.event.phone||ac?.phone||"").trim(),nm=db.event.owner||ac?.name||"Panitia",T=({sponsor:["Sponsori brandmu","Hubungi panitia untuk menampilkan logo dan produk brandmu di event ini.","menjadi sponsor"],tiket:["Tiket offline","Hubungi panitia untuk menanyakan tiket yang dijual langsung di lokasi event.","menanyakan tiket offline"]})[kind]||["Daftarkan pasukanmu","Hubungi panitia untuk mendaftarkan pasukanmu di event ini.","mendaftarkan pasukan"],wa=ph?"https://wa.me/"+waNum(ph)+"?text="+encodeURIComponent(`Halo ${nm}, saya ingin ${T[2]} di event ${db.event.name}.`):"";
modal(`<button class="x">${ic("close")}</button><h2 class="mh">${T[0]}</h2><p class="ms">${T[1]}</p><div class="lbl">Panitia · ${esc(nm)}</div>${ph?`<div class="code-box" style="letter-spacing:1px">${esc(ph)}</div><button class="btn pay" id="cpn">${ic("copy")} Salin nomor telepon</button><a class="btn wa pay" style="margin-top:8px;display:flex" href="${wa}" target="_blank" rel="noopener noreferrer">${WA_ICON} Hubungi via WhatsApp</a>`:`<div class="notice">Nomor panitia belum diisi.</div>`}`);
$("#cpn")?.addEventListener("click",()=>navigator.clipboard?.writeText(ph).then(()=>toast("Nomor disalin")).catch(()=>toast(ph)))};

function publicHome(c){
  publicHomeBase(c);
  if(cur){c.insertAdjacentHTML("beforeend",`<div class="card" style="margin-top:15px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap"><div style="min-width:0"><b>Rekap nilai</b><small class="muted" style="display:block">Lihat hasil penilaian peserta</small></div><button class="btn light" onclick="go('rekap')">${ic("eye")} Intip rekap nilai</button></div>`)}
}

document.addEventListener("click",e=>{if(e.target.closest?.("input[type=file]"))window.pickAt=Date.now()},true);
// Tidak ada refresh berkala atau pemuatan ulang saat tab kembali aktif.
// Data lintas perangkat masuk melalui Supabase Realtime di bawah.


/* ===== v22: wallpaper 9:16 sebagai latar beranda event (bukan banner foto di kartu) ===== */
function wpSync(){let el=document.getElementById("wp-bg");const show=mode==="public"&&cur&&page==="home"&&db&&db.wallpaper;document.body.classList.toggle("has-wp",!!show);if(!show){el&&el.remove();return}if(!el){el=document.createElement("div");el.id="wp-bg";document.body.prepend(el)}el.style.backgroundImage="url('"+db.wallpaper+"')"}
/* ===== v21: crop logo 1:1 & wallpaper 9:16, juknis (tautan atau file) ===== */
const readFileData=f=>new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(f)});
const loadImgInfo=src=>new Promise((res,rej)=>{const im=new Image();im.onload=()=>res({w:im.naturalWidth,h:im.naturalHeight});im.onerror=rej;im.src=src});
function encodeCanvas(cv,maxB){let best=null;for(const q of [.9,.8,.7,.6,.5,.4,.3]){const u=cv.toDataURL("image/jpeg",q);if(!best||u.length<best.length)best=u;if(u.length<=maxB)break}return best}

// Gambar yang sudah sesuai rasio langsung dipakai; jika tidak, panitia mengatur area crop lebih dulu.
async function pickImage(file,rw,rh,outW,maxB=IMG_MAX){
  const src=await readFileData(file);
  const {w,h}=await loadImgInfo(src);
  if(Math.abs((w/h)/(rw/rh)-1)<0.02)return toData(file);
  return cropImage(src,w,h,rw,rh,outW,maxB);
}

function cropImage(src,iw,ih,rw,rh,outW,maxB){return new Promise(resolve=>{
  const big=Math.max(rw,rh),L=rh>rw?380:260,FW=Math.round(L*rw/big),FH=Math.round(L*rh/big);
  const s0=Math.max(FW/iw,FH/ih);
  let sc=s0,ox,oy;
  const clamp=()=>{ox=Math.min(0,Math.max(FW-iw*sc,ox));oy=Math.min(0,Math.max(FH-ih*sc,oy))};
  ox=(FW-iw*sc)/2;oy=(FH-ih*sc)/2;
  const ratioTxt=rw+":"+rh+(rh>rw?" portrait":"");
  modal(`<button class="x">${ic("close")}</button><h2 class="mh">Atur area crop ${ratioTxt}</h2><p class="ms">Gambar belum sesuai rasio ${ratioTxt}. Geser gambar dan atur zoom untuk memilih area yang ditampilkan.</p><div style="display:flex;justify-content:center;margin:14px 0"><div id="crStage" style="position:relative;width:${FW}px;height:${FH}px;overflow:hidden;border-radius:12px;background:#111;touch-action:none;cursor:grab"><img id="crImg" src="${src}" draggable="false" style="position:absolute;max-width:none;user-select:none;pointer-events:none"></div></div><div class="lbl">Zoom</div><input id="crZoom" type="range" min="1" max="3" step="0.01" value="1" style="width:100%"><div class="form-actions" style="margin-top:14px"><button class="btn light" id="crCancel">Batal</button><button class="btn" id="crOk">Pakai crop ini</button></div>`,"",true);
  const st=$("#crStage"),im=$("#crImg");
  const paint=()=>{im.style.width=iw*sc+"px";im.style.height=ih*sc+"px";im.style.left=ox+"px";im.style.top=oy+"px"};
  paint();
  let drag=null;
  st.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,ox,oy};st.setPointerCapture(e.pointerId)};
  st.onpointermove=e=>{if(!drag)return;ox=drag.ox+e.clientX-drag.x;oy=drag.oy+e.clientY-drag.y;clamp();paint()};
  st.onpointerup=st.onpointercancel=()=>{drag=null};
  $("#crZoom").oninput=e=>{const cx=(FW/2-ox)/sc,cy=(FH/2-oy)/sc;sc=s0*(+e.target.value);ox=FW/2-cx*sc;oy=FH/2-cy*sc;clamp();paint()};
  $("#crCancel").onclick=()=>{closeModal();resolve(null)};
  $("#crOk").onclick=()=>{const OW=outW,OH=Math.round(outW*rh/rw);const cv=document.createElement("canvas");cv.width=OW;cv.height=OH;const ctx=cv.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,OW,OH);ctx.drawImage(im,-ox/sc,-oy/sc,FW/sc,FH/sc,0,0,OW,OH);const url=encodeCanvas(cv,maxB);closeModal();resolve(url)};
})}

// Juknis: db.juknis = {mode:"url", url} atau {mode:"file", name, file}
const juknisHas=()=>!!(db.juknis&&(db.juknis.url||db.juknis.file));
function juknisCard(){
  const j=db.juknis||{},jm=window.jMode||j.mode||"url";
  return `<div class="card" style="margin-top:15px"><h3 class="section-title">Juknis (petunjuk teknis)</h3>${juknisHas()?`<div class="notice">Juknis tersimpan: ${esc(j.mode==="url"?j.url:(j.name||"file"))}</div>`:`<div class="notice">Belum ada juknis. Tombol Juknis akan tampil di beranda event.</div>`}<div class="seg settings-seg" style="margin-top:12px"><button class="${jm==="url"?"on":""}" id="jmUrl">Tautan</button><button class="${jm==="file"?"on":""}" id="jmFile">Upload file</button></div><div class="form-grid" style="margin-top:12px">${jm==="url"?`<div class="field full"><label>Tautan juknis</label><input id="jUrl" type="url" placeholder="https://..." value="${esc(j.mode==="url"?j.url:"")}"></div>`:`<div class="field full"><label>File juknis (PDF atau gambar, maks. 1 MB)</label><input type="file" id="jFile" accept="application/pdf,image/*"></div>`}</div><div class="form-actions">${`<button class="btn" id="jSave">Simpan juknis</button>`}${juknisHas()?`<button class="btn danger" id="jDel">Hapus</button>`:""}</div></div>`;
}
function bindJuknis(){
  const jm=window.jMode||(db.juknis&&db.juknis.mode)||"url";
  $("#jmUrl").onclick=()=>{window.jMode="url";render()};
  $("#jmFile").onclick=()=>{window.jMode="file";render()};
  $("#jSave").onclick=async()=>{
    if(jm==="url"){
      const u=$("#jUrl").value.trim();
      if(!/^https?:\/\//i.test(u))return toast("Tautan harus diawali https:// atau http://");
      db.juknis={mode:"url",url:u};
    }else{
      const f=$("#jFile").files[0];
      if(f){
        if(f.size>1024*1024)return toast("File maks. 1 MB. Untuk file lebih besar, pakai tautan");
        db.juknis={mode:"file",name:f.name,file:await readFileData(f)};
      }else if(!juknisHas())return toast("Pilih file juknis terlebih dahulu");
    }
    save();toast("Juknis disimpan");window.jMode=null;render();
  };
  $("#jDel")?.addEventListener("click",()=>{db.juknis=null;save();window.jMode=null;render()});
}
function juknisBtn(){
  const j=db.juknis;if(!j||!(j.url||j.file))return "";
  const a=j.mode==="url"?`href="${esc(j.url)}" target="_blank" rel="noopener noreferrer"`:`href="${j.file}" download="${esc(j.name||"juknis")}"`;
  return `<div class="card juknis-card" style="margin-top:15px"><div class="row" style="padding-top:0"><div><b style="font-size:14px">Juknis event</b><small class="muted" style="display:block;margin-top:3px">Baca petunjuk teknis sebelum mendaftar atau hadir.</small></div><a class="btn" ${a}>${ic("file")} Juknis</a></div></div>`;
}
