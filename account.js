(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.StreamAccount = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  function validate({ username = '', password = '', confirm = '', mode = 'login' }) {
    const errors = {};
    username = username.trim();
    if (!username) errors.username = 'Enter your username.';
    else if (mode === 'signup' && (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/.test(username) || /\.\.|\.$/.test(username))) errors.username = 'Use 3–32 letters, numbers, dots, underscores, or hyphens. Start with a letter or number.';
    if (!password) errors.password = 'Enter your password.';
    else if (mode === 'signup' && password.length < 8) errors.password = 'Use at least 8 characters.';
    if (mode === 'signup' && confirm !== password) errors.confirm = 'Your passwords do not match.';
    return { username, password, errors };
  }
  function errorMessage(error, mode = 'login') {
    const code = String(error?.code || '');
    const message = String(error?.message || '').toLowerCase();
    if (code === 'invalid_credentials' || message.includes('invalid login')) return 'That username and password do not match. Check both and try again.';
    if (code === 'user_already_exists' || message.includes('already registered')) return 'That username is already in use. Sign in or choose a different one.';
    if (code === 'email_not_confirmed') return 'This account needs confirmation. Contact the site owner for help with this username account.';
    if (code.includes('rate_limit') || error?.status === 429 || message.includes('too many')) return 'Too many attempts. Wait a moment, then try again.';
    if (code === 'weak_password') return 'Choose a longer password that is harder to guess.';
    if (code === 'signup_disabled') return 'New accounts are temporarily unavailable. You can still sign in to an existing account.';
    if (code === 'email_address_invalid') return 'This username is not supported. Try letters and numbers without spaces.';
    if (/fetch|network|timeout|abort|connection/.test(message) || error?.name === 'TypeError') return 'Could not reach the account service. Check your connection and try again.';
    return mode === 'signup' ? 'Could not create your account. Please try again.' : 'Could not sign in. Please try again.';
  }
  return { validate, errorMessage };
});
