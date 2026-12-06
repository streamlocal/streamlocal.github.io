(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StreamSports = api;
})(globalThis, function () {
  'use strict';

  const leagues = {
    nfl: { name: 'NFL', path: 'football/nfl', guide: 'nfl' },
    nba: { name: 'NBA', path: 'basketball/nba', guide: 'nba' },
    mlb: { name: 'MLB', path: 'baseball/mlb', guide: 'mlb' },
    nhl: { name: 'NHL', path: 'hockey/nhl', guide: 'nhl' },
    cfb: { name: 'College Football', path: 'football/college-football' },
    mls: { name: 'MLS', path: 'soccer/usa.1', guide: 'apple' },
    nwsl: { name: 'NWSL', path: 'soccer/usa.nwsl', guide: 'nwsl' },
    epl: { name: 'Premier League', path: 'soccer/eng.1' },
    ucl: { name: 'Champions League', path: 'soccer/uefa.champions', guide: 'paramount' },
    wnba: { name: 'WNBA', path: 'basketball/wnba', guide: 'wnba' },
    ufc: { name: 'UFC', path: 'mma/ufc', guide: 'paramount' },
  };

  const providers = {
    golazo: { name: 'CBS Sports Golazo', access: 'Free', description: 'Live soccer and match coverage', url: 'https://www.cbssports.com/watch/cbs-sports-golazo-network' },
    nwsl: { name: 'NWSL+', access: 'Free account', description: 'Select live matches and replays', url: 'https://www.nwslsoccer.com/how-to-watch' },
    mlb: { name: 'MLB.TV', access: 'Free select games', description: 'MLB Free Game of the Day in season. Other games may need a subscription.', url: 'https://www.mlb.com/live-stream-games' },
    roku: { name: 'Roku Sports Channel', access: 'Free', description: 'Select live sports and replays', url: 'https://www.roku.com/whats-on/stream-live-sports' },
    redbull: { name: 'Red Bull TV', access: 'Free', description: 'Action sports events and viewing options', url: 'https://www.redbull.com/us-en/events' },
    pluto: { name: 'Golazo on Pluto TV', access: 'Free', description: 'Alternate player for live soccer and match coverage', url: 'https://pluto.tv/us/watch/live-tv/31506/' },
    tubi: { name: 'Tubi Live TV', access: 'Free', description: 'Live sports channels and sports programming', url: 'https://tubitv.com/live' },
    espn: { name: 'ESPN', access: 'Subscription or TV provider', description: 'Watch and browse the ESPN schedule', url: 'https://www.espn.com/watch/schedule/' },
    fox: { name: 'FOX Sports', access: 'TV provider may be required', description: 'Live FOX and FS1 listings', url: 'https://www.foxsports.com/live' },
    paramount: { name: 'Paramount+', access: 'Subscription', description: 'UFC, Champions League and other CBS Sports coverage', url: 'https://www.paramountplus.com/sports/' },
    peacock: { name: 'Peacock', access: 'Subscription', description: 'Premier League, NBA, NFL and other NBC Sports coverage', url: 'https://www.peacocktv.com/sports' },
    apple: { name: 'Apple TV · MLS', access: 'Subscription', description: 'Official MLS viewing guide', url: 'https://www.mlssoccer.com/how-to-watch/' },
    nfl: { name: 'NFL Ways to Watch', access: 'Varies by game', description: 'Official U.S. broadcast and streaming guide', url: 'https://www.nfl.com/ways-to-watch/' },
    nba: { name: 'NBA Schedule', access: 'Varies by game', description: 'NBA game listings and watch options', url: 'https://www.nba.com/schedule' },
    nhl: { name: 'NHL How to Watch', access: 'Varies by market', description: 'National and regional broadcast guide', url: 'https://www.nhl.com/info/how-to-watch-and-stream-nhl-games' },
    wnba: { name: 'WNBA Scoreboard on ESPN', access: 'Varies by game', description: 'Game listings and broadcast information', url: 'https://www.espn.com/wnba/scoreboard' },
  };

  const broadcasters = [
    ['espn', /^(espn|abc)/i], ['fox', /^(fox|fs[12]$|big ten network|btn$)/i],
    ['golazo', /golazo/i], ['paramount', /^(paramount|cbs$|cbs sports network$)/i],
    ['peacock', /^(peacock|nbc$|sunday night football$)/i], ['apple', /^(apple tv|mls season pass)/i],
    ['nwsl', /^nwsl\+/i], ['roku', /roku/i],
  ];

  function validTeamKey(key) {
    if (typeof key !== 'string') return false;
    const [league, id, extra] = key.split(':');
    return Object.hasOwn(leagues, league) && league !== 'ufc' && /^\d{1,12}$/.test(id || '') && extra === undefined;
  }

  function favorites(value) {
    return Array.isArray(value) ? [...new Set(value.filter(validTeamKey))].slice(0, 16) : [];
  }

  function normalizeGame(event, leagueId) {
    const competition = event?.competitions?.[0];
    const state = competition?.status?.type?.state || event?.status?.type?.state;
    const status = { pre: 'upcoming', in: 'live', post: 'final' }[state];
    const sortTime = Date.parse(competition?.date || event?.date);
    if (!event?.id || !status || !Number.isFinite(sortTime)) return null;
    const homeTeam = competition?.competitors?.find(team => team.homeAway === 'home');
    const awayTeam = competition?.competitors?.find(team => team.homeAway === 'away');
    const getName = team => team?.team?.displayName || team?.team?.name || '';
    const teamKeys = [homeTeam, awayTeam].map(team => leagueId + ':' + team?.team?.id).filter(validTeamKey);
    const broadcasts = (competition?.broadcasts || []).filter(item => item.market !== 'international');
    const networks = [...new Set(broadcasts.flatMap(item => item.names || []).filter(name => typeof name === 'string'))];
    const link = event.links?.find(link => link.rel?.includes('desktop') && link.rel?.includes('event') &&
      /^https:\/\/www\.espn\.com\//.test(link.href || '') && !link.rel.includes('boxscore'));
    const home = getName(homeTeam) || event.name || leagues[leagueId].name;
    const away = getName(awayTeam);
    const score = [awayTeam?.score, homeTeam?.score].map(value => value?.displayValue ?? value ?? '').map(String);
    return { game_id: leagueId + ':' + event.id, sourceId: String(event.id), leagueId, league: leagues[leagueId].name,
      home, away, teamKeys, status, sortTime, score, networks, timeNote: competition?.status?.type?.shortDetail || '',
      link: link?.href || '' };
  }

  function watchOptions(game) {
    const providerIds = game.networks.flatMap(network => broadcasters.filter(([, pattern]) => pattern.test(network)).map(([id]) => id));
    if (leagues[game.leagueId].guide) providerIds.push(leagues[game.leagueId].guide);
    return [...new Set(providerIds)].map(id => providers[id]);
  }

  async function loadGames(leagueId, teamId = '') {
    const league = leagues[leagueId];
    const endpoint = teamId ? `teams/${teamId}/schedule` : 'scoreboard';
    const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${league.path}/${endpoint}`, { signal: AbortSignal.timeout(8500) });
    if (!response.ok) throw new Error('Sports schedule unavailable');
    const data = await response.json();
    if (!Array.isArray(data.events)) throw new Error('Invalid sports schedule');
    return data.events.map(event => normalizeGame(event, leagueId)).filter(Boolean);
  }

  return { leagues, providers, favorites, validTeamKey, normalizeGame, watchOptions, loadGames };
});
