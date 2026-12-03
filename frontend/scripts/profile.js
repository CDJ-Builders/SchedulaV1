/** Generic profile and preference controls. */

const getElement = window.APP_UTILS.getElement;
let savedAccountValues = '';
let savedPreferenceValues = '';

function accountValues() {
  return JSON.stringify(['profile-display-name', 'profile-email'].map(id => getElement(id).value.trim()));
}

function preferenceValues() {
  const root = getElement('profile-preferences');
  const values = window.APP_PREFERENCES.serialize(root);
  const tolerance = root.querySelector('input[type="radio"][name="max_back_to_back"]:checked');
  if (tolerance) values.max_back_to_back = Number(tolerance.value);
  return JSON.stringify(values);
}

function updateUnsavedBubbles() {
  const accountBubble = getElement('profile-account-unsaved');
  const preferencesBubble = getElement('profile-preferences-unsaved');
  if (savedAccountValues) accountBubble.hidden = accountValues() === savedAccountValues;
  if (savedPreferenceValues) preferencesBubble.hidden = preferenceValues() === savedPreferenceValues;
}

getElement('profile-account-fields').addEventListener('input', updateUnsavedBubbles);
getElement('profile-preferences').addEventListener('input', updateUnsavedBubbles);
getElement('profile-preferences').addEventListener('change', updateUnsavedBubbles);

let unsavedProfilePromptOpen = false;
let pendingProfileLeave = null;
const profileUnsavedDialog = getElement('profile-unsaved-dialog');

function hasUnsavedProfileChanges() {
  return Boolean(savedAccountValues && accountValues() !== savedAccountValues)
    || Boolean(savedPreferenceValues && preferenceValues() !== savedPreferenceValues);
}

function stayOnProfile() {
  unsavedProfilePromptOpen = false;
  pendingProfileLeave = null;
}

getElement('profile-unsaved-stay').addEventListener('click', () => {
  profileUnsavedDialog.close();
  stayOnProfile();
});
getElement('profile-unsaved-leave').addEventListener('click', () => {
  const leave = pendingProfileLeave;
  pendingProfileLeave = null;
  profileUnsavedDialog.close();
  leave?.();
});
profileUnsavedDialog.addEventListener('cancel', stayOnProfile);

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest?.('a[href]');
  if (!link || link.target && link.target !== '_self' || link.hasAttribute('download') || !hasUnsavedProfileChanges()) return;

  const destination = new URL(link.href, window.location.href);
  const current = new URL(window.location.href);
  if (!['http:', 'https:'].includes(destination.protocol)
    || destination.origin === current.origin
      && destination.pathname === current.pathname
      && destination.search === current.search) return;

  event.preventDefault();
  if (unsavedProfilePromptOpen) return;
  unsavedProfilePromptOpen = true;

  const leaveProfile = () => window.location.assign(destination.href);
  if (typeof window.confirmPopup === 'function') {
    window.confirmPopup(
      'You have unsaved profile changes. Save your changes before leaving. If you leave now, they will be lost.',
      leaveProfile,
      stayOnProfile,
      'Unsaved profile changes',
      'warning'
    );
  } else {
    pendingProfileLeave = leaveProfile;
    profileUnsavedDialog.showModal();
  }
}, true);

const api = (url, options = {}) => window.APP_API.request(url, options, {
  errorMessage: ({ data }) => data.error || 'Request failed'
});

async function loadProfile() {
  const displayName = getElement('profile-display-name');
  const email = getElement('profile-email');
  const cachedUser = localStorage.getItem('user');
  if (cachedUser) {
    try {
      const cached = JSON.parse(cachedUser);
      if (displayName && document.activeElement !== displayName) displayName.value = cached.name || cached.display_name || '';
      if (email && document.activeElement !== email) email.value = cached.email || '';
    } catch {
      // Ignore malformed session cache and continue with the server response.
    }
  }

  const initialName = displayName.value;
  const initialEmail = email.value;
  savedAccountValues = accountValues();
  finishProfileLoading(getElement('profile-account-fields'));

  let data = null;

  try {
    data = await window.APP_SESSION.get();
  } catch (error) {
    const cachedUser = localStorage.getItem('user');
    if (cachedUser) {
      try {
        data = JSON.parse(cachedUser);
      } catch {
        data = null;
      }
    }
  }

  if (!data) throw new Error('Unable to load profile data');

  if (!displayName || !email) return;

  const serverName = data.name || data.display_name || data.email || '';
  const serverEmail = data.email || '';
  if (displayName.value === initialName) displayName.value = serverName;
  if (email.value === initialEmail) email.value = serverEmail;
  savedAccountValues = JSON.stringify([serverName.trim(), serverEmail.trim()]);
}

function finishProfileLoading(root) {
  root?.classList.remove('is-loading');
  root?.removeAttribute('aria-busy');
  if (root) root.inert = false;
  if (root?.id === 'profile-preferences') getElement('save-preferences-btn').disabled = false;
}

window.populateProfileFromUser = function (user) {
  if (!user) return;

  const displayName = getElement('profile-display-name');
  const email = getElement('profile-email');

  if (displayName) displayName.value = user.name || user.display_name || user.email || '';
  if (email) email.value = user.email || '';
};

async function loadPreferences() {
  const root = getElement('profile-preferences');
  const edits = new Map();
  const rememberEdit = event => {
    const control = event.target.closest?.('[data-pref-column]');
    if (!control) return;
    const group = control.type === 'radio' ? [...root.querySelectorAll(`input[type="radio"][name="${control.name}"]`)] : [control];
    group.forEach(item => edits.set(item, item.type === 'checkbox' || item.type === 'radio' ? item.checked : item.value));
  };
  root?.addEventListener('input', rememberEdit);
  root?.addEventListener('change', rememberEdit);
  finishProfileLoading(root);
  try {
    if (root && window.APP_PREFERENCES) {
      const result = await window.APP_PREFERENCES.load(root, { silent: true });
      if (result?.error) {
        const status = getElement('profile-load-message');
        status.textContent = `Preferences could not load. Default values are shown. ${result.error}`;
        status.hidden = false;
      }
    }
  } finally {
    if (root && window.APP_PREFERENCES) savedPreferenceValues = preferenceValues();
    edits.forEach((value, control) => {
      if (control.type === 'checkbox' || control.type === 'radio') control.checked = value;
      else control.value = value;
    });
    const tolerance = root?.querySelector('input[type="radio"][name="max_back_to_back"]:checked');
    if (tolerance) root.dataset.maxBackToBack = tolerance.value;
    root?.removeEventListener('input', rememberEdit);
    root?.removeEventListener('change', rememberEdit);
    updateUnsavedBubbles();
  }
}

getElement('save-profile-btn').addEventListener('click', async () => {
  const saveButton = getElement('save-profile-btn');
  const displayName = getElement('profile-display-name').value.trim();
  const email = getElement('profile-email').value.trim();

  if (!displayName) {
    if (typeof window.noticePopup === 'function') {
      window.noticePopup('Please enter a display name.', 'Warning');
    } else {
      alert('Please enter a display name.');
    }
    return;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    if (typeof window.noticePopup === 'function') {
      window.noticePopup('Invalid email format. Enter an address like name@example.com.', 'Invalid email');
    } else {
      alert('Invalid email format. Enter an address like name@example.com.');
    }
    return;
  }

  saveButton.disabled = true;
  saveButton.textContent = 'Saving...';

  try {
    const response = await api('/user/profile', {
      method: 'PUT',
      body: JSON.stringify({
        display_name: displayName,
        email
      })
    });

    const updatedUser = response?.user || await window.APP_SESSION.get({ force: true }).catch(() => null);
    const cachedUser = localStorage.getItem('user');
    let nextUser = updatedUser;
    if (!nextUser && cachedUser) {
      try { nextUser = JSON.parse(cachedUser); } catch { nextUser = null; }
    }
    if (nextUser) {
      nextUser.name = getElement('profile-display-name').value.trim();
      nextUser.email = getElement('profile-email').value.trim();
      window.APP_SESSION.set(nextUser);
    }

    if (typeof window.successPopup === 'function') {
      window.successPopup('Profile saved successfully.', 'Profile saved');
    } else {
      alert('Profile saved.');
    }
    savedAccountValues = accountValues();
    updateUnsavedBubbles();
  } catch (error) {
    if (typeof window.noticePopup === 'function') {
      if (error.message.includes('already exists')) {
        window.noticePopup('This email address already exists on another account.', 'Email already exists');
      } else if (error.message.toLowerCase().includes('invalid email')) {
        window.noticePopup('Invalid email format. Enter an address like name@example.com.', 'Invalid email');
      } else {
        window.noticePopup(error.message, 'Unable to save');
      }
    } else {
      alert(error.message);
    }
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Save profile';
  }
});

getElement('save-preferences-btn').addEventListener('click', async () => {
  const root = getElement('profile-preferences');
  try {
    const profileRadios = [...root.querySelectorAll('input[type="radio"]')];
    const radioControls = profileRadios.length ? profileRadios : [...document.querySelectorAll('input[type="radio"]')];
    const selectedTolerance = radioControls.find(radio => radio.checked);
    if (!selectedTolerance) throw new Error('Select a back-to-back tolerance before saving.');
    await window.APP_PREFERENCES.save(root, {
      max_back_to_back: Number(selectedTolerance.value)
    });
    savedPreferenceValues = preferenceValues();
    updateUnsavedBubbles();
    if (typeof window.successPopup === 'function') {
      window.successPopup('Preferences saved successfully.', 'Preferences saved');
    } else {
      alert('Preferences saved.');
    }
  } catch (error) {
    if (typeof window.noticePopup === 'function') {
      window.noticePopup(error.message, 'Unable to save preferences');
    } else {
      alert(error.message);
    }
  }
});

getElement('delete-account-btn').addEventListener('click', () => {
  confirmPopup(
    'Delete your account and schedules? This cannot be undone.',
    async () => {
      try {
        await api('/user/profile', { method: 'DELETE' });
        localStorage.clear();
        window.location.href = '../index.html';
      } catch (error) {
        alert(error.message);
      }
    },
    null,
    'Delete account',
    'error'
  );
});

async function initializeProfilePage() {
  initializeProfileCarousel();
  const preferenceRoot = getElement('profile-preferences');
  if (preferenceRoot && window.APP_PREFERENCES) {
    window.addEventListener('storage', event => {
      if (event.key?.startsWith('schedula.preferences.backToBack:')) {
        window.APP_PREFERENCES.load(preferenceRoot);
      }
    });
  }

  if (!getToken()) {
    window.location.href = 'login.html';
    return;
  }

  const preferencesLoad = loadPreferences();
  try {
    await loadProfile();
  } catch (error) {
    setAvailabilityMessage(error.message, true);
  } finally {
    finishProfileLoading(getElement('profile-account-fields'));
    updateUnsavedBubbles();
  }
  await preferencesLoad;
}

function initializeProfileCarousel() {
  const carousel = getElement('profile-carousel');
  if (!carousel) return;

  const slides = [...carousel.querySelectorAll('[data-profile-slide]')];
  const backButton = getElement('profile-back-btn');
  const nextButton = getElement('profile-next-btn');
  let current = 0;

  const showPage = (index, moveFocus = false) => {
    current = Math.max(0, Math.min(index, slides.length - 1));
    slides.forEach((slide, slideIndex) => {
      const active = slideIndex === current;
      slide.classList.toggle('active', active);
      slide.setAttribute('aria-hidden', String(!active));
      slide.inert = !active;
    });
    backButton.hidden = current === 0;
    nextButton.hidden = current === slides.length - 1;
    if (moveFocus) slides[current].querySelector('h2')?.focus({ preventScroll: true });
  };

  backButton.addEventListener('click', () => showPage(current - 1, true));
  nextButton.addEventListener('click', () => showPage(current + 1, true));
  slides.forEach(slide => slide.querySelector('h2')?.setAttribute('tabindex', '-1'));
  showPage(0);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeProfilePage);
} else {
  initializeProfilePage();
}
