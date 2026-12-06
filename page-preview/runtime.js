/* Scales every design-pixel canvas ([data-fit] > .fit-in) to the width its
   stage actually gets. --w is the canvas width in Figma pixels. */
(function () {
  'use strict';

  var stages = Array.prototype.slice.call(document.querySelectorAll('[data-fit]'));
  if (!stages.length) return;

  function fit(el) {
    var w = parseFloat(getComputedStyle(el).getPropertyValue('--w'));
    if (!w) return;
    el.style.setProperty('--s', el.clientWidth / w);
  }

  if (typeof ResizeObserver === 'function') {
    var ro = new ResizeObserver(function (entries) {
      entries.forEach(function (entry) { fit(entry.target); });
    });
    stages.forEach(function (el) { ro.observe(el); });
  } else {
    var run = function () { stages.forEach(fit); };
    run();
    window.addEventListener('resize', run);
  }

  stages.forEach(fit);


})();

/* Inertia scrolling — eases the real scroll position, so the scrollbar,
   anchor links and the footer's scroll-driven parallax all keep working. */
(function () {
  'use strict';

  if (document.body.dataset.page) return; // Separate pages use native scrolling.

  // WebKit already supplies trackpad momentum. Driving scrollTo on every
  // wheel frame makes native scrolling wait for the artwork renderer.
  var webkit = /AppleWebKit/.test(navigator.userAgent) &&
    !/(Chrome|Chromium|Edg|OPR|Android)/.test(navigator.userAgent);
  var smoothPage = !webkit && !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
    !window.matchMedia('(pointer: coarse)').matches;
  var workSection = document.querySelector('.works');

  /* Fraction of the remaining distance covered per 60Hz frame.
     Higher = snappier, lower = longer glide. Below about 0.18 the trailing
     lag starts reading as lag rather than smoothness. */
  var EASE = 0.26;

  var target = window.scrollY;
  var current = target;
  var raf = null;
  var last = 0;

  function limit() {
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }

  /* 'instant' matters: html sets scroll-behavior: smooth for anchor links, and
     without it every frame of the glide would itself get smooth-scrolled. */
  function put(y) {
    window.scrollTo({ top: y, behavior: 'instant' });
  }

  function stopAtGallery(from, to) {
    if (!workSection) return to;
    var box = workSection.getBoundingClientRect();
    var center = window.scrollY + box.top + (box.height - window.innerHeight) / 2;
    // A large wheel gesture must not carry the page past the handoff point.
    if ((from < center - 1 && to >= center) || (from > center + 1 && to <= center)) return center;
    return to;
  }

  function loop(now) {
    if(document.querySelector('.project-preview[open]')){raf=null;last=0;return;}
    /* Normalise to a 60Hz step so the glide feels identical on a 120Hz
       display instead of settling twice as fast. */
    var dt = last ? Math.min(now - last, 50) : 16.67;
    last = now;
    var k = 1 - Math.pow(1 - EASE, dt / 16.67);

    current += (target - current) * k;
    if (Math.abs(target - current) < 0.5) {
      current = target;
      put(current);
      raf = null;
      last = 0;
      return;
    }
    put(current);
    raf = window.requestAnimationFrame(loop);
  }

  // Safari only needs a cancellable listener at the gallery handoff, not on
  // the whole page. Everywhere else can use its asynchronous native scroll.
  (webkit && workSection ? workSection : window).addEventListener('wheel', function (e) {
    if(document.querySelector('.project-preview[open]'))return;
    if(window.innerWidth<=860)return;
    if (e.ctrlKey || e.defaultPrevented) return;   // leave pinch-zoom alone
    // deltaMode: 0 = px, 1 = lines, 2 = pages
    var d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1);
    if (!d) return;
    if (!smoothPage) {
      var destination = window.scrollY + d;
      var stopped = stopAtGallery(window.scrollY, destination);
      if (stopped !== destination) { e.preventDefault(); put(stopped); }
      return;
    }
    e.preventDefault();

    if (raf === null) {          // idle: resync to wherever the page actually is
      current = window.scrollY;
      target = current;
      last = 0;
    }
    target = Math.max(0, Math.min(stopAtGallery(current, target + d), limit()));
    if (raf === null) raf = window.requestAnimationFrame(loop);
  }, { passive: false });   // preventDefault needs a non-passive listener

  window.addEventListener('resize', function () {
    target = Math.min(target, limit());
  });
  document.addEventListener('click', function (event) {
    // Let anchor navigation take over from any remaining wheel momentum.
    if (!event.target.closest('a[href^="#"]')) return;
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null; last = 0;
    target = current = window.scrollY;
  });
})();
/* Infinite landscape gallery: 3:2 cards, 35-degree perspective, and a
   shared depth wave. */
(function () {
  'use strict';
  var section=document.querySelector('.works'), reel=section&&section.querySelector('.project-reel');
  if(!reel)return;
  var projects=Array.from(reel.querySelectorAll('.project-card'));
  var count=projects.length, caption=section.querySelector('.project-caption');
  var title=caption.querySelector('.project-caption__title'), dialog=document.querySelector('.project-preview');
  var description=caption.querySelector('.project-caption__description');
  var reduced=matchMedia('(prefers-reduced-motion: reduce)');
  var coarse=matchMedia('(pointer: coarse)');
  var progress=0,target=0,velocity=0,speed=0,last=0,frame=0,visible=false;
  var width=1,height=1,active=-1,drag=null;
  var enteredAt=null,render=null,needsPaint=true,freeScroll=false,lastInput=0,wheelGesture=null;
  var paperCanvas=null,projectView=null,workPreviews=null,paintPreviews=null,hoveredProject=-1,previewInView=false;
  var cardWidth=1.05,cardHeight=.7,cardPitch=1.25,cardScale=1,cardLift=0;
  var viewStage=dialog.querySelector('.project-preview__stage');
  var viewPaper=dialog.querySelector('.project-preview__paper');
  var viewContent=dialog.querySelector('.project-preview__content');
  var viewSubtitle=dialog.querySelector('.project-preview__subtitle');
  var viewIntro=dialog.querySelector('.project-preview__case-intro');
  var viewStory=dialog.querySelector('.project-preview__story');
  var viewClose=dialog.querySelector('.project-preview__close');
  var fov=1/Math.tan(35*Math.PI/360), bounds,projected=[];
  function mod(n,m){return ((n%m)+m)%m;}
  function clamp(n,a,b){return Math.max(a,Math.min(b,n));}
  function wake(){needsPaint=true;if(!frame&&(visible||projectView)&&!document.hidden)frame=requestAnimationFrame(tick);}
  function measure(){
    var previousWidth=width,previousHeight=height;
    bounds=reel.getBoundingClientRect();width=reel.clientWidth;height=reel.clientHeight;
    cardPitch=width<=860?1.12:1.25;
    // Keep the full landscape card visible on narrow screens.
    var naturalWidth=height*.5*fov/2.6*cardWidth;
    cardScale=width<=860?Math.min(width*.86,560)/naturalWidth:Math.min(1,width*.76/naturalWidth);
    cardLift=width<=860?height*.03:0;
    var card=screenCard(0);
    section.style.setProperty('--card-bottom',(card.y+card.h/2)+'px');
    if(projectView){
      if(previousWidth!==width||previousHeight!==height){
        section.scrollIntoView({behavior:'instant',block:'start'});
        bounds=reel.getBoundingClientRect();projectView.origin=bounds.top;
      }
      projectView.mobile=width<900||(Math.min(width,height)<1200&&width<height);
      dialog.classList.toggle('is-mobile',projectView.mobile);
      viewStage.style.height=height+'px';
    }
    previewVisibility();wake();
  }
  function select(){
    var index=mod(Math.round(progress),count);
    if(index!==active){
      active=index;title.textContent=projects[index].querySelector('h2').textContent;
      description.textContent=projects[index].dataset.description;
      caption.setAttribute('aria-label','Open '+title.textContent);
      reel.setAttribute('aria-label','Project gallery. '+title.textContent+'. Scroll or drag to browse. Arrow keys change project; Enter opens it.');
      projects.forEach(function(p,i){p.setAttribute('aria-current',i===index?'true':'false');});
    }
    caption.classList.toggle('is-settled',!projectView&&Math.abs(target-progress)<.045&&Math.abs(progress-Math.round(progress))<.05&&!drag);
  }
  function tick(now){
    frame=0;if((!visible&&!projectView)||document.hidden){last=0;return;}
    var dt=last?Math.min(50,now-last)/16.67:1;last=now;
    velocity=target-progress;
    // Wait for the wheel's momentum to finish before centering a card.
    // A deliberate short gesture must not be pulled back to its starting card.
    var settling=false;
    if(freeScroll&&!drag&&now-lastInput>220&&Math.abs(velocity)<(coarse.matches?.06:.03)){
      var destination=Math.round(target);
      if(wheelGesture&&Math.abs(wheelGesture.distance)>.12&&destination===wheelGesture.start){
        destination+=Math.sign(wheelGesture.distance);
      }
      target=destination;velocity=target-progress;freeScroll=false;settling=true;wheelGesture=null;
    }
    speed+=(Math.abs(velocity)-speed)*(1-Math.pow(.88,dt));
    var ease=reduced.matches?1:1-Math.pow(settling?.9:.86,dt);
    progress+=velocity*ease;
    if(Math.abs(target-progress)<.0001)progress=target;
    // Rebase only by complete project cycles; no visual position changes.
    if(Math.abs(progress)>count*10000){var cycles=Math.trunc(progress/count)*count;progress-=cycles;target-=cycles;}
    select();
    var intro=reduced.matches||enteredAt===null?0:1-clamp((now-enteredAt)/650,0,1);
    intro=intro<.5?8*Math.pow(intro,4):1-Math.pow(-2*intro+2,4)/2;
    var movingView=projectView&&updateProject(now);
    var movingPreview=paintPreviews&&paintPreviews(now,intro);
    if(render)render(projectView?0:intro);
    else fallback();
    if(projectView&&!render)fallbackProject();
    needsPaint=false;
    if(movingView||movingPreview||freeScroll||Math.abs(target-progress)>.0001||speed>.001||intro>0)wake();
    else last=0;
  }
  function screenCard(offset){
    var center=offset*cardPitch*cardScale;
    var z=.4*Math.max(0,1-center*center),distance=3-z;
    var pixel=height*.5*fov/distance;
    return {x:width*.5+center*pixel,y:height*.5-.05*pixel-cardLift,w:cardWidth*cardScale*pixel,h:cardHeight*cardScale*pixel};
  }
  function previewVisibility(){
    var row=screenCard(0),top=reel.getBoundingClientRect().top;
    var inView=top+row.y-row.h*.35>=0&&top+row.y+row.h*.35<=window.innerHeight;
    if(inView!==previewInView){
      previewInView=inView;
      if(!inView&&workPreviews)workPreviews.pause();
      wake();
    }
  }
  function fallback(){
    projects.forEach(function(card,i){
      var offset=mod(i-progress+count/2,count)-count/2,b=screenCard(offset);
      card.style.width=b.w+'px';card.style.height=b.h+'px';
      card.style.transform='translate3d('+(b.x-b.w/2)+'px,'+(b.y-b.h/2)+'px,0)';
    });
  }
  function go(delta){freeScroll=false;wheelGesture=null;target=Math.round(target)+delta;wake();}
  function centerOffset(){
    var box=section.getBoundingClientRect();
    return box.top+(box.height-window.innerHeight)/2;
  }
  section.addEventListener('wheel',function(event){
    if(event.ctrlKey||projectView)return;
    // Only the card row captures the wheel; the surrounding space scrolls
    // the page. Use the full row band so gaps between moving cards stay steady.
    var box=reel.getBoundingClientRect(),row=screenCard(0);
    var y=event.clientY-box.top;
    if(y<row.y-row.h/2||y>row.y+row.h/2||
      event.clientX<box.left||event.clientX>box.right)return;
    var horizontal=Math.abs(event.deltaX)>Math.abs(event.deltaY);
    if(width<=860&&!horizontal)return;
    if(!horizontal&&Math.abs(centerOffset())>2)return;
    var delta=horizontal?event.deltaX:event.deltaY;
    delta*=event.deltaMode===1?16:event.deltaMode===2?height:1;
    if(!delta)return;
    event.preventDefault();
    var now=performance.now();
    if(!wheelGesture||now-lastInput>260)wheelGesture={start:Math.round(target),distance:0};
    // Match wheel travel to the visible card spacing on every screen size.
    var pixelsPerCard=clamp(row.w*cardPitch/cardWidth,280,600);
    var step=delta*1.1/pixelsPerCard;
    target+=step;wheelGesture.distance+=step;
    freeScroll=true;lastInput=now;wake();
  },{passive:false});
  function projectAt(clientX,clientY){
    bounds=reel.getBoundingClientRect();var x=clientX-bounds.left,y=clientY-bounds.top;
    var nearest=Math.round(progress),best=null;
    for(var i=nearest-3;i<=nearest+3;i++){
      var b=screenCard(i-progress);
      if(Math.abs(x-b.x)<b.w*.5&&Math.abs(y-b.y)<b.h*.5&&(!best||Math.abs(i-progress)<Math.abs(best.virtual-progress)))best={virtual:i,index:mod(i,count),box:b};
    }
    return best;
  }
  reel.addEventListener('pointerdown',function(event){
    if(event.button!==0)return;
    freeScroll=false;wheelGesture=null;target=progress;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,lastX:event.clientX,moved:0,startIndex:Math.round(progress),touch:event.pointerType!=='mouse',horizontal:event.pointerType==='mouse'};
    if(!drag.touch){reel.setPointerCapture(event.pointerId);event.preventDefault();reel.focus({preventScroll:true});}
    reel.classList.add('is-dragging');wake();
  });
  reel.addEventListener('pointermove',function(event){
    var card=projectAt(event.clientX,event.clientY);
    reel.classList.toggle('is-over-card',!!card);
    var hoverIndex=card?card.index:-1;
    if(hoverIndex!==hoveredProject){
      hoveredProject=hoverIndex;
      if(!drag&&hoverIndex===active&&workPreviews){workPreviews.replay(active);wake();}
    }
    if(drag&&drag.id===event.pointerId){
      var dx=event.clientX-drag.x,dy=event.clientY-drag.y;
      drag.moved=Math.max(drag.moved,Math.hypot(dx,dy));
      if(drag.touch&&!drag.horizontal&&Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy)*1.2){drag.horizontal=true;reel.setPointerCapture(event.pointerId);}
      if(drag.horizontal){
        var travel=drag.touch?screenCard(0).w*cardPitch/cardWidth:140;
        target-=(event.clientX-drag.lastX)/travel;lastInput=performance.now();wake();
      }
      drag.lastX=event.clientX;
    }
  },{passive:true});
  function endDrag(event){
    if(!drag||drag.id!==event.pointerId)return;
    var before=drag;drag=null;reel.classList.remove('is-dragging');
    if(reel.hasPointerCapture(event.pointerId))reel.releasePointerCapture(event.pointerId);
    if(event.type==='pointerup'&&before.moved<8){
      var card=projectAt(event.clientX,event.clientY);
      if(card){
        if(card.index===active&&Math.abs(target-progress)<.1)openProject(card.index);
        else target=card.virtual;
      }
    }
    if(before.touch&&before.horizontal&&event.type==='pointerup'&&before.moved>=24){
      target=Math.round(target);
      if(target===before.startIndex)target+=Math.sign(before.x-event.clientX);
    }
    freeScroll=!projectView&&Math.abs(target-Math.round(target))>.0001;lastInput=performance.now();wake();
  }
  reel.addEventListener('pointerup',endDrag);reel.addEventListener('pointercancel',endDrag);reel.addEventListener('lostpointercapture',endDrag);
  reel.addEventListener('pointerleave',function(){hoveredProject=-1;reel.classList.remove('is-over-card');});
  reel.addEventListener('focus',function(){if(workPreviews){workPreviews.replay(active);wake();}});
  reel.addEventListener('keydown',function(event){
    if(event.key==='ArrowRight'){event.preventDefault();go(1);}
    else if(event.key==='ArrowLeft'){event.preventDefault();go(-1);}
    else if(event.key==='Home'){event.preventDefault();freeScroll=false;wheelGesture=null;target=Math.round(target/count)*count;wake();}
    else if(event.key==='End'){event.preventDefault();freeScroll=false;wheelGesture=null;target=Math.round(target/count)*count+count-1;wake();}
    else if(event.key==='Enter'){event.preventDefault();openProject(active);}
  });
  caption.addEventListener('click',function(){openProject(active);});
  projects.forEach(function(card,i){card.addEventListener('click',function(){if(!render)openProject(i);});});
  function openProject(index,replaceHistory){
    if(index<0||index>=count)return;
    var articleUrl=projects[index].dataset.url;
    if(articleUrl){
      if(replaceHistory)window.location.replace(articleUrl);
      else window.location.assign(articleUrl);
      return;
    }
    if(!dialog||dialog.open)return;
    freeScroll=false;wheelGesture=null;
    target=progress=Math.round(progress);speed=0;
    var virtual=target+mod(index-mod(target,count)+count/2,count)-count/2;
    target=progress=virtual;
    var source=projects[index].querySelector('img');
    var cover=dialog.querySelector('.project-preview__mobile-image img');
    cover.src=source.src;cover.alt=source.alt;
    var caseId=projects[index].dataset.case;
    var caseTemplate=caseId&&document.getElementById('case-'+caseId);
    viewIntro.replaceChildren();viewStory.replaceChildren();
    viewIntro.hidden=viewStory.hidden=!caseTemplate;
    dialog.classList.toggle('has-case-study',!!caseTemplate);
    if(caseTemplate){
      var story=caseTemplate.content.cloneNode(true);
      viewIntro.appendChild(story.querySelector('.case-intro'));
      viewStory.appendChild(story.querySelector('.case-study'));
      var caseUrl=new URL(window.location.href);caseUrl.searchParams.set('project',caseId);
      history.replaceState(history.state,'',caseUrl);
    }
    var label=projects[index].querySelector('h2').textContent,parts=label.split(' — ');
    var heading=dialog.querySelector('h2');heading.textContent='';heading.setAttribute('aria-label',label);
    heading.classList.toggle('has-long-word',parts[0].split(' ').some(function(word){return word.length>=10;}));
    parts[0].split(' ').forEach(function(word,i){
      if(i)heading.appendChild(document.createTextNode(' '));
      var group=document.createElement('span');group.setAttribute('aria-hidden','true');
      Array.from(word).forEach(function(letter){var span=document.createElement('span');span.dataset.letter='';span.textContent=letter;group.appendChild(span);});
      heading.appendChild(group);
    });
    viewSubtitle.textContent=projects[index].dataset.description;
    dialog.style.setProperty('--project-paper',projects[index].dataset.paper);
    dialog.style.setProperty('--project-accent',projects[index].dataset.panel||projects[index].dataset.paper);
    dialog.style.setProperty('--project-pattern-y',-window.scrollY+'px');
    projectView={index:index,virtual:virtual,phase:'opening',start:performance.now(),origin:reel.getBoundingClientRect().top,
      motion:{snap:0,scale:1,bump:1,fold:0,drop:0,panel:0,content:0},letters:Array.from(heading.querySelectorAll('[data-letter]')),fallbacks:[]};
    if(paperCanvas&&render)viewStage.appendChild(paperCanvas);
    else projects.forEach(function(card,i){var clone=card.cloneNode(true);clone.removeAttribute('id');clone.style.opacity='1';clone.setAttribute('aria-hidden','true');viewStage.appendChild(clone);projectView.fallbacks.push(clone);});
    dialog.dataset.state='opening';dialog.scrollTop=0;
    document.documentElement.classList.add('project-is-open');
    measure();updateProject(performance.now());
    dialog.showModal();
    viewClose.focus({preventScroll:true});wake();
  }
  function cubicOut(t){return 1-Math.pow(1-t,3);}
  function inOut(t,p){return t<.5?Math.pow(2*t,p)/2:1-Math.pow(2*(1-t),p)/2;}
  function expoOut(t){return t===1?1:1-Math.pow(2,-10*t);}
  // Elastic.out(.9,.9), the reference's gentle overshoot and settling curve.
  function paperEase(t){return t===0||t===1?t:1+Math.pow(2,-10*t)*Math.sin((t-.25)*Math.PI*2);}
  function segment(t,delay,duration){return clamp((t-delay)/duration,0,1);}
  function updateProject(now){
    var view=projectView,m=view.motion,t=(now-view.start)/1000;
    if(reduced.matches)t=3;
    if(view.phase==='closing'){
      var from=view.from;
      m.snap=from.snap*(1-cubicOut(segment(t,0,.7)));
      m.scale=1+(from.scale-1)*(1-cubicOut(segment(t,0,.7)));
      m.bump=from.bump+(1-from.bump)*expoOut(segment(t,.4,2));
      m.fold=from.fold*(1-inOut(segment(t,0,1.1),4));
      m.drop=from.drop*(1-inOut(segment(t,0,1.3),4));
      m.panel=from.panel*(1-Math.pow(segment(t,0,.3),3));
      m.content=from.content*(1-cubicOut(segment(t,0,.3)));
    }else{
      m.snap=paperEase(segment(t,.5,1.4));
      m.scale=1+.25*m.snap;
      m.bump=1-expoOut(segment(t,.4,2));
      m.fold=inOut(segment(t,0,.5),3);
      m.drop=inOut(segment(t,0,1.3),4);
      m.panel=cubicOut(segment(t,.7,.4));
      m.content=cubicOut(segment(t,view.mobile?.55:.35,.6));
    }
    viewStage.style.transform='translateY('+(view.origin*(1-clamp(m.snap,0,1)))+'px)';
    viewPaper.style.transform='scaleX('+m.panel+')';
    viewContent.style.opacity=m.content;
    viewSubtitle.style.opacity=view.phase==='closing'?m.content:cubicOut(segment(t,.7,.7));
    view.letters.forEach(function(letter,i){
      var p=view.phase==='closing'?m.content:cubicOut(segment(t,.48+i*.024,.65));
      letter.style.opacity=p;letter.style.transform='translateY('+((1-p)*30)+'px) rotate('+((1-p)*8)+'deg)';
    });
    if(t>=2.4){
      if(view.phase==='closing'){dialog.close();restoreGallery();return false;}
      view.phase='open';dialog.dataset.state='open';return false;
    }
    return true;
  }
  function closeProject(){
    if(!projectView||projectView.phase==='closing')return;
    updateProject(performance.now());
    projectView.from=Object.assign({},projectView.motion);projectView.phase='closing';projectView.start=performance.now();
    dialog.dataset.state='closing';dialog.scrollTop=0;wake();
  }
  function restoreGallery(){
    if(!projectView)return;
    if(paperCanvas&&paperCanvas.parentNode===viewStage)reel.appendChild(paperCanvas);
    projectView.fallbacks.forEach(function(card){card.remove();});projectView=null;
    document.documentElement.classList.remove('project-is-open');
    dialog.removeAttribute('data-state');viewStage.style.transform='';
    var caseUrl=new URL(window.location.href);
    if(caseUrl.searchParams.has('project')){caseUrl.searchParams.delete('project');history.replaceState(history.state,'',caseUrl);}
    enteredAt=null;measure();select();reel.focus({preventScroll:true});wake();
  }
  function fallbackProject(){
    var view=projectView,m=view.motion,pixel=height*.5*fov/3;
    view.fallbacks.forEach(function(card,i){
      var selected=i===view.index,offset=mod(i-progress+count/2,count)-count/2;
      var b=screenCard(offset),scale=selected&&!view.mobile?m.scale:1;
      var x=selected&&!view.mobile?b.x+(height*.78125/2-b.x)*m.snap:b.x;
      var fold=selected&&!view.mobile?0:m.fold;
      card.style.width=b.w*scale+'px';card.style.height=b.h*scale+'px';
      card.style.clipPath='inset(0 0 '+fold*100+'% 0)';
      card.style.transform='translate('+(x-b.w*scale/2)+'px,'+(b.y-b.h*scale/2+(selected&&view.mobile?-6:7)*pixel*m.drop*(selected&&!view.mobile?0:1))+'px)';
    });
  }
  viewClose.addEventListener('click',closeProject);
  dialog.addEventListener('click',function(event){
    if(event.target.closest('[data-case-close]'))closeProject();
    if(event.target.closest('[data-case-read]')){
      event.preventDefault();
      if(projectView&&projectView.phase==='open'){
        dialog.scrollTo({top:viewStory.offsetTop,behavior:reduced.matches?'instant':'smooth'});
        viewStory.querySelector('.case-study').focus({preventScroll:true});
      }
    }
  });
  dialog.addEventListener('cancel',function(event){event.preventDefault();closeProject();});
  dialog.addEventListener('close',restoreGallery);
  function build(){
    var canvas=document.createElement('canvas');canvas.className='project-canvas';canvas.setAttribute('aria-hidden','true');reel.appendChild(canvas);
    paperCanvas=canvas;
    var gl=canvas.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:false});
    if(!gl){canvas.remove();return;}
    canvas.addEventListener('webglcontextlost',function(event){event.preventDefault();render=null;paintPreviews=null;if(workPreviews)workPreviews.pause();section.classList.remove('has-paper');wake();});
    canvas.addEventListener('webglcontextrestored',function(){canvas.remove();build();});
    try{
      var precision=gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER,gl.HIGH_FLOAT).precision?'highp':'mediump';
      var vertex=`precision ${precision} float;
        attribute vec2 a_uv;
        uniform vec2 u_view,u_size;
        uniform float u_center,u_index,u_speed,u_fold,u_motion,u_scale,u_snap,u_bump,u_y,u_openX;
        varying vec2 v_uv;
        void main(){
          v_uv=a_uv;
          float enlarge=1.0+min(u_speed/10.0,.185)*u_motion;
          vec2 size=u_size*enlarge*u_scale;
          vec2 local=vec2(a_uv.x-.5,.5-a_uv.y);
          float workX=u_openX*u_snap;
          float worldX=u_center+workX+local.x*size.x;
          float mapped=clamp((worldX+1.0)*.5,0.0,1.0);
          float z=(4.0*mapped*(1.0-mapped)*.4+max(-u_speed*.7,-.1))*u_motion*u_bump;
          z-=sin((1.0-a_uv.y)*10.0+u_index)*.01*u_motion*u_bump;
          local.y-=cos(a_uv.x*10.0+u_index+100.0)*.0035*u_motion*u_bump;
          z+=u_fold*.4;
          float roll=cos(a_uv.x*.4+(1.0-a_uv.y)*6.283185+u_index*.05);
          z-=roll*.15*u_fold;local.y-=roll*.35*u_fold;
          float y=.05+local.y*size.y+u_y;
          float distance=3.0-z;
          float lens=3.1715948;
          gl_Position=vec4(worldX*lens/(u_view.x/u_view.y),y*lens,0.0,distance);
        }`;
      var fragment=`precision ${precision} float;
        uniform sampler2D u_map;
        uniform float u_fold;
        varying vec2 v_uv;
        void main(){
          vec4 ink=texture2D(u_map,clamp(v_uv,.001,.999));
          if((1.0-v_uv.y)-v_uv.x*.04*u_fold<u_fold)discard;
          vec2 edge=smoothstep(vec2(0.0),vec2(.008),v_uv)*smoothstep(vec2(0.0),vec2(.008),1.0-v_uv);
          gl_FragColor=vec4(ink.rgb,ink.a*edge.x*edge.y);
        }`;
      function compile(type,source){var sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh));return sh;}
      var program=gl.createProgram();gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program));gl.useProgram(program);
      var vertices=[],indices=[],segments=40;
      for(var row=0;row<=segments;row++)for(var col=0;col<=segments;col++)vertices.push(col/segments,row/segments);
      for(var row=0;row<segments;row++)for(var col=0;col<segments;col++){var a=row*(segments+1)+col,b=a+segments+1;indices.push(a,b,a+1,a+1,b,b+1);}
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
      var attr=gl.getAttribLocation(program,'a_uv');gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);
      var uniforms={};['u_view','u_size','u_center','u_index','u_speed','u_fold','u_motion','u_map','u_scale','u_snap','u_bump','u_y','u_openX'].forEach(function(name){uniforms[name]=gl.getUniformLocation(program,name);});
      function load(src){return new Promise(function(resolve,reject){var image=new Image();image.onload=function(){resolve(image);};image.onerror=reject;image.src=src;});}
      function texture(image){var t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);return t;}
      Promise.all(projects.map(function(p){return load(p.querySelector('img').src);})).then(async function(images){
        if(gl.isContextLost())return;
        workPreviews=await window.createWorkPreviews(projects,images);
        if(gl.isContextLost())return;
        var maps=workPreviews.pages.map(texture);
        paintPreviews=function(now,intro){
          var update=workPreviews.update(now,{
            index:active,enabled:visible&&previewInView&&!projectView&&!document.hidden,reduced:reduced.matches,
            ready:intro===0&&!drag&&!freeScroll&&Math.abs(target-progress)<.015&&Math.abs(progress-Math.round(progress))<.02
          });
          update.dirty.forEach(function(index){
            gl.bindTexture(gl.TEXTURE_2D,maps[index]);
            gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,workPreviews.pages[index]);
          });
          return update.running;
        };
        gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
        render=function(fold){
          // Cap the full-screen buffer on Retina displays without changing
          // the source textures or the geometry of the wave.
          var dpr=Math.min(devicePixelRatio||1,2,Math.sqrt(2000000/(width*height)));
          var cw=Math.max(1,Math.round(width*dpr)),ch=Math.max(1,Math.round(height*dpr));
          if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
          gl.viewport(0,0,cw,ch);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.useProgram(program);
          gl.uniform2f(uniforms.u_view,width,height);gl.uniform1f(uniforms.u_speed,speed);gl.uniform1f(uniforms.u_motion,reduced.matches?0:1);
          gl.uniform2f(uniforms.u_size,cardWidth*cardScale,cardHeight*cardScale);
          gl.uniform1f(uniforms.u_openX,(height*.78125/2-width/2)*6/(height*fov));
          gl.uniform1f(uniforms.u_fold,fold);gl.uniform1i(uniforms.u_map,0);
          var nearest=Math.round(progress),range=Math.ceil(width/(height*fov/6*cardPitch*cardScale))+2;
          for(var i=nearest-range;i<=nearest+range;i++){
            var view=projectView,m=view&&view.motion,chosen=view&&i===view.virtual;
            var box=screenCard(i-progress);
            if(!chosen&&(box.x+box.w*.7<0||box.x-box.w*.7>width))continue;
            var chosenDesktop=chosen&&!view.mobile;
            var cardFold=view?(chosenDesktop?0:m.fold):fold;
            if(cardFold>=.999)continue;
            gl.uniform1f(uniforms.u_fold,cardFold);
            gl.uniform1f(uniforms.u_scale,chosenDesktop?m.scale:1);
            gl.uniform1f(uniforms.u_snap,chosenDesktop?m.snap:0);
            gl.uniform1f(uniforms.u_bump,chosenDesktop?m.bump:1);
            gl.uniform1f(uniforms.u_y,cardLift/(height*.5*fov/2.6)+(view&&!chosenDesktop?m.drop*(chosen?6:-7):0));
            var index=mod(i,count);gl.uniform1f(uniforms.u_center,(i-progress)*cardPitch*cardScale);gl.uniform1f(uniforms.u_index,index);
            gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,maps[index]);gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
          }
        };
        section.classList.add('has-paper');wake();
      }).catch(function(error){console.warn('Paper gallery assets unavailable; using image cards.',error);canvas.remove();});
    }catch(error){console.warn('Paper gallery graphics unavailable; using image cards.',error);canvas.remove();}
  }
  new ResizeObserver(measure).observe(reel);
  window.addEventListener('scroll',previewVisibility,{passive:true});
  new IntersectionObserver(function(entries){visible=entries.some(function(e){return e.isIntersecting;});if(visible){if(enteredAt===null)enteredAt=performance.now();wake();}else{if(workPreviews)workPreviews.pause();last=0;}},{threshold:.05}).observe(section);
  document.addEventListener('visibilitychange',function(){if(document.hidden&&workPreviews)workPreviews.pause();wake();});
  reduced.addEventListener('change',function(){target=Math.round(target);wake();});
  measure();select();build();
  var linkedCase=new URLSearchParams(window.location.search).get('project');
  if(linkedCase){
    var linkedIndex=projects.findIndex(function(card){return card.dataset.case===linkedCase;});
    if(linkedIndex>=0){
      var openLinkedCase=function(){requestAnimationFrame(function(){
        section.scrollIntoView({behavior:'instant',block:'start'});measure();openProject(linkedIndex,true);
      });};
      if(document.readyState==='complete')openLinkedCase();
      else window.addEventListener('load',openLinkedCase,{once:true});
    }
  }
})();


/* Continuous stroke reveal, inspired by Dudley Storey's example:
   https://codepen.io/dudleystorey/pen/VLNYXa
   Overlapping loose curves reveal every color layer in one continuous pass. */
(function () {
  'use strict';
  var hero=document.querySelector('.hero');
  if(!hero)return;
  var ns='http://www.w3.org/2000/svg';
  function make(name,attrs){
    var el=document.createElementNS(ns,name);
    Object.keys(attrs||{}).forEach(function(key){el.setAttribute(key,attrs[key]);});
    return el;
  }
  var defsSvg=make('svg',{'class':'hero-transition-defs','aria-hidden':'true',width:'0',height:'0'});
  var defs=make('defs');defsSvg.appendChild(defs);hero.appendChild(defsSvg);
  var strokeSeed=0,strokes=new Map();
  function handStroke(seed){
    // Stable on replay, but each word has its own hand movement.
    function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
    function between(a,b){return a+(b-a)*random();}
    var x=-140,y=360,d='M '+x+' '+y;
    function curve(tx,ty,bend){
      var dy=ty-y;
      var c1x=x+bend,c1y=y+dy*.28+between(-65,65);
      var c2x=tx-bend*.75,c2y=ty-dy*.27+between(-65,65);
      d+=' C '+[c1x,c1y,c2x,c2y,tx,ty].map(function(n){return n.toFixed(1);}).join(' ');
      x=tx;y=ty;
    }
    // Rounded, crossing sweeps, with a few shorter loops and backtracks.
    var across=-200,step=0;
    while(across<1240){
      var top=step%2===0;
      var tx=across+(top?190:0)+Math.sin(step*1.75)*95+between(-55,55);
      var ty=top?between(-95,-25):between(725,795);
      if(step%6===3){
        var midx=(x+tx)/2,midy=between(240,460);
        curve(midx+between(-55,55),midy,between(-150,150));
        curve(midx-65,midy-80,190);
      }
      curve(tx,ty,between(-290,320));
      // Finish each area with overlapping strokes while the pen is there.
      // A separate return across the artwork would leave holes until later.
      across+=between(12,22);step++;
    }
    return d;
  }
  function scribble(id,delay){
    var mask=make('mask',{id:id,maskUnits:'objectBoundingBox',maskContentUnits:'objectBoundingBox',x:'-.02',y:'-.02',width:'1.04',height:'1.04','mask-type':'luminance'});
    // One continuous rounded path; the pen changes direction and doubles back.
    var group=make('g',{transform:'scale(.001 '+(1/700)+')'});
    var path=make('path',{'class':'scribble-stroke',d:handStroke(741+ ++strokeSeed*137),pathLength:'1','stroke-width':'180'});
    group.appendChild(path);strokes.set(id,{path:path,delay:delay,targets:[]});
    mask.style.setProperty('--fill-start',delay+'ms');
    mask.appendChild(group);defs.appendChild(mask);
    return id;
  }
  function apply(el,id){el.style.maskImage='url(#'+id+')';el.style.maskSize='100% 100%';strokes.get(id).targets.push(el);}
  hero.querySelectorAll('.word').forEach(function(word,index){
    var stage=word.querySelector('.stage[data-stage="3"]');
    var layers=Array.from(stage.children).filter(function(el){return !el.classList.contains('art--bloom')&&!el.classList.contains('art--pop');});
    if(!layers.length)return;
    var color=document.createElement('div');color.className='word-color';
    stage.insertBefore(color,layers[0]);
    layers.forEach(function(layer){color.appendChild(layer);});
    apply(color,scribble('hero-word-scribble-'+index,2200+index*220));
  });
  ['right','left'].forEach(function(side,index){
    var id=scribble('hero-photo-scribble-'+side,2500+index*200);
    apply(hero.querySelector('.plate--'+side),id);
    apply(hero.querySelector('.strip--'+side+' > .fit-in'),id);
  });
  hero.addEventListener('herodrawstart',function(){
    strokes.forEach(function(stroke,id){stroke.targets.forEach(function(el){el.style.maskImage='url(#'+id+')';});});
  });
  if(window.createScribbleRenderer)window.createScribbleRenderer(hero,Array.from(strokes.values()));
})();

/* Draw the original vectors once when the hero is first seen;
   the completed artwork has no ongoing animations. */
(function () {
  'use strict';
  var hero = document.querySelector('.hero');
  if (!hero) return;
  var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var finishTimer = 0;
  var pendingStrokes = new Set();
  var hasPlayed = false;
  var observer;

  function finish() {
    if(hero.classList.contains('is-ready'))return;
    window.clearTimeout(finishTimer);
    pendingStrokes.clear();
    hero.classList.remove('is-drawing');
    hero.classList.add('is-ready');
    // Completed scribbles are opaque; their SVG masks need no more painting.
    hero.querySelectorAll('.word-color,.plate,.strip > .fit-in').forEach(function(el){
      el.style.maskImage='none';
    });
    hero.dispatchEvent(new Event('herodrawfinish'));
  }
  function play() {
    if (motion.matches) { finish(); return; }
    hasPlayed = true;
    window.clearTimeout(finishTimer);
    hero.classList.remove('is-drawing', 'is-ready');
    pendingStrokes = new Set(hero.querySelectorAll('.scribble-stroke'));
    // One deliberate flush before drawing; never used in pointer movement.
    void hero.offsetWidth;
    hero.classList.add('is-drawing');
    hero.dispatchEvent(new Event('herodrawstart'));
    // A fallback for cancelled animations; normal completion follows the pen.
    finishTimer = window.setTimeout(finish, 6100);
  }
  hero.addEventListener('animationend', function(event) {
    if (event.animationName !== 'scribble-color' || !pendingStrokes.delete(event.target)) return;
    if (!pendingStrokes.size) finish();
  });
  hero.addEventListener('herocolorcomplete',finish);
  function onPreferenceChange() {
    if (motion.matches) finish();
  }
  function playWhenVisible() {
    if (hasPlayed || motion.matches || document.hidden) return;
    var bounds = hero.getBoundingClientRect();
    if (bounds.bottom <= 0 || bounds.top >= window.innerHeight) return;
    play();
    if (observer) observer.disconnect();
  }
  document.addEventListener('visibilitychange', playWhenVisible);
  motion.addEventListener('change', onPreferenceChange);
  if (motion.matches || document.documentElement.classList.contains('hero-seen')) {
    finish();
  } else if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(function (entries) {
      if (!hasPlayed && entries.some(function (entry) { return entry.isIntersecting; })) {
        playWhenVisible();
      }
    }, { threshold: 0.15 });
    observer.observe(hero);
  } else {
    playWhenVisible();
  }
  window.addEventListener('pagehide', finish);
})();

/* Give the revealed outline the marks of a working pencil study: a second,
   imperfect contour pass and sparse construction hatching inside the forms. */
(function () {
  'use strict';
  var ns = 'http://www.w3.org/2000/svg';
  var svgs = document.querySelectorAll('.sketch-svg');

  function make(name, attributes) {
    var el = document.createElementNS(ns, name);
    Object.keys(attributes || {}).forEach(function (key) { el.setAttribute(key, attributes[key]); });
    return el;
  }

  svgs.forEach(function (svg, svgIndex) {
    if (svg.querySelector('.sketch-detail-layer')) return;
    var originals = Array.prototype.slice.call(svg.querySelectorAll(':scope > .sketch-stroke'));
    if (!originals.length) return;

    var box = svg.viewBox.baseVal;
    var defs = svg.querySelector(':scope > defs');
    if (!defs) {
      defs = make('defs');
      svg.insertBefore(defs, svg.firstChild);
    }

    var clipId = 'sketch-letter-clip-' + svgIndex;
    var clip = make('clipPath', { id: clipId, clipPathUnits: 'userSpaceOnUse' });
    originals.forEach(function (path) {
      var shape = path.cloneNode(false);
      shape.removeAttribute('class');
      shape.removeAttribute('style');
      shape.removeAttribute('pathLength');
      shape.setAttribute('fill', 'black');
      shape.setAttribute('stroke', 'none');
      clip.appendChild(shape);
    });
    defs.appendChild(clip);

    var detail = make('g', { 'class': 'sketch-detail-layer', 'aria-hidden': 'true' });
    var echoGroup = make('g', { transform: 'translate(.85 -.55)' });
    originals.forEach(function (path, index) {
      var echo = path.cloneNode(false);
      echo.setAttribute('class', 'sketch-echo');
      echo.setAttribute('pathLength', '1');
      echo.setAttribute('style', '--stroke-delay:' + (index * 135 + 70) + 'ms');
      echoGroup.appendChild(echo);
    });
    detail.appendChild(echoGroup);

    var hatchGroup = make('g', {
      'class': 'sketch-hatch-group',
      'clip-path': 'url(#' + clipId + ')'
    });
    var spacing = 14;
    for (var x = -box.height; x < box.width + box.height; x += spacing) {
      var wobble = ((x / spacing + svgIndex * 3) % 5) - 2;
      var d = 'M ' + (x - 1.5) + ' ' + box.height +
        ' L ' + (x + box.height * .43 + wobble * .7) + ' ' + (box.height * .54) +
        ' L ' + (x + box.height * .78 - wobble * .45) + ' 0';
      var hatch = make('path', { d: d, 'class': 'sketch-hatch' });
      hatchGroup.appendChild(hatch);
    }
    detail.appendChild(hatchGroup);
    svg.appendChild(detail);
  });
})();

/* A circular pencil reveal follows the pointer over the complete lettering.
   Both surfaces retain the coloured portraits and their yellow backing. */
(function () {
  'use strict';
  var hero=document.querySelector('.hero');
  if(!hero)return;
  var color=hero.querySelector('.hero__stage');
  var reduced=matchMedia('(prefers-reduced-motion: reduce)');
  var fine=matchMedia('(hover: hover) and (pointer: fine)');
  var sketch=color.cloneNode(true);
  sketch.classList.add('hero__sketch-stage');sketch.setAttribute('aria-hidden','true');
  sketch.inert=true;
  // Isolate SVG definitions so both responsive stages retain their own shapes.
  var ids=new Map();
  sketch.querySelectorAll('[id]').forEach(function(el){ids.set(el.id,'pencil-'+el.id);el.id='pencil-'+el.id;});
  sketch.querySelectorAll('*').forEach(function(el){
    Array.from(el.attributes).forEach(function(attr){
      var value=attr.value.replace(/url\(#([^)]+)\)/g,function(all,id){return ids.has(id)?'url(#'+ids.get(id)+')':all;});
      if((attr.name==='href'||attr.name==='xlink:href')&&ids.has(value.slice(1)))value='#'+ids.get(value.slice(1));
      if(value!==attr.value)el.setAttribute(attr.name,value);
    });
  });
  color.classList.add('hero__color-stage');color.after(sketch);
  var fits=Array.from(sketch.querySelectorAll('[data-fit]'));
  var fitObserver=new ResizeObserver(function(entries){entries.forEach(function(entry){
    var width=parseFloat(entry.target.style.getPropertyValue('--w'));
    if(width)entry.target.style.setProperty('--s',entry.contentRect.width/width);
  });});
  fits.forEach(function(el){fitObserver.observe(el);});
  var x=0,y=0,radius=0,frame=0,inside=false,reveal=0,transition=null;
  var bounds,scale=1,boundsDirty=true,renderer=null,shape=null,usingCache=false;
  var settling=false,handoff=null;
  var surface=document.createElement('div');surface.className='hero-interaction-surface';
  surface.setAttribute('aria-hidden','true');surface.style.opacity=0;hero.appendChild(surface);
  var portrait=color.querySelector('.strip--left');
  var winkLayers=Array.from(hero.querySelectorAll('.strip--left .portrait-wink'));
  var portraitBounds,winkRegion,wink=0,winkMotion=null,overPortrait=false;
  var lotusPortrait=color.querySelector('.strip--right'),lotusBounds,lotusLive=null;
  var lotus=0,lotusMotion=null,overLotus=false;
  var lotusStrips=Array.from(hero.querySelectorAll('.strip--right'));
  // The approved Rive wink changes only the clipped eyelid opacity. Cache its
  // two rendered poses; animate between them only on enter and leave, then
  // hold the eye still without an animation loop while the pointer rests.
  function winkEase(t){
    var lo=0,hi=1,u=t;
    for(var i=0;i<14;i++){
      u=(lo+hi)/2;var v=1-u,px=3*v*v*u*.32+3*v*u*u*.25+u*u*u;
      if(px<t)lo=u;else hi=u;
    }
    return 3*(1-u)*u*u+u*u*u;
  }
  function setWink(closed){
    if(overPortrait===closed)return;
    overPortrait=closed;
    // Reverse from the current pose if the pointer leaves mid-close.
    winkMotion={from:wink,to:closed?1:0,start:performance.now(),duration:closed?100:150};
    wake();
  }
  function isOverPortrait(event){
    return portraitBounds&&event.clientX>=portraitBounds.left&&event.clientX<=portraitBounds.right&&
      event.clientY>=portraitBounds.top&&event.clientY<=portraitBounds.bottom;
  }
  function isOverLotus(event){
    return lotusBounds&&event.clientX>=lotusBounds.left&&event.clientX<=lotusBounds.right&&
      event.clientY>=lotusBounds.top&&event.clientY<=lotusBounds.bottom;
  }
  function setLotus(away){
    if(overLotus===away)return;
    overLotus=away;
    lotusMotion={from:lotus,to:away?1:0,start:performance.now(),duration:away?380:440};
    wake();
  }
  function positionLotus(){
    if(!lotusLive||!lotusBounds)return;
    var heroRect=hero.getBoundingClientRect();
    lotusLive.style.left=(lotusBounds.left-heroRect.left)+'px';
    lotusLive.style.top=(lotusBounds.top-heroRect.top)+'px';
    lotusLive.style.width=lotusBounds.width+'px';lotusLive.style.height=lotusBounds.height+'px';
    lotusLive.style.setProperty('--s',lotusBounds.width/parseFloat(lotusPortrait.style.getPropertyValue('--w')));
  }
  function paintLotus(){
    lotusStrips.forEach(function(strip){
      // Same wrist pivot and 11-degree away pose as the approved Rive artwork.
      strip.querySelector('.portrait-lotus-arm').style.transform='rotate('+(lotus*11)+'deg)';
    });
  }
  function showLiveLotus(){
    if(!lotusLive){
      lotusLive=lotusPortrait.cloneNode(true);lotusLive.classList.add('hero-lotus-live');
      lotusLive.inert=true;
      // Inline vector masks must belong to the visible clone, rather than
      // resolving to definitions inside the hidden original stage.
      var liveIds=new Map();
      lotusLive.querySelectorAll('[id]').forEach(function(el){liveIds.set(el.id,'live-'+el.id);el.id='live-'+el.id;});
      lotusLive.querySelectorAll('*').forEach(function(el){
        Array.from(el.attributes).forEach(function(attr){
          var value=attr.value.replace(/url\(#([^)]+)\)/g,function(all,id){return liveIds.has(id)?'url(#'+liveIds.get(id)+')':all;});
          if((attr.name==='href'||attr.name==='xlink:href')&&liveIds.has(value.slice(1)))value='#'+liveIds.get(value.slice(1));
          if(value!==attr.value)el.setAttribute(attr.name,value);
        });
      });
      // This layer can now be prepared before the intro canvases are removed.
      lotusLive.querySelectorAll('.scribble-canvas').forEach(function(el){el.remove();});
      lotusLive.querySelectorAll('.has-scribble-canvas').forEach(function(el){el.classList.remove('has-scribble-canvas');});
      lotusLive.querySelector('.fit-in').style.maskImage='none';
      surface.appendChild(lotusLive);lotusStrips.push(lotusLive);positionLotus();
    }
    lotusLive.hidden=false;
  }
  var ns='http://www.w3.org/2000/svg';
  var maskSvg=document.createElementNS(ns,'svg');maskSvg.classList.add('hero-transition-defs');maskSvg.setAttribute('aria-hidden','true');
  var defs=document.createElementNS(ns,'defs');maskSvg.appendChild(defs);hero.appendChild(maskSvg);
  function mask(id,inverted){
    var el=document.createElementNS(ns,'mask');el.id=id;el.setAttribute('maskUnits','userSpaceOnUse');
    var backdrop=document.createElementNS(ns,'rect');backdrop.setAttribute('width','100%');backdrop.setAttribute('height','100%');backdrop.setAttribute('fill',inverted?'white':'black');el.appendChild(backdrop);
    var path=document.createElementNS(ns,'path');path.setAttribute('fill',inverted?'black':'white');
    el.appendChild(path);defs.appendChild(el);return path;
  }
  var outside=mask('hero-hover-color',true),within=mask('hero-hover-sketch',false);
  function measure(){
    if(!boundsDirty)return;
    bounds=color.getBoundingClientRect();
    var layout=getComputedStyle(color),width=parseFloat(layout.width),height=parseFloat(layout.height);
    scale=bounds.width/width||1;boundsDirty=false;
    lotusBounds=lotusPortrait.getBoundingClientRect();positionLotus();
    if(portrait){
      portraitBounds=portrait.getBoundingClientRect();
      var eye=portrait.querySelector('.portrait-open').getBoundingClientRect();
      // The wink stays inside the original glasses shading: 747 x 1024 art.
      winkRegion={left:(eye.left-bounds.left+eye.width*218/747)/scale,
        top:(eye.top-bounds.top+eye.height*346/1024)/scale,
        right:(eye.left-bounds.left+eye.width*300/747)/scale,
        bottom:(eye.top-bounds.top+eye.height*409/1024)/scale};
    }
    // Only the lettering differs between the two surfaces. Let the circle
    // cross layout boxes freely: SVG strokes can extend beyond those boxes.
    [outside,within].forEach(function(path){path.parentNode.setAttribute('width',width);path.parentNode.setAttribute('height',height);});
  }
  function paint(){
    // Also retain the same wink if accelerated rendering is unavailable.
    winkLayers.forEach(function(layer){layer.style.opacity=wink;});
    paintLotus();
    if((settling||hero.classList.contains('is-ready'))&&renderer&&renderer.paint(shape,wink,winkRegion)){
      if(!usingCache){
        usingCache=true;handoff={start:performance.now(),duration:reduced.matches?0:180};
        surface.style.opacity=0;
        color.style.maskImage=sketch.style.maskImage='none';
      }
      showLiveLotus();
      if(!handoff)color.style.visibility=sketch.style.visibility='hidden';
      return;
    }
    if(lotusLive)lotusLive.hidden=true;
    surface.style.opacity=0;handoff=null;
    usingCache=false;color.style.visibility='visible';sketch.style.visibility=shape?'visible':'hidden';
    color.style.maskImage=shape?'url(#hero-hover-color)':'none';sketch.style.maskImage=shape?'url(#hero-hover-sketch)':'none';
    if(shape){outside.setAttribute('d',shape.d);within.setAttribute('d',shape.d);}
  }
  function circle(){
    // Two exact semicircles keep the reveal round at every speed. No previous
    // pointer positions are retained, so sketch cannot linger behind it.
    var d='M '+(x-radius)+' '+y+
      ' A '+radius+' '+radius+' 0 1 0 '+(x+radius)+' '+y+
      ' A '+radius+' '+radius+' 0 1 0 '+(x-radius)+' '+y+' Z';
    return {d:d,left:x-radius-2,top:y-radius-2,right:x+radius+2,bottom:y+radius+2};
  }
  function wake(){if(!frame&&!document.hidden)frame=requestAnimationFrame(draw);}
  function draw(now){
    frame=0;measure();
    if(handoff){
      var blend=handoff.duration?Math.min(1,(now-handoff.start)/handoff.duration):1;
      surface.style.opacity=blend*blend*(3-2*blend);
      if(blend===1)handoff=null;
    }
    if(transition){
      var progress=Math.min(1,Math.max(0,(now-transition.start)/transition.duration));
      // Ease the radius only; the centre follows the pointer without a trail.
      var eased=progress*progress*(3-2*progress);
      reveal=transition.from+(transition.to-transition.from)*eased;
      if(progress===1)transition=null;
    }
    if(winkMotion){
      var winkProgress=Math.min(1,Math.max(0,(now-winkMotion.start)/winkMotion.duration));
      wink=winkMotion.from+(winkMotion.to-winkMotion.from)*winkEase(winkProgress);
      if(winkProgress===1){wink=winkMotion.to;winkMotion=null;}
    }
    if(lotusMotion){
      var lotusProgress=Math.min(1,Math.max(0,(now-lotusMotion.start)/lotusMotion.duration));
      lotus=lotusMotion.from+(lotusMotion.to-lotusMotion.from)*winkEase(lotusProgress);
      if(lotusProgress===1){lotus=lotusMotion.to;lotusMotion=null;}
    }
    radius=110*reveal/scale;
    shape=radius>0?circle():null;paint();
    if(transition||winkMotion||lotusMotion||handoff)wake();
  }
  function setInside(value){
    if(inside===value)return;
    inside=value;
    transition={from:reveal,to:value?1:0,start:performance.now(),duration:value?300:180};
    wake();
  }
  hero.addEventListener('pointermove',function(event){
    if(!fine.matches||reduced.matches||event.pointerType!=='mouse'||!hero.classList.contains('is-ready'))return;
    if(renderer&&renderer.pending())return;
    if(event.target.closest('a,button')){leave();return;}
    measure();var nx=(event.clientX-bounds.left)/scale,ny=(event.clientY-bounds.top)/scale;
    setWink(isOverPortrait(event));
    setLotus(isOverLotus(event));
    x=nx;y=ny;setInside(true);wake();
  },{passive:true});
  function leave(){
    setWink(false);setLotus(false);setInside(false);
  }
  function reset(){
    if(frame)cancelAnimationFrame(frame);frame=0;inside=false;radius=0;reveal=0;transition=null;shape=null;wink=0;winkMotion=null;overPortrait=false;lotus=0;lotusMotion=null;overLotus=false;paint();
    if(handoff)wake();
  }
  hero.addEventListener('pointerleave',leave);
  document.addEventListener('portfolio:page-leave',reset);
  // On touch screens, hold the eye closed while pressed and reopen on release.
  hero.addEventListener('pointerdown',function(event){
    if(event.pointerType==='mouse'||reduced.matches||!hero.classList.contains('is-ready'))return;
    measure();if(isOverPortrait(event))setWink(true);if(isOverLotus(event))setLotus(true);
  },{passive:true});
  window.addEventListener('pointerup',function(event){if(event.pointerType!=='mouse'){setWink(false);setLotus(false);}},{passive:true});
  hero.addEventListener('pointercancel',leave);
  hero.addEventListener('herodrawstart',function(){
    usingCache=false;settling=false;handoff=null;surface.style.opacity=0;
    var cached=hero.querySelector('.hero-render-canvas');if(cached)cached.hidden=true;
    hero.removeAttribute('data-hero-renderer');reset();
  });
  hero.addEventListener('herodrawsettle',function(){settling=true;wake();});
  hero.addEventListener('herodrawfinish',function(){settling=true;wake();});
  hero.addEventListener('pointerenter',function(){boundsDirty=true;},{passive:true});
  window.addEventListener('blur',reset);
  window.addEventListener('scroll',function(){boundsDirty=true;reset();},{passive:true});
  window.addEventListener('resize',function(){boundsDirty=true;reset();});
  document.addEventListener('visibilitychange',function(){if(document.hidden)reset();});
  document.addEventListener('keydown',reset);
  new ResizeObserver(function(){boundsDirty=true;}).observe(color);
  fine.addEventListener('change',reset);reduced.addEventListener('change',reset);
  // Navigation uses ordinary anchors; clicking the artwork never changes state.
  measure();paint();
  if(window.createHeroRenderer){
    try{renderer=window.createHeroRenderer(hero,color,sketch,function(){wake();},surface);}
    catch(error){console.warn('Using original hero rendering.',error);}
  }
})();
