"use strict";
// Render the already-authorized calendar to a fixed, local, single-page
// Letter PDF. Android's browser printer cannot reflow or split this page.
// Canvas preserves Unicode, event colors and overlapping date bands without
// external fonts, services, dependencies, or transmission of troop data.
window.BasecampAnnualPDF=(()=>{
 const width=612,height=792,margin=30,resolution=4,inner=width-2*margin;
 const ink="#16131c",white="#ffffff",line="#c7c7c7",purple="#442759",lavender="#ede4f3";
 function prepare(data,textColor){
   const canvas=document.createElement("canvas");
   canvas.width=width*resolution;canvas.height=height*resolution;
   const ctx=canvas.getContext("2d",{alpha:false});
   if(!ctx)throw Error("Canvas unavailable");
   ctx.scale(resolution,resolution);ctx.textBaseline="top";
   function font(size,family,bold){ctx.font=(bold?"bold ":"")+size+"px "+family;}
   function wrap(text,w,size,family,bold=false){
     font(size,family,bold);
     const rows=[];let row="";
     for(const word of String(text).trim().split(/\s+/u)){
       if(!word)continue;
       if(row&&ctx.measureText(row+" "+word).width<=w){row+=" "+word;continue;}
       if(row){rows.push(row);row="";}
       if(ctx.measureText(word).width<=w){row=word;continue;}
       for(const ch of Array.from(word)){
         if(row&&ctx.measureText(row+ch).width>w){rows.push(row);row="";}
         row+=ch;
       }
     }
     if(row)rows.push(row);
     return rows.length?rows:[""];
   }
   function layout(scale,paint=false){
     const sans="Arial, sans-serif",serif='"Times New Roman", serif';
     const f=9*scale,day=8.5*scale,head=9.5*scale,small=8*scale,title=15*scale;
     const leading=f*1.2,smallLeading=small*1.2,gap=8,monthWidth=(inner-gap)/2;
     const dateWidth=monthWidth*.45,agendaWidth=monthWidth-dateWidth-3;
     const headerHeight=head*1.35+2*scale,cellHeight=day*1.23+1*scale;
     const rowGap=4*scale,pad=1.5*scale;
     let y=margin;
     const rect=(x,y,w,h,fill,stroke=null)=>{
       if(!paint)return;
       ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);
       if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=.4;ctx.strokeRect(x,y,w,h);}
     };
     const draw=(rows,x,top,w,size,family,bold,color,leading,center=false)=>{
       if(!paint)return;
       font(size,family,bold);ctx.fillStyle=color;ctx.textAlign=center?"center":"left";
       rows.forEach((s,i)=>ctx.fillText(s,center?x+w/2:x,top+i*leading));
     };
     function block(text,x,top,w,size,family,bold,color,leading,center=false){
       const rows=wrap(text,w,size,family,bold);draw(rows,x,top,w,size,family,bold,color,leading,center);
       return rows.length*leading;
     }
     if(paint)rect(0,0,width,height,white);
     y+=block(data.title,margin,y,inner,title,sans,true,ink,title*1.2,true)+3*scale;
     y+=block(data.warning,margin,y,inner,small,sans,false,"#7c321d",smallLeading,true)+5*scale;
     const days=["Su","M","Tu","W","Th","F","Sa"];
     function month(m,x,top){
       const ax=x+dateWidth+3;
       rect(x,top,dateWidth,headerHeight,purple);rect(ax,top,agendaWidth,headerHeight,lavender);
       draw([m.heading],x,top+(headerHeight-head)/2,dateWidth,head,sans,true,white,head,true);
       draw([m.heading.replace(/ \d{4}$/,"")],ax,top+(headerHeight-head)/2,agendaWidth,head,serif,true,ink,head,true);
       const cw=dateWidth/7;
       for(let n=0;n<49;n++){
         const col=n%7,row=Math.floor(n/7),cell=row?m.days[n-7]:null;
         const cx=x+col*cw,cy=top+headerHeight+row*cellHeight;
         const colors=cell?[...new Set(cell.types.map(k=>data.defs[k]?.color).filter(Boolean))]:[];
         rect(cx,cy,cw,cellHeight,row===0?"#f0f0f0":white,line);
         if(colors.length){
           colors.forEach((color,i)=>rect(cx+i*cw/colors.length,cy,cw/colors.length,cellHeight,color));
           if(paint){ctx.strokeStyle=line;ctx.lineWidth=.4;ctx.strokeRect(cx,cy,cw,cellHeight);}
         }
         const value=row===0?days[col]:cell?String(cell.number):"";
         if(value)draw([value],cx,cy+(cellHeight-day)/2,cw,day,sans,col!==0&&col!==6,colors.length?textColor(colors[0]):ink,day,true);
       }
       let ay=top+headerHeight;
       if(m.meetings.length){
         const def=data.defs.meeting;
         const text=def.label+": "+m.meetings.join(", ");
         const rows=wrap(text,agendaWidth-2*pad,f,serif);
         const h=rows.length*leading+2*pad;
         rect(ax,ay,agendaWidth,h,def.color);
         draw(rows,ax+pad,ay+pad,agendaWidth-2*pad,f,serif,false,textColor(def.color),leading);
         ay+=h;
       }
       for(const e of m.agenda){
         const def=data.defs[e.type],color=textColor(def.color),datesWidth=Math.min(agendaWidth*.32,Math.max(26*scale,18));
         const nameWidth=agendaWidth-datesWidth-3*pad;
         const label=e.title+(e.continuesBefore?" (cont.)":"")+(e.continuesAfter?" →":"");
         const dates=wrap(e.dates,datesWidth-2*pad,f,serif),names=wrap(label,nameWidth,f,serif);
         const h=Math.max(dates.length,names.length)*leading+2*pad;
         rect(ax,ay,agendaWidth,h,def.color);
         draw(dates,ax+pad,ay+pad,datesWidth-2*pad,f,serif,false,color,leading,true);
         draw(names,ax+datesWidth+pad,ay+pad,nameWidth,f,serif,false,color,leading);
         ay+=h;
       }
       return Math.max(top+headerHeight+7*cellHeight,ay);
     }
     for(let i=0;i<6;i++){
       const a=month(data.months[i],margin,y),b=month(data.months[i+6],margin+monthWidth+gap,y);
       y=Math.max(a,b)+rowGap;
     }
     let x=margin,legendHeight=0;
     for(const item of data.legend){
       const rows=wrap(item.label,inner-6*pad,small,sans);
       font(small,sans,false);
       const w=Math.min(inner,Math.max(...rows.map(s=>ctx.measureText(s).width))+4*pad);
       const h=rows.length*smallLeading+2*pad;
       if(x>margin&&x+w>width-margin){y+=legendHeight+2*scale;x=margin;legendHeight=0;}
       rect(x,y,w,h,item.color,line);
       draw(rows,x+2*pad,y+pad,w-4*pad,small,sans,false,textColor(item.color),smallLeading,true);
       x+=w+2*scale;legendHeight=Math.max(legendHeight,h);
     }
     return y+legendHeight;
   }
   if(data.months.length!==12)throw Error("Annual calendar requires twelve months");
   let low=.25,high=1.8;
   const bottom=height-margin-2;
   if(layout(low)>bottom)return null;
   if(layout(high)<=bottom)low=high;
   else for(let i=0;i<14;i++){
     const mid=(low+high)/2;
     if(layout(mid)<=bottom)low=mid;else high=mid;
   }
   layout(low,true);
   return {canvas,fontSize:9*low};
 }
 // Minimal PDF 1.4 container around a high-resolution, locally painted
 // Single calendar or paginated portfolio. Each Letter page is an inert JPEG.
 function encode(canvas){
   const pages=Array.isArray(canvas)?canvas:[canvas],count=pages.length*3+3;
   const encoder=new TextEncoder(),chunks=[],offsets=[0];let length=0;
   function add(s){const b=typeof s==="string"?encoder.encode(s):s;chunks.push(b);length+=b.length;}
   function obj(n,content){offsets[n]=length;add(n+" 0 obj\n"+content+"\nendobj\n");}
   add("%PDF-1.4\n");
   obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
   obj(2,"<< /Type /Pages /Kids ["+pages.map((_,i)=>(3+3*i)+" 0 R").join(" ")+"] /Count "+pages.length+" >>");
   pages.forEach((page,i)=>{
    const id=3+i*3;
    const jpeg=Uint8Array.from(atob(page.toDataURL("image/jpeg",.96).split(",")[1]),c=>c.charCodeAt(0));
    obj(id,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 "+(id+1)+" 0 R >> >> /Contents "+(id+2)+" 0 R >>");
    offsets[id+1]=length;
    add((id+1)+" 0 obj\n<< /Type /XObject /Subtype /Image /Width "+page.width+" /Height "+page.height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n");
    add(jpeg);add("\nendstream\nendobj\n");
    const stream="q\n612 0 0 792 0 0 cm\n/Im0 Do\nQ\n";
    obj(id+2,"<< /Length "+encoder.encode(stream).length+" >>\nstream\n"+stream+"endstream");
   });
   const xref=length;
   add("xref\n0 "+count+"\n0000000000 65535 f \n");
   for(let n=1;n<count;n++)add(String(offsets[n]).padStart(10,"0")+" 00000 n \n");
   add("trailer\n<< /Size "+count+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
   return new Blob(chunks,{type:"application/pdf"});
 }
 function download(canvas,year){
   const url=URL.createObjectURL(encode(canvas)),link=document.createElement("a");
   link.href=url;link.download="BASE-CAMP-Annual-Calendar-"+year+"-"+(year+1)+".pdf";
   link.hidden=true;document.body.append(link);
   try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 }
 function mobile(){
   return document.body.classList.contains("mobile-basecamp")||document.documentElement.dataset.mobilePreview==="true"||
     navigator.userAgentData?.mobile===true||/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||
     (/Macintosh/i.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
 }
 return {prepare,encode,download,mobile};
})();
