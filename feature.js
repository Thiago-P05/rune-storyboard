exports.id="storyboard";
exports.title="Storyboard";
exports.hint="Clic para ampliar y revisar · Arrastrá ⠿ para reordenar.";
exports.empty="Pedile al agente que publique el storyboard con review_storyboard.";
exports.description="Publica y abre el storyboard del chat. Reemplaza el anterior. Enviar miniaturas locales en orden, rutas relativas con /, tiempos en segundos y título de proyecto/versión. Usar nombres nuevos al regenerar imágenes.";
const str={type:"string"}, time={type:"number",minimum:0};
exports.inputSchema={type:"object",required:["title","frames"],properties:{
  title:str,frames:{type:"array",minItems:1,maxItems:150,items:{type:"object",
    required:["title","image"],properties:{title:str,image:str,start:time,end:time}}}}};
function title(s){
  if(typeof s!=="string" || !s.trim() || s.length>120 || /[\x00-\x1f]/.test(s)) throw Error("Título inválido");
  return s.trim();
}
exports.validate=({title:name,frames},path)=>{
  if(!Array.isArray(frames)||!frames.length||frames.length>150) throw Error("Se requieren 1 a 150 escenas");
  return {title:title(name),frames:frames.map(({title:name,image,start,end})=>{
    const f={title:title(name),image:path(image,/\.(png|jpe?g|webp)$/i)};
    if(start!==undefined || end!==undefined){
      if(!Number.isFinite(start)||start<0||start>864000) throw Error("Inicio inválido");
      f.start=start;
      if(end!==undefined){
        if(!Number.isFinite(end)||end<=start||end>864000) throw Error("Fin inválido");
        f.end=end;
      }
    }
    return f;
  })};
};
const STILL={enter:"none",exit:"none"};
exports.create=({get,ui,text,clock,refresh,editors={}})=>{
  const images=get("Images"),review=require("./review");
  const store=get("Store").SessionValue("edits",null);
  const {note:noteEditor=null,dur:durEditor=null}=editors;
  let cache={},full=null,current=null,editing=null,board=null,revision=0,message="",jump;
  const defer=fn=>{if(typeof task!=="undefined") task.defer(fn); else fn();};
  const focus=key=>defer(()=>{try{get("Layout").Focus(key);}catch(_){}});
  const same=(a,b)=>/^[A-Za-z]:/.test(a||"")?String(a).toLowerCase()===String(b).toLowerCase():a===b;
  function saved(){
    const all=board&&store.Get(board.sid);
    return all&&same(all.dir,board.dir)?all:{dir:board&&board.dir,items:{},order:null};
  }
  const items=()=>review.plan(board.data,saved());
  function write(change){
    if(!board) return;
    const now=saved(),next={dir:board.dir,items:{...now.items},order:now.order||null};
    change(next);
    store.Set(board.sid,next);
    revision++;
  }
  function edit(key,patch){
    write(next=>{
      const e={...(next.items[key]||{}),...patch};
      for(const k of Object.keys(e)) if(e[k]===null||e[k]===""||e[k]===undefined) delete e[k];
      if(Object.keys(e).length) next.items[key]=e; else delete next.items[key];
    });
  }
  // What was typed for the open scene is saved when leaving it and after a short pause, so closing the app never loses it.
  let typing=null;
  function typed(){
    if(typing||!editing||typeof task==="undefined") return;
    typing=task.delay(0.6,()=>{typing=null;try{commit(true);}catch(_){}});
  }
  for(const e of [noteEditor,durEditor]) if(e&&e.Changed) e.Changed.Connect(typed);
  function commit(quiet){
    if(!board||!editing) return;
    const item=items().find(x=>x.key===editing);
    if(!item) return;
    const patch={};
    if(noteEditor){
      const value=noteEditor.Text().trim().slice(0,1000);
      if(value!==(item.note||"")) patch.note=value;
    }
    if(durEditor){
      const raw=durEditor.Text().trim();
      const value=raw===""?null:review.seconds(raw);
      if(raw===""&&item.own!==undefined) patch.dur=null;
      else if(value!==null&&value!==item.dur) patch.dur=value;
      else if(raw!==""&&value===null&&quiet!==true) message="Duración no válida: usá segundos, por ejemplo 2,5.";
    }
    if(Object.keys(patch).length) edit(editing,patch);
  }
  function load(item){
    editing=item.key;
    if(noteEditor) noteEditor.SetText(item.note||"");
    if(durEditor) durEditor.SetText(item.own===undefined?"":String(item.own).replace(".",","));
  }
  function mark(key,status){
    const item=items().find(x=>x.key===key);
    if(!item) return;
    commit();
    edit(key,{status:item.status===status?null:status});
    message="";refresh();
  }
  function move(key,delta){
    const keys=items().map(x=>x.key),i=keys.indexOf(key),j=i+delta;
    if(i<0||j<0||j>=keys.length) return;
    keys.splice(j,0,keys.splice(i,1)[0]);
    write(next=>{next.order=keys;});
    refresh();
  }
  function drop(source,target){
    const keys=items().map(x=>x.key),i=keys.indexOf(source),j=keys.indexOf(target);
    if(i>=0&&j>=0&&i!==j) move(source,j-i);
  }
  function restore(){write(next=>{next.order=null;});refresh();}
  function attach(title,body){
    const composer=get("Composer");
    let card=null;
    try{card=composer.AttachNote?composer.AttachNote({title,text:body}):null;}catch(_){card=null;}
    if(card==null){
      try{composer.InsertText(body+"\n");}catch(_){return false;}
    }
    composer.Focus();
    return true;
  }
  function sendAll(){
    if(!board||!board.valid()) return;
    commit();
    const list=items();
    message=attach("Revisión del storyboard",review.summary(board.data.title,list))?"Resumen agregado al mensaje.":"No pude escribir en el chat.";
    refresh();
  }
  function copy(kind){
    if(!board||!board.valid()) return;
    commit();
    get("System").CopyText(review[kind](board.data.title,items()));
    message="Tablero copiado como "+(kind==="html"?"HTML":"Markdown")+". Pegalo donde quieras guardarlo.";
    refresh();
  }
  function releaseFull(){
    if(full!=null&&!Object.values(cache).includes(full.id)) images.Release(full.id);
    full=null;
  }
  function thumb(path){
    if(!(path in cache)){
      try{cache[path]=images.LoadWorkspace(path,{maxSize:480});}
      catch(_){cache[path]=null;}
    }
    return cache[path];
  }
  const status=path=>{
    if(!(path in cache)) return "u";
    const s=cache[path]!=null&&images.State(cache[path]);
    return s?s.status:"failed";
  };
  function open(key){
    if(!board||!board.valid()) return;
    commit();
    const item=items().find(x=>x.key===key);
    if(!item) return;
    releaseFull();current=key;message="";jump=undefined;
    load(item);
    refresh();
    focus("return-grid");
  }
  const badge=(label,color,key,help,onPress)=>ui.box({key,role:"button",focusable:false,label:help,help,w:24,h:24,radius:12,center:true,
    fill:color,hover:color,onPress},[ui.text(label,{size:12,color:ui.hex("#ffffff")})]);
  const GREEN="#1f9d55",RED="#d64545",DARK="#000000a6";
  function card(item,pos,width,ph,last){
    const image=thumb(item.image),state=image!=null&&images.State(image),inner=width-12;
    const label=String(pos+1).padStart(2,"0")+"  "+item.title;
    const meta=[item.start===undefined?null:review.stamp(item.start),item.dur===undefined?null:review.secondsText(item.dur)].filter(Boolean).join(" · ");
    const preview=ui.box({w:inner,h:ph,radius:6,clip:true,fill:"surface-2",center:true},[
      !state||state.status==="failed"?text("Sin imagen",11,"text-weak"):ui.image({image,w:inner,h:ph,fit:"contain",radius:6}),
      ...(item.status?[ui.box({pin:{left:6,top:6},h:20,radius:10,center:true,fill:ui.hex(item.status==="ok"?GREEN:RED)},
        [ui.row({align:"center"},[ui.box({w:7,h:1}),ui.text(item.status==="ok"?"✓ Aprobada":"✗ Rechazada",{size:10,color:ui.hex("#ffffff"),noWrap:true}),ui.box({w:7,h:1})])])]:[]),
      ui.row({key:"quick-"+item.key,pin:{right:6,bottom:6},gap:4},[
        badge("✓",ui.hex(item.status==="ok"?GREEN:DARK),"ok-"+item.key,item.status==="ok"?"Quitar aprobación":"Aprobar",()=>mark(item.key,"ok")),
        badge("✗",ui.hex(item.status==="no"?RED:DARK),"no-"+item.key,item.status==="no"?"Quitar rechazo":"Rechazar",()=>mark(item.key,"no"))])
    ]);
    // A pressable or focusable child swallows the drag, so the handle sits beside the card, not around it.
    const grip=ui.box({pin:{right:12,top:12}},[
      ui.dragItem({key:"drag-"+item.key,group:"storyboard",data:item.key,label},[
        ui.box({key:"grip-"+item.key,w:24,h:24,radius:7,center:true,fill:ui.hex(DARK),hover:ui.hex("#000000d9"),help:"Arrastrá para reordenar"},
          [ui.text("⠿",{size:13,color:ui.hex("#ffffff")})])])]);
    return ui.dropZone({key:"drop-"+item.key,group:"storyboard",w:width,onDrop:e=>drop(e.data,item.key)},[
      ui.col({w:width},[
        ui.col({key:"card-"+item.key,w:width,pad:6,gap:5,radius:10,role:"button",focusable:true,label,help:item.note?label+" · "+item.note:label+" · Ampliar escena",
          fill:last===label?"surface-selected":"surface-1",hover:"surface-2",border:item.status==="no"?ui.hex(RED):item.status==="ok"?ui.hex(GREEN):"border-weak",borderWidth:1,
          onPress:()=>open(item.key)},[
          preview,
          ui.box({w:inner,h:16,clip:true},[ui.text(label,{size:12,color:"text-strong",truncate:true,w:inner})]),
          ui.box({w:inner,h:14,clip:true},[ui.text([meta,item.note?"con nota":null].filter(Boolean).join(" · ")||" ",{size:10,color:"text-weak",truncate:true,w:inner})])
        ]),
        grip])]);
  }
  // Pills whose text changes keep a fixed width: the host springs a size change on click or key.
  function pill(key,label,onPress,{solid=false,on=null,help,disabled=false,w}={}){
    const fill=on?ui.hex(on):solid?"surface-inverse":"surface-1",color=on?ui.hex("#ffffff"):solid?"bg-base":disabled?"text-weaker":"text-base";
    return ui.box({key,role:"button",focusable:!disabled,label,help:help||label,disabled,h:28,...(w?{w}:{}),radius:14,center:true,fill,
      border:solid?"border-base":"border-weak",borderWidth:1,hover:on?ui.hex(on):solid?"surface-inverse":"surface-2",...(disabled?{}:{onPress})},
      [ui.row({align:"center"},[ui.box({w:11,h:1}),ui.text(label,{size:12,color,noWrap:true}),ui.box({w:11,h:1})])]);
  }
  function grid(w,h,last){
    const list=items(),sum=review.totals(list),reordered=list.some((x,i)=>x.n!==i);
    const cols=Math.max(1,Math.floor((w+10)/158)),width=Math.floor((w-10*(cols-1))/cols),ph=Math.min(220,Math.round((width-12)*16/9));
    const rows=Math.ceil(list.length/cols),rowHeight=ph+57;
    const version=[width,revision,board.stamp,last].join("|");
    const rowVersions=Array.from({length:rows},(_,r)=>list.slice(r*cols,(r+1)*cols).map(x=>x.key+":"+status(x.image)).join(","));
    const info=[list.length+(list.length===1?" escena":" escenas"),
      sum.known?"Total "+review.stamp(sum.total)+(sum.missing?" (faltan "+sum.missing+")":""):"Sin duraciones",
      "✓ "+sum.ok,"✗ "+sum.no,sum.pending+" sin revisar"].join("   ·   ");
    return [
      ui.box({w,h:18,clip:true,help:board.data.title},[ui.text(board.data.title,{size:13,color:"text-strong",truncate:true,w})]),
      ui.text(info,{size:11,color:"text-weak",wrap:true,w,tabular:true}),
      ui.row({w,gap:6,wrap:true},[
        pill("send-review","Enviar revisión al chat",sendAll,{solid:true,help:"Aprobadas, rechazadas, notas y orden"}),
        pill("copy-md","Copiar Markdown",()=>copy("markdown")),
        pill("copy-html","Copiar HTML",()=>copy("html")),
        ...(reordered?[pill("restore-order","Orden original",restore)]:[])]),
      ...(message?[ui.text(message,{size:11,color:"text-weak",wrap:true,w})]:[]),
      ui.virtualList({key:"storyboard-list",w,grow:1,gap:10,count:rows,estimatedRowHeight:rowHeight,version,rowVersions,
        ...(jump===undefined?{}:{scrollToIndex:Math.floor(jump/cols)}),
        rowKey:r=>list[r*cols].key,
        renderRow:r=>ui.row({w,gap:10,align:"start"},list.slice(r*cols,(r+1)*cols).map((x,k)=>card(x,r*cols+k,width,ph,last)))})
    ];
  }
  function viewer(w,h){
    const list=items(),i=list.findIndex(x=>x.key===current),f=list[i],key=current;
    const label=String(i+1).padStart(2,"0")+"  "+f.title;
    const here=()=>board&&board.valid()&&current===key;
    const go=j=>{if(here()&&j>=0&&j<list.length) open(list[j].key);};
    const close=()=>{
      if(!here()) return;
      commit();releaseFull();
      current=null;editing=null;message="";jump=items().findIndex(x=>x.key===key);
      refresh();
      focus("card-"+key);
    };
    function quote(){
      if(!here()) return;
      const range=f.start===undefined?"":clock(f.start)+(f.end===undefined?"":" – "+clock(f.end));
      board.cite(label,["Storyboard: "+board.data.title,"Escena "+label,range,f.image].filter(Boolean).join("\n"));
    }
    function sendNote(){
      if(!here()) return;
      commit();
      const item=items().find(x=>x.key===key);
      if(!item.note){message="Escribí una nota para esta escena.";refresh();return;}
      message=attach("Nota de la escena "+(i+1),review.sceneNote(board.data.title,item,i))?"Nota agregada al mensaje.":"No pude escribir en el chat.";
      refresh();
    }
    const shift=delta=>{if(here()){commit();move(key,delta);}};
    if(!full||full.path!==f.image){
      releaseFull();
      let id=null;
      try{id=images.LoadWorkspace(f.image,{maxSize:2400});}catch(_){}
      if(id!=null) full={id,path:f.image};
    }
    const big=full&&images.State(full.id);
    const image=big&&big.status==="loaded"?full.id:thumb(f.image);
    const meta=image!=null&&images.State(image);
    const narrow=w<520,pw=w-24;
    const footer=narrow?202:130; // the message line is always reserved, so the picture never jumps
    const height=Math.max(60,h-24-38-footer-16);
    const ratio=meta&&meta.width&&meta.height?meta.width/meta.height:9/16;
    const iw=Math.min(pw,height*ratio),ih=Math.min(height,pw/ratio);
    const controls=(k,name,icon,onPress,disabled=false,pin)=>ui.box({
      ...STILL,key:k,role:"button",focusable:!disabled,label:name,help:name,w:36,h:36,radius:9,
      center:true,fill:pin?ui.hex("#18181bee"):"surface-1",hover:disabled?"surface-1":"surface-3",
      ...(pin?{pin}:{}),...(disabled?{}:{onPress})
    },[ui.icon(icon,{...STILL,size:19,color:pin?ui.hex("#ffffff"):disabled?"text-weaker":"text-strong"})]);
    const field=(k,editor,placeholder,fw)=>ui.field({key:k,editor,placeholder,size:"small",w:fw,onSubmit:()=>{if(here()){commit();load(items().find(x=>x.key===key));refresh();focus("return-grid");}}});
    // Centred under the picture: earlier on the left, the decision in the middle, later on the right.
    // Equal widths on both sides, so the middle of the row is the middle of the picture.
    const before=pill("move-before","◀ Mover antes",()=>shift(-1),{disabled:i===0,help:"Mover antes · Mayús+←",w:124});
    const after=pill("move-after","Mover después ▶",()=>shift(1),{disabled:i===list.length-1,help:"Mover después · Mayús+→",w:124});
    const verdict=[
      pill("approve",f.status==="ok"?"✓ Aprobada":"Aprobar",()=>mark(key,"ok"),{on:f.status==="ok"?GREEN:null,help:"Aprobar · A",w:108}),
      pill("reject",f.status==="no"?"✗ Rechazada":"Rechazar",()=>mark(key,"no"),{on:f.status==="no"?RED:null,help:"Rechazar · R",w:108})];
    const centred=(k,children)=>ui.row({key:k,w:pw,gap:6,align:"center",justify:"center"},children);
    const decisions=narrow?[centred("verdict",verdict),centred("order",[before,after])]:[centred("verdict",[before,...verdict,after])];
    const durationLine=[f.start===undefined?null:review.stamp(f.start),f.dur===undefined?"sin duración":review.secondsText(f.dur)].filter(Boolean).join("   ·   ");
    return ui.frame({key:"scene-viewer",w:w,h,pad:12,gap:8,clip:true,
      keys:["ArrowLeft","ArrowRight","Escape","shift+ArrowLeft","shift+ArrowRight","a","r","c"],onKey:e=>{
        const k=String(e.keyName).toLowerCase();
        if(k==="arrowleft") go(i-1);
        else if(k==="arrowright") go(i+1);
        else if(k==="shift+arrowleft") shift(-1);
        else if(k==="shift+arrowright") shift(1);
        else if(k==="a") mark(key,"ok");
        else if(k==="r") mark(key,"no");
        else if(k==="c") quote();
        else if(k==="escape") close();
      }},[
      ui.row({gap:6,align:"center",w:pw,h:38},[
        controls("return-grid","Volver al storyboard · Esc","scene-grid",close),
        ui.col({grow:1,w:0,gap:2,clip:true},[
          text(f.title,13,"text-strong"),
          text((i+1)+" / "+list.length+"   ·   "+durationLine,11,"text-weak")
        ]),
        controls("previous","Escena anterior · ←","scene-prev",()=>go(i-1),i===0),
        controls("next","Escena siguiente · →","scene-next",()=>go(i+1),i===list.length-1)
      ]),
      ui.box({w:pw,h:height,center:true,clip:true},[
        // A new key per scene: another picture size enters in place instead of stretching into it.
        ui.box({...STILL,key:"picture-"+key,w:iw,h:ih,center:true},[
          meta&&meta.status!=="failed"?ui.image({...STILL,image,w:iw,h:ih,fit:"contain",radius:10}):text("Sin imagen"),
          controls("cite-scene","Citar escena "+(i+1)+" en el chat","scene-pencil",quote,false,{right:10,bottom:10})
        ])
      ]),
      ...decisions,
      ui.row({w:pw,gap:6,wrap:true,align:"center"},[
        ...(noteEditor?[field("note-field",noteEditor,"Nota para el agente",narrow?pw:Math.max(120,pw-200))]:[]),
        ...(durEditor?[field("dur-field",durEditor,f.auto===undefined?"Segundos":review.secondsText(f.auto),92)]:[]),
        pill("send-note","Enviar nota",sendNote,{w:96})]),
      ui.box({w:pw,h:14,clip:true},[ui.text(message||" ",{size:11,color:"text-weak",truncate:true,w:pw})]),
      ui.text("← → escena   ·   A aprobar   ·   R rechazar   ·   Mayús+← → mover   ·   C citar   ·   Esc volver",{size:10,color:"text-weaker",wrap:true,textAlign:"center",w:pw})
    ]);
  }
  return {
    // The board on screen: chat, folder, published data. Set on every render, before drawing.
    bind(next){
      board=next;
      if(current!==null&&!items().some(x=>x.key===current)){current=null;editing=null;releaseFull();}
    },
    expanded:()=>current!==null,
    viewer,grid,
    save(){try{commit(true);}catch(_){}},
    reset(){
      try{commit();}catch(_){}
      releaseFull();current=null;editing=null;board=null;message="";jump=undefined;
      for(const id of new Set(Object.values(cache))) if(id!=null) images.Release(id);
      cache={};
    }
  };
};
