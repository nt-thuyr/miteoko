const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const colors=['#ff65af','#ffc83d','#7ce7ff','#a883ff','#62e6a7','#ff834e'];
const shows={
  exp:[[0,.18,.63],[110,.82,.54],[260,.43,.28],[390,.66,.72]],
  badge:[[0,.15,.54],[90,.85,.49],[210,.33,.26],[330,.7,.23],[480,.83,.7],
    [590,.18,.77],[710,.52,.38]],
  level:[[0,.14,.65],[80,.86,.64],[240,.26,.31],[350,.75,.24],[540,.51,.14],
    [660,.73,.78],[760,.16,.39],[850,.85,.4],[960,.51,.74],[1060,.24,.71],
    [1140,.74,.67],[1240,.5,.25],[1370,.12,.24],[1480,.88,.29]]
};
let frameId=0;

export function playFireworks(kind){
  if(reducedMotion.matches||document.hidden)return;
  const canvas=document.getElementById('fireworks');
  const context=canvas.getContext('2d');
  if(!context)return;
  cancelAnimationFrame(frameId);
  // Reopen after a level dialog so the effect can surround it in the top layer.
  if(!canvas.hidden)canvas.hidePopover?.();
  canvas.hidden=false;
  canvas.showPopover?.();

  const start=performance.now();
  const sparksPerBurst={exp:30,badge:42,level:56}[kind];
  const bursts=shows[kind].map(([delay,x,y],index)=>({
    delay,x,y,
    sparks:Array.from({length:sparksPerBurst},(_,i)=>({
      angle:Math.PI*2*(i+Math.random())/sparksPerBurst,
      distance:.48+Math.random()*.71,
      duration:760+Math.random()*680,
      size:1.2+Math.random()*2,
      color:colors[(index+i%3)%colors.length]
    }))
  }));
  function draw(now){
    const elapsed=now-start;
    if(document.hidden||reducedMotion.matches||elapsed>bursts.at(-1).delay+1440){
      canvas.hidePopover?.();
      canvas.hidden=true;
      return;
    }
    const {width,height}=canvas.getBoundingClientRect();
    const scale=Math.min(window.devicePixelRatio||1,2);
    const pixelWidth=Math.round(width*scale),pixelHeight=Math.round(height*scale);
    if(canvas.width!==pixelWidth||canvas.height!==pixelHeight){
      canvas.width=pixelWidth;canvas.height=pixelHeight;
    }
    context.setTransform(scale,0,0,scale,0,0);
    context.clearRect(0,0,width,height);
    const radius=Math.min(width,height)*(kind==='exp' ? .14 : .21);
    for(const burst of bursts){
      const age=elapsed-burst.delay;
      if(age<0)continue;
      const x=width*burst.x,y=height*burst.y;
      for(const spark of burst.sparks){
        const progress=age/spark.duration;
        if(progress>=1)continue;
        const speed=radius*spark.distance;
        const driftX=Math.cos(spark.angle)*speed,driftY=Math.sin(spark.angle)*speed;
        const travel=1-(1-progress)**3;
        const tail=1-(1-Math.max(0,progress-.105))**3;
        const px=x+driftX*travel,py=y+driftY*travel+86*progress**2;
        context.globalAlpha=Math.min(progress*18,1)*(1-progress);
        context.strokeStyle=spark.color;
        context.lineWidth=spark.size;
        context.lineCap='round';
        context.beginPath();
        context.moveTo(x+driftX*tail,py-driftY*(travel-tail)-14*progress);
        context.lineTo(px,py);
        context.stroke();
        context.fillStyle=spark.color;
        context.fillRect(px-spark.size/2,py-spark.size/2,spark.size*1.5,spark.size*1.5);
      }
    }
    frameId=requestAnimationFrame(draw);
  }
  frameId=requestAnimationFrame(draw);
}
