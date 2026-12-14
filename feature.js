exports.id="storyboard";
exports.title="Storyboard";
exports.hint="Clic para ampliar · Lápiz para citar en el chat.";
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
exports.create=({get,ui,text,clock})=>{
  const images=get("Images");
  let cache={};
  let index=-1, full=null;
  function releaseFull(){
    if(full!=null && full!==cache[index]) images.Release(full);
    full=null;
  }
  function expanded(){ return index>=0; }
  function viewer({title,frames},{w,h,valid,refresh,cite}){
    const i=index, f=frames[i], label=String(i+1).padStart(2,"0")+"  "+f.title;
    const current=()=>valid() && index===i;
    function go(j){
      if(!current() || j< -1 || j>=frames.length) return;
      releaseFull();
      index=j;
      refresh();
    }
    const previous=()=>{if(i>0) go(i-1);};
    const next=()=>go(i+1);
    const close=()=>go(-1);
    function quote(){
      if(!current()) return;

      const range=f.start===undefined?"":clock(f.start)+(f.end===undefined?"":" – "+clock(f.end));
      cite(label,["Storyboard: "+title,"Escena "+label,range,f.image].filter(Boolean).join("\n"));
    }
    if(full==null){
      try { full=images.LoadWorkspace(f.image,{maxSize:2400}); }
      catch (_) { full=null; }
    }
    const state=full!=null && images.State(full);
    const image=state && state.status==="loaded" ? full : cache[i];
    const meta=image!=null && images.State(image);
    const height=Math.max(60,h-46);
    const ratio=meta && meta.width && meta.height ? meta.width/meta.height : w/height;
    const iw=Math.min(w,height*ratio), ih=Math.min(height,w/ratio);
    const controls=(key,name,icon,onPress,disabled=false,pin)=>ui.box({
      key,role:"button",focusable:!disabled,label:name,help:name,w:36,h:36,radius:9,
      center:true,fill:pin?ui.hex("#18181bee"):"surface-1",hover:disabled?"surface-1":"surface-3",
      ...(pin?{pin}:{}),...(disabled?{}:{onPress})
    },[ui.icon(icon,{size:19,color:pin?ui.hex("#ffffff"):disabled?"text-weaker":"text-strong"})]);
    return ui.frame({key:"scene-viewer",w,h,gap:8,clip:true,
      keys:["ArrowLeft","ArrowRight","Escape"],onKey:e=>{
        if(e.keyName==="ArrowLeft") previous();
        if(e.keyName==="ArrowRight") next();
        if(e.keyName==="Escape") close();
      }},[
      ui.row({gap:6,align:"center",w,h:38},[
        controls("return-grid","Volver al storyboard","scene-grid",close),
        ui.col({grow:1,w:0,gap:2,clip:true},[
          text(f.title,13,"text-strong"),
          text((i+1)+" / "+frames.length+(f.start===undefined?"":"   ·   "+clock(f.start)),11,"text-weak")
        ]),
        controls("previous","Escena anterior","scene-prev",previous,i===0),
        controls("next","Escena siguiente","scene-next",next,i===frames.length-1)
      ]),
      ui.box({w,h:height,center:true,clip:true},[
        ui.box({w:iw,h:ih,center:true},[
          meta && meta.status!=="failed" ? ui.image({image,w:iw,h:ih,fit:"contain"}) : text("Sin imagen"),
          controls("cite-scene","Citar escena "+(i+1)+" en el chat","scene-pencil",quote,false,{right:10,bottom:10})
        ])
      ])
    ]);
  }
  return {expanded,viewer,reset(){
    releaseFull(); index=-1;
    for(const key of Object.keys(cache)) if(cache[key]!=null) images.Release(cache[key]);
    cache={};
  },draw({title,frames},{w,refresh,valid,last}){
    const cols=Math.max(1,Math.floor((w+10)/150)), width=Math.floor((w+10)/cols)-10;
    const rows=[text(title+"   ·   "+frames.length+" escenas",13,"text-strong")];
    let row=[];
    frames.forEach((f,i)=>{
      const label=String(i+1).padStart(2,"0")+"  "+f.title;

      if(!(i in cache)){
        try { cache[i]=images.LoadWorkspace(f.image,{maxSize:500}); }
        catch (_) { cache[i]=null; }
      }
      const image=cache[i];
      const state=image && images.State(image);
      const ratio=state && state.width && state.height ? state.height/state.width : 16/9;
      const size={w:width-12,h:Math.round((width-12)*Math.min(2,ratio))};
      const preview=!state || state.status==="failed" ? ui.box({...size,center:true},[text("Sin imagen")])
        : ui.image({...size,image,fit:"contain"});
      row.push(ui.col({key:"frame-"+i,w:width,pad:6,gap:5,radius:8,role:"button",focusable:true,
        label,help:label+" · Ampliar escena",fill:last===label?"surface-selected":"surface-1",hover:"surface-2",
        onPress:()=>{
          if(!valid() || expanded()) return;
          index=i;
          refresh();
          get("Layout").Focus("return-grid");
        }},
        [preview,text(label,12,"text-strong"),...(f.start!==undefined?[text(clock(f.start),10,"text-weak")]:[])]));
      if(row.length===cols || i===frames.length-1){
        rows.push(ui.row({gap:10,align:"start"},row)); row=[];
      }
    });
    return rows;
  }};
};