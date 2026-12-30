(() => {
  const $ = selector => document.querySelector(selector);
  const town = $('#town'), desk = $('#desk'), catalog = $('#catalog-mode');
  const views = ['bay','bridge','studio'];
  const captions = {
    bay: ['河湾', '从桥上出发，去红屋顶的画室。'],
    bridge: ['桥头的版画铺', '顺着燕子飞的方向，河对岸还亮着灯。'],
    studio: ['两个人的画室', '桌上那封画信，等你添一笔。']
  };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const notice = $('#notice'), loading = $('#loading');
  let at, lastView = 'bay', active = 0, frame;
  const preview = $('#print');
  const artwork = $('.work[href^="play/three-strokes/"]');

  // Load the same version as the direct link. Retain the document and its undo history.
  function openDesk() {
    if (frame) return;
    loading.hidden = false;
    loading.textContent = '正在展开画信…';
    frame = document.createElement('iframe');
    frame.id = 'pond';
    frame.title = '一池三笔';
    frame.src = artwork.href;
    const timer = setTimeout(() => {loading.textContent = '画信还在路上，也可以先回画室。';}, 8500);
    frame.addEventListener('load', () => {
      clearTimeout(timer);
      if (frame.contentDocument?.getElementById('field') && frame.contentDocument.getElementById('seat')?.textContent) {
        loading.hidden = true;
        if (at === 'desk') frame.focus();
      } else {
        frame.remove();
        frame = null;
        loading.textContent = '没能展开画信，';
        const retry = document.createElement('button');
        retry.textContent = '再试一次';
        retry.onclick = openDesk;
        const link = document.createElement('a');
        link.href = artwork.href;
        link.textContent = '在新页面打开';
        link.target = '_blank';
        link.rel = 'noopener';
        loading.append(retry, ' 或 ', link);
      }
    });
    desk.append(frame);
  }

  // Leave a small proof on the desk, entirely in memory, never uploaded.
  function leaveDesk() {
    // While the game is streaming, the undo button has no initial state yet.
    if (!loading.hidden) return;
    const doc = frame?.contentDocument;
    const ink = doc?.getElementById('ink');
    if (!ink || ink.width <= 1 || ink.height <= 1) return;
    doc.querySelector('#player:not([hidden]) #resumeDrawing')?.click();
    const painted = doc.getElementById('undo')?.disabled === false;
    preview.hidden = !painted;
    $('#open-letter .ticket').textContent = painted ? '接着画' : '展开画信';
    if (!painted) return;
    const brush = preview.getContext('2d');
    const {width:w,height:h} = preview;
    brush.fillStyle = doc.body.classList.contains('day') ? '#f1e8cd' : '#103937';
    brush.fillRect(0,0,w,h);
    const scale = Math.min(w / ink.width, h / ink.height);
    const iw = ink.width * scale, ih = ink.height * scale;
    brush.drawImage(ink,(w-iw)/2,(h-ih)/2,iw,ih);
  }

  // Tall screens only need the part of the scene around the original focal point.
  const forceUHD = new URLSearchParams(location.search).get('quality') === '4k';
  const saving = () => navigator.connection?.saveData || /(^|-)2g$/.test(navigator.connection?.effectiveType);
  function resolution() {
    if (forceUHD) return '4k';
    if (innerWidth / innerHeight <= .82) return 'tall';
    const pixels = Math.max(innerWidth, innerHeight * 16/9) * devicePixelRatio;
    return pixels > 2240 && !saving() ? '4k' : 'hd';
  }

  function sketch(name, priority) {
    const img = $('#'+name+' .landscape > img');
    img.fetchPriority = priority;
    if (!img.hasAttribute('src')) {
      img.className = 'sketch';
      img.src = 'assets/views/'+name+'-preview.avif';
    }
    return img.decode();
  }

  // Each layer is decoded offscreen. Swap the whole scene together so the
  // unpainted areas behind the table or the bridge are never visible.
  const stages = new Map();
  function plates(name, priority) {
    const mode = resolution();
    const prior = stages.get(name);
    if (prior?.mode === mode) {
      if (priority==='auto') prior.group.querySelectorAll('img').forEach(img=>img.fetchPriority=priority);
      return prior.ready;
    }
    const board = $('#'+name+' .landscape');
    const group = document.createElement('div');
    group.className = 'planes '+mode;
    group.setAttribute('aria-hidden','true');
    const state = {mode, group};
    stages.set(name,state);
    const layers = ['far','mid','near'].map(layer=>{
      const img = new Image();
      img.alt = '';
      img.className = layer;
      img.fetchPriority = priority;
      img.src = 'assets/views/'+name+'-'+mode+'-'+layer+'.avif';
      group.append(img);
      return img.decode();
    });
    function display() {
      if (stages.get(name)!==state) return;
      board.querySelector('.planes')?.remove();
      board.querySelector('img').after(group);
      if (!reduced.matches && board.offsetWidth && board.querySelector('img').naturalWidth) {
        group.animate([{opacity:0},{opacity:1}], {duration:220,easing:'ease-out'});
      }
      group.classList.add('clear');
    }
    state.ready = Promise.all(layers).then(display,async () => {
      if (stages.get(name)!==state) return;
      // Stable full-image fallback if a decoder or a single plane is unavailable.
      const still = new Image();
      still.alt = '';
      still.className = 'still';
      still.src = 'assets/'+name+(innerWidth <= 720 ? '-small' : '')+'.webp';
      try {
        await still.decode();
        group.className = 'planes fallback';
        group.replaceChildren(still);
        display();
      } finally {
        if (stages.get(name)===state) stages.delete(name);
      }
    });
    return state.ready;
  }

  function prepare(name) {
    const early = sketch(name,'high');
    const following = views[views.indexOf(name)+1];
    // Speculation must not block the current scene. A failed preload can be retried on entry.
    if (following && !saving()) {
      sketch(following,'low').catch(()=>{
        if (route()!==following) $('#'+following+' .sketch').removeAttribute('src');
      });
    }
    const sharp = plates(name,'auto');
    if (following && !saving()) {
      sharp.then(() => {
        if (route()===name && !document.hidden) return plates(following,'low');
      }).catch(()=>{ /* The active scene handles its own fallback in show(). */ });
    }
    return Promise.any([early, sharp]);
  }

  // The camera only moves the artwork. Controls stay steady under the pointer.
  function look(x,y) {
    const view = document.getElementById(at);
    if (!views.includes(at) || !view.querySelector('.planes:not(.fallback)')) return;
    const width = view.querySelector('.landscape').offsetWidth;
    view.style.setProperty('--pan-x', (x*width*.003).toFixed(2)+'px');
    view.style.setProperty('--pan-y', (y*width*.0016).toFixed(2)+'px');
  }
  town.addEventListener('pointermove', e=>{
    if (!reduced.matches && e.pointerType==='mouse') look(1-2*e.clientX/innerWidth,1-2*e.clientY/innerHeight);
  });
  town.addEventListener('pointerleave',()=>look(0,0));
  let fitTimer;
  window.addEventListener('resize',()=>{
    clearTimeout(fitTimer);
    fitTimer=setTimeout(()=>{
      if (views.includes(at)) plates(at,'auto').catch(()=>{ /* Keep the existing image. */ });
    },150);
  });

  function arrival(here, old) {
    if (reduced.matches || !here.animate) return;
    const returning = views.indexOf(old) > views.indexOf(here.id) || old === 'desk';
    const duration = old ? 1020 : 760;
    const timing = {duration,easing:'cubic-bezier(.23,.64,.26,1)'};
    const lens = here.querySelector('.lens');
    lens.animate([{transform:returning ? 'scale(1.26)' : 'scale(1.09)'},{transform:'scale(1)'}],timing);
    for (const [index,el] of here.querySelectorAll('.planes:not(.fallback) img').entries()) {
      const start = (index-1) * (returning ? -1 : 1);
      el.animate([{transform:'translateX('+start*.21+'%)'},{transform:'none'}],timing);
    }
    if (views.includes(old)) {
      const previous = $('#'+old);
      previous.hidden = false;
      previous.inert = true;
      previous.style.zIndex = '1';
      const marker = previous.querySelector('.point').getBoundingClientRect();
      const zoom = previous.animate([
        {opacity:1,transform:'scale(1)'}, {opacity:.92,offset:.35},
        {opacity:0,transform:returning?'scale(.93)':'scale(1.85)'}
      ], timing);
      previous.style.transformOrigin = (marker.left+26)+'px '+(marker.top+26)+'px';
      zoom.onfinish = () => {
        previous.style.zIndex = '';
        previous.hidden = true;
      };
    }
    for (const el of [here.querySelector('.point'),$('.place')]) {
      el.animate([{opacity:0,translate:'0 9px'}, {opacity:1,translate:'0 0'}],
        {duration:420,delay:old?620:100,fill:'backwards',easing:'ease-out'});
    }
  }

  async function show(next) {
    const id = ++active;
    const old = at;
    notice.hidden = true;
    if (views.includes(next)) {
      if (!old) {
        town.hidden = false;
        catalog.hidden = true;
        $('.place h2').textContent = captions[next][0];
      }
      const ready = prepare(next);
      const timer = setTimeout(() => {
        if (id === active) {
          notice.hidden = false;
          notice.textContent = '正在铺开画卷…';
        }
      }, 450);
      try {
        await ready;
        if (id !== active) return;
        notice.hidden = true;
      } catch {
        if (id !== active) return;
        $('#'+next+' .landscape img').removeAttribute('src');
        notice.textContent = '这幅画暂时没加载好，点下方地名重试，或用作品直达。';
        notice.hidden = false;
      } finally { clearTimeout(timer); }
    }
    if (old === 'desk' && next !== old) leaveDesk();
    for (const view of document.querySelectorAll('.view')) {
      for (const animation of view.getAnimations({subtree:true})) {
        if (Number.isFinite(animation.effect.getComputedTiming().endTime)) {
          animation.onfinish = null;
          animation.cancel();
        }
      }
      view.style.removeProperty('--pan-x');
      view.style.removeProperty('--pan-y');
      view.style.zIndex = '';
      view.inert = view.hidden = view.id !== next;
    }
    at = next;
    town.hidden = !views.includes(next);
    desk.hidden = next !== 'desk';
    catalog.hidden = next !== 'works';
    window.scrollTo(0,0);
    if (next === 'works') {
      $('#to-town').href = '#'+lastView;
      $('#to-town').textContent = lastView === 'studio' ? '回画室' : '逛逛小镇';
      if (old) $('#to-town').focus({preventScroll:true});
    } else if (next === 'desk') {
      openDesk();
      if (loading.hidden) frame.focus();
      else $('#leave-desk').focus();
      if (!reduced.matches) desk.animate([{opacity:.1,transform:'scale(.95)'},{opacity:1,transform:'scale(1)'}],{duration:520,easing:'ease-out'});
    } else {
      const here = $('#'+next);
      lastView = town.dataset.at = next;
      $('#about-town').hidden = next !== 'bay';
      const back = $('#back-scene');
      back.hidden = next === 'bay';
      back.dataset.next = next === 'studio' ? 'bridge' : 'bay';
      back.lastElementChild.textContent = next === 'studio' ? '回到桥头' : '回到河湾';
      $('.place h2').textContent = captions[next][0];
      $('.place p').textContent = next === 'studio' && !preview.hidden ? '画还在桌上。回来时，从这一笔接下去。' : captions[next][1];
      for (const item of document.querySelectorAll('.route button')) {
        if (item.dataset.next === next) item.setAttribute('aria-current','step');
        else item.removeAttribute('aria-current');
      }
      if (next !== old) arrival(here,old);
      if (old) here.querySelector('.point').focus({preventScroll:true});
    }
    resetWeather();
  }

  function route() {
    const dest = location.hash.slice(1);
    return dest === 'top' ? 'works' : [...views,'desk','works'].includes(dest) ? dest : 'bay';
  }
  function navigate(next) {
    const current = route();
    if (current !== next) {
      if (history.state?.previous === next) {
        history.back();
        return;
      }
      history.pushState({previous:current},'','#'+next);
    }
    show(next);
  }
  document.addEventListener('click', e => {
    const link = e.target.closest('[data-next],a[href^="#"]');
    if (!link || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    const next = link.dataset.next || link.hash.slice(1);
    if (next === 'top') window.scrollTo(0,0);
    else navigate(next);
  });
  window.addEventListener('popstate', () => show(route()));
  $('#about-town').addEventListener('click', () => $('#about').showModal());
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || $('#about').open || e.defaultPrevented) return;
    if (at==='works') navigate(lastView);
    else if (at==='desk') navigate('studio');
    else if (at !== 'bay' && at) navigate($('#back-scene').dataset.next);
  });

  // The river glints, swallows and floating dust share the image's coordinate system.
  const sky = $('#weather'), ctx = sky.getContext('2d');
  let tick;
  function resetWeather() {
    cancelAnimationFrame(tick);
    sky.width = innerWidth;
    sky.height = town.clientHeight;
    if (!ctx || !views.includes(at) || town.hidden || document.hidden || reduced.matches) return;
    const board = $('#'+at+' .landscape');
    const style = getComputedStyle(board);
    const x0 = (town.clientWidth - board.offsetWidth) * parseFloat(style.getPropertyValue('--x')) / 100;
    const y0 = (town.clientHeight - board.offsetHeight) * parseFloat(style.getPropertyValue('--y')) / 100;
    const u = board.offsetWidth/875, origin = performance.now();
    const pools = {
      bay: [[241,433,39,13],[192,460,97,15],[362,482,82,6]],
      bridge: [[617,300,79,19],[709,271,87,10],[769,350,68,24]],
      studio: [[320,312,35,11],[407,305,38,11],[534,290,20,6]]
    };
    const {sin,cos,PI} = Math;
    let last = 0;
    function draw(now) {
      tick = requestAnimationFrame(draw);
      if (now-last < 40) return;
      last = now;
      const t = (now-origin)/1000;
      ctx.setTransform(1,0,0,1,0,0);
      ctx.clearRect(0,0,sky.width,sky.height);
      ctx.setTransform(u,0,0,u,x0,y0);
      const fade = Math.min(1,Math.max(0,t-1));
      for (const [x,y,rx,ry] of pools[at]) {
        for (let i=0;i<44;i++) {
          const pulse = Math.max(0,sin(t*(1.3+i%5*.4)+i*3.42))**4;
          ctx.fillStyle = '#fff2ba';
          ctx.globalAlpha = .78*pulse*fade;
          ctx.fillRect(x+rx*sin(9*i)+t%48*.15+sin(i+t)*3,y+ry*cos(i*17)+sin(i*4+t)*1.4,1+(i%7)*pulse,.45+.35*pulse);
        }
      }
      if (at==='studio') {
        for (let i=0;i<38;i++) {
          const x = 640+106*sin(i*3+t*.045)+26*sin(t*.13+i);
          const y = 325+111*cos(i*5+t*.085);
          ctx.globalAlpha = fade*(.33+.32*cos(t*1.4+i));
          ctx.fillStyle = '#fff3c2';
          ctx.beginPath();ctx.arc(x,y,.45+i%3*.35,0,2*PI);ctx.fill();
        }
        for (const [x,y] of [[207,342],[793,386]]) {
          for (let j=0;j<2;j++) {
            const mist=ctx.createLinearGradient(0,y,0,y-53);
            mist.addColorStop(0,'#fffced00');mist.addColorStop(.28,'#fffae4ad');mist.addColorStop(1,'#fffced00');
            ctx.globalAlpha = fade*.32;
            ctx.strokeStyle = mist;
            ctx.lineWidth = 1.45;
            ctx.beginPath();
            for (let h=0;h<=53;h+=1) ctx.lineTo(x+5*j+sin(h*.13+t*1.7+j)*(2+h*.09)+h*.15,y-h);
            ctx.stroke();
          }
        }
      } else {
        for (let i=0;i<3;i++) {
          const p = ((t+1.6-i*.36)%18)/9;
          if (p>1) continue;
          const x = -35+965*p;
          const y = (at==='bay'?164:118) + 89*sin(p*PI*1.85-.62) - p*72 - 16*i + 9*sin(13*p+i);
          const lift = sin(t*17+i*2.5)*(.5+.5*cos(3.2*t+i));
          ctx.save();ctx.translate(x,y);ctx.rotate(.45*cos(p*5.81-.62)-.13);
          const size = (.65+.33*sin(p*PI))*(1-i*.13);
          ctx.scale(size,size);ctx.globalAlpha = .88*fade;ctx.fillStyle='#302922';
          ctx.beginPath();ctx.moveTo(-10,-3);ctx.lineTo(-3,-1);
          ctx.quadraticCurveTo(-4,-7,-11,-8+lift*8);
          ctx.quadraticCurveTo(0,-9+lift*8,2,-2);
          ctx.quadraticCurveTo(5,-2,7,0);
          ctx.lineTo(3,1);ctx.quadraticCurveTo(-2,8-lift*8,-12,8-lift*7);
          ctx.quadraticCurveTo(-6,6-lift*5,-4,1);
          ctx.lineTo(-10,3);ctx.lineTo(-7,0);ctx.fill();ctx.restore();
        }
      }
    }
    tick = requestAnimationFrame(draw);
  }
  reduced.addEventListener('change', resetWeather);
  document.addEventListener('visibilitychange', resetWeather);
  window.addEventListener('resize', resetWeather);
  show(route());
})();
