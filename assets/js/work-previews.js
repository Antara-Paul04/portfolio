/* Short demonstrations made from the existing project artwork.
   The gallery owns the clock: no independent timers or animation loops. */
(function () {
  'use strict';
  var W=1200,H=800;
  function canvas(w,h){var c=document.createElement('canvas');c.width=w;c.height=h;return c;}
  function clamp(v){return Math.max(0,Math.min(1,v));}
  function ease(v){v=clamp(v);return v*v*(3-2*v);}
  function load(src){return new Promise(function(resolve){var img=new Image();img.onload=function(){resolve(img);};img.onerror=function(){resolve(null);};img.src=src;});}
  function round(ctx,x,y,w,h,r){ctx.beginPath();ctx.roundRect(x,y,w,h,r);}

  window.createWorkPreviews=async function(projects,images){
    var enteIndex=projects.findIndex(function(project){return project.dataset.preview==='ente';});
    var rewindCard=projects.find(function(project){return project.dataset.preview==='rewind';});
    var rewindScreens=rewindCard?await Promise.all(Array.from(rewindCard.querySelectorAll('img')).slice(1).map(function(img){return load(img.src);})) : [];
    var bases=[],pages=[],rects=[];
    images.forEach(function(img,i){
      var page=canvas(W,H),ctx=page.getContext('2d');
      ctx.fillStyle=projects[i].dataset.preview==='ente'?'#fff':projects[i].dataset.paper;ctx.fillRect(0,0,W,H);
      var fit=Math.min(W/img.naturalWidth,H/img.naturalHeight);
      var w=img.naturalWidth*fit,h=img.naturalHeight*fit;
      rects.push({x:(W-w)/2,y:(H-h)/2,w:w,h:h});
      ctx.drawImage(img,(W-w)/2,(H-h)/2,w,h);
      if(projects[i].dataset.preview==='rewind'){
        ctx.fillStyle=projects[i].dataset.paper;ctx.fillRect(0,0,W,H);
        function screen(image,x,y,h){if(image)ctx.drawImage(image,x,y,h*image.naturalWidth/image.naturalHeight,h);}
        screen(rewindScreens[0],140,120,560);
        screen(img,(W-660*img.naturalWidth/img.naturalHeight)/2,70,660);
        if(rewindScreens[1])screen(rewindScreens[1],W-140-560*rewindScreens[1].naturalWidth/rewindScreens[1].naturalHeight,120,560);
      }
      bases.push(page);var output=canvas(W,H);output.getContext('2d').drawImage(page,0,0);pages.push(output);
    });
    var nativeEnte=enteIndex>=0?canvas(images[enteIndex].naturalWidth,images[enteIndex].naturalHeight):null;

    function ente(ctx,t){
      var c=nativeEnte.getContext('2d');c.clearRect(0,0,nativeEnte.width,nativeEnte.height);c.drawImage(images[enteIndex],0,0);
      // Demonstrate the cover's segmented control: the same component,
      // three selected states, returning to the original selection.
      var phase=t<.28?ease(t/.28):t<.62?ease((t-.28)/.34):ease((t-.62)/.38);
      var selected=t<.28?0:t<.62?2:1,fromSelected=t<.28?1:t<.62?0:2;
      var from=t<.28?120:t<.62?58:263,to=t<.28?58:t<.62?263:120;
      var fromWidth=t<.28?134:t<.62?54:121,toWidth=t<.28?54:t<.62?121:134;
      c.fillStyle='#fafafa';round(c,58,416,330,52,20);c.fill();
      c.fillStyle='#00c41b';round(c,from+(to-from)*phase,418,fromWidth+(toWidth-fromWidth)*phase,47,18);c.fill();
      c.font='13px Arial, sans-serif';c.textAlign='center';c.textBaseline='middle';
      [[86,'All'],[188,'Shared with you'],[324,'Shared by you']].forEach(function(label,i){c.fillStyle=i===(phase>.5?selected:fromSelected)?'#fff':'#626262';c.fillText(label[1],label[0],442);});
      // The existing check component goes through loading to success.
      c.fillStyle='#00c41b';round(c,963,265,44,45,12);c.fill();
      c.strokeStyle='#fff';c.lineWidth=6;c.lineCap='round';
      if(t<.63){c.beginPath();c.arc(985,287,10,t*14,t*14+Math.PI*1.45);c.stroke();}
      else{
        var p=ease((t-.63)/.19);c.beginPath();c.moveTo(974,286);
        if(p<.35)c.lineTo(974+8*p/.35,286+8*p/.35);
        else{c.lineTo(982,294);c.lineTo(982+14*(p-.35)/.65,294-17*(p-.35)/.65);}c.stroke();
      }
      if(t>.63){
        c.globalAlpha=ease((t-.63)/.16);c.fillStyle='#fff';round(c,748,68,476,97,24);c.fill();
        c.strokeStyle='#00c41b';c.lineWidth=2;c.beginPath();c.arc(783,118,14,0,Math.PI*2);c.stroke();
        c.beginPath();c.moveTo(777,118);c.lineTo(782,123);c.lineTo(790,113);c.stroke();
        c.fillStyle='#00a319';c.textAlign='left';c.font='bold 21px Arial, sans-serif';c.fillText('All memories preserved',821,119);c.globalAlpha=1;
      }
      var r=rects[enteIndex];ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.drawImage(nativeEnte,r.x,r.y,r.w,r.h);
      // Rejoin the source artwork without a last-frame replacement flash.
      ctx.globalAlpha=ease((t-.86)/.14);ctx.drawImage(bases[enteIndex],0,0);ctx.globalAlpha=1;
    }
    // Match demonstrations to project identity so changing the lineup cannot
    // paint another project's animation over a card.
    var painters=projects.map(function(project){return project.dataset.preview==='ente'?ente:null;});
    var playing=-1,played=-1,started=0,lastPaint=-Infinity,replay=false,dirty=[];
    function settle(){if(playing<0)return;pages[playing].getContext('2d').drawImage(bases[playing],0,0);dirty.push(playing);playing=-1;}
    return {
      pages:pages,
      replay:function(index){if(index===played&&playing<0)replay=true;},
      pause:function(){settle();replay=false;},
      update:function(now,state){
        if(!state.enabled||!state.ready||state.reduced||!painters[state.index]){settle();replay=false;}
        else{
          if(playing!==state.index&&(played!==state.index||replay)){
            settle();playing=played=state.index;started=now;lastPaint=-Infinity;replay=false;
          }
          if(playing>=0){
            var t=clamp((now-started)/3000);
            if(t>=1)settle();
            else if(now-lastPaint>=1000/30){painters[playing](pages[playing].getContext('2d'),t);dirty.push(playing);lastPaint=now;}
          }
        }
        var changed=Array.from(new Set(dirty));dirty=[];
        return {dirty:changed,running:playing>=0};
      }
    };
  };
})();
