const ui=require("@opencode/ui"), plugin=require("@opencode/plugin"), feature=require("./feature");
const {id,title,description,inputSchema}=feature;
const norm=s=>s.replace(/^[a-z]:/,x=>x.toUpperCase()).replace(/\\/g,"/").replace(/\/+$/,"");
function path(s,re) {
  if(typeof s!=="string" || s.length>500 || !re.test(s) || /[\\:%?#\x00-\x1f<>"|*]/.test(s) ||
    s.split("/").some(x=>!x || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(x) || x.trim()!==x || x.endsWith(".")))
    throw Error("Usá rutas relativas del proyecto con / y sin ..");
  return s;
}
function clock(t) {
  const m=Math.round(t*1000);
  return [Math.floor(m/3600000),Math.floor(m/60000)%60,Math.floor(m/1000)%60]
    .map(n=>String(n).padStart(2,"0")).join(":")+"."+String(m%1000).padStart(3,"0");
}
const text=(s,size=12,color="text-base")=>ui.text(s,{size,color,truncate:true});
// Windows paths name the same folder whatever their case.
const sameDir=(a,b)=>/^[A-Za-z]:/.test(a||"")?String(a).toLowerCase()===String(b).toLowerCase():a===b;
module.exports=plugin.defineWindow(ctx=>{
  const get=n=>ctx.GetService(n), layout=get("Layout"), sessions=get("Sessions");
  const store=get("Store").SessionValue("review",null), signal=ctx.CreateSignal();
  const editor=()=>typeof ctx.CreateEditor==="function"?ctx.CreateEditor(""):null;
  const view=feature.create({ui,get,text,clock,refresh:()=>signal.Fire(),editors:{note:editor(),dur:editor()}});
  if(ctx.Disposing) ctx.Disposing.Connect(()=>view.save());
  let active=null,last="";
  function clear(){ active=null; last=""; view.reset(); }
  // Identifies one chat's record: another chat publishing must not reset this viewer.
  const stamp=r=>r&&r.data?[r.updated,r.dir,r.data.title,r.data.frames.length].join("|"):"";
  const pending=get("Store").SessionValue("pendingReview",null);
  const now=()=>get("System").Now();
  let generation=0, busyId=null;
  function owns(s,p){
    return !!(s && s.id && s.id===p.sessionId && s.directory && p.directory &&
      sameDir(norm(s.directory),norm(p.directory)) && s.serverId==="local" && get("Servers").Current()==="local");
  }
  function matches(p){return owns(sessions.Routed(),p);}
  // The chat a call belongs to. A subagent works in a child session that nobody has open: its board
  // is for the chat that launched it (same folder), which is the one the user sees.
  function origin(p){
    if(!p||typeof p.sessionId!=="string"||typeof p.directory!=="string") return null;
    const dir=norm(p.directory),first={sessionId:p.sessionId,directory:p.directory};
    if(matches(first)) return {...first,visible:true};
    let top=first,s=sessions.Get(p.sessionId,"local");
    for(let hops=0;s&&s.parentId&&hops<8;hops++){
      s=sessions.Get(s.parentId,"local");
      if(!s||!s.id||!s.directory||!sameDir(norm(s.directory),dir)) break;
      top={sessionId:s.id,directory:s.directory};
      if(matches(top)) return {...top,visible:true};
    }
    return {...top,visible:false};
  }
  function publish(p,record){
    if(!matches(p)) return false;
    generation++;
    store.Set(p.sessionId,record);
    clear();
    layout.OpenPanel(id,{sessionId:p.sessionId});
    pending.Set(p.sessionId,null);
    signal.Fire();
    return true;
  }
  // Never open a different chat. Only consume a request once its owner is visible.
  async function deliver(){
    const s=sessions.Routed();
    if(!s || !/^ses_[a-zA-Z0-9_-]+$/.test(s.id)) return;
    const p={sessionId:s.id,directory:s.directory};
    if(!matches(p)) return;
    const dir=norm(p.directory), queued=pending.Get(s.id);
    if(queued && sameDir(queued.dir,dir)){
      publish(p,queued);
    }
    const ticket=++generation, version=stamp(store.Get(s.id));
    try {
      const result=await get("Workspace").ReadFileAsync(".rune-review/"+s.id+"/"+id+".json");
      if(ticket!==generation || !matches(p) || version!==stamp(store.Get(s.id)) ||
         result.error || !result.text || result.text.length>200000) return;
      const args=JSON.parse(result.text.replace(/^\uFEFF/,""));
      const saved=store.Get(s.id), at=args.openAt;
      // Legacy and manual manifests must not take focus or replace newer media.
      if(!Number.isSafeInteger(at) || at<=0 || at>now() || (saved && at<=(saved.updated||0))) return;
      const data=feature.validate(args,path);
      publish(p,{dir,data,updated:at});
    } catch (_) {
      // Missing or incomplete manifests are normal. Manual import reports errors.
    }
  }
  function routed(){
    generation++;
    clear();
    const s=sessions.Routed();
    busyId=s && s.busy ? s.id : null;
    return deliver();
  }
  sessions.RoutedChanged.Connect(routed);
  sessions.Changed.Connect(s=>{
    if(!s || !matches({sessionId:s.id,directory:s.directory}) || s.serverId!=="local") return;
    if(s.busy) busyId=s.id;
    else if(busyId===s.id){ busyId=null; return deliver(); }
  });
  ctx.AddCommand({id,title:"Abrir "+title,slash:{name:id},bind:"mod+alt+s",requiresSession:true,run:()=>layout.OpenPanel(id)});
  // The New tab view and the + menu show this entry: the title and its shortcut, like Terminal.
  ctx.AddMenuItem({menu:"session.panel",id:"open",order:3,title,icon:"review-storyboard",keybind:`${ctx.id}.${id}`,
    opened:sid=>layout.PanelState(id,sid)!=="closed",run:()=>layout.OpenPanel(id)});
  if(!ctx.AddMcpTool({name:"review_"+id,description,inputSchema,call(args,p){
    const q=origin(p);
    if(!q) throw Error("Falta la sesión o carpeta de la llamada.");
    if(!q.visible && !owns(sessions.Get(q.sessionId,"local"),q))
      throw Error("No se pudo validar la sesión local de origen. Usá el manifiesto de revisión del chat principal.");
    const data=feature.validate(args,path);
    const record={dir:norm(q.directory),data,updated:now()};
    const visible=q.visible;
    if(visible) publish({sessionId:q.sessionId,directory:q.directory},record);
    else pending.Set(q.sessionId,record);
    return {ok:true,panel:id,status:visible?"open_requested":"queued_until_visible",count:data.frames?data.frames.length:1};
  }})) throw Error("No se pudo registrar review_"+id);
  ctx.AddPanel({id,title,icon:"review-storyboard",launcher:false,width:660,onClose:clear,render(_,p){
    const center=(w,h,children)=>ui.col({w,h,gap:10,pad:16,align:"center",justify:"center"},children);
    const para=(value,size,color,w)=>ui.text(value,{size,color,wrap:true,textAlign:"center",w:Math.min(340,Math.max(80,w-32))});
    if(!matches(p)) return center(p.width,p.height,[para("Abrí una sesión local del proyecto.",12,"text-weak",p.width)]);
    const saved=store.Get(p.sessionId), version=stamp(saved);
    if(!active || active.sid!==p.sessionId || active.version!==version){
      clear(); active={sid:p.sessionId,version};
    }
    const owner=active;
    const valid=()=>owner===active && matches(p) && stamp(store.Get(p.sessionId))===version &&
      layout.PanelState(id,p.sessionId)==="visible";
    const source=".rune-review/"+p.sessionId+"/"+id+".json";
    async function load(){
      if(!valid() || owner.busy || !/^ses_[a-zA-Z0-9_-]+$/.test(p.sessionId)) return;
      owner.busy=true;
      owner.error="";
      signal.Fire();
      try {
        const result=await get("Workspace").ReadFileAsync(source);
        if(!valid()) return;
        if(result.error || !result.text) throw Error("No se encontró "+source);
        if(result.text.length>200000) throw Error("Archivo demasiado grande");
        const data=feature.validate(JSON.parse(result.text.replace(/^\uFEFF/,"")),path);
        if(!valid()) return;
        generation++;
        pending.Set(p.sessionId,null);
        store.Set(p.sessionId,{dir:norm(p.directory),data,updated:now()});
        clear();
      } catch(e) {
        owner.error=String(e.message||e);
      } finally {
        owner.busy=false;
        signal.Fire();
      }
    }
    function cite(label,body){
      if(!valid()) return;
      const composer=get("Composer");
      composer.InsertText(body.split("\n").join(" · ")+" ");
      composer.Focus();
      last=label;
      signal.Fire();
    }
    const mine=!!(saved&&saved.data&&sameDir(saved.dir,norm(p.directory)));
    if(mine) view.bind({sid:p.sessionId,dir:saved.dir,data:saved.data,stamp:version,valid,cite});
    if(mine&&view.expanded()) return view.viewer(p.width,p.height);
    const w=Math.max(100,p.width-24),h=Math.max(100,p.height-24);
    const loadButton=(key,solid)=>ui.box({key,role:"button",focusable:true,label:"Cargar del proyecto",help:source,disabled:!!owner.busy,h:28,radius:14,center:true,
      fill:solid?"surface-inverse":"surface-1",hover:solid?"surface-inverse":"surface-2",border:solid?"border-base":"border-weak",borderWidth:1,onPress:load},
      [ui.row({align:"center"},[ui.box({w:14,h:1}),ui.text(owner.busy?"Cargando…":"Cargar del proyecto",{size:12,color:solid?"bg-base":"text-base",noWrap:true}),ui.box({w:14,h:1})])]);
    if(!mine) return center(p.width,p.height,[
      ui.icon("review-storyboard",{size:36,color:"text-weak"}),
      para("Todavía no hay storyboard",15,"text-strong",p.width),
      para(feature.empty,12,"text-weak",p.width),
      loadButton("import",true),
      ...(owner.error?[para(owner.error,11,"text-weak",p.width)]:[])
    ]);
    return ui.col({w:p.width,h:p.height,pad:12,gap:8,clip:true},[
      ui.row({w,gap:10,h:28,align:"center"},[
        text(title,15,"text-strong"),
        ui.box({grow:1,w:0,h:16,clip:true,help:owner.error||last||feature.hint},[ui.text(owner.error || (last?"Última cita · "+last:feature.hint),{size:11,color:"text-weak",truncate:true})]),
        loadButton("import",false)
      ]),
      ...view.grid(w,h-28-8,last)
    ]);
  }});
  routed();
});
