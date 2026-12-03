/**
 * @file auth.js
 * @description Manages authentication, route guards, navigation, login/signup/reset flows; loaded on auth and application pages.
 * @requires window.APP_CONFIG, window.APP_UTILS, and popup helpers.
 * @provides shared authentication globals and page event handlers.
 */

const SCHEDULA_HANDOFF_PREFIX = 'schedula-auth-handoff:';
let bootstrappedToken = null;

async function readAuthResponse(response) {
  const body = await response.text();
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    const summary = body.replace(/\s+/g, ' ').slice(0, 180);
    throw new Error(`The server returned a non-JSON response (${response.status}). ${summary || 'Response body was empty.'}`);
  }
}

function storeSessionHandoff(token, user) {
  if (token) {
    bootstrappedToken = token;
    try { localStorage.setItem('token', token); } catch { /* Keep the in-memory token for this page. */ }
  }
  if (user) {
    try { localStorage.setItem('user', typeof user === 'string' ? user : JSON.stringify(user)); } catch { /* User display data is optional. */ }
  }
}

function consumeSessionHandoff() {
  try {
    const handoff = window.name;
    if (handoff.startsWith(SCHEDULA_HANDOFF_PREFIX)) {
      window.name = '';
      const session = JSON.parse(handoff.slice(SCHEDULA_HANDOFF_PREFIX.length));
      storeSessionHandoff(session.token, session.user);
    }
  } catch {
    if (String(window.name || '').startsWith(SCHEDULA_HANDOFF_PREFIX)) window.name = '';
  }

  const params = new URLSearchParams(window.location.search);
  const urlToken = params.get('token');
  if (urlToken) {
    storeSessionHandoff(urlToken, params.get('user'));
    params.delete('token');
    params.delete('user');
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}${window.location.hash}`;
    try { window.history.replaceState(null, document.title, cleanUrl); } catch { /* Continue auth; the usual same-origin case is replaceable. */ }
  }
}

consumeSessionHandoff();

// Centralized fetch wrapper to intercept and refresh expired tokens
(function () {
  const originalFetch = window.fetch;
  window.SCHEDULA_RAW_FETCH = originalFetch;
  let isRefreshing = false;
  let refreshSubscribers = [];

  function subscribeTokenRefresh(cb) {
    refreshSubscribers.push(cb);
  }

  function onTokenRefreshed(newToken) {
    refreshSubscribers.forEach(cb => cb(newToken));
    refreshSubscribers = [];
  }

  function clearLocalSession() {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
  window.clearScheduleCache?.();
    window.dispatchEvent(new Event('schedula:session-change'));
  }

  window.fetch = async function (resource, options = {}) {
    const url = typeof resource === 'string' ? resource : (resource.url || '');

    // Avoid intercepting login, signup, refresh, or logout calls to prevent recursive infinite loops
    if (url.includes('/api/login') || url.includes('/api/signup') || url.includes('/api/refresh') || url.includes('/api/logout')) {
      return originalFetch(resource, options);
    }

    // Execute the original fetch request
    let response;
    try {
      response = await originalFetch(resource, options);
    } catch (err) {
      throw err;
    }

    // Intercept 401 Unauthorized status (indicates access token expiration)
    if (response.status === 401) {
      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) {
        return response; // No refresh token available, let the 401 bubble up
      }

      if (!isRefreshing) {
        isRefreshing = true;

        try {
          const refreshController = new AbortController();
          const refreshTimeout = window.setTimeout(() => refreshController.abort(), 5000);
          const refreshRes = await originalFetch(`${window.APP_CONFIG.API_BASE}/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken }),
            signal: refreshController.signal
          });
          window.clearTimeout(refreshTimeout);

          if (refreshRes.ok) {
            const refreshData = await refreshRes.json();
            localStorage.setItem('token', refreshData.token);
            if (refreshData.refreshToken) {
              localStorage.setItem('refreshToken', refreshData.refreshToken);
            }

            isRefreshing = false;
            onTokenRefreshed(refreshData.token);

            // Retry the original request that triggered the refresh
            const newOptions = { ...options };
            if (newOptions.headers) {
              if (newOptions.headers instanceof Headers) {
                newOptions.headers.set('Authorization', `Bearer ${refreshData.token}`);
              } else if (Array.isArray(newOptions.headers)) {
                const authIndex = newOptions.headers.findIndex(([k]) => k.toLowerCase() === 'authorization');
                if (authIndex !== -1) {
                  newOptions.headers[authIndex] = ['Authorization', `Bearer ${refreshData.token}`];
                } else {
                  newOptions.headers.push(['Authorization', `Bearer ${refreshData.token}`]);
                }
              } else {
                newOptions.headers = { ...options.headers };
                const authKey = Object.keys(newOptions.headers).find(k => k.toLowerCase() === 'authorization') || 'Authorization';
                newOptions.headers[authKey] = `Bearer ${refreshData.token}`;
              }
            } else {
              newOptions.headers = { 'Authorization': `Bearer ${refreshData.token}` };
            }
            return originalFetch(resource, newOptions);
          } else {
            // Refresh token has failed (expired, deleted, etc.) - force clean logout
            isRefreshing = false;
            clearLocalSession();
            onTokenRefreshed(null);

            // Redirect to login page if we are not already on an auth page
            const pathname = window.location.pathname;
            const isLandingOrAuth = pathname.endsWith('/') || pathname.includes('index.html') || pathname.includes('login.html') || pathname.includes('signup.html');
            if (!isLandingOrAuth) {
              const isInsidePages = pathname.includes('/pages/');
              const loginPath = isInsidePages ? './login.html' : './pages/login.html';
              window.location.href = loginPath;
            }
            return response;
          }
        } catch (refreshErr) {
          isRefreshing = false;
          console.error('Failed to perform silent token refresh:', refreshErr);
          clearLocalSession();
          onTokenRefreshed(null);
          return response;
        }
      }

      // If we are already refreshing, queue the request until refresh completes
      return new Promise((resolve) => {
        subscribeTokenRefresh((newToken) => {
          if (!newToken) {
            resolve(originalFetch(resource, options));
            return;
          }
          // Re-clone options and update Authorization header
          const newOptions = { ...options };
          if (newOptions.headers) {
            if (newOptions.headers instanceof Headers) {
              newOptions.headers.set('Authorization', `Bearer ${newToken}`);
            } else if (Array.isArray(newOptions.headers)) {
              const authIndex = newOptions.headers.findIndex(([k]) => k.toLowerCase() === 'authorization');
              if (authIndex !== -1) {
                newOptions.headers[authIndex] = ['Authorization', `Bearer ${newToken}`];
              } else {
                newOptions.headers.push(['Authorization', `Bearer ${newToken}`]);
              }
            } else {
              newOptions.headers = { ...options.headers };
              const authKey = Object.keys(newOptions.headers).find(k => k.toLowerCase() === 'authorization') || 'Authorization';
              newOptions.headers[authKey] = `Bearer ${newToken}`;
            }
          } else {
            newOptions.headers = { 'Authorization': `Bearer ${newToken}` };
          }
          resolve(originalFetch(resource, newOptions));
        });
      });
    }

    return response;
  };
})();

/** @returns {string|null} The current session token */
function getToken() {
  try { return localStorage.getItem('token') || bootstrappedToken; }
  catch { return bootstrappedToken; }
}

/**
 * Redirects without putting credentials into the address bar.
 * @param {string} targetUrl - Target path of the page to redirect to
 */
function redirectWithToken(targetUrl) {
  let token = bootstrappedToken;
  let user = null;
  try {
    token = localStorage.getItem('token') || token;
    user = localStorage.getItem('user');
  } catch { /* Use the in-memory token when file storage is unavailable. */ }
  if (window.location.protocol === 'file:' && token) {
    window.name = SCHEDULA_HANDOFF_PREFIX + JSON.stringify({ token, user });
  }
  window.location.href = targetUrl;
}
window.redirectWithToken = redirectWithToken;

function getPostLoginUrl(user) {
  const role = user?.role || user?.access;
  if (role !== 'developer' && role !== 'super_admin') return './home.html';
  if (window.location.protocol === 'file:') {
    return window.location.pathname.includes('/pages/')
      ? '../admin/index.html'
      : './admin/index.html';
  }
  return '/admin';
}

/**
 * Core Authentication Guard.
 * Evaluated on page initialization:
 * 1. Synchronizes token status with backend real-time database schema.
 * 2. Diverts authenticated users from authentication landing screens to proper home screens.
 * 3. Injects custom navigational buttons for admins.
 * 4. Limits UI administrative settings access if matching standard super admin accounts.
 */
const SESSION_TTL_MS = 5 * 60 * 1000; // set to 0 to restore the old always-fetch behavior
let sessionInflight = null;

function readCachedUser() {
  try { return JSON.parse(localStorage.getItem('user') || 'null'); } catch { return null; }
}

function isSessionFresh(user = readCachedUser()) {
  return Boolean(user) && SESSION_TTL_MS > 0 && Date.now() - (user._syncedAt || 0) < SESSION_TTL_MS;
}

function storeSession(user) {
  const stamped = { ...user, _syncedAt: Date.now() };
  localStorage.setItem('user', JSON.stringify(stamped));
  window.dispatchEvent(new Event('schedula:session-change'));
  return stamped;
}

async function getSession({ force = false } = {}) {
  const cached = readCachedUser();
  if (!force && isSessionFresh(cached)) return cached;
  sessionInflight ??= (async () => {
    const res = await window.fetch(`${window.APP_CONFIG.API_BASE}/user-session`, {
      headers: { Authorization: `Bearer ${getToken()}` }
    });
    if (!res.ok) {
      const error = new Error(`Session check failed (${res.status})`);
      error.status = res.status;
      if (res.status === 403) error.requiresAgeAttestation = Boolean((await res.json().catch(() => ({}))).requiresAgeAttestation);
      throw error;
    }
    return storeSession(await res.json());
  })().finally(() => { sessionInflight = null; });
  return sessionInflight;
}

window.APP_SESSION = { get: getSession, set: storeSession, isFresh: isSessionFresh };

async function acceptAgeTerms(token = getToken()) {
  if (!window.confirm('Schedula is for users 18 or older. Confirm that you are at least 18 and accept the updated Terms to continue.')) return false;
  try {
    const response = await fetch(`${window.APP_CONFIG.API_BASE}/confirm-attestation`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ageConfirmed: true, termsAccepted: true })
    });
    return response.ok;
  } catch { return false; }
}

async function initAuth() {
  try {
    const cachedUser = JSON.parse(localStorage.getItem('user') || 'null');
    if (cachedUser?.email === 'local-dev@schedula.invalid') {
      localStorage.removeItem('token');
      localStorage.removeItem('refreshToken');
      localStorage.removeItem('user');
  window.clearScheduleCache?.();
      window.dispatchEvent(new Event('schedula:session-change'));
    }
  } catch (error) {
    console.warn('Could not clear the retired local developer session:', error);
  }

  const token = getToken();

  if (token) {
    const pathname = window.location.pathname;
    const isAdminDocument = pathname.includes('/admin/');
    const isLandingOrAuth = !isAdminDocument && (pathname.endsWith('/') || pathname.includes('index.html') || pathname.includes('login.html') || pathname.includes('signup.html'));

    try {
      // Force-validate on landing/login/signup pages; use fresh TTL cache elsewhere.
      const freshUser = await window.APP_SESSION.get({ force: isLandingOrAuth });
      if (typeof window.populateProfileFromUser === 'function') {
        window.populateProfileFromUser(freshUser);
      }

      if (isLandingOrAuth) {
        redirectWithToken(getPostLoginUrl(freshUser));
      }
    } catch (e) {
      if (e?.requiresAgeAttestation && await acceptAgeTerms(token)) {
        try {
          const freshUser = await window.APP_SESSION.get({ force: true });
          if (typeof window.populateProfileFromUser === 'function') window.populateProfileFromUser(freshUser);
          if (isLandingOrAuth) redirectWithToken(getPostLoginUrl(freshUser));
        } catch (error) { console.error('Could not reload the confirmed session:', error); }
      } else if (e?.status === 401 || e?.status === 403) {
        localStorage.removeItem('token');
        localStorage.removeItem('refreshToken');
        localStorage.removeItem('user');
        window.clearScheduleCache?.();
        window.dispatchEvent(new Event('schedula:session-change'));
      } else if (e?.status) {
        console.warn('Backend session check error. Falling back to local offline session cache.');
        fallbackAutologinRedirect();
      } else {
        console.error('Error syncing user session:', e);
        fallbackAutologinRedirect();
      }
    }
  }

  // Populate navigation bar metadata
  const currentUserStr = localStorage.getItem('user');
  if (currentUserStr) {
    try {
      const u = JSON.parse(currentUserStr);
      populateHeaderUsername(u);
    } catch (e) {
      console.error('Error loading current user details for headers:', e);
    }
  }
}

/**
 * Formats and inserts the username in the upper-right navigational header panel.
 * Safeguards layout bounds by truncating names exceeding character limits.
 * Additionally disables edit privileges for standard super admin accounts.
 * @param {Object} user - User metadata object
 */
function populateHeaderUsername(user) {
  const display = document.getElementById('header-username-display');
  if (display && user) {
    const rawName = user.username || user.name || user.email || 'User';
    display.textContent = rawName.length > 50 ? rawName.slice(0, 50) + '…' : rawName;
    display.title = rawName;
  }

}

// Attach lifecycle events
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAuth);
} else {
  initAuth();
}

/**
 * Fallback Route Guard.
 * Executed if the backend server is temporarily offline. Prevents page hanging by using cached local user state.
 */
function fallbackAutologinRedirect() {
  const userStr = localStorage.getItem('user');
  if (userStr) {
    try {
      const user = JSON.parse(userStr);
      const pathname = window.location.pathname;
      const isAdminDocument = pathname.includes('/admin/');
      const isLandingOrAuth = !isAdminDocument && (pathname.endsWith('/') || pathname.includes('index.html') || pathname.includes('login.html') || pathname.includes('signup.html'));

      if (isLandingOrAuth) {
        redirectWithToken(getPostLoginUrl(user));
      }
    } catch (e) {
      console.error('Offline fallback redirection parsing error:', e);
    }
  }
}

// -------------------------------------------------------------
// USER ACCESS EVENT INTERFACES
// -------------------------------------------------------------

const loginButton = document.querySelector('.login-btn');
const passwordRequirements = document.querySelector('.password-requirements');
const passwordRequirementsTrigger = document.querySelector('.password-requirements-trigger');
if (passwordRequirements && passwordRequirementsTrigger) {
  passwordRequirementsTrigger.setAttribute('aria-expanded', 'false');
  passwordRequirementsTrigger.addEventListener('click', () => {
    const isOpen = passwordRequirements.classList.toggle('is-open');
    passwordRequirements.classList.remove('is-dismissed');
    passwordRequirementsTrigger.setAttribute('aria-expanded', String(isOpen));
  });
  passwordRequirements.addEventListener('click', (event) => {
    if (event.target === passwordRequirementsTrigger) return;
    passwordRequirements.classList.remove('is-open');
    passwordRequirements.classList.add('is-dismissed');
    passwordRequirementsTrigger.setAttribute('aria-expanded', 'false');
  });
  document.addEventListener('click', (event) => {
    if (passwordRequirements.contains(event.target)) return;
    passwordRequirements.classList.remove('is-open');
    passwordRequirements.classList.add('is-dismissed');
    passwordRequirementsTrigger.setAttribute('aria-expanded', 'false');
  });
}

const signupButton = document.querySelector('.signup-btn');
const signupTermsCheckbox = document.getElementById('signup-terms-checkbox');
const signupAgeCheckbox = document.getElementById('signup-age-checkbox');
const signupTermsGroup = document.getElementById('signup-terms');
const signupTermsLink = document.getElementById('signup-terms-link');
const forgotButton = document.getElementById('forgot-password');
const signupLinkButton = document.getElementById('signup');
const loginLinkButton = document.getElementById('login');
const closeButton = document.querySelector('.close-btn');

document.querySelectorAll('[data-password-toggle]').forEach(button => {
  const input = document.getElementById(button.dataset.passwordToggle);
  if (!input) return;
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', () => {
    const wasFocused = document.activeElement === input;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    button.setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
    button.setAttribute('aria-pressed', String(reveal));
    button.querySelectorAll('svg').forEach((icon, index) => { icon.hidden = reveal ? index === 0 : index !== 0; });
    if (start !== null && end !== null) input.setSelectionRange(start, end);
    if (wasFocused) input.focus({ preventScroll: true });
  });
});

// Login Event Trigger
let loginRequestInFlight = false;
if (loginButton) {
  loginButton.addEventListener('click', async () => {
    if (loginRequestInFlight) return;
    const email = document.querySelector('input[type="email"]').value.trim();
    const password = document.getElementById('login-password').value.trim();

    if (!email || !password) {
      if (!email && !password) {
        try {
          const configResponse = await fetch(`${window.APP_CONFIG.API_BASE}/runtime-config`, { cache: 'no-store' });
          if (configResponse.ok) {
            const runtimeConfig = await configResponse.json();
            if (runtimeConfig.localDevMode === true) {
              const randomBytes = crypto.getRandomValues(new Uint8Array(16));
              const randomSuffix = Array.from(randomBytes, byte => byte.toString(16).padStart(2, '0')).join('');
              const localDevAccount = {
                email: `local-dev-${Date.now()}-${randomSuffix.slice(0, 8)}@example.invalid`,
                password: `LocalDevA1${randomSuffix}`
              };
              sessionStorage.setItem('schedula.local-dev-signup', JSON.stringify(localDevAccount));
              const signupPath = window.location.pathname.includes('/pages/')
                ? './signup.html?localDevSignup=1'
                : './pages/signup.html?localDevSignup=1';
              window.location.href = signupPath;
              return;
            }
          }
        } catch (error) {
          console.error('Could not start the local signup flow:', error);
        }
      }
      alert('Please enter both email and password.');
      return;
    }

    loginRequestInFlight = true;
    loginButton.disabled = true;
    loginButton.setAttribute('aria-busy', 'true');
    loginButton.classList.add('is-processing');
    loginButton.textContent = 'Checking...';
    let loginSucceeded = false;
    try {
      const response = await fetch(`${window.APP_CONFIG.API_BASE}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await readAuthResponse(response);
      if (response.ok) {
        if (data.needsAgeAttestation && !await acceptAgeTerms(data.token)) {
          alert('You must confirm eligibility to use Schedula.');
          return;
        }
        localStorage.setItem('token', data.token);
        if (data.refreshToken) {
          localStorage.setItem('refreshToken', data.refreshToken);
        }
        localStorage.setItem('user', JSON.stringify(data.user));
        window.dispatchEvent(new Event('schedula:session-change'));
        loginSucceeded = true;
        redirectWithToken(getPostLoginUrl(data.user));
      } else {
        alert(data.error);
      }
    } catch (error) {
      alert('Login failed');
    } finally {
      loginRequestInFlight = false;
      if (!loginSucceeded) {
        loginButton.disabled = false;
        loginButton.removeAttribute('aria-busy');
        loginButton.classList.remove('is-processing');
        loginButton.textContent = 'Log in';
      }
    }
  });
}

// Signup Event Trigger
let signupVerificationPending = false;
let signupRequestInFlight = false;
const resendSignupPinBtn = document.getElementById('resend-signup-pin-btn');
let signupPinCooldownTimer = null;
const localDevSignup = new URLSearchParams(window.location.search).get('localDevSignup') === '1';

if (localDevSignup) {
  fetch(`${window.APP_CONFIG.API_BASE}/runtime-config`, { cache: 'no-store' })
    .then(response => response.ok ? response.json() : Promise.reject(new Error('Could not verify local development mode.')))
    .then(config => {
      if (!config.localDevMode) return;
      const account = JSON.parse(sessionStorage.getItem('schedula.local-dev-signup') || 'null');
      if (!account?.email || !account?.password) return;
      document.getElementById('signup-email').value = account.email;
      document.getElementById('signup-password').value = account.password;
      document.getElementById('signup-confirm-password').value = account.password;
      document.getElementById('signup-subtitle').textContent =
        'Local test account: accept the terms, then complete normal signup, email verification, and onboarding.';
    })
    .catch(error => console.error('Could not initialize the local signup flow:', error));
}

function startSignupPinCooldown() {
  if (!resendSignupPinBtn) return;
  if (signupPinCooldownTimer) window.clearInterval(signupPinCooldownTimer);
  resendSignupPinBtn.hidden = false;
  resendSignupPinBtn.disabled = true;
  let remaining = 30;
  resendSignupPinBtn.textContent = `Resend PIN in ${remaining} seconds`;
  signupPinCooldownTimer = window.setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      window.clearInterval(signupPinCooldownTimer);
      signupPinCooldownTimer = null;
      resendSignupPinBtn.disabled = false;
      resendSignupPinBtn.textContent = 'Resend PIN';
    } else resendSignupPinBtn.textContent = `Resend PIN in ${remaining} seconds`;
  }, 1000);
}

if (resendSignupPinBtn) resendSignupPinBtn.addEventListener('click', async () => {
  const email = document.getElementById('signup-email')?.value.trim();
  if (!email || resendSignupPinBtn.disabled) return;
  resendSignupPinBtn.disabled = true;
  try {
    const response = await fetch(`${window.APP_CONFIG.API_BASE}/resend-signup-pin`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await readAuthResponse(response);
    if (!response.ok) throw new Error(data.error || 'Could not resend PIN.');
    startSignupPinCooldown();
    const message = data.devPin
      ? `Local development email preview. Enter this verification PIN: ${data.devPin}`
      : 'A new verification PIN has been sent.';
    if (typeof window.successPopup === 'function') window.successPopup(message, 'PIN sent');
    else window.alert(message, 'PIN sent');
  } catch (error) {
    resendSignupPinBtn.disabled = false;
    if (typeof window.errorPopup === 'function') window.errorPopup(error.message, 'Unable to resend PIN');
    else window.alert(error.message, 'Unable to resend PIN', 'error');
  }
});
let signupVerified = false;
function setSignupButtonDisabled(disabled) {
  if (!signupButton) return;
  const locked = Boolean(disabled);
  signupButton.disabled = locked;
  signupButton.setAttribute('aria-disabled', String(locked));
  signupButton.classList.toggle('is-locked', locked);
}
if (signupButton && signupTermsCheckbox) {
  const updateSignupGate = () => setSignupButtonDisabled(!signupTermsCheckbox.checked || !signupAgeCheckbox?.checked);
  updateSignupGate();
  signupTermsCheckbox.addEventListener('change', updateSignupGate);
  signupAgeCheckbox?.addEventListener('change', updateSignupGate);
}
if (signupTermsLink) {
  signupTermsLink.addEventListener('click', () => {
    if (typeof window.showFooterModal === 'function') window.showFooterModal('terms');
  });
}
function setSignupButtonLabel(label) {
  const labelElement = signupButton?.querySelector('.signup-btn-label');
  if (labelElement) labelElement.textContent = label;
  else if (signupButton) signupButton.textContent = label;
}
if (signupButton) {
  signupButton.addEventListener('click', async () => {
    if (signupRequestInFlight) return;
    const showSignupMessage = (text, error = false) => {
      if (error) {
        if (typeof window.errorPopup === 'function') window.errorPopup(text, 'Unable to sign up');
        else window.alert(text, 'Unable to sign up', 'error');
        return;
      }
      if (typeof window.successPopup === 'function') window.successPopup(text, 'Verification email sent');
      else window.alert(text, 'Verification email sent');
    };

    const emailInput = document.getElementById('signup-email');
    if (!emailInput) {
      showSignupMessage('The signup form could not be loaded. Refresh the page and try again.', true);
      return;
    }
    const email = emailInput.value.trim();
    const passwordInput = document.getElementById('signup-password');
    const confirmPasswordInput = document.getElementById('signup-confirm-password');
    if (!passwordInput || !confirmPasswordInput) {
      showSignupMessage('The password fields could not be loaded. Refresh the page and try again.', true);
      return;
    }
    // Passwords are opaque strings: preserve symbols and intentional edge spaces.
    const password = passwordInput.value;
    const confirmPassword = confirmPasswordInput.value;

    if (signupVerificationPending) {
      const pin = document.getElementById('signup-pin').value.trim();
      if (!/^\d{6}$/.test(pin)) { showSignupMessage('Enter the 6-digit PIN sent to your email.', true); return; }
      signupRequestInFlight = true;
      setSignupButtonDisabled(true);
      signupButton.setAttribute('aria-busy', 'true');
      signupButton.classList.add('is-processing');
      setSignupButtonLabel('Checking PIN...');
      try {
        const verifyResponse = await fetch(`${window.APP_CONFIG.API_BASE}/verify-signup`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, pin })
        });
        const verifyData = await readAuthResponse(verifyResponse);
        if (!verifyResponse.ok) { showSignupMessage(verifyData.error || 'Email verification failed.', true); return; }
        // Verification creates the account and deletes its pending PIN row.
        // Do not let a later login failure prompt the user to reuse that PIN.
        signupVerified = true;
        signupVerificationPending = false;
        const loginResponse = await fetch(`${window.APP_CONFIG.API_BASE}/login`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const loginData = await readAuthResponse(loginResponse);
        if (!loginResponse.ok) { showSignupMessage('Your email is verified and your account was created. Please log in.', true); return; }
        if (loginData.needsAgeAttestation && !await acceptAgeTerms(loginData.token)) {
          showSignupMessage('Your email is verified. Log in and confirm that you are at least 18 to continue.', true);
          return;
        }
        localStorage.setItem('token', loginData.token);
        if (loginData.refreshToken) localStorage.setItem('refreshToken', loginData.refreshToken);
        localStorage.setItem('user', JSON.stringify(loginData.user));
        window.dispatchEvent(new Event('schedula:session-change'));
        signupVerified = true;
        if (localDevSignup) {
          try { sessionStorage.removeItem('schedula.local-dev-signup'); }
          catch (error) { console.warn('Could not clear local signup credentials:', error); }
        }
        const continueToSetup = () => redirectWithToken('./setup.html');
        if (typeof window.successPopup === 'function') {
          window.successPopup('Your email has been verified. Continue to set up your account.', 'Email verified', continueToSetup);
        } else {
          window.alert('Your email has been verified. Continue to set up your account.', 'Email verified');
          continueToSetup();
        }
      } catch (error) {
        if (signupVerified) showSignupMessage('Your email is verified and your account was created. Please log in.', true);
        else showSignupMessage('Email verification failed: ' + error.message, true);
      }
      finally {
        signupRequestInFlight = false;
        signupButton.classList.remove('is-processing');
        signupButton.removeAttribute('aria-busy');
        setSignupButtonDisabled(signupVerified);
        setSignupButtonLabel(signupVerified ? 'Verified' : 'Verify Email');
      }
      return;
    }

    if (!signupTermsCheckbox?.checked || !signupAgeCheckbox?.checked) {
      showSignupMessage('Agree to the Terms and confirm that you are at least 18 to create an account.', true);
      return;
    }

    if (!email || !password || !confirmPassword) { showSignupMessage('Please fill in all fields.', true); return; }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      showSignupMessage('Invalid email address format.', true);
      return;
    }

    if (password !== confirmPassword) {
      showSignupMessage('Passwords do not match.', true);
      return;
    }

    if (password.length < 6 || !/\d/.test(password) || !/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
      showSignupMessage('Password must be at least 6 characters and include a number, an uppercase letter, and a lowercase letter.', true);
      return;
    }

    signupRequestInFlight = true;
    setSignupButtonDisabled(true);
    signupButton.setAttribute('aria-busy', 'true');
    signupButton.classList.add('is-processing');
    setSignupButtonLabel('Sending PIN...');
    try {
      // Call signup endpoint
      const signupResponse = await fetch(`${window.APP_CONFIG.API_BASE}/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, ageConfirmed: signupAgeCheckbox.checked, termsAccepted: signupTermsCheckbox.checked })
      });
      const signupData = await readAuthResponse(signupResponse);

      if (!signupResponse.ok) {
        showSignupMessage(signupData.error || 'Signup failed.', true);
        return;
      }

      signupVerificationPending = true;
      document.getElementById('signup-password-group').hidden = true;
      document.getElementById('signup-confirm-password-group').hidden = true;
      document.getElementById('signup-pin-group').style.display = 'grid';
      startSignupPinCooldown();
      if (signupTermsGroup) signupTermsGroup.hidden = true;
      if (signupTermsCheckbox) signupTermsCheckbox.disabled = true;
      document.getElementById('signup-subtitle').textContent = `Enter the 6-digit PIN sent to ${email}.`;
      setSignupButtonLabel('Verify Email');
      showSignupMessage(signupData.alreadySent
        ? 'A PIN is already pending. Use the latest email; it expires 15 minutes after it was sent.'
        : signupData.devPin
          ? `Local development email preview. Enter this verification PIN: ${signupData.devPin}`
          : 'We sent a 6-digit verification PIN to your email address.');
    } catch (error) {
      showSignupMessage('Signup failed: ' + error.message, true);
    } finally {
      signupRequestInFlight = false;
      setSignupButtonDisabled(signupVerified || (!signupVerificationPending && Boolean(!signupTermsCheckbox?.checked || !signupAgeCheckbox?.checked)));
      signupButton.removeAttribute('aria-busy');
      signupButton.classList.remove('is-processing');
      setSignupButtonLabel(signupVerificationPending ? 'Verify Email' : 'Create Account');
    }
  });
}

// Password Reset Page Navigation
if (forgotButton) {
  forgotButton.addEventListener('click', () => {
    const pathname = window.location.pathname;
    if (pathname.includes('/pages/')) {
      window.location.href = './forgot-password.html';
    } else {
      window.location.href = './pages/forgot-password.html';
    }
  });
}

// Helper to display premium inline success/error alerts
function showMessage(text, isError = false, title, onClose) {
  if (isError) {
    if (typeof window.errorPopup === 'function') window.errorPopup(text, title || 'Unable to reset password');
    else window.alert(text, title || 'Unable to reset password', 'error');
    return;
  }
  if (typeof window.successPopup === 'function') window.successPopup(text, title || 'Success', onClose);
  else {
    window.alert(text, title || 'Success');
    if (typeof onClose === 'function') onClose();
  }
}

// Forgot Password Form Submit
const forgotSubmitBtn = document.getElementById('forgot-submit-btn');
if (forgotSubmitBtn) {
  forgotSubmitBtn.addEventListener('click', async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const emailInput = document.getElementById('reset-email');
    const email = emailInput.value.trim();
    if (!email) {
      showMessage('Please enter your email address.', true);
      return;
    }

    try {
      forgotSubmitBtn.disabled = true;
      forgotSubmitBtn.textContent = 'Sending...';

      const response = await fetch(`${window.APP_CONFIG.API_BASE}/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const data = await readAuthResponse(response);

      if (response.status === 404 || (data && data.exists === false)) {
        forgotSubmitBtn.disabled = false;
        forgotSubmitBtn.textContent = 'Send Reset PIN';
        if (window.confirmPopup) {
          window.confirmPopup(
            'This email address is not registered in our database. Would you like to sign up for a new account?',
            () => {
              window.location.href = './signup.html';
            },
            null,
            'Account Not Found'
          );
        } else {
          showMessage(data.error || 'This email address is not registered.', true);
        }
        return;
      }

      if (response.ok) {
        // Switch page layout state dynamically
        document.getElementById('forgot-title').textContent = 'Enter PIN';
        document.getElementById('forgot-subtitle').textContent = `A 6-digit verification PIN has been sent to ${email}.`;

        showMessage('A 6-digit verification PIN has been sent to your email address.', false, 'PIN sent');

        // Lock the email input field and switch views
        emailInput.disabled = true;
        document.getElementById('request-pin-section').style.display = 'none';
        document.getElementById('reset-password-section').style.display = 'block';
        const resendPinButton = document.getElementById('resend-reset-pin-btn');
        if (resendPinButton) {
          let remaining = 30;
          resendPinButton.disabled = true;
          resendPinButton.textContent = `Resend PIN in ${remaining} seconds`;
          const timer = window.setInterval(() => {
            remaining -= 1;
            if (remaining <= 0) {
              window.clearInterval(timer);
              resendPinButton.disabled = false;
              resendPinButton.textContent = 'Resend PIN';
            } else resendPinButton.textContent = `Resend PIN in ${remaining} seconds`;
          }, 1000);
        }
      } else {
        showMessage(data.error || 'Failed to submit reset request.', true);
        forgotSubmitBtn.disabled = false;
        forgotSubmitBtn.textContent = 'Send Reset PIN';
      }
    } catch (err) {
      showMessage('An error occurred. Please try again.', true);
      forgotSubmitBtn.disabled = false;
      forgotSubmitBtn.textContent = 'Send Reset PIN';
    }
  });
}

const resendResetPinBtn = document.getElementById('resend-reset-pin-btn');
if (resendResetPinBtn) resendResetPinBtn.addEventListener('click', async () => {
  resendResetPinBtn.disabled = true;
  try {
    const response = await fetch(`${window.APP_CONFIG.API_BASE}/resend-reset-pin`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: document.getElementById('reset-email').value.trim() })
    });
    const data = await readAuthResponse(response);
    if (!response.ok) throw new Error(data.error || 'Could not resend PIN.');
    showMessage('A new verification PIN has been sent.', false, 'PIN sent');
    let remaining = 30;
    resendResetPinBtn.textContent = `Resend PIN in ${remaining} seconds`;
    const timer = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) { window.clearInterval(timer); resendResetPinBtn.disabled = false; resendResetPinBtn.textContent = 'Resend PIN'; }
      else resendResetPinBtn.textContent = `Resend PIN in ${remaining} seconds`;
    }, 1000);
  } catch (error) { showMessage(error.message, true); resendResetPinBtn.disabled = false; }
});

// Reset Password Form Submit
const resetSubmitBtn = document.getElementById('reset-submit-btn');
if (resetSubmitBtn) {
  resetSubmitBtn.addEventListener('click', async (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const email = document.getElementById('reset-email').value.trim();
    const pin = document.getElementById('reset-pin').value.trim();
    const password = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-password').value;

    if (!pin || pin.length !== 6) {
      showMessage('Please enter the 6-digit verification PIN.', true);
      return;
    }

    if (!password || !confirmPassword) {
      showMessage('Please fill in both password fields.', true);
      return;
    }

    if (password !== confirmPassword) {
      showMessage('Passwords do not match.', true);
      return;
    }

    if (password.length < 6 || !/\d/.test(password) || !/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
      showMessage('Password must be at least 6 characters and include a number, an uppercase letter, and a lowercase letter.', true);
      return;
    }

    try {
      resetSubmitBtn.disabled = true;
      resetSubmitBtn.textContent = 'Resetting Password...';

      const response = await fetch(`${window.APP_CONFIG.API_BASE}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, pin, password })
      });
      const data = await readAuthResponse(response);
      if (response.ok) {
        showMessage(
          'Your password has been reset successfully. You can now sign in with your new password.',
          false,
          'Password reset',
          () => { window.location.href = './login.html'; }
        );
      } else {
        showMessage(data.error || 'Failed to reset password.', true);
        resetSubmitBtn.disabled = false;
        resetSubmitBtn.textContent = 'Reset Password';
      }
    } catch (err) {
      showMessage('An error occurred. Please try again.', true);
      resetSubmitBtn.disabled = false;
      resetSubmitBtn.textContent = 'Reset Password';
    }
  });
}

// Redirections between Login and Signup screens
if (signupLinkButton) {
  signupLinkButton.addEventListener('click', () => {
    window.location.href = './signup.html';
  });
}

if (loginLinkButton) {
  loginLinkButton.addEventListener('click', () => {
    window.location.href = './login.html';
  });
}

// Redirections to main splash page
if (closeButton) {
  if (window.location.pathname.includes('login.html') || window.location.pathname.includes('signup.html')) {
    closeButton.addEventListener('click', () => {
      window.location.href = '../index.html';
    });
  }
}


// Allow Enter key to trigger form submission
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const pinSection = document.getElementById('reset-password-section');
    if (pinSection && pinSection.style.display !== 'none') {
      const resetBtn = document.getElementById('reset-submit-btn');
      if (resetBtn && !resetBtn.disabled) resetBtn.click();
    } else {
      const forgotBtn = document.getElementById('forgot-submit-btn');
      if (forgotBtn && !forgotBtn.disabled) forgotBtn.click();
    }
  }
});
