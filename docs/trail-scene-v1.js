const quiet = matchMedia("(prefers-reduced-motion: reduce)");
const jokes = [
  "Why did the Scout bring a pencil to camp? To draw a map from scratch!",
  "What do you call a bear with no teeth? A gummy bear.",
  "Why was the tent so good at music? It had perfect pitch.",
  "What’s a Scout’s favorite kind of math? Campfire log-arithms.",
  "Why did the compass get promoted? It gave great directions.",
  "How do trees get online? They log in.",
  "Why did the marshmallow cross the trail? To get to the other fireside.",
  "What did one hiking boot say to the other? Stick with me. We’re going places!"
];

export async function walk(signal) {
  const art = new Image();
  art.src = "./trail-walk.webp";
  await art.decode();
  if (signal.aborted) return;
  const canvas = document.createElement("canvas");
  canvas.id = "trail-walker";
  canvas.setAttribute("aria-hidden","true");
  canvas.width = 98;
  canvas.height = 159;
  const ctx = canvas.getContext("2d");
  document.body.append(canvas);
  // Frames in the original sheet have unequal gutters.
  const frames = [[1,92],[94,89],[185,96],[284,96]];
  return new Promise(resolve => {
    let request, last = -100;
    const start = performance.now();
    function finish() {
      cancelAnimationFrame(request);
      canvas.remove();
      resolve();
    }
    signal.addEventListener("abort", finish, {once:true});
    function draw(now) {
      const t = now - start;
      if (t >= (quiet.matches ? 2200 : 15000)) return finish();
      request = requestAnimationFrame(draw);
      if (t-last < 31) return;
      last = t;
      const rest = quiet.matches || (t >= 6200 && t < 8800);
      const step = Math.floor(t / 175) % 4;
      const pose = rest ? 2 : [0,1,3,1][step];
      const [x,w] = frames[pose];
      const progress = rest ? .5 : (t < 6200 ? t : t-2600)/12400;
      canvas.style.transform = 'translateX(calc(' + progress*100 + 'vw - ' + (1-progress)*100 + '%))';
      ctx.clearRect(0,0,98,159);
      const lift = quiet.matches ? 0 : rest ? Math.round(1+Math.sin(t/200)) : (step%2)*3;
      ctx.drawImage(art,x,0,w,155,Math.floor((98-w)/2),4-lift,w,155);
    }
    draw(start);
  });
}

function landscape(w,h) {
  const layer = document.createElement("canvas");
  layer.width=w; layer.height=h;
  const c=layer.getContext("2d");
  let seed=120;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  function box(color,x,y,a,b) {
    c.fillStyle=color;
    c.fillRect(Math.round(x),Math.round(y),a,b);
  }
  for(let i=0;i<6;i++) box(["#080e28","#10193c","#192652","#293969","#54436c","#a36374"][i],0,i*h/10,w,Math.ceil(h/10)+1);
  for(let i=0;i<w*h/380;i++) {
    const x=random()*w,y=random()*h*.46;
    box(i%4?"#8898cd":"#fff8da",x,y,1,1);
    if(i%23===0) { box("#ddeaff",x-1,y,3,1); box("#ddeaff",x,y-1,1,3); }
  }
  for(let y=-10;y<=10;y++){
    const r=Math.floor(Math.sqrt(100-y*y));
    box("#ffefbb",w*.72-r,h*.16+y,2*r+1,1);
    box("#192652",w*.72-r+5,h*.16+y-2,2*r+1,1);
  }
  for(let x=0;x<w;x++){
    const peak=Math.abs(x%90-45);
    box("#262950",x,h*.46-peak*.62,1,Math.ceil(h*.2+peak*.62));
    box("#191f3e",x,h*.54-Math.abs((x+31)%72-36)*.7,1,Math.ceil(h*.15+26));
  }
  box("#101e28",0,h*.61,w,h);
  function pine(x,y,size,shade) {
    box("#19161e",x-2,y-size,4,size);
    for(let i=0;i<size*.84;i++){
      const r=Math.floor(i*.16+(i%(size*.21))*.35);
      box(shade,x-r,y-size+i,2*r+1,1);
      if(i%5===0) box("#1c3940",x-r,y-size+i,r,1);
    }
  }
  for(let x=0;x<w;x+=8) pine(x,h*.63,13+random()*31,"#122936");
  for(let i=0;i<12;i++) pine(i%2?w-random()*w*.25:random()*w*.25,h*.69,38+random()*h*.46,"#081822");
  const mid=Math.round(w/2),floor=Math.round(.82*h);
  for(let y=-30;y<=30;y++){
    const r=Math.round(Math.sqrt(900-y*y)*2.6);
    box(Math.abs(y)<17?"#49302b":"#29252a",mid-r,floor+y,2*r,1);
  }
  for(let i=0;i<w*.8;i++) box(i%2?"#332b27":"#101b23",random()*w,h*(.69+.31*random()),1+Math.floor(random()*4),1);
  for(const side of [-1,1]){
    const x=mid+side*Math.min(72,Math.round(w*.29)),y=Math.round(h*.69);
    for(let j=0;j<26;j++){
      box(side<0?"#bd6534":"#247578",x-j-10,y+j-26,21+j*2,1);
      box(side<0?"#ffb451":"#68aaa0",x-j-side*10,y+j-26,2*j+1,1);
      if(j>5) box("#392434",x-side*10-Math.floor((j-5)*.62),y+j-26,1+2*Math.floor((j-5)*.62),1);
    }
    box("#ffc55e",x-side*10-3,y-8,6,6);
  }
  return layer;
}

export function camp(signal) {
  const dialog=document.createElement("dialog");
  dialog.id="night-trail";
  dialog.setAttribute("aria-label","Night at camp");
  dialog.innerHTML='<canvas aria-hidden="true"></canvas><button type="button" class="leave" aria-label="Close">×</button><button type="button" class="embers" aria-label="Tell a Scout joke"></button><output aria-live="polite"></output>';
  const canvas=dialog.querySelector("canvas"), ctx=canvas.getContext("2d");
  const output=dialog.querySelector("output");
  dialog.querySelector(".embers").onclick=()=>{
    const choices=jokes.filter(j=>j!==output.textContent);
    output.textContent=choices[Math.floor(Math.random()*choices.length)];
  };
  document.body.append(dialog);
  dialog.showModal();
  return new Promise(resolve=>{
    let layer, timer, exit, closing=false;
    const started=performance.now();
    function paint(){
      clearTimeout(timer);
      const t=quiet.matches?0:(performance.now()-started)/1000;
      const scale=Math.max(1,Math.min(dialog.clientWidth,dialog.clientHeight)/200);
      const w=Math.round(dialog.clientWidth/scale),h=Math.round(dialog.clientHeight/scale);
      if(!layer || layer.width!==w || layer.height!==h){
        canvas.width=w; canvas.height=h;
        layer=landscape(w,h);
      }
      ctx.drawImage(layer,0,0);
      const x=Math.round(w/2),y=Math.round(h*.82);
      function block(color,a,b,width,height){
        ctx.fillStyle=color;
        ctx.fillRect(Math.round(a),Math.round(b),width,height);
      }
      const streak=t%11-5;
      if(streak>0 && streak<.8) for(let i=0;i<16;i++)
        block('rgba(255,245,200,'+(1-i/16)+')',w*.24+streak*94-i,h*.07+streak*26-i*.3,2,1);
      for(let i=0;i<9;i++){
        const dy=(t*13+i*6)%54;
        block("rgba(193,190,196,"+(.32-dy/180)+")",x+dy*.25+Math.sin(i+t)*4,y-19-dy,4+i%3,4);
      }
      const glow=ctx.createRadialGradient(x,y,1,x,y,48+3*Math.sin(t*9));
      glow.addColorStop(0,"#ff9a31bf"); glow.addColorStop(1,"#ff741000");
      block(glow,x-52,y-52,104,104);
      for(let i=-3;i<=3;i++) block("#877269",x+i*5-2,y+4-Math.abs(i),5,3);
      for(const s of [-1,1]) for(let i=-12;i<=12;i++) block("#4c2419",x+i,y+i*s*.24-2,1,4);
      for(let i=-2;i<=2;i++){
        const height=24-Math.abs(i)*6+Math.round(4*Math.sin(t*11+i*4));
        for(let j=0;j<height;j++){
          const r=Math.floor(5*(1-j/height));
          block(j<height*.38?"#fff49c":j<height*.72?"#ffae26":"#f65122",x+i*4-r+Math.sin(t*7+j*.23)*1.6,y-3-j,2*r+1,1);
        }
      }
      if(!quiet.matches) timer=setTimeout(paint,80);
    }
    function finish(){
      clearTimeout(timer); clearTimeout(exit);
      window.removeEventListener("resize",paint);
      quiet.removeEventListener("change",paint);
      dialog.close(); dialog.remove(); resolve();
    }
    function close(){
      if(closing) return;
      closing=true;
      dialog.classList.remove("visible");
      exit=setTimeout(finish,quiet.matches?0:330);
    }
    dialog.oncancel=e=>{ e.preventDefault(); close(); };
    dialog.querySelector(".leave").onclick=close;
    signal.addEventListener("abort",finish,{once:true});
    window.addEventListener("resize",paint);
    quiet.addEventListener("change",paint);
    paint();
    dialog.classList.add("visible");
  });
}