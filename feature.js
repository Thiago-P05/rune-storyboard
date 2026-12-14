exports.id="storyboard";
exports.title="Storyboard";
exports.hint="Elegí una escena para citarla en el chat.";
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
  return {reset(){
    for(const key of Object.keys(cache)) if(cache[key]!=null) images.Release(cache[key]);
    cache={};
  },draw({title,frames},{w,cite,last}){
    const cols=Math.max(1,Math.floor((w+10)/150)), width=Math.floor((w+10)/cols)-10;
    const rows=[text(title+"   ·   "+frames.length+" escenas",13,"text-strong")];
    let row=[];
    frames.forEach((f,i)=>{
      const label=String(i+1).padStart(2,"0")+"  "+f.title;
      const range=f.start===undefined?"":clock(f.start)+(f.end===undefined?"":" – "+clock(f.end));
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
        label,help:label+" · Citar en el chat",fill:last===label?"surface-selected":"surface-1",hover:"surface-2",
        onPress:()=>cite(label,["Storyboard: "+title,"Escena "+label,range,f.image].filter(Boolean).join("\n"))},
        [preview,text(label,12,"text-strong"),...(range?[text(clock(f.start),10,"text-weak")]:[])]));
      if(row.length===cols || i===frames.length-1){
        rows.push(ui.row({gap:10,align:"start"},row)); row=[];
      }
    });
    return rows;
  }};
};