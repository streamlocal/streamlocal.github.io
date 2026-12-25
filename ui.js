(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StreamUI = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const themes = ['dark', 'light'];
  function normalizeTheme(value) { return value === 'light' ? 'light' : 'dark'; }
  const styles = ['original', 'modern', 'new', 'premium'];
  function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }
  function mediaType(item, fallback = 'movie') {
    return item.media_type || (item.first_air_date ? 'tv' : item.release_date ? 'movie' : fallback);
  }
  function filterResults(results, { type = '', genre = '', year = '', sort = 'popularity.desc', fallback = 'movie' } = {}) {
    const filtered = results.filter(item => {
      const kind = mediaType(item, fallback);
      if (!['movie', 'tv'].includes(kind) || (type && kind !== type)) return false;
      if (year && !(item.release_date || item.first_air_date || '').startsWith(String(year))) return false;
      const mapped = kind === 'tv' ? ({ 28: 10759, 878: 10765 }[genre] || Number(genre)) : Number(genre);
      return !genre || item.genre_ids?.includes(mapped);
    });
    if (sort === 'relevance') return filtered;
    return filtered.sort((a, b) => sort === 'vote_average.desc' ? (b.vote_average || 0) - (a.vote_average || 0)
      : sort === 'primary_release_date.desc' ? (b.release_date || b.first_air_date || '').localeCompare(a.release_date || a.first_air_date || '')
      : (b.popularity || 0) - (a.popularity || 0));
  }
  function normalizeSearch(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  }
  function rankSearchResults(results, query) {
    const q = normalizeSearch(query);
    const score = item => {
      const title = normalizeSearch(item.title || item.name);
      if (title === q) return 1000;
      if (title.startsWith(q)) return 500;
      return q.split(' ').filter(word => title.split(' ').includes(word)).length * 50;
    };
    return results.map((item,index) => ({item,index})).sort((a,b) => score(b.item)-score(a.item) || a.index-b.index).map(({item})=>item);
  }
  function nextSearchIndex(index, direction, count) {
    if (!count) return -1;
    if (index < 0) return direction > 0 ? 0 : count - 1;
    return (index + direction + count) % count;
  }
  function validURL(value) {
    try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password; } catch (_) { return false; }
  }
  const watchStatuses = { want: 'Want to Watch', watching: 'Watching', finished: 'Finished' };
  function watchStatus(item) {
    return Object.hasOwn(watchStatuses, item.status) ? item.status : 'want';
  }
  function movieFinished(meta, playback) {
    if (!playback) return false;
    if (playback.completed === true || playback.progress === 100) return true;
    const { position, progress } = playback;
    if (!Number.isFinite(position) || position <= 0) return false;
    // Player timestamps are seconds. TMDB runtime is in minutes. Older history
    // records only contain a position and a percentage from the same event.
    let duration = playback.duration;
    if (!(Number.isFinite(duration) && duration > 0)) {
      if (Number.isFinite(meta?.runtime) && meta.runtime > 0) duration = meta.runtime * 60;
      else if (Number.isFinite(progress) && progress > 0 && progress < 100) duration = position * 100 / progress;
      else return false;
    }
    return position <= duration && position >= duration - Math.min(15 * 60, duration / 4);
  }
  function watchStatusFromProgress(type, season, episode, meta, playback) {
    if (!playback) return 'want';
    if (type === 'movie' && movieFinished(meta, playback)) return 'finished';
    const last = meta?.last_episode_to_air;
    const seriesFinished = ['Ended', 'Canceled'].includes(meta?.status) && season > 0 &&
      last?.season_number === season && last?.episode_number === episode;
    if (playback.progress >= 100 && (type === 'movie' || seriesFinished || playback.completed === true)) return 'finished';
    return playback.position > 0 || playback.progress > 0 ? 'watching' : 'want';
  }
  function trackWatchStatus(list, id, type, status, meta) {
    if (!Array.isArray(list) || status === 'want') return list;
    const index = list.findIndex(item => item?.id === id && item.type === type);
    if (index < 0 && type === 'movie' && status === 'finished' && Number.isInteger(id)) {
      return [{ id, type, title: meta?.title || meta?.name || 'Movie ' + id, poster: meta?.poster_path, status }, ...list];
    }
    if (index < 0 || ['finished', status].includes(watchStatus(list[index]))) return list;
    // A movie set to Watching manually can still move to Finished on
    // new playback. A deliberate reset to Want to Watch stays pinned.
    const finishWatching = type === 'movie' && status === 'finished' && list[index].status === 'watching';
    if (list[index].manualStatus && !finishWatching) return list;
    const next = list.slice();
    next[index] = { ...next[index], status };
    return next;
  }
  function finishedMovie(item) {
    return item?.type === 'movie' && Number.isInteger(item.id) && item.status === 'finished';
  }
  function movieRating(item) {
    const value = item?.userRating;
    return finishedMovie(item) && Number.isInteger(value) && value >= 1 && value <= 10 ? value : null;
  }
  // A page can disappear before a queued cloud write reaches Supabase.
  // Remember only affected movie IDs, so a reload doesn't revive deleted titles.
  function markMoviePending(storage, id) {
    const uid = storage.getItem('sl_synced_uid');
    if (!uid) return;
    const key = 'sl_pending_movies:' + uid;
    let pending;
    try { pending = JSON.parse(storage.getItem(key)); } catch (_) {}
    storage.setItem(key, JSON.stringify({ ...pending, [id]: (Number(pending?.[id]) || 0) + 1 }));
  }
  function parseProfile(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid profile');
    const result = {};
    const arrayFields = ['aether_v4_sources', 'aether_v3_sources', 'sl_sources_removed', 'aether_v2_history', 'aether_v2_watchlist', 'streamlocal_sports_sources', 'sl_sports_favorites', 'sl_search_recents'];
    for (const key of arrayFields) {
      if (data[key] == null) continue;
      const value = typeof data[key] === 'string' ? JSON.parse(data[key]) : data[key];
      if (!Array.isArray(value) || value.length > 1000) throw new Error('Invalid ' + key);
      if (key.endsWith('history') && value.some(item => !item || !Number.isInteger(item.id) || !['movie','tv'].includes(item.type) || !item.meta || typeof item.meta !== 'object')) throw new Error('Invalid history');
      if (key.endsWith('watchlist') && value.some(item => !item || !Number.isInteger(item.id) || !['movie','tv'].includes(item.type) || typeof item.title !== 'string')) throw new Error('Invalid watchlist');
      if (key === 'sl_sports_favorites' && (value.length > 16 || value.some(item => typeof item !== 'string' || !/^[a-z]+:\d{1,12}$/.test(item)))) throw new Error('Invalid sports favorites');
      if ((key === 'sl_sources_removed' || key === 'sl_search_recents') && value.some(item => typeof item !== 'string')) throw new Error('Invalid list');
      if (key.includes('sources') && key !== 'sl_sources_removed' && value.some(item => !item || typeof item.name !== 'string' || !item.name.trim() || (key === 'streamlocal_sports_sources' ? (item.url !== '' && !validURL(item.url)) : ![item.movie,item.tv].some(validURL)))) throw new Error('Invalid source');
      result[key] = JSON.stringify(value);
    }
    for (const key of ['tmdb_key', 'aether_v2_last_source', 'sl_avatar']) {
      if (data[key] != null) {
        if (typeof data[key] !== 'string' || data[key].length > 500) throw new Error('Invalid setting');
        result[key] = data[key];
      }
    }
    if (data.sl_sources_revision != null) {
      if (!Number.isFinite(Number(data.sl_sources_revision))) throw new Error('Invalid revision');
      result.sl_sources_revision = String(data.sl_sources_revision);
    }
    for (const [key, options] of [['aether_v2_theme', themes], ['aether_v2_style', styles]]) {
      if (data[key] != null) {
        if (!options.includes(data[key]) && !(key === 'aether_v2_theme' && data[key] === 'chill')) throw new Error('Invalid appearance');
        result[key] = key === 'aether_v2_theme' ? normalizeTheme(data[key]) : data[key];
      }
    }
    for (const key of ['sl_remember_source', 'sl_auto_skip']) {
      if (data[key] != null) {
        if (!['true','false'].includes(String(data[key]))) throw new Error('Invalid playback setting');
        result[key] = String(data[key]);
      }
    }
    if (data.sl_skip_timeout != null) {
      if (![0,5000,8000,12000,20000].includes(Number(data.sl_skip_timeout))) throw new Error('Invalid timeout');
      result.sl_skip_timeout = String(data.sl_skip_timeout);
    }
    if (!Object.keys(result).length) throw new Error('No profile settings found');
    return result;
  }
  const watchRank = { want: 0, watching: 1, finished: 2 };
  function mergeAppData(localData, remoteData, pendingMovies = {}) {
    const local = localData && typeof localData === 'object' ? localData : {};
    const remote = remoteData && typeof remoteData === 'object' ? remoteData : {};
    let needsSync = false;
    const merged = { ...remote };

    const remoteWatch = Array.isArray(remote.watchlist) ? remote.watchlist : [];
    const localWatch = Array.isArray(local.watchlist) ? local.watchlist : [];
    const watchMap = new Map();
    for (const item of remoteWatch) {
      if (item && Number.isInteger(item.id) && ['movie', 'tv'].includes(item.type)) {
        watchMap.set(item.type + ':' + item.id, item);
      }
    }
    for (const item of localWatch) {
      if (!item || !Number.isInteger(item.id) || !['movie', 'tv'].includes(item.type)) continue;
      const key = item.type + ':' + item.id;
      const existing = watchMap.get(key);
      if (!existing) {
        watchMap.set(key, item);
        needsSync = true;
      } else {
        const pendingFinish = finishedMovie(item) && Object.hasOwn(pendingMovies, item.id);
        const nextStatus = pendingFinish ? 'finished'
          : existing.manualStatus ? watchStatus(existing)
          : item.manualStatus ? watchStatus(item)
          : (watchRank[watchStatus(item)] > watchRank[watchStatus(existing)] ? watchStatus(item) : watchStatus(existing));
        const nextManual = Boolean(existing.manualStatus || item.manualStatus);
        const newerRating = movieRating(item) && (!movieRating(existing) || (item.ratedAt || 0) > (existing.ratedAt || 0));
        if (newerRating || nextStatus !== watchStatus(existing) || nextManual !== Boolean(existing.manualStatus)) {
          const next = { ...existing, status: nextStatus, manualStatus: nextManual };
          if (newerRating) Object.assign(next, { userRating: item.userRating, ratedAt: item.ratedAt });
          watchMap.set(key, next);
          needsSync = true;
        }
      }
    }
    merged.watchlist = [...watchMap.values()];

    const remoteHist = Array.isArray(remote.history) ? remote.history : [];
    const localHist = Array.isArray(local.history) ? local.history : [];
    const histMap = new Map();
    const isFurther = (candidate, current) => {
      if (candidate.type === 'tv') {
        const cs = Number(candidate.s) || 0, xs = Number(current.s) || 0;
        if (cs !== xs) return cs > xs;
        const ce = Number(candidate.e) || 0, xe = Number(current.e) || 0;
        if (ce !== xe) return ce > xe;
      }
      const cp = Number(candidate.progress) || 0, xp = Number(current.progress) || 0;
      if (cp !== xp) return cp > xp;
      return (Number(candidate.position) || 0) > (Number(current.position) || 0);
    };
    for (const item of remoteHist) {
      if (item && item.meta && Number.isInteger(item.id) && ['movie', 'tv'].includes(item.type)) {
        histMap.set(item.type + ':' + item.id, item);
      }
    }
    for (const item of localHist) {
      if (!item || !item.meta || !Number.isInteger(item.id) || !['movie', 'tv'].includes(item.type)) continue;
      const key = item.type + ':' + item.id;
      const existing = histMap.get(key);
      if (!existing) {
        histMap.set(key, item);
        needsSync = true;
      } else if (isFurther(item, existing)) {
        histMap.set(key, item);
        needsSync = true;
      }
    }
    merged.history = [...histMap.values()].slice(0, 15);

    const remoteFavs = Array.isArray(remote.sports_favorites) ? remote.sports_favorites : [];
    const localFavs = Array.isArray(local.sports_favorites) ? local.sports_favorites : [];
    const favs = [...new Set([...remoteFavs, ...localFavs])].slice(0, 16);
    if (favs.length > remoteFavs.length) needsSync = true;
    merged.sports_favorites = favs;

    const remoteSearches = Array.isArray(remote.searches) ? remote.searches : [];
    const localSearches = Array.isArray(local.searches) ? local.searches : [];
    const seenSearch = new Set();
    const searches = [];
    for (const q of [...remoteSearches, ...localSearches]) {
      if (typeof q !== 'string' || !q.trim()) continue;
      const norm = q.trim().toLowerCase();
      if (seenSearch.has(norm)) continue;
      seenSearch.add(norm);
      searches.push(q.trim());
      if (searches.length >= 20) break;
    }
    if (searches.length > remoteSearches.length) needsSync = true;
    merged.searches = searches;

    const remoteSports = Array.isArray(remote.sports_sources) ? remote.sports_sources : [];
    const localSports = Array.isArray(local.sports_sources) ? local.sports_sources : [];
    const sportsUrls = new Set(remoteSports.map(s => s?.url).filter(Boolean));
    const mergedSports = [...remoteSports];
    for (const s of localSports) {
      if (s && typeof s.name === 'string' && validURL(s.url) && !sportsUrls.has(s.url)) {
        sportsUrls.add(s.url);
        mergedSports.push(s);
        needsSync = true;
      }
    }
    merged.sports_sources = mergedSports;

    const remoteSources = Array.isArray(remote.sources) ? remote.sources : [];
    const localSources = Array.isArray(local.sources) ? local.sources : [];
    if (!remoteSources.length && localSources.length) {
      merged.sources = localSources;
      if (local.sources_revision != null) merged.sources_revision = local.sources_revision;
      if (Array.isArray(local.sources_removed)) merged.sources_removed = local.sources_removed;
      needsSync = true;
    } else if (remoteSources.length && localSources.length) {
      const remoteKeys = new Set(remoteSources.map(s => s?.id || JSON.stringify([s?.movie || '', s?.tv || ''])));
      const extraCustom = localSources.filter(s => s && !s.id && !remoteKeys.has(JSON.stringify([s.movie || '', s.tv || ''])));
      if (extraCustom.length) {
        merged.sources = [...remoteSources, ...extraCustom];
        needsSync = true;
      }
    }

    for (const key of ['theme', 'style', 'avatar', 'last_source', 'remember_source', 'auto_skip', 'skip_timeout', 'tmdb_key']) {
      const hasRemote = remote[key] !== undefined && remote[key] !== null && remote[key] !== '';
      const hasLocal = local[key] !== undefined && local[key] !== null && local[key] !== '';
      if (!hasRemote && hasLocal) {
        merged[key] = local[key];
        needsSync = true;
      }
    }

    return { data: merged, needsSync };
  }
  return { themes, styles, escapeHTML, mediaType, filterResults, validURL, parseProfile, normalizeSearch, rankSearchResults, nextSearchIndex, normalizeTheme, watchStatuses, watchStatus, watchStatusFromProgress, trackWatchStatus, movieFinished, finishedMovie, movieRating, markMoviePending, mergeAppData };
});
