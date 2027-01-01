"use strict";
window.BasecampPortfolioOutput=(()=>{
 const ink="#213d52",accent="#315f48",line="#c8d3da",left=36,width=540,bottom=730;
 function clear(){document.getElementById("av-printed-pages")?.remove();}
 window.addEventListener("afterprint",clear);
 function value(cell){
  if(Array.isArray(cell))return cell.map(value).join(" / ");
  return typeof cell==="object"?[cell.text,cell.sub].filter(Boolean).join(" · "):String(cell);
 }
 function layout({title,intro,sections,source}){
  const pages=[];
  let ctx,y;
  const font=(size,bold)=>{ctx.font=(bold?"bold ":"")+size+"px Arial, sans-serif";};
  function text(s,x,top,size=10,bold=false,color=ink){
   font(size,bold);ctx.fillStyle=color;ctx.fillText(s,x,top);
  }
  function rule(top,color=line){
   ctx.fillStyle=color;ctx.fillRect(left,top,width,.65);
  }
  function wrap(s,max,size=10,bold=false){
   font(size,bold);
   const lines=[];let row="";
   for(const word of s.split(/\s+/)){
    const next=row?row+" "+word:word;
    if(ctx.measureText(next).width<=max){row=next;continue;}
    if(row)lines.push(row);row="";
    for(const c of word){
     if(ctx.measureText(row+c).width>max){lines.push(row);row="";}
     row+=c;
    }
   }
   return [...lines,row];
  }
  function page(){
   const canvas=document.createElement("canvas");
   canvas.width=1224;canvas.height=1584;
   ctx=canvas.getContext("2d");ctx.scale(2,2);ctx.fillStyle="white";ctx.fillRect(0,0,612,792);
   pages.push(canvas);text(title,left,42,17,true);y=59;
   for(const row of wrap(intro,width,9)){text(row,left,y,9);y+=12;}
   rule(y,accent);y+=10;
  }
  page();
  for(const section of sections){
   if(section.notes){
    if(y+150>bottom)page();
    text(section.heading,left,y+16,13,true,accent);y+=22;
    for(let i=0;i<5;i++)rule(y+=24);
    continue;
   }
   const {heading,headers,rows,empty,note}=section;
   const sizes={"No.":46,"Started":75,"Completed":78,"Progress":65,"Date":85,"Attended":70,"Absent":60,"Total":50,"Rate":52,"Status":100,"Outstanding codes":145};
   const fixed=headers.map(h=>sizes[h]||0),flex=fixed.filter(n=>!n).length;
   const widths=fixed.map(w=>w||(width-fixed.reduce((a,b)=>a+b,0))/flex);
   const headingHeight=rows.length?44:24;
   function start(continued){
    text(heading+(continued?" (continued)":""),left,y+14,12,true,accent);y+=22;
    if(!rows.length)return;
    let x=left;
    ctx.fillStyle="#edf2f5";ctx.fillRect(x,y,width,19);
    headers.forEach((h,i)=>{text(h,x+4,y+13,9,true);x+=widths[i];});y+=21;
   }
   const wrapped=rows.map(row=>row.map((c,i)=>wrap(value(c),widths[i]-9)));
   const height=cells=>Math.max(...cells.map(c=>c.length))*13+8;
   const notes=note?wrap(note,width,9):[];
   if(y+headingHeight+(notes.length?13:wrapped.length?Math.min(500,height(wrapped[0])):24)>bottom)page();
   start(false);
   for(const s of notes){
    if(y+13>bottom){page();start(true);}
    text(s,left,y+10,9);y+=13;
   }
   if(!rows.length){if(y+22>bottom){page();start(true);}text(empty,left,y+13);y+=22;}
   for(const cells of wrapped){
    if(y+height(cells)>bottom){page();start(true);}
    // A single unusually long set of imported codes can exceed a whole page.
    while(cells.some(c=>c.length)){
     const max=Math.floor((bottom-y-8)/13);
     if(max<=0){page();start(true);continue;}
     let x=left;const h=Math.min(height(cells),max*13+8);
     cells.forEach((lines,i)=>{
      lines.splice(0,max).forEach((s,j)=>text(s,x+4,y+13+j*13));x+=widths[i];
     });
     y+=h;rule(y);
    }
   }
   y+=10;
  }
  pages.forEach((canvas,i)=>{
   ctx=canvas.getContext("2d");rule(741,accent);
   wrap(source,438,8).forEach((s,j)=>text(s,left,755+j*10,8));
   text("Page "+(i+1)+" of "+pages.length,508,755,9,true);
  });
  return pages;
 }
 function render(data,download){
  clear();const pages=layout(data);
  if(download){
   const url=URL.createObjectURL(window.BasecampAnnualPDF.encode(pages)),a=document.createElement("a");
   a.href=url;a.download=data.title.replaceAll(" ","-")+".pdf";document.body.append(a);
   try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }else{
   const area=document.createElement("div");area.id="av-printed-pages";area.append(...pages);document.body.append(area);
   window.print();
  }
 }
 return {render,clear,layout};
})();
