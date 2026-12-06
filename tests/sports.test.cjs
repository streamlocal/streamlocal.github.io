const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const appRoot = fs.existsSync(path.join(__dirname, '../dist/index.html')) ? path.join(__dirname, '../dist') : path.join(__dirname, '..');
const sports = require(path.join(appRoot, 'sports.js'));
const ui = require(path.join(appRoot, 'ui.js'));
const teams = require(path.join(appRoot, 'sports-teams.json'));

test('followed teams use league-scoped IDs and survive a profile round trip', () => {
  assert.equal(teams.nfl['5'], 'Cleveland Browns');
  assert.ok(teams.nba['5']);
  const keys = sports.favorites(['nfl:5', 'nba:5', 'nfl:5', 'ufc:5', '__proto__:5', 'nfl:5:extra']);
  assert.deepEqual(keys, ['nfl:5', 'nba:5']);
  assert.deepEqual(JSON.parse(ui.parseProfile({ sl_sports_favorites: JSON.stringify(keys) }).sl_sports_favorites), keys);
  assert.throws(() => ui.parseProfile({ sl_sports_favorites: [42] }));
});

test('game status follows the scoreboard and official watch choices use listed broadcasters', () => {
  const event = { id: '25', date: '2026-12-06T21:15:00Z', competitions: [{
    status: { type: { state: 'pre', shortDetail: 'Scheduled' } },
    competitors: [{ homeAway: 'home', team: { id: '5', displayName: 'Browns' } },
      { homeAway: 'away', team: { id: '4', displayName: 'Bengals' } }],
    broadcasts: [{ market: 'national', names: ['CBS', 'CBS'] }, { market: 'international', names: ['Peacock'] }],
  }], links: [{ rel: ['desktop', 'event'], href: 'https://fake.example/espn' }] };
  const game = sports.normalizeGame(event, 'nfl');
  assert.equal(game.status, 'upcoming');
  assert.deepEqual(game.teamKeys, ['nfl:5', 'nfl:4']);
  assert.deepEqual(game.networks, ['CBS']);
  assert.equal(game.link, '');
  assert.deepEqual(sports.watchOptions(game).map(provider => provider.name), ['Paramount+', 'NFL Ways to Watch']);
  assert.equal(sports.normalizeGame({ ...event, date: 'bad' }, 'nfl'), null);
});
