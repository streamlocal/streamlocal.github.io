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
  function watchStatusFromProgress(type, season, episode, meta, playback) {
    if (!playback) return 'want';
    const last = meta?.last_episode_to_air;
    const seriesFinished = ['Ended', 'Canceled'].includes(meta?.status) && season > 0 &&
      last?.season_number === season && last?.episode_number === episode;
    if (playback.progress >= 100 && (type === 'movie' || seriesFinished || playback.completed === true)) return 'finished';
    return playback.position > 0 || playback.progress > 0 ? 'watching' : 'want';
  }
  function trackWatchStatus(list, id, type, status) {
    if (!Array.isArray(list) || status === 'want') return list;
    const index = list.findIndex(item => item?.id === id && item.type === type);
    if (index < 0 || list[index].manualStatus || ['finished', status].includes(watchStatus(list[index]))) return list;
    const next = list.slice();
    next[index] = { ...next[index], status };
    return next;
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
  return { themes, styles, escapeHTML, mediaType, filterResults, validURL, parseProfile, normalizeSearch, rankSearchResults, nextSearchIndex, normalizeTheme, watchStatuses, watchStatus, watchStatusFromProgress, trackWatchStatus };
});
