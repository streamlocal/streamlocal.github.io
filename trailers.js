// Trailer previews never enter the main playback or history pipeline.
globalThis.StreamTrailers = (() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const button = byId('modal-trailer-btn'), panel = byId('trailer-panel');
  const stage = byId('trailer-stage'), select = byId('trailer-select');
  const message = byId('trailer-message'), link = byId('trailer-link');
  const cache = new Map();
  let current, player, ready = false, opened = false, generation = 0, timer, api, onStart;

  function youtubeAPI() {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (!api) api = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      const timeout = setTimeout(fail, 9000);
      function fail() {
        clearTimeout(timeout);
        script.remove();
        api = null;
        reject(new Error('YouTube API unavailable'));
      }
      script.onerror = fail;
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timeout);
        resolve(window.YT);
      };
      document.head.append(script);
    });
    return api;
  }

  function ranked(videos) {
    const score = v => (v.type === 'Trailer' ? 8 : 0) + (v.official ? 4 : 0)
      + (v.iso_639_1 === 'en' ? 2 : 0) + (/official trailer$/i.test(v.name) ? 1 : 0);
    return (videos || []).filter(v => v.site === 'YouTube' && /^(Trailer|Teaser)$/.test(v.type)
      && /^[\w-]{11}$/.test(v.key)).sort((a,b) => score(b) - score(a));
  }

  function clearPlayer() {
    ++generation;
    clearTimeout(timer);
    player?.destroy?.();
    player = onStart = null;
    ready = false;
    stage.replaceChildren();
  }

  function visibility(value) {
    opened = value;
    panel.toggleAttribute('inert', !value);
    button.setAttribute('aria-expanded', String(value));
    button.title = value ? 'Close trailer' : 'Watch trailer';
    button.setAttribute('aria-label',button.title);
  }

  function reset() {
    clearPlayer();
    visibility(false);
    button.hidden = true;
    current = null;
  }

  function back() {
    if (!opened) return false;
    clearPlayer();
    visibility(false);
    button.focus();
    return true;
  }

  function options(c) {
    const seen = new Set();
    const matches = [], generic = [];
    for (const v of c.base) {
      const season = c.season && /\b(?:season\s*|s)(\d+)\b/i.exec(v.name);
      if (!season) generic.push(v);
      else if (+season[1] === c.season) matches.push(v);
    }
    const grouped = [...c.specific, ...matches, ...generic];
    c.list = grouped.filter(v => !seen.has(v.key) && seen.add(v.key) && !c.failed.has(v.key));
    // Avoid burying the trailer picker in dozens of short promotional spots.
    let teasers = 0;
    c.list = c.list.filter(v => v.type === 'Trailer' || ++teasers <= 4 || v.key === c.key);
    const labels = new Set();
    select.replaceChildren(...c.list.map((v,i) => {
      const prefix = !c.season ? '' : generic.includes(v) ? 'Series · ' : 'Season ' + c.season + ' · ';
      const label = prefix + (v.name || v.type);
      const option = new Option(labels.has(label) ? label + ' (' + (i+1) + ')' : label,v.key);
      labels.add(label);
      return option;
    }));
    select.hidden = !c.list.length;
    select.disabled = c.list.length < 2;
    if (c.list.some(v => v.key === c.key)) select.value = c.key;
    else c.key = c.list[0]?.key;
  }

  function showStatus(c) {
    stage.hidden = !c.key;
    if (c.key) {
      link.href = 'https://www.youtube.com/watch?v=' + c.key;
      link.textContent = 'Watch on YouTube ↗';
      message.textContent = c.failed.size ? 'Trying another trailer…' : 'Loading trailer…';
    } else {
      const query = [c.title,c.year,c.season ? 'season '+c.season : '', 'official trailer'].filter(Boolean).join(' ');
      link.href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(query);
      link.textContent = 'Search YouTube ↗';
      message.textContent = c.pending || c.loadingSeason ? 'Finding trailers…' : 'No playable trailer available here.';
    }
  }

  function play() {
    onStart();
    player.unMute();
    player.playVideo();
  }

  function mount(c) {
    clearPlayer();
    showStatus(c);
    if (!c.key) return;
    const token = generation;
    const active = () => token === generation && current === c;
    function failed() {
      if (!active()) return;
      c.failed.add(c.key);
      options(c);
      if (opened) mount(c);
      else clearPlayer();
    }
    // A stalled stream may never emit onError. Try one alternative, then
    // keep the controls available without cycling through every clip.
    onStart = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!active() || !opened) return;
        if (c.list.length > 1 && !c.stallRetry) {
          c.stallRetry = true;
          const alternate = c.list.find(v => v.key !== c.key);
          select.value = c.key = alternate.key;
          mount(c);
          message.textContent = 'Slow connection. Trying another trailer…';
        } else {
          message.textContent = 'Playback is taking a while. Try YouTube or another trailer.';
        }
      }, 12000);
    };
    function blocked() {
      if (!active() || !opened) return;
      clearTimeout(timer);
      message.textContent = 'Press play in the video to start with sound.';
    }
    youtubeAPI().then(YT => {
      if (!active()) return;
      const frame = document.createElement('iframe');
      frame.title = c.title + ' — ' + select.selectedOptions[0].text;
      frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.src = 'https://www.youtube.com/embed/' + c.key +
        '?enablejsapi=1&playsinline=1&fs=1&rel=0&origin=' + encodeURIComponent(location.origin);
      stage.append(frame);
      timer = setTimeout(failed, 12000);
      player = new YT.Player(frame, {events:{
        onReady(event) {
          if (!active()) return;
          clearTimeout(timer);
          player = event.target;
          ready = true;
          if (opened) play();
        },
        onStateChange(event) {
          if (!active() || !opened) return;
          if ([0,1,2].includes(event.data)) clearTimeout(timer);
          if (event.data === 1 || event.data === 2) message.textContent = select.selectedOptions[0].text;
          if (event.data === 0) message.textContent = 'Trailer ended';
        },
        onError: failed,
        onAutoplayBlocked: blocked
      }});
    }).catch(() => {
      if (!active()) return;
      clearPlayer();
      if (!opened) return;
      // Keep a direct player if the scripting API is blocked.
      const frame = document.createElement('iframe');
      frame.title = c.title + ' trailer';
      frame.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
      frame.allowFullscreen = true;
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.src = 'https://www.youtube.com/embed/' + c.key + '?playsinline=1&autoplay=1';
      stage.append(frame);
      message.textContent = 'If playback is blocked, open YouTube.';
    });
  }

  function warm(c) {
    const token = generation;
    requestAnimationFrame(() => {
      const prepare = () => {
        if (current !== c || generation !== token || opened || !c.key || document.hidden) return;
        if (!navigator.connection?.saveData) mount(c);
      };
      if (window.requestIdleCallback) window.requestIdleCallback(prepare, {timeout:900});
      else setTimeout(prepare, 50);
    });
  }

  function populate(c) {
    options(c);
    if (opened) mount(c);
    else warm(c);
  }

  function prepare(type,id,title,year,videos,tmdb) {
    const path = '/' + type + '/' + id;
    const c = current = {path,title,year,base:ranked(videos),specific:[],failed:new Set()};
    button.hidden = false;
    populate(c);
    if (c.base.length) return;
    // Non-English releases may have no videos under TMDB's default language.
    c.pending = true;
    tmdb(path + '/videos',{language:''}).then(data => {
      if (c !== current) return;
      c.pending = false;
      c.base = ranked(data?.results);
      if (c.key && opened) options(c);
      else populate(c);
    });
  }

  function season(s) {
    const c = current;
    if (!c) return;
    back();
    clearPlayer();
    c.stallRetry = false;
    c.season = s;
    c.key = null;
    c.specific = cache.get(c.path + ':' + s) || [];
    c.loadingSeason = !c.specific.length;
    options(c);
    if (c.key) warm(c);
  }

  function seasonVideos(s,videos) {
    const c = current;
    if (!c || c.season !== s) return;
    c.loadingSeason = false;
    if (videos) {
      c.specific = ranked(videos);
      cache.set(c.path + ':' + s,c.specific);
      if (cache.size > 60) cache.delete(cache.keys().next().value);
    }
    if (opened && c.key) options(c);
    else {
      const prev = c.key;
      c.key = null;
      options(c);
      if (!opened && prev === c.key) return;
      clearPlayer();
      if (opened) mount(c);
      else warm(c);
    }
  }

  button.onclick = () => {
    const c = current;
    if (!c || back()) return;
    visibility(true);
    panel.parentElement.scrollTop = 0;
    byId('trailer-back').focus({preventScroll:true});
    if (ready) play();
    else if (!stage.firstChild) mount(c);
  };
  byId('trailer-back').onclick = back;
  select.onchange = () => {
    if (!current || !opened) return;
    current.stallRetry = true; // Respect a manual selection on slow connections.
    current.key = select.value;
    mount(current);
  };
  return {prepare,reset,back,season,seasonVideos};
})();
