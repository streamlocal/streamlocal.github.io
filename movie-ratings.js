// A queue is rebuilt from My List on each visit. Dismissing it never supplies a score.
window.StreamRatings = (() => {
  'use strict';
  const get = name => document.getElementById('movie-rating' + name);
  const dialog = get('');
  const poster = dialog.querySelector('img');
  const scores = get('-scores');
  const later = get('-later');
  const skip = get('-skip');
  const error = get('-error');
  const listKey = 'aether_v2_watchlist';
  let ready = false, account, queue = [], index = 0, editing = false;
  const deferred = new Set();

  function finished() {
    const movies = new Map();
    for (const item of watchlist) {
      if (StreamUI.finishedMovie(item) && (!movies.has(item.id) || StreamUI.movieRating(item))) {
        movies.set(item.id, item);
      }
    }
    return movies;
  }

  function dismiss() {
    for (const id of queue.slice(index)) deferred.add(id);
    queue = [];
    if (dialog.open) dialog.close();
  }

  function showNext() {
    const movies = finished();
    while (index < queue.length) {
      const movie = movies.get(queue[index]);
      if (movie && (editing || !StreamUI.movieRating(movie))) {
        get('-title').textContent = movie.title || 'Movie ' + movie.id;
        get('-count').textContent = queue.length > 1 ? (index + 1) + ' of ' + queue.length : '';
        poster.hidden = true;
        poster.removeAttribute('src');
        if (movie.poster) poster.src = IMG + movie.poster;
        const rating = StreamUI.movieRating(movie);
        for (const button of scores.children) {
          const selected = Number(button.value) === rating;
          button.setAttribute('aria-current', String(selected));
        }
        skip.hidden = index + 1 >= queue.length;
        later.textContent = rating ? 'Cancel' : 'Rate later';
        error.hidden = true;
        if (!dialog.open) dialog.showModal();
        (rating ? scores.children[rating - 1] : get('-title')).focus({ preventScroll: true });
        return;
      }
      index++;
    }
    dismiss();
  }

  function prompt(id = null, edit = false) {
    if (!ready || dialog.open || document.getElementById('player-overlay').classList.contains('open')) return;
    const movies = finished();
    // On a fresh visit, show the movie the viewer just left before older titles.
    const recent = readHistory().filter(item => item.type === 'movie').map(item => item.id);
    const candidates = id === null ? new Set([...recent, ...movies.keys()]) : [id];
    queue = [...candidates].filter(key => {
      const movie = movies.get(key);
      if (!movie || (id === null && deferred.has(key))) return false;
      return edit || !StreamUI.movieRating(movie);
    });
    if (!queue.length) return;
    editing = edit;
    index = 0;
    showNext();
  }

  function rate(value) {
    if (!dialog.open || !Number.isInteger(value) || value < 1 || value > 10) return;
    const id = queue[index];
    // Recheck the current list in case another tab removed or rated the movie.
    const list = readWatchlist();
    const matches = item => StreamUI.finishedMovie(item) && item.id === id;
    if (list.some(matches) && (editing || !list.some(item => matches(item) && StreamUI.movieRating(item)))) {
      const ratedAt = Date.now();
      const next = list.map(item => matches(item) ? { ...item, userRating: value, ratedAt } : item);
      try {
        localStorage.setItem(listKey, JSON.stringify(next));
        StreamUI.markMoviePending(localStorage, id);
      } catch (_) {
        error.textContent = 'Could not save this rating. Check your browser storage and try again.';
        error.hidden = false;
        return;
      }
      syncToServer();
    }
    loadWatchlist();
    index++;
    showNext();
  }

  function control(movie) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'movie-score';
    const score = StreamUI.movieRating(movie);
    button.textContent = score ? '★ ' + score + '/10' : '☆ Rate';
    button.setAttribute('aria-label', score
      ? movie.title + ', your rating ' + score + ' out of 10. Change rating'
      : 'Rate ' + movie.title);
    button.onclick = () => prompt(movie.id, true);
    return button;
  }

  for (let value = 1; value <= 10; value++) {
    const button = document.createElement('button');
    button.type = 'button';
    button.value = String(value);
    button.textContent = String(value);
    button.setAttribute('aria-label', value + ' out of 10');
    button.onclick = event => { if (event.detail <= 1) rate(value); };
    scores.append(button);
  }
  poster.onload = () => { poster.hidden = false; };
  poster.onerror = () => { poster.hidden = true; };
  later.onclick = dismiss;
  skip.onclick = () => {
    deferred.add(queue[index++]);
    showNext();
  };
  dialog.oncancel = event => { event.preventDefault(); dismiss(); };
  dialog.onkeydown = event => {
    event.stopPropagation();
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
    if (scores.contains(event.target) && ['ArrowLeft','ArrowRight'].includes(event.key)) {
      event.preventDefault();
      const offset = event.key === 'ArrowRight' ? 1 : -1;
      scores.children[(Number(event.target.value) - 1 + offset + 10) % 10].focus();
    }
  };
  window.addEventListener('storage', event => {
    if (event.key !== listKey || !ready) return;
    loadWatchlist();
    if (dialog.open) showNext();
  });

  return {
    control, prompt,
    start(uid) {
      ready = true;
      account = uid;
      prompt();
    },
    onSync(uid) {
      if (!ready) return; // Initial load waits for session restoration.
      if (uid !== account) {
        dismiss();
        deferred.clear();
        account = uid;
      }
      if (dialog.open) showNext();
      else prompt();
    }
  };
})();
