const token = () => localStorage.getItem('token');
const getElement = window.APP_UTILS.getElement;

let currentStep = 0;
const profileSteps = 6;
const onboardingBlocks = [];
let onboardingScheduleId = null;
if (window.QuickAddExamples) {
  window.QuickAddExamples.mount(
    getElement('setup-quick-add-input'),
    getElement('setup-quick-add-examples-list'),
    { filter: example => example.expect.intent === 'block', featuredCategories: ['weekly_class'] }
  );
}

const api = (url, options = {}) => window.APP_API.request(url, options, {
  errorMessage: ({ data }) => data.error || 'Setup failed'
});

function showProgress(step) {
  document.querySelectorAll('[data-step-dot]').forEach(dot => {
    dot.classList.toggle('active', Number(dot.dataset.stepDot) <= step);
  });
}

function showStep(step) {
  currentStep = Math.max(0, Math.min(profileSteps - 1, step));
  document.querySelectorAll('[data-setup-slide]').forEach(slide => {
    slide.classList.toggle('active', Number(slide.dataset.setupSlide) === currentStep);
  });
  showProgress(currentStep);

  const backButton = getElement('setup-back-btn');
  backButton.disabled = currentStep === 0;
  backButton.hidden = currentStep === 0;

  const nextButton = getElement('setup-next-btn');
  nextButton.hidden = false;
  getElement('setup-quick-add-open').hidden = currentStep !== 0;
  getElement('setup-excel-upload').hidden = currentStep !== 0;
  getElement('setup-onboarding-actions').hidden = currentStep !== 0;
  getElement('setup-pagination').classList.toggle('is-onboarding', currentStep === 0);
  const isFinalStep = currentStep === profileSteps - 1;
  nextButton.querySelector('span').textContent = isFinalStep ? 'Save & finish' : 'Next';
  nextButton.classList.toggle('setup-final-save', isFinalStep);
  nextButton.classList.toggle('setup-next-btn', !isFinalStep);
  const icon = nextButton.querySelector('#setup-next-icon');
  if (icon) {
    icon.innerHTML = isFinalStep
      ? '<path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6"/>'
      : '<path d="M5 12h14M12 5l7 7-7 7"/>';
  }
  nextButton.setAttribute('aria-label', currentStep === profileSteps - 1 ? 'Save and finish setup' : 'Next setup step');
}

function validateCurrentStep() {
  if (currentStep === 1) {
    if (!getElement('display-name').value.trim()) {
      throw new Error('Please enter a display name.');
    }
  }

  if (currentStep === 2) {
    const commute = getElement('setup-commute-time').value.trim();
    const preferredBreak = getElement('setup-preferred-break-minutes').value.trim();
    if (!/^\d+$/.test(commute) || !/^\d+$/.test(preferredBreak) || Number(preferredBreak) > 1440) {
      throw new Error('Please enter a whole number.');
    }
  }

  if (currentStep === 5 && window.APP_PREFERENCES) {
    const root = getElement('main-content');
    const values = window.APP_PREFERENCES.serialize(root, false);
    const overlapError = window.APP_PREFERENCES.validate(values);
    if (overlapError) throw new Error(overlapError);
  }
}

async function loadSetup() {
  if (!token()) {
    window.location.href = 'login.html';
    return;
  }

  try {
    const cached = localStorage.getItem('user');
    if (cached) {
      const user = JSON.parse(cached);
      getElement('display-name').value = user.name || user.display_name || '';
    }
    const session = await window.APP_SESSION.get();
    getElement('display-name').value = session.name || session.display_name || session.email || '';
  } catch (error) {
    if (typeof window.noticePopup === 'function') {
      window.noticePopup(error.message, 'Unable to load profile');
    }
  }

  const preferenceRoot = getElement('main-content');
  if (preferenceRoot && window.APP_PREFERENCES) {
    await window.APP_PREFERENCES.load(preferenceRoot);
  }
  showStep(0);
  showProgress(0);
  openOnboardingSchedule();
}

async function finishSetup() {
  const displayName = getElement('display-name').value.trim();
  const response = await api('/user/profile', {
    method: 'PUT',
    body: JSON.stringify({ display_name: displayName })
  });

  await window.APP_PREFERENCES.save(getElement('main-content'));

  const session = response?.user || await window.APP_SESSION.get({ force: true });
  window.APP_SESSION.set(session);
}

async function importOnboardingSchedule(importedEvents) {
  const title = 'Imported schedule';
  const schedule = {
    title,
    schedule_type: 'weekly',
    configuration: importedEvents
  };
  if (onboardingScheduleId) {
    await api(`/schedules/${onboardingScheduleId}`, {
      method: 'PUT',
      body: JSON.stringify(schedule)
    });
    return;
  }

  const created = await api('/schedules', {
    method: 'POST',
    body: JSON.stringify({ title, schedule_type: 'weekly' })
  });
  if (!created || !created.id) throw new Error('The imported schedule could not be created.');

  try {
    await api(`/schedules/${created.id}`, {
      method: 'PUT',
      body: JSON.stringify(schedule)
    });
  } catch (error) {
    try {
      await api(`/schedules/${created.id}`, { method: 'DELETE' });
    } catch (cleanupError) {
      throw new Error(`${error.message} The empty schedule could not be cleaned up: ${cleanupError.message}`);
    }
    throw error;
  }
  onboardingScheduleId = created.id;
}

function continueToHome() {
  window.location.href = './home.html';
}

function findOnboardingConflict(block, existingBlocks) {
  return existingBlocks.find(existing =>
    block.weekdays.some(day => existing.weekdays.includes(day))
    && block.start_time < existing.end_time
    && block.end_time > existing.start_time
  );
}

function validateOnboardingBlock(block) {
  if (!block.title || !Array.isArray(block.weekdays) || !block.weekdays.length
    || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(block.start_time)
    || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(block.end_time)
    || block.end_time <= block.start_time
    || !['onsite', 'online'].includes(block.modality)) {
    throw new Error('The request did not produce a complete weekly block.');
  }
}

function renderOnboardingBlocks() {
  const list = getElement('setup-onboarding-list');
  const selectedDay = getElement('setup-events-day-filter').value;
  const visibleBlocks = onboardingBlocks
    .map((block, index) => ({ block, index }))
    .filter(({ block }) => selectedDay === 'all' || block.weekdays.includes(selectedDay))
    .sort((left, right) => left.block.start_time.localeCompare(right.block.start_time)
      || left.block.title.localeCompare(right.block.title));

  list.replaceChildren();
  list.classList.toggle('is-empty', visibleBlocks.length === 0);
  if (!visibleBlocks.length) {
    const emptyState = document.createElement('p');
    emptyState.textContent = onboardingBlocks.length
      ? `No weekly blocks scheduled for ${selectedDay}.`
      : 'No weekly blocks added yet.';
    list.appendChild(emptyState);
    return;
  }

  visibleBlocks.forEach(({ block, index }) => {
    const card = document.createElement('article');
    card.className = 'setup-onboarding-card';
    const details = document.createElement('div');
    const title = document.createElement('h4');
    title.textContent = block.title;
    const schedule = document.createElement('p');
    schedule.textContent = `${block.weekdays.join(', ')} · ${block.start_time}–${block.end_time} · ${block.modality === 'online' ? 'Online' : 'Onsite'}`;
    details.append(title, schedule);
    if (block.description) {
      const description = document.createElement('p');
      description.textContent = block.description;
      details.appendChild(description);
    }

    const removeButton = document.createElement('button');
    removeButton.className = 'setup-nav-btn';
    removeButton.type = 'button';
    removeButton.textContent = 'Remove';
    removeButton.setAttribute('aria-label', `Remove ${block.title}`);
    removeButton.addEventListener('click', () => {
      onboardingBlocks.splice(index, 1);
      renderOnboardingBlocks();
    });
    card.append(details, removeButton);
    list.appendChild(card);
  });
}

function openOnboardingSchedule(message = '') {
  const status = getElement('setup-schedule-status');
  status.textContent = message;
  status.classList.remove('is-error');
  renderOnboardingBlocks();
  showStep(0);
}

function openOnboardingQuickAdd() {
  const status = getElement('setup-quick-add-status');
  status.textContent = '';
  status.classList.remove('is-error');
  getElement('setup-quick-add-dialog').showModal();
  getElement('setup-quick-add-input').focus();
}

function openOnboardingUpload() {
  let importMessage = '';
  window.SchedulaScheduleExcel.open({
    getExistingEvents: () => onboardingBlocks,
    onImport: importedEvents => {
      onboardingBlocks.push(...importedEvents);
      renderOnboardingBlocks();
      importMessage = `${importedEvents.length} ${importedEvents.length === 1 ? 'weekly block' : 'weekly blocks'} added.`;
    },
    onClose: () => openOnboardingSchedule(importMessage)
  });
}

getElement('setup-events-day-filter').addEventListener('change', renderOnboardingBlocks);
getElement('setup-template-download').addEventListener('click', async event => {
  const button = event.currentTarget;
  const status = getElement('setup-schedule-status');
  button.disabled = true;
  status.classList.remove('is-error');
  try {
    await window.SchedulaScheduleExcel.downloadTemplate();
    status.textContent = 'The Excel template has been downloaded.';
  } catch (error) {
    status.textContent = error.message;
    status.classList.add('is-error');
  } finally {
    button.disabled = false;
  }
});

getElement('setup-quick-add-open').addEventListener('click', openOnboardingQuickAdd);
getElement('setup-excel-upload').addEventListener('click', openOnboardingUpload);

getElement('setup-quick-add-submit').addEventListener('click', async () => {
  const input = getElement('setup-quick-add-input');
  const submitButton = getElement('setup-quick-add-submit');
  const status = getElement('setup-quick-add-status');
  submitButton.disabled = true;
  status.classList.remove('is-error');
  status.textContent = 'Analyzing your request…';

  try {
    const parsed = await window.QuickAddParser.parse(input.value);
    if (parsed.intent === 'error') throw new Error(parsed.message);
    if (parsed.intent === 'meeting') {
      throw new Error('Meeting requests can be added from the Builder after setup.');
    }

    if (parsed.intent === 'delete') {
      const matches = onboardingBlocks.filter(block =>
        (!parsed.weekday || block.weekdays.includes(parsed.weekday))
        && (!parsed.subject || block.title.toLowerCase().includes(parsed.subject.toLowerCase()))
      );
      if (matches.length !== 1) {
        throw new Error(matches.length
          ? 'More than one block matches. Add its title to identify which one to remove.'
          : 'No matching weekly block was found.');
      }
      const [removed] = onboardingBlocks.splice(onboardingBlocks.indexOf(matches[0]), 1);
      input.value = '';
      getElement('setup-quick-add-dialog').close();
      openOnboardingSchedule(`Removed “${removed.title}” from this setup schedule.`);
      return;
    }

    const pendingBlocks = [...onboardingBlocks];
    parsed.blocks.forEach(block => {
      validateOnboardingBlock(block);
      const conflict = findOnboardingConflict(block, pendingBlocks);
      if (conflict) throw new Error(`“${block.title}” overlaps “${conflict.title}”. Nothing was added.`);
      pendingBlocks.push(block);
    });

    onboardingBlocks.splice(0, onboardingBlocks.length, ...pendingBlocks);
    input.value = '';
    getElement('setup-quick-add-dialog').close();
    openOnboardingSchedule(`${parsed.blocks.length} ${parsed.blocks.length === 1 ? 'weekly block' : 'weekly blocks'} added.`);
  } catch (error) {
    status.textContent = error.message;
    status.classList.add('is-error');
  } finally {
    submitButton.disabled = false;
  }
});

getElement('setup-quick-add-back').addEventListener('click', () => {
  getElement('setup-quick-add-dialog').close();
  openOnboardingSchedule();
});
getElement('setup-quick-add-input').addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    getElement('setup-quick-add-submit').click();
  }
});
getElement('setup-quick-add-dialog').addEventListener('cancel', event => event.preventDefault());

getElement('setup-back-btn').addEventListener('click', () => showStep(currentStep - 1));
getElement('setup-next-btn').addEventListener('click', async () => {
  try {
    validateCurrentStep();
  } catch (error) {
    if (typeof window.noticePopup === 'function') {
      window.noticePopup(error.message, 'Check setup');
    }
    return;
  }

  if (currentStep === 0) {
    const nextButton = getElement('setup-next-btn');
    const status = getElement('setup-schedule-status');
    nextButton.disabled = true;
    status.textContent = '';
    status.classList.remove('is-error');
    try {
      if (onboardingBlocks.length || onboardingScheduleId) {
        await importOnboardingSchedule(onboardingBlocks);
      }
      showStep(1);
    } catch (error) {
      status.textContent = error.message;
      status.classList.add('is-error');
    } finally {
      nextButton.disabled = false;
    }
    return;
  }

  if (currentStep < profileSteps - 1) {
    showStep(currentStep + 1);
    return;
  }

  const nextButton = getElement('setup-next-btn');
  nextButton.disabled = true;
  nextButton.querySelector('span').textContent = 'Saving...';
  try {
    await finishSetup();
    continueToHome();
  } catch (error) {
    if (typeof window.noticePopup === 'function') {
      window.noticePopup(error.message, 'Unable to complete setup');
    }
  } finally {
    nextButton.disabled = false;
    nextButton.querySelector('span').textContent = 'Save & finish';
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', loadSetup);
} else {
  loadSetup();
}
