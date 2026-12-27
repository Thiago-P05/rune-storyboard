"use strict";
// Pure helpers over a published storyboard and the user's review of it.
const comma=n=>String(Math.round(n*100)/100).replace(".",",");
const secondsText=s=>comma(s)+" s";
// "2,5", "2.5 s" or "1:05" in seconds; null when it isn't a duration.
function seconds(raw){
  const m=/^(?:(\d{1,3}):)?(\d{1,5}(?:[.,]\d{1,3})?)\s*s?$/.exec(String(raw).trim());
  if(!m) return null;
  const v=(m[1]?+m[1]*60:0)+Number(m[2].replace(",","."));
  return v>0&&v<=86400?v:null;
}
function stamp(t){
  const s=Math.round(t),h=Math.floor(s/3600),m=Math.floor(s/60)%60,p=n=>String(n).padStart(2,"0");
  return h?h+":"+p(m)+":"+p(s%60):m+":"+p(s%60);
}
// Frames in the user's order with their status, note and duration. A frame is known by its image,
// so the review survives a new publication that keeps it.
function plan(data,saved){
  const seen={},items=data.frames.map((f,n)=>{
    seen[f.image]=(seen[f.image]||0)+1;
    const key=seen[f.image]>1?f.image+"#"+seen[f.image]:f.image,e=(saved&&saved.items&&saved.items[key])||{};
    const next=data.frames[n+1];
    let auto;
    if(f.start!==undefined&&f.end!==undefined) auto=f.end-f.start;
    else if(f.start!==undefined&&next&&next.start!==undefined&&next.start>f.start) auto=next.start-f.start;
    return {...f,key,n,status:e.status||null,note:e.note||"",own:e.dur,auto,dur:e.dur!==undefined?e.dur:auto};
  });
  const order=saved&&saved.order;
  if(!Array.isArray(order)) return items;
  const at=new Map(order.map((k,i)=>[k,i]));
  return items.slice().sort((a,b)=>(at.has(a.key)?at.get(a.key):order.length+a.n)-(at.has(b.key)?at.get(b.key):order.length+b.n));
}
function totals(items){
  const known=items.filter(x=>x.dur!==undefined),ok=items.filter(x=>x.status==="ok").length,no=items.filter(x=>x.status==="no").length;
  return {total:known.reduce((s,x)=>s+x.dur,0),known:known.length,missing:items.length-known.length,ok,no,pending:items.length-ok-no};
}
const num=i=>String(i+1).padStart(2,"0");
const stateText=s=>s==="ok"?"Aprobada":s==="no"?"Rechazada":"Sin revisar";
function sceneNote(title,item,i){
  return "Nota sobre la escena "+num(i)+" «"+item.title+"» del storyboard «"+title+"» ("+stateText(item.status)+"):\n"+item.note+"\nImagen: "+item.image;
}
function summary(title,items){
  const sum=totals(items),line=(x,i)=>"- "+num(i)+" «"+x.title+"» ("+x.image+")"+(x.own!==undefined?" · duración "+secondsText(x.own):"")+(x.note?": "+x.note:"");
  const group=(name,status,all)=>{
    const rows=items.map((x,i)=>[x,i]).filter(([x])=>x.status===status);
    if(!rows.length) return [];
    if(!all&&rows.every(([x])=>!x.note&&x.own===undefined)) return [name+": "+rows.map(([,i])=>num(i)).join(", ")];
    return [name+":",...rows.map(([x,i])=>line(x,i))];
  };
  return ["Revisión del storyboard «"+title+"»: "+items.length+" escenas, "+sum.ok+" aprobadas, "+sum.no+" rechazadas, "+sum.pending+" sin revisar."+
      (sum.known?" Duración total "+stamp(sum.total)+(sum.missing?" (faltan "+sum.missing+")":"")+".":""),
    ...group("Rechazadas","no",true),...group("Aprobadas","ok"),...group("Sin revisar",null),
    ...(items.some((x,i)=>x.n!==i)?["Nuevo orden propuesto (la numeración de arriba ya lo sigue):",...items.map((x,i)=>num(i)+". "+x.title+" (antes "+num(x.n)+")")]:[])
  ].join("\n");
}
const cell=s=>String(s).replace(/\|/g,"\\|").replace(/\s*\n\s*/g," ");
const url=s=>encodeURI(s).replace(/\(/g,"%28").replace(/\)/g,"%29");
function markdown(title,items){
  const sum=totals(items);
  return ["# "+title,"",items.length+" escenas"+(sum.known?" · total "+stamp(sum.total):""),"",
    "| # | Imagen | Escena | Inicio | Duración | Estado | Nota |","|---|---|---|---|---|---|---|",
    ...items.map((x,i)=>"| "+[num(i),"![]("+url(x.image)+")",cell(x.title),x.start===undefined?"":stamp(x.start),x.dur===undefined?"":secondsText(x.dur),stateText(x.status),cell(x.note)].join(" | ")+" |"),""].join("\n");
}
const esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
function html(title,items){
  const sum=totals(items);
  return ['<!doctype html><meta charset="utf-8"><title>'+esc(title)+"</title>",
    "<style>body{font:14px system-ui,sans-serif;margin:24px}ol{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px;padding:0;list-style:none}img{width:100%;border-radius:8px}small{color:#666}</style>",
    "<h1>"+esc(title)+"</h1><p>"+items.length+" escenas"+(sum.known?" · total "+stamp(sum.total):"")+"</p><ol>",
    ...items.map((x,i)=>'<li><img src="'+esc(url(x.image))+'" alt=""><b>'+num(i)+" "+esc(x.title)+"</b><br><small>"+
      esc([x.start===undefined?"":stamp(x.start),x.dur===undefined?"":secondsText(x.dur),stateText(x.status)].filter(Boolean).join(" · "))+"</small>"+(x.note?"<p>"+esc(x.note)+"</p>":"")+"</li>"),
    "</ol>",""].join("\n");
}
Object.assign(exports,{plan,totals,summary,sceneNote,markdown,html,seconds,secondsText,stamp});
