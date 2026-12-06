/* Rasterise the finished, original hero once per layout. Pointer movement then
   composites two cached surfaces, rather than repainting SVG filters and CSS masks.
   Pure SVG is used for the snapshots: no foreignObject or DOM screenshot
   dependency, which would make canvas uploads unreliable in WebKit. */
(function () {
  'use strict';
  var NS='http://www.w3.org/2000/svg', XLINK='http://www.w3.org/1999/xlink';
  var assets=new Map();
  function svg(name,attrs){
    var el=document.createElementNS(NS,name);
    Object.keys(attrs||{}).forEach(function(key){el.setAttribute(key,attrs[key]);});
    return el;
  }
  function asset(url){
    url=new URL(url,document.baseURI).href;
    if(!assets.has(url))assets.set(url,fetch(url).then(function(response){
      if(!response.ok)throw new Error('Hero asset unavailable');
      return response.blob();
    }).then(function(blob){return new Promise(function(resolve,reject){
      var reader=new FileReader();reader.onload=function(){resolve(reader.result);};reader.onerror=reject;reader.readAsDataURL(blob);
    });}));
    return assets.get(url);
  }
  function image(href,w,h){
    var el=svg('image',{width:w,height:h,preserveAspectRatio:'none'});
    el.setAttributeNS(XLINK,'xlink:href',href);return el;
  }
  var vectorStyles=['fill','fill-opacity','fill-rule','stroke','stroke-width','stroke-opacity','stroke-linecap',
    'stroke-linejoin','stroke-miterlimit','stroke-dasharray','stroke-dashoffset','opacity','clip-path',
    'vector-effect','paint-order','transform','transform-origin','transform-box','color'];
  function inlineVector(source,w,h,isSketch,strokeScale){
    var clone=source.cloneNode(true),originals=[source].concat(Array.from(source.querySelectorAll('*')));
    var copies=[clone].concat(Array.from(clone.querySelectorAll('*')));
    originals.forEach(function(el,index){
      var style=getComputedStyle(el),copy=copies[index];copy.removeAttribute('class');copy.removeAttribute('style');
      vectorStyles.forEach(function(property){
        // Positioning and opacity of the outer SVG belong to its wrapper.
        if(index===0&&(property==='transform'||property==='transform-origin'||property==='opacity'))return;
        var value=style.getPropertyValue(property);
        if(value)copy.style.setProperty(property,value.replace(/url\(["']?[^#)]*#([^"')]+)["']?\)/g,'url(#$1)'));
      });
      // Flowers retain their finished colour in both hover surfaces.
      if(el.classList.contains('bloom-ink'))copy.style.display='none';
      // The snapshot's SVG viewport is in physical pixels. CSS transforms
      // outside the original SVG used to scale its non-scaling strokes too.
      if(style.vectorEffect==='non-scaling-stroke')copy.style.strokeWidth=(parseFloat(style.strokeWidth)*strokeScale)+'px';
    });
    clone.setAttribute('width',w);clone.setAttribute('height',h);
    clone.setAttribute('x','0');clone.setAttribute('y','0');
    return clone;
  }
  function snapshot(root,isSketch,resources,size,photosOnly,wink){
    var output=svg('svg',{xmlns:NS,width:size.pw,height:size.ph,viewBox:'0 0 '+size.w+' '+size.h});
    var defs=svg('defs');output.appendChild(defs);var serial=0;
    var positions=new WeakMap();
    function position(el){
      if(positions.has(el))return positions.get(el);
      var s=getComputedStyle(el),parent=el.offsetParent,p=parent?position(parent):{x:0,y:0};
      var x=s.position==='absolute'&&s.left!=='auto'?parseFloat(s.left):el.offsetLeft||0;
      var y=s.position==='absolute'&&s.top!=='auto'?parseFloat(s.top):el.offsetTop||0;
      var result={x:p.x+x,y:p.y+y};positions.set(el,result);return result;
    }
    function draw(el,parentPosition,strokeScale){
      var s=getComputedStyle(el);
      var winkLayer=el.classList.contains('portrait-wink');
      if(s.display==='none'||(winkLayer&&!wink))return null;
      if(isSketch&&el.matches('.word-color,.bar'))return null;
      if(!isSketch&&el.matches('.stage[data-stage="1"],.stage[data-stage="2"]'))return null;
      var opacity=winkLayer?1:parseFloat(s.opacity);if(opacity===0)return null;
      var w=parseFloat(s.width)||el.clientWidth,h=parseFloat(s.height)||el.clientHeight;
      var p=el instanceof SVGElement?{x:parentPosition.x+(parseFloat(s.left)||0),y:parentPosition.y+(parseFloat(s.top)||0)}:position(el);
      var group=svg('g'),transform='translate('+(p.x-parentPosition.x)+' '+(p.y-parentPosition.y)+')';
      if(s.transform!=='none'){
        var origin=s.transformOrigin.split(' ').map(parseFloat);
        transform+=' translate('+origin[0]+' '+origin[1]+') '+s.transform+' translate('+(-origin[0])+' '+(-origin[1])+')';
        if(!(el instanceof SVGElement)){var matrix=new DOMMatrix(s.transform);strokeScale*=Math.sqrt(Math.abs(matrix.a*matrix.d-matrix.b*matrix.c));}
      }
      group.setAttribute('transform',transform);
      if(opacity!==1)group.setAttribute('opacity',opacity);
      var strip=el.classList.contains('strip');
      // This portrait is composited as a small live layer so its arm can move
      // without rebuilding the cached lettering or re-rasterising vectors.
      if(strip&&photosOnly&&el.classList.contains('strip--right'))return null;
      if(strip&&!photosOnly){
        if(s.backgroundColor!=='rgba(0, 0, 0, 0)')group.appendChild(svg('rect',{width:w,height:h,fill:s.backgroundColor}));
        return group;
      }
      if(s.filter.indexOf('graphite-lines')!==-1){
        var filter=document.getElementById('graphite-lines').cloneNode(true),id='cached-graphite-'+serial++;
        filter.id=id;filter.setAttribute('filterUnits','userSpaceOnUse');
        filter.setAttribute('x',-.02*w);filter.setAttribute('y',-.02*h);
        filter.setAttribute('width',1.04*w);filter.setAttribute('height',1.04*h);
        filter.querySelector('feConvolveMatrix').setAttribute('kernelUnitLength',1/size.scale);
        defs.appendChild(filter);group.setAttribute('filter','url(#'+id+')');
      }
      if(s.overflow==='hidden'){
        var clip=svg('clipPath',{id:'cached-clip-'+serial++});clip.appendChild(svg('rect',{width:w,height:h}));
        defs.appendChild(clip);group.setAttribute('clip-path','url(#'+clip.id+')');
      }
      if(el instanceof SVGElement){group.appendChild(inlineVector(el,w,h,isSketch,strokeScale));return group;}
      if(el.tagName==='IMG'){
        var bitmap=image(resources.get(el.src),w,h);
        var joinStart=s.getPropertyValue('--hair-join-start').trim(),joinEnd=s.getPropertyValue('--hair-join-end').trim();
        // Keep the portrait's hair join in the intro snapshot too. Omitting
        // this alpha fade exposes the old crop until the live layer takes over.
        if(joinStart&&joinEnd){
          var gradient=svg('linearGradient',{id:'cached-hair-gradient-'+serial++,x1:'0%',y1:'0%',x2:'100%',y2:'0%'});
          gradient.appendChild(svg('stop',{offset:joinStart,'stop-color':'white'}));
          gradient.appendChild(svg('stop',{offset:joinEnd,'stop-color':'white','stop-opacity':0}));
          var join=svg('mask',{id:'cached-hair-mask-'+serial++,maskUnits:'userSpaceOnUse',x:0,y:0,width:w,height:h});
          join.appendChild(svg('rect',{width:w,height:h,fill:'url(#'+gradient.id+')'}));
          defs.appendChild(gradient);defs.appendChild(join);bitmap.setAttribute('mask','url(#'+join.id+')');
        }
        group.appendChild(bitmap);return group;
      }
      var hasBackground=s.backgroundColor!=='rgba(0, 0, 0, 0)'&&s.backgroundColor!=='transparent';
      if(hasBackground&&!strip)
        group.appendChild(svg('rect',{width:w,height:h,fill:s.backgroundColor}));
      Array.from(el.children).forEach(function(child){var drawing=draw(child,p,strokeScale);if(drawing)group.appendChild(drawing);});
      return group;
    }
    var origin=position(root);
    Array.from(root.children).forEach(function(child){
      if(photosOnly&&!child.classList.contains('strip'))return;
      var drawing=draw(child,origin,size.pw/size.w);if(drawing)output.appendChild(drawing);
    });
    return new Promise(function(resolve,reject){
      var img=new Image();
      img.onload=function(){resolve(img);};img.onerror=function(){reject(new Error('Hero snapshot could not be decoded'));};
      img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(output));
    });
  }

  function decode(src){return new Promise(function(resolve,reject){var img=new Image();img.onload=function(){resolve(img);};img.onerror=reject;img.src=src;});}
  function compose(root,isSketch,resources,size,colorSpace,wink){
    return Promise.all([snapshot(root,isSketch,resources,size,false),snapshot(root,isSketch,resources,size,true,wink),
      decode(resources.get(new URL('assets/img/bg-tile.svg',document.baseURI).href)),
      decode(resources.get(new URL('assets/img/grain-tile.png',document.baseURI).href))]).then(function(images){
      var surface=document.createElement('canvas');surface.width=size.pw;surface.height=size.ph;
      var ctx=surface.getContext('2d',{alpha:false,colorSpace:colorSpace});
      ctx.setTransform(size.pw/size.w,0,0,size.ph/size.h,0,0);
      ctx.fillStyle=getComputedStyle(document.body).backgroundColor;ctx.fillRect(0,0,size.w,size.h);
      function tile(img,w,h,x,y){
        var pattern=ctx.createPattern(img,'repeat');pattern.setTransform(new DOMMatrix([w/img.naturalWidth,0,0,h/img.naturalHeight,x,y]));
        ctx.fillStyle=pattern;ctx.fillRect(0,0,size.w,size.h);
      }
      var narrow=innerWidth<=860;
      tile(images[2],(narrow?240:innerWidth*.256484)/size.scale,(narrow?120:innerWidth*.127853)/size.scale,((narrow?-20:-innerWidth*.027116)-size.left)/size.scale,-size.top/size.scale);
      ctx.globalCompositeOperation='overlay';ctx.globalAlpha=.35;
      tile(images[3],300/size.scale,300/size.scale,-size.left/size.scale,-size.top/size.scale);
      ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
      ctx.drawImage(images[0],0,0,size.w,size.h);
      // CSS blends on the display's colour surface. Blend here in that same
      // space, retaining colours outside sRGB on a wide-gamut Mac display.
      ctx.globalCompositeOperation='overlay';ctx.drawImage(images[1],0,0,size.w,size.h);
      return surface;
    });
  }

  /* Keep the original scribble geometry and timing, but accumulate only the
     new tip of each stroke. WebKit otherwise re-tessellates five long dashed
     SVG masks (and repaints their artwork) on every frame of the intro. */
  window.createScribbleRenderer=function(hero,strokes){
    var active=false,started=0,frame=0,generation=0,groups=[],settling=false;
    var colorSpace=matchMedia('(color-gamut: p3)').matches?'display-p3':'srgb';
    function surface(w,h){
      var canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
      return {canvas:canvas,context:canvas.getContext('2d',{colorSpace:colorSpace})};
    }
    function samples(d){
      var numbers=d.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi).map(Number);
      var x=numbers[0],y=numbers[1],length=0,points=[{x:x,y:y,d:0}];
      for(var i=2;i<numbers.length;i+=6){
        var ax=numbers[i],ay=numbers[i+1],bx=numbers[i+2],by=numbers[i+3],cx=numbers[i+4],cy=numbers[i+5];
        var fromX=x,fromY=y;
        // The small chord error is below a display pixel at retina density.
        for(var j=1;j<=100;j++){
          var t=j/100,s=1-t;
          var nx=s*s*s*fromX+3*s*s*t*ax+3*s*t*t*bx+t*t*t*cx;
          var ny=s*s*s*fromY+3*s*s*t*ay+3*s*t*t*by+t*t*t*cy;
          length+=Math.hypot(nx-x,ny-y);x=nx;y=ny;
          points.push({x:x,y:y,d:length});
        }
      }
      return {points:points,length:length};
    }
    var timing=[[0,0],[.18,.12],[.38,.4],[.49,.47],[.72,.77],[.86,.84],[1,1]];
    function fraction(t){
      t=Math.max(0,Math.min(1,t));
      for(var i=1;i<timing.length;i++)if(t<=timing[i][0]){
        var a=timing[i-1],b=timing[i];return a[1]+(b[1]-a[1])*(t-a[0])/(b[0]-a[0]);
      }
      return 1;
    }
    function advance(group,amount){
      if(amount<=group.amount)return;
      var distance=amount*group.path.length,points=group.path.points,ctx=group.mask.context;
      ctx.beginPath();ctx.moveTo(group.x,group.y);
      while(group.index<points.length&&points[group.index].d<=distance){
        var point=points[group.index++];ctx.lineTo(point.x,point.y);group.x=point.x;group.y=point.y;
      }
      if(group.index<points.length){
        var a=points[group.index-1],b=points[group.index],t=(distance-a.d)/(b.d-a.d);
        group.x=a.x+(b.x-a.x)*t;group.y=a.y+(b.y-a.y)*t;ctx.lineTo(group.x,group.y);
      }
      ctx.stroke();group.amount=amount;
      group.targets.forEach(function(target){
        var output=target.output,paint=output.context;
        paint.clearRect(0,0,output.canvas.width,output.canvas.height);
        paint.drawImage(target.art.canvas,0,0);
        paint.globalCompositeOperation='destination-in';
        paint.drawImage(group.mask.canvas,0,0,output.canvas.width,output.canvas.height);
        paint.globalCompositeOperation='source-over';
      });
    }
    function tick(now){
      frame=0;if(!active)return;
      var complete=true,remaining=0;
      groups.forEach(function(group){
        var amount=fraction((now-started-group.delay)/3100);
        advance(group,amount);if(amount<1)complete=false;
        remaining=Math.max(remaining,started+group.delay+3100-now);
      });
      // Blend into the already prepared interaction surface during the last
      // strokes, before disposing of the drawing canvases.
      if(!settling&&remaining<=180){settling=true;hero.dispatchEvent(new Event('herodrawsettle'));}
      if(complete)hero.dispatchEvent(new Event('herocolorcomplete'));
      else frame=requestAnimationFrame(tick);
    }
    function dispose(){
      active=false;generation++;if(frame)cancelAnimationFrame(frame);frame=0;
      groups.forEach(function(group){
        group.targets.forEach(function(target){
          target.el.classList.remove('has-scribble-canvas');target.output.canvas.remove();
          target.output.canvas.width=target.art.canvas.width=0;
        });
        group.mask.canvas.width=0;
      });
      groups=[];hero.classList.remove('has-canvas-scribble');
    }
    function prepare(){
      dispose();active=true;settling=false;started=performance.now();var version=generation;
      var urls=Array.from(new Set(strokes.flatMap(function(stroke){return stroke.targets.flatMap(function(el){
        return Array.from(el.querySelectorAll('img')).map(function(img){return img.src;});
      });})));
      Promise.all(urls.map(function(url){return asset(url).then(function(data){return [url,data];});})).then(function(entries){
        if(!active||version!==generation)return [];
        var resources=new Map(entries);
        return Promise.all(strokes.map(function(stroke){
          var path=samples(stroke.path.getAttribute('d'));
          return Promise.all(stroke.targets.map(function(el){
            var rect=el.getBoundingClientRect();if(!rect.width||!rect.height)return null;
            var style=getComputedStyle(el),w=parseFloat(style.width),h=parseFloat(style.height),density=Math.min(devicePixelRatio||1,2);
            var size={w:w,h:h,pw:Math.max(1,Math.ceil(rect.width*density)),ph:Math.max(1,Math.ceil(rect.height*density)),scale:rect.width/w};
            return snapshot(el,false,resources,size,false).then(function(img){
              var art=surface(size.pw,size.ph),output=surface(size.pw,size.ph);
              if(!art.context||!output.context)throw new Error('Canvas unavailable');
              if(style.backgroundColor!=='rgba(0, 0, 0, 0)'){
                art.context.fillStyle=style.backgroundColor;art.context.fillRect(0,0,size.pw,size.ph);
              }
              art.context.drawImage(img,0,0);
              output.canvas.className='scribble-canvas';output.canvas.setAttribute('aria-hidden','true');
              return {el:el,art:art,output:output};
            });
          })).then(function(targets){
            targets=targets.filter(Boolean);if(!targets.length)return null;
            var mask=surface(Math.max.apply(null,targets.map(function(t){return t.output.canvas.width;})),Math.max.apply(null,targets.map(function(t){return t.output.canvas.height;})));
            if(!mask.context)throw new Error('Canvas unavailable');
            mask.context.scale(mask.canvas.width/1000,mask.canvas.height/700);
            mask.context.strokeStyle='#fff';mask.context.lineWidth=180;mask.context.lineCap=mask.context.lineJoin='round';
            return {targets:targets,mask:mask,path:path,delay:stroke.delay,amount:0,index:1,x:path.points[0].x,y:path.points[0].y};
          });
        }));
      }).then(function(prepared){
        if(!active||version!==generation||!hero.classList.contains('is-drawing'))return;
        groups=prepared.filter(Boolean);if(!groups.length){dispose();return;}
        // Catch up before swapping surfaces if decoding took any time.
        groups.forEach(function(group){
          advance(group,fraction((performance.now()-started-group.delay)/3100));
          group.targets.forEach(function(target){target.el.appendChild(target.output.canvas);target.el.classList.add('has-scribble-canvas');});
        });
        hero.classList.add('has-canvas-scribble');frame=requestAnimationFrame(tick);
      }).catch(function(error){dispose();console.warn('Using original scribble rendering.',error);});
    }
    hero.addEventListener('herodrawstart',prepare);
    hero.addEventListener('herodrawfinish',dispose);
    window.addEventListener('pagehide',dispose);
    window.addEventListener('resize',function(){if(active)hero.dispatchEvent(new Event('herocolorcomplete'));});
  };

  window.createHeroRenderer=function(hero,color,sketch,onReady,surface){
    var canvas=document.createElement('canvas');canvas.className='hero-render-canvas';canvas.setAttribute('aria-hidden','true');canvas.hidden=true;
    var gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false});
    var colorSpace=matchMedia('(color-gamut: p3)').matches?'display-p3':'srgb';
    // Safari versions without wide-gamut WebGL still accelerate the same
    // cached artwork through their colour-managed 2D canvas compositor.
    if(gl&&colorSpace==='display-p3'&&(!('drawingBufferColorSpace' in gl)||!('unpackColorSpace' in gl))){
      var extension=gl.getExtension('WEBGL_lose_context');if(extension)extension.loseContext();
      gl=null;canvas=canvas.cloneNode(false);
    }
    var context=gl?null:canvas.getContext('2d',{alpha:false,colorSpace:colorSpace});
    if(!gl&&!context)return null;
    if(gl){gl.drawingBufferColorSpace=colorSpace;gl.unpackColorSpace=colorSpace;}
    (surface||hero).appendChild(canvas);
    var ready=false,lost=false,failed=false,generation=0,timer=0,maps=[],size,lastSize='',painted=false,lastRegion=null,lastWink=0;
    function compile(type,source){
      var sh=gl.createShader(type);gl.shaderSource(sh,source);gl.compileShader(sh);
      if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(sh));return sh;
    }
    var program,uniforms={},maskTexture,maskCanvas,maskContext;
    if(gl){
      program=gl.createProgram();
      gl.attachShader(program,compile(gl.VERTEX_SHADER,'attribute vec2 a_position;varying vec2 v_uv;void main(){v_uv=vec2((a_position.x+1.0)*.5,(1.0-a_position.y)*.5);gl_Position=vec4(a_position,0.,1.);}'));
      gl.attachShader(program,compile(gl.FRAGMENT_SHADER,'precision highp float;uniform sampler2D u_color,u_sketch,u_mask,u_wink;uniform vec2 u_size;uniform vec4 u_maskBounds,u_winkBounds;uniform float u_show,u_blink;varying vec2 v_uv;void main(){vec2 p=(v_uv*u_size-u_maskBounds.xy)/u_maskBounds.zw;float amount=0.;if(u_show>.5&&p.x>=0.&&p.y>=0.&&p.x<=1.&&p.y<=1.)amount=texture2D(u_mask,p).a;vec4 colored=texture2D(u_color,v_uv);vec2 eye=v_uv*u_size;float inEye=step(u_winkBounds.x,eye.x)*step(u_winkBounds.y,eye.y)*step(eye.x,u_winkBounds.z)*step(eye.y,u_winkBounds.w);gl_FragColor=mix(colored,texture2D(u_sketch,v_uv),amount)+(texture2D(u_wink,v_uv)-colored)*u_blink*inEye;}'));
      gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS)){canvas.remove();return null;}
      gl.useProgram(program);
      var buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
      var pos=gl.getAttribLocation(program,'a_position');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
      ['u_color','u_sketch','u_size','u_mask','u_maskBounds','u_show','u_wink','u_blink','u_winkBounds'].forEach(function(name){uniforms[name]=gl.getUniformLocation(program,name);});
      maskCanvas=document.createElement('canvas');maskCanvas.width=maskCanvas.height=512;maskContext=maskCanvas.getContext('2d');
      maskTexture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,maskTexture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,512,512,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    }
    var urls=Array.from(new Set(Array.from(color.querySelectorAll('img')).map(function(img){return img.src;}).concat(['assets/img/bg-tile.svg','assets/img/grain-tile.png']).map(function(url){return new URL(url,document.baseURI).href;})));
    var resources=Promise.all(urls.map(function(url){return asset(url).then(function(data){return [url,data];});})).then(function(entries){return new Map(entries);});
    // Attach a rejection handler immediately; the DOM remains the fallback.
    resources.catch(function(){});
    function reset(){ready=false;painted=false;lastRegion=null;canvas.hidden=true;hero.removeAttribute('data-hero-renderer');}
    function rebuild(){
      if(lost)return;
      var rect=color.getBoundingClientRect(),w=parseFloat(getComputedStyle(color).width),h=parseFloat(getComputedStyle(color).height);
      var key=[rect.width,rect.height,devicePixelRatio].join(':');if(key===lastSize)return;
      lastSize=key;var current=++generation;reset();
      // ResizeObserver callbacks can arrive after the outer stage changes.
      // Fit the hidden artwork to this layout before taking its snapshot,
      // so rotating a phone cannot cache the previous screen's scale.
      sketch.querySelectorAll('[data-fit]').forEach(function(el){
        var designWidth=parseFloat(el.style.getPropertyValue('--w'));
        if(designWidth)el.style.setProperty('--s',parseFloat(getComputedStyle(el).width)/designWidth);
      });
      var max=gl?gl.getParameter(gl.MAX_TEXTURE_SIZE):8192,density=Math.min(devicePixelRatio||1,2,max/rect.width,max/rect.height);
      var next={w:w,h:h,pw:Math.round(rect.width*density),ph:Math.round(rect.height*density),scale:rect.width/w,left:rect.left+scrollX,top:rect.top+scrollY};
      // The inert stage has identical geometry with all animation disabled.
      // Snapshot both finished states from it while the visible intro runs;
      // never capture a partially drawn frame or compile on first hover.
      resources.then(function(loaded){return Promise.all([compose(sketch,false,loaded,next,colorSpace),compose(sketch,true,loaded,next,colorSpace),compose(sketch,false,loaded,next,colorSpace,true)]);}).then(function(images){
        if(current!==generation||lost)return;
        var textures=gl?images.map(function(img){
          var texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
          gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);return texture;
        }):images;
        if(gl)maps.forEach(function(texture){gl.deleteTexture(texture);});maps=textures;size=next;
        canvas.width=size.pw;canvas.height=size.ph;canvas.style.width=rect.width+'px';canvas.style.height=rect.height+'px';
        // Snapshot decoding is asynchronous; scrolling can change viewport
        // coordinates before it finishes. Position from the current layout.
        var heroRect=hero.getBoundingClientRect(),currentRect=color.getBoundingClientRect();
        canvas.style.left=(currentRect.left-heroRect.left)+'px';canvas.style.top=(currentRect.top-heroRect.top)+'px';
        ready=true;failed=false;onReady();
      }).catch(function(error){reset();failed=true;onReady();console.warn('Using original hero rendering.',error);});
    }
    new MutationObserver(function(){if(hero.classList.contains('is-ready'))rebuild();}).observe(hero,{attributes:true,attributeFilter:['class']});
    function resize(){
      if(!ready&&!lastSize)return;
      var rect=color.getBoundingClientRect();if([rect.width,rect.height,devicePixelRatio].join(':')===lastSize)return;
      generation++;lastSize='';reset();onReady();clearTimeout(timer);timer=setTimeout(rebuild,150);
    }
    // The desktop stage has a fixed layout size and scales with a transform.
    // Observing that stage alone misses window/zoom changes in Safari: the
    // cached canvas then retains its old size while the live portrait moves.
    var resizeObserver=new ResizeObserver(resize);
    resizeObserver.observe(color);resizeObserver.observe(hero);
    window.addEventListener('resize',resize,{passive:true});
    canvas.addEventListener('webglcontextlost',function(event){event.preventDefault();lost=true;generation++;reset();onReady();});
    // A reload can retry a lost context; original DOM rendering stays usable.
    // Let the responsive clone receive its initial scale before snapshotting.
    requestAnimationFrame(function(){requestAnimationFrame(rebuild);});
    return {pending:function(){return !ready&&!lost&&!failed;},paint:function(shape,wink,winkRegion){
      wink=wink||0;
      if(!ready||lost)return false;
      if(canvas.hidden)painted=false;
      var path=shape?new Path2D(shape.d):null;
      if(context){
        context.setTransform(canvas.width/size.w,0,0,canvas.height/size.h,0,0);
        context.save();
        if(painted){
          var regions=[lastRegion,shape,(wink||lastWink)?winkRegion:null].filter(Boolean);
          if(!regions.length){context.restore();return true;}
          var left=Math.max(0,Math.min.apply(null,regions.map(function(r){return r.left;})));
          var top=Math.max(0,Math.min.apply(null,regions.map(function(r){return r.top;})));
          var right=Math.min(size.w,Math.max.apply(null,regions.map(function(r){return r.right;})));
          var bottom=Math.min(size.h,Math.max.apply(null,regions.map(function(r){return r.bottom;})));
          context.beginPath();context.rect(left,top,Math.max(0,right-left),Math.max(0,bottom-top));context.clip();
        }
        context.drawImage(maps[0],0,0,size.w,size.h);
        if(path){context.save();context.clip(path);context.drawImage(maps[1],0,0,size.w,size.h);context.restore();}
        // Only the eye changes. A small clipped crossfade retains the sketch
        // circle and avoids repainting the rest of the cached hero in Safari.
        if(wink&&winkRegion){
          context.save();context.beginPath();
          context.rect(winkRegion.left,winkRegion.top,winkRegion.right-winkRegion.left,winkRegion.bottom-winkRegion.top);
          context.clip();context.globalAlpha=wink;context.drawImage(maps[2],0,0,size.w,size.h);context.restore();
        }
        context.restore();painted=true;lastRegion=shape;lastWink=wink;
      }else{
        gl.viewport(0,0,canvas.width,canvas.height);gl.useProgram(program);
        maps.forEach(function(texture,index){gl.activeTexture(gl.TEXTURE0+index);gl.bindTexture(gl.TEXTURE_2D,texture);});
        gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,maskTexture);
        if(shape){
          var w=shape.right-shape.left,h=shape.bottom-shape.top;
          maskContext.setTransform(1,0,0,1,0,0);maskContext.clearRect(0,0,512,512);
          maskContext.setTransform(512/w,0,0,512/h,-shape.left*512/w,-shape.top*512/h);
          maskContext.fill(path);
          gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,maskCanvas);
          gl.uniform4f(uniforms.u_maskBounds,shape.left,shape.top,w,h);
        }else gl.uniform4f(uniforms.u_maskBounds,0,0,1,1);
        gl.uniform1i(uniforms.u_color,0);gl.uniform1i(uniforms.u_sketch,1);
        gl.uniform1i(uniforms.u_wink,2);gl.uniform1f(uniforms.u_blink,wink);
        if(winkRegion)gl.uniform4f(uniforms.u_winkBounds,winkRegion.left,winkRegion.top,winkRegion.right,winkRegion.bottom);
        else gl.uniform4f(uniforms.u_winkBounds,0,0,0,0);
        gl.uniform1i(uniforms.u_mask,3);gl.uniform2f(uniforms.u_size,size.w,size.h);
        gl.uniform1f(uniforms.u_show,shape?1:0);gl.drawArrays(gl.TRIANGLES,0,6);
      }
      if(canvas.hidden){canvas.hidden=false;hero.dataset.heroRenderer='cached';}return true;
    }};
  };
})();
