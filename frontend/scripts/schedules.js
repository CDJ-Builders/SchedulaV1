/**
 * Purpose: weekly schedule builder and recommendation dialog.
 * Loaded by builder.html after api.js and shared UI scripts; requires APP_API, APP_UTILS, and APP_CONFIG.
 * Provides schedule editing globals used by builder controls.
 */
const SCHEDULE_TYPES = Object.freeze({ WEEKLY: 'weekly' });
const scheduleType = SCHEDULE_TYPES.WEEKLY;
const DUPLICATE_SCHEDULE_OPTION = 'duplicate';
const eventsList = document.getElementById('scheduledList');
const eventsDayFilter = document.getElementById('events-day-filter');
const unsavedBlocksTip = document.getElementById('unsaved-blocks-tip');
const unaddedBlockTip = document.getElementById('unadded-block-tip');
const blockFormInputIds = ['event-title', 'event-weekdays', 'event-modality', 'event-start', 'event-end', 'event-description'];
const scheduleSelector = document.getElementById('schedule-selector');
const scheduleNameInput = document.getElementById('schedule-name-input');
const builderActionsToggle = document.getElementById('builder-actions-toggle');
const builderActionsMenu = document.getElementById('builder-actions-menu');
const scheduleExcelButton = document.getElementById('schedule-excel-btn');
const quickAddOpenButton = document.getElementById('quick-add-open');
const quickAddDialog = document.getElementById('quick-add-dialog');
const quickAddInput = document.getElementById('quick-add-input');
if (window.QuickAddExamples) {
  window.QuickAddExamples.mount(quickAddInput, document.getElementById('quick-add-examples-list'));
}
const quickAddButton = document.getElementById('quick-add-submit');
const quickAddButtonLabel = quickAddButton.querySelector('.quick-add-submit-label');
const quickAddStatus = document.getElementById('quick-add-status');
const addEventButton = document.getElementById('add-event-btn');
const smartScheduleButton = document.getElementById('smart-schedule-btn');
const smartScheduleDialog = document.getElementById('smart-schedule-dialog');
const editWeeklyBlockDialog = document.getElementById('edit-weekly-block-dialog');
const editBlockTitleInput = document.getElementById('edit-block-title');
const editBlockWeekdayInput = document.getElementById('edit-block-weekday');
const editBlockModalityInput = document.getElementById('edit-block-modality');
const editBlockStartInput = document.getElementById('edit-block-start');
const editBlockEndInput = document.getElementById('edit-block-end');
const editBlockDescriptionInput = document.getElementById('edit-block-description');
const eventTitleInput = document.getElementById('event-title');
const eventModalityInput = document.getElementById('event-modality');
const smartScheduleTitle = document.getElementById('smart-schedule-title-input');
const smartScheduleModality = document.getElementById('smart-schedule-modality');
const smartScheduleDuration = document.getElementById('smart-schedule-duration-hours');
const smartScheduleType = document.getElementById('smart-schedule-type');
const smartScheduleGenerateButton = document.getElementById('smart-schedule-generate');
const smartScheduleStatus = document.getElementById('smart-schedule-status');
const quickAddRequestNote = document.getElementById('quick-add-request-note');
const smartScheduleModel = document.getElementById('smart-schedule-model');
const smartScheduleModelName = document.getElementById('smart-schedule-model-name');
const smartScheduleResults = document.getElementById('smart-schedule-results-list');
const smartScheduleWarnings = document.getElementById('smart-schedule-warnings');
const smartScheduleFooterHint = document.getElementById('smart-schedule-footer-hint');
const saveScheduleButton = document.getElementById('save-schedule-btn');
const deleteScheduleButton = document.getElementById('delete-schedule-btn');
const builderMessage = document.getElementById('builder-message');

let schedules = [];
let activeScheduleId = 'new';
let events = [];
let smartScheduleLoading = false;
let editingBlockIndex = null;

function setMessage(message, isError = false) {
  builderMessage.textContent = message;
  builderMessage.classList.toggle('text-error-center', isError);
}

function showBuilderNotice(message, title) {
  if (typeof window.noticePopup === 'function') {
    window.noticePopup(message, title);
    return;
  }
  const existing = document.querySelector('.builder-notice-fallback');
  if (existing) existing.remove();
  const notice = document.createElement('div');
  notice.className = 'custom-modal-overlay builder-notice-fallback active';
  notice.innerHTML = `
    <div class="custom-modal" role="dialog" aria-modal="true" aria-labelledby="builder-notice-title">
      <div class="custom-modal-title warning-text" id="builder-notice-title">${title || 'Notice'}</div>
      <div class="custom-modal-body">${message}</div>
      <div class="custom-modal-actions">
        <button class="custom-modal-btn warning" type="button">OK</button>
      </div>
    </div>`;
  document.body.appendChild(notice);
  const close = () => notice.remove();
  notice.querySelector('button').addEventListener('click', close);
  notice.addEventListener('click', event => {
    if (event.target === notice) close();
  });
}

function setSmartScheduleStatus(message, isError = false) {
  smartScheduleStatus.textContent = message;
  smartScheduleStatus.classList.toggle('is-error', isError);
}

function resetSmartScheduleResults() {
  smartScheduleResults.replaceChildren();
  smartScheduleModel.hidden = true;
  smartScheduleModelName.textContent = '';
  smartScheduleWarnings.hidden = true;
  smartScheduleWarnings.textContent = '';
  smartScheduleFooterHint.hidden = true;
}

function updateSmartScheduleEligibility(showPrompt = true) {
  const missingTitle = !smartScheduleTitle.value.trim();
  const missingModality = !['onsite', 'online'].includes(smartScheduleModality.value);
  const missing = [];
  if (missingTitle) missing.push('a meeting title');
  if (missingModality) missing.push('a modality');

  smartScheduleGenerateButton.disabled = smartScheduleLoading || missing.length > 0;
  if (showPrompt && !smartScheduleLoading) {
    if (missing.length) {
      setSmartScheduleStatus(`Enter ${missing.join(' and ')} to unlock recommendations.`, true);
    } else {
      setSmartScheduleStatus('Title and modality are set. Choose a duration and type to show the ranked slots.');
    }
  }
  return missing;
}

function openSmartScheduleDialog(options = {}) {
  resetSmartScheduleResults();
  smartScheduleTitle.value = options.title || eventTitleInput.value;
  smartScheduleModality.value = eventModalityInput.value;
  if (options.durationMinutes) {
    smartScheduleDuration.value = String(options.durationMinutes / 60);
  }
  if (options.type) smartScheduleType.value = options.type;
  quickAddRequestNote.textContent = options.constraints?.length
    ? `This request mentions ${options.constraints.join(' and ')}, but Smart Schedule currently returns weekly suggestions and cannot filter by those constraints. Review the suggested weekday and time before using one.`
    : '';
  quickAddRequestNote.hidden = !options.constraints?.length;
  smartScheduleDialog.showModal();
  if (activeScheduleId === 'new') {
    setSmartScheduleStatus('Save this schedule before requesting suggestions.', true);
  } else {
    const savedSchedule = schedules.find(schedule => schedule.id === activeScheduleId);
    if (JSON.stringify(events) !== JSON.stringify(parseConfiguration(savedSchedule?.configuration))) {
      setSmartScheduleStatus('Save your latest weekly blocks before requesting suggestions.', true);
    } else {
      setSmartScheduleStatus('Choose a duration and meeting type, then show the top five times.');
    }
  }
  const missing = updateSmartScheduleEligibility(false);
  if (missing.length) {
    setSmartScheduleStatus(`Enter ${missing.join(' and ')} here before requesting recommendations.`, true);
    (missing.includes('a meeting title') ? smartScheduleTitle : smartScheduleModality).focus();
  } else {
    smartScheduleDuration.focus();
  }
}

smartScheduleTitle.addEventListener('input', () => {
  eventTitleInput.value = smartScheduleTitle.value;
  updateSmartScheduleEligibility();
});
smartScheduleModality.addEventListener('change', () => {
  eventModalityInput.value = smartScheduleModality.value;
  eventModalityInput.dispatchEvent(new Event('change', { bubbles: true }));
  updateUnaddedBlockTip();
  updateSmartScheduleEligibility();
});

function syncControlValue(element, value) {
  if (!element) return;
  element.value = value;
  if (element.tagName === 'INPUT') element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

function chooseRecommendation(item, rank) {
  syncControlValue(document.getElementById('event-weekdays'), item.weekday);
  syncControlValue(document.getElementById('event-start'), item.start_time);
  syncControlValue(document.getElementById('event-end'), item.end_time);
  updateUnaddedBlockTip();
  smartScheduleDialog.close();
  setMessage('');
  document.getElementById('event-title').focus();
  const message = `Recommendation #${rank} selected: ${item.weekday}, ${item.start_time}–${item.end_time}. Review the block, then choose Add block to confirm.`;
  if (typeof window.noticePopup === 'function') window.noticePopup(message, 'Time selected');
  else showBuilderNotice(message, 'Time selected');
}

/** Render ranked model suggestions in the builder dialog. @param {object} data @returns {void} */
function renderScheduleRecommendations(data) {
  resetSmartScheduleResults();
  const recommendations = Array.isArray(data.recommendations) ? data.recommendations.slice(0, 5) : [];
  if (data.model && typeof data.model.name === 'string' && typeof data.model.version === 'string') {
    smartScheduleModelName.textContent = `${data.model.name} · version ${data.model.version}`;
    smartScheduleModel.hidden = false;
  }

  if (!recommendations.length) {
    setSmartScheduleStatus(data.warnings?.[0] || 'No feasible times were found for this schedule.', true);
    return;
  }

  smartScheduleFooterHint.hidden = false;
  setSmartScheduleStatus(`Choose one of the top ${recommendations.length} ranked times.`);
  recommendations.forEach((item, index) => {
    const rank = index + 1;
    const row = document.createElement('li');
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'smart-schedule-option';
    option.setAttribute('aria-label', `Choose recommendation ${rank}: ${item.weekday}, ${item.start_time} to ${item.end_time}`);

    const rankBadge = document.createElement('span');
    rankBadge.className = 'smart-schedule-rank';
    rankBadge.textContent = String(rank).padStart(2, '0');
    rankBadge.setAttribute('aria-hidden', 'true');

    const slot = document.createElement('span');
    slot.className = 'smart-schedule-slot';
    const day = document.createElement('strong');
    day.textContent = smartScheduleTitle.value.trim() || item.weekday;
    const time = document.createElement('span');
    const modalityLabel = smartScheduleModality.value === 'online' ? 'Online' : 'Onsite';
    time.textContent = `${item.weekday} · ${item.start_time}–${item.end_time} · ${modalityLabel}`;
    slot.append(day, time);

    const score = document.createElement('span');
    score.className = 'smart-schedule-score';
    score.textContent = Number.isFinite(item.score) ? `Score ${item.score.toFixed(3)}` : 'Ranked';

    const action = document.createElement('span');
    action.className = 'smart-schedule-choose';
    action.textContent = 'Choose';

    option.append(rankBadge, slot, score, action);
    option.addEventListener('click', () => chooseRecommendation(item, rank));
    row.appendChild(option);
    smartScheduleResults.appendChild(row);
  });

  if (data.warnings?.length) {
    smartScheduleWarnings.textContent = data.warnings.join(' ');
    smartScheduleWarnings.hidden = false;
  }
}

function value(id) {
  return document.getElementById(id)?.value.trim() || '';
}

function selectedWeekdays() {
  const weekday = document.getElementById('event-weekdays').value;
  return weekday ? [weekday] : [];
}

function eventFromForm() {
  return {
    title: value('event-title'),
    description: value('event-description'),
    weekdays: selectedWeekdays(),
    start_time: value('event-start'),
    end_time: value('event-end'),
    modality: value('event-modality')
  };
}

function validateBlock(block) {
  if (!block.title || !block.start_time || !block.end_time) return 'Title, start time, and end time are required.';
  if (!['onsite', 'online'].includes(block.modality)) return 'Choose whether this event is onsite or online.';
  if (block.weekdays.length !== 1) return 'Select one weekday.';
  if (block.end_time <= block.start_time) return 'End time must be later than start time.';
  return null;
}

function findBlockConflict(block, otherBlocks) {
  return otherBlocks.find(existing =>
    block.weekdays.some(day => existing.weekdays.includes(day))
    && block.start_time < existing.end_time
    && block.end_time > existing.start_time
  ) || null;
}

/** Find overlapping blocks in a proposed weekly schedule. @param {Array<object>} blocks @returns {object|null} */
function findScheduleConflict(blocks) {
  for (let index = 0; index < blocks.length; index += 1) {
    const conflict = findBlockConflict(blocks[index], blocks.slice(0, index));
    if (conflict) {
      const weekday = blocks[index].weekdays.find(day => conflict.weekdays.includes(day));
      return `“${blocks[index].title}” overlaps “${conflict.title}” on ${weekday}.`;
    }
  }
  return null;
}

function setQuickAddStatus(message, isError = false) {
  quickAddStatus.textContent = message;
  quickAddStatus.classList.toggle('is-error', isError);
}

async function runQuickAdd() {
  if (quickAddButton.disabled) return;
  quickAddButton.disabled = true;
  quickAddButtonLabel.textContent = 'Analyzing…';
  setQuickAddStatus('Analyzing your request…');

  try {
    const parsed = await window.QuickAddParser.parse(quickAddInput.value);
    if (parsed.intent === 'error') {
      setQuickAddStatus(parsed.message, true);
      quickAddInput.focus();
      return;
    }

    if (parsed.intent === 'block') {
      const conflict = parsed.blocks
        .map((block, index) => ({
          block,
          existing: findBlockConflict(block, [...events, ...parsed.blocks.slice(0, index)])
        }))
        .find(item => item.existing);
      if (conflict) {
        const day = conflict.block.weekdays.find(weekday => conflict.existing.weekdays.includes(weekday));
        setQuickAddStatus(`“${conflict.block.title}” overlaps “${conflict.existing.title}” on ${day}. Nothing was added.`, true);
        return;
      }

      events.push(...parsed.blocks);
      renderEvents();
      quickAddInput.value = '';
      const multipleBlocks = parsed.blocks.length > 1;
      const message = `${multipleBlocks ? 'Weekly blocks' : 'Weekly block'} added. Save the schedule to sync ${multipleBlocks ? 'them' : 'it'}.`;
      quickAddDialog.close();
      if (typeof window.successPopup === 'function') {
        window.successPopup(message, `${multipleBlocks ? 'Weekly blocks' : 'Weekly block'} added`);
      } else {
        setMessage(message);
      }
      return;
    }

    if (parsed.intent === 'meeting') {
      if (activeScheduleId === 'new') {
        setQuickAddStatus('Save this schedule before requesting smart-scheduling suggestions.', true);
        return;
      }
      eventTitleInput.value = parsed.title;
      setQuickAddStatus(parsed.needsDuration
        ? 'Choose a whole-hour duration in Smart Schedule to continue.'
        : 'Review the meeting request and choose a modality to find suggested times.');
      quickAddDialog.close();
      openSmartScheduleDialog({
        title: parsed.title,
        durationMinutes: parsed.durationMinutes,
        type: ['project', 'event'].includes(parsed.context) ? parsed.context : 'meeting',
        constraints: parsed.constraints
      });
      if (parsed.needsDuration) smartScheduleDuration.focus();
      else if (!['onsite', 'online'].includes(smartScheduleModality.value)) smartScheduleModality.focus();
      return;
    }

    const candidates = events.filter(block =>
      (!parsed.weekday || block.weekdays.includes(parsed.weekday))
      && (!parsed.subject || block.title.toLowerCase().includes(parsed.subject.toLowerCase()))
    );
    if (candidates.length !== 1) {
      setQuickAddStatus(candidates.length
        ? `More than one block matches. Add its title to identify which one to remove. Matches: ${candidates.map(block => block.title).join(', ')}.`
        : 'No matching weekly block was found.', true);
      return;
    }

    const [candidate] = candidates;
    const removeBlock = () => {
      const index = events.indexOf(candidate);
      if (index < 0) return;
      events.splice(index, 1);
      renderEvents();
    };
    const message = `Remove “${candidate.title}”${parsed.weekday ? ` from ${parsed.weekday}` : ''}? Save the schedule to sync this change.`;
    quickAddDialog.close();
    if (typeof window.confirmPopup === 'function') {
      window.confirmPopup(message, removeBlock, null, 'Remove weekly block', 'warning');
    } else if (window.confirm(message)) {
      removeBlock();
    }
  } catch (error) {
    setQuickAddStatus(error.message, true);
  } finally {
    quickAddButton.disabled = false;
    quickAddButtonLabel.textContent = 'Quick Add';
  }
}

function clearEventForm() {
  ['event-title', 'event-start', 'event-end', 'event-description'].forEach(id => {
    document.getElementById(id).value = '';
  });
  document.getElementById('event-weekdays').value = '';
  document.getElementById('event-modality').value = '';
  updateUnaddedBlockTip();
}

function updateUnaddedBlockTip() {
  if (!unaddedBlockTip) return;
  const hasFormDetails = blockFormInputIds.some(id => document.getElementById(id)?.value.trim());
  unaddedBlockTip.hidden = !hasFormDetails;
}

function formatBlock(block) {
  const modality = block.modality === 'online' ? 'Online' : 'Onsite';
  return `${block.weekdays.join(', ')} · ${block.start_time}–${block.end_time} · ${modality}`;
}

function renderEvents() {
  eventsList.setAttribute('aria-busy', 'false');
  eventsList.innerHTML = '';
  updateUnsavedBlocksTip();
  if (!events.length) {
    eventsList.innerHTML = '<p class="events-empty-state">No weekly blocks added yet.</p>';
    return;
  }
  const esc = window.APP_UTILS?.escapeHtml || (item => String(item ?? ''));
  const selectedDay = eventsDayFilter.value;
  const dayOrder = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const days = selectedDay === 'all' ? dayOrder : [selectedDay];
  const visibleEvents = events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => selectedDay === 'all' || event.weekdays.includes(selectedDay));

  if (!visibleEvents.length) {
    eventsList.innerHTML = `<p class="events-empty-state">No events scheduled for ${esc(selectedDay)}.</p>`;
    return;
  }

  days.forEach(day => {
    const dayEvents = visibleEvents.filter(({ event }) => event.weekdays.includes(day));
    if (!dayEvents.length) return;
    if (selectedDay === 'all') {
      const heading = document.createElement('h3');
      heading.className = 'event-day-heading';
      heading.textContent = day;
      eventsList.appendChild(heading);
    }
    dayEvents.sort((a, b) => a.event.start_time.localeCompare(b.event.start_time)
      || a.event.end_time.localeCompare(b.event.end_time)
      || a.event.title.localeCompare(b.event.title));
    dayEvents.forEach(({ event, index }) => {
      const card = document.createElement('article');
      card.className = 'event-card';
      card.dataset.weekday = day;
      const daySpecificEvent = { ...event, weekdays: [day] };
      card.innerHTML = `<div class="event-card-body"><div><h3 class="card-title-sm">${esc(event.title)}</h3><p class="card-text-main">${esc(formatBlock(daySpecificEvent))}</p><p class="card-text-sub">${esc(event.description || '')}</p></div><div class="event-card-actions"><button class="btn-primary btn-edit-inline" type="button" data-event-action="edit" data-event-index="${index}">EDIT</button><button class="btn-remove btn-remove-inline" type="button" data-event-action="remove" data-event-index="${index}"><img src="../assets/delete.png" alt="" class="btn-icon"> REMOVE</button></div></div>`;
      eventsList.appendChild(card);
    });
  });
}

async function requestJson(url, options = {}) {
  const result = await window.APP_API.request(url, options, {
    networkMessage: 'Unable to reach the schedule server. Make sure the backend is running and try again.',
    errorMessage: function ({ response, data }) {
      const retryAfter = response.headers.get('Retry-After');
      const message = data?.error || 'Request failed';
      return retryAfter ? `${message} Retry in ${retryAfter} seconds.` : message;
    }
  });
  const method = String(options.method || 'GET').toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'DELETE') {
    window.APP_SCHEDULES?.invalidate?.();
  }
  return result;
}

function parseConfiguration(configuration) {
  if (typeof configuration === 'string') {
    try { configuration = JSON.parse(configuration); } catch { return []; }
  }
  if (!Array.isArray(configuration)) return [];
  return configuration.filter(block => block && typeof block === 'object').map(block => ({
    ...(typeof block.id === 'string' ? { id: block.id } : {}),
    title: typeof block.title === 'string' ? block.title : '',
    description: typeof block.description === 'string' ? block.description : '',
    weekdays: Array.isArray(block.weekdays) ? block.weekdays.filter(day => typeof day === 'string') : [],
    start_time: typeof block.start_time === 'string' ? block.start_time : '',
    end_time: typeof block.end_time === 'string' ? block.end_time : '',
    modality: block.modality === 'online' ? 'online' : 'onsite',
    ...(block.team_event && typeof block.team_event === 'object' ? { team_event: { ...block.team_event } } : {})
  })).filter(block => !validateBlock(block));
}

function selectSchedule(id) {
  activeScheduleId = id;
  const selected = schedules.find(schedule => schedule.id === id);
  events = parseConfiguration(selected?.configuration);
  scheduleNameInput.value = selected?.title || 'My schedule';
  deleteScheduleButton.style.display = 'inline-flex';
  renderEvents();
}

function addScheduleSelectorOption(schedule) {
  let option = [...scheduleSelector.options].find(item => item.value === schedule.id);
  if (!option) {
    option = document.createElement('option');
    option.value = schedule.id;
    const duplicateAction = [...scheduleSelector.options].find(item => item.value === DUPLICATE_SCHEDULE_OPTION);
    scheduleSelector.insertBefore(option, duplicateAction || null);
  }
  option.textContent = schedule.title;
}

function applyBuilderSchedules(list) {
  schedules = Array.isArray(list) ? list : [];
  scheduleSelector.innerHTML = '<option value="new">+ New Schedule</option>';
  schedules.forEach(addScheduleSelectorOption);
  const duplicateOption = document.createElement('option');
  duplicateOption.value = DUPLICATE_SCHEDULE_OPTION;
  duplicateOption.textContent = 'Copy Schedule';
  duplicateOption.disabled = schedules.length === 0;
  scheduleSelector.appendChild(duplicateOption);
  if (activeScheduleId !== 'new' && schedules.some(schedule => schedule.id === activeScheduleId)) {
    scheduleSelector.value = activeScheduleId;
  } else if (schedules.length) {
    activeScheduleId = schedules[0].id;
    scheduleSelector.value = activeScheduleId;
  }
  selectSchedule(activeScheduleId);
}

/** Load the user's weekly schedules and select the active builder schedule. @returns {Promise<void>} @throws {Error} */
async function loadBuilderSchedules() {
  if (!window.APP_SCHEDULES) {
    applyBuilderSchedules(await requestJson('/schedules?view=weekly'));
    return;
  }
  let dirtyAfterCache = false;
  const markDirty = () => { dirtyAfterCache = true; };

  let result;
  try {
    result = await window.APP_SCHEDULES.load({
      view: 'weekly',
      onCached: (cachedList) => {
        applyBuilderSchedules(cachedList);
        document.addEventListener('input', markDirty, { once: true });
      }
    });
  } catch (error) {
    if (error?.status !== 400) throw error;
    result = await window.APP_SCHEDULES.load({
      view: 'full',
      onCached: (cachedList) => {
        applyBuilderSchedules(cachedList);
        document.addEventListener('input', markDirty, { once: true });
      }
    });
  }
  document.removeEventListener('input', markDirty);
  if (result.changed) {
    if (dirtyAfterCache) {
      if (typeof window.noticePopup === 'function') {
        window.noticePopup('Your schedules changed elsewhere. Reload to see the latest.', 'Schedules updated');
      }
      return;
    }
    applyBuilderSchedules(result.list);
  }
}

function createScheduleBlockId() {
  if (typeof window.crypto?.randomUUID === 'function') return window.crypto.randomUUID();
  return `block-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function getDuplicateConfiguration(configuration) {
  if (typeof configuration === 'string') {
    try { configuration = JSON.parse(configuration); } catch {
      throw new Error('The selected schedule has invalid weekly blocks and cannot be duplicated.');
    }
  }
  if (!Array.isArray(configuration) || !configuration.every(block => block && typeof block === 'object' && !Array.isArray(block))) {
    throw new Error('The selected schedule has invalid weekly blocks and cannot be duplicated.');
  }
  return configuration.map(block => ({ ...block, id: createScheduleBlockId() }));
}

function getDuplicateEventInput(event) {
  if (!event || typeof event !== 'object') {
    throw new Error('The selected schedule contains an invalid dated event and cannot be duplicated.');
  }
  return {
    title: event.title,
    start_at: event.start_at,
    end_at: event.end_at,
    timezone: event.timezone,
    description: event.description,
    modality: event.modality,
    color: event.color,
    priority: event.priority,
    status: event.status,
    recurrence_rule: event.recurrence_rule,
    reminder_offset_minutes: event.reminder_offset_minutes,
    notes: event.notes
  };
}

async function duplicateSchedule(source) {
  if (typeof source.title !== 'string' || !source.title.trim()) {
    throw new Error('The selected schedule does not have a valid title and cannot be duplicated.');
  }
  const sourceEvents = Array.isArray(source.events)
    ? source.events
    : await requestJson(`/schedules/${encodeURIComponent(source.id)}/events`);
  if (!Array.isArray(sourceEvents)) {
    throw new Error('The selected schedule’s dated events could not be loaded. Reload the page and try again.');
  }

  const title = `Copy of ${source.title.trim()}`;
  const configuration = getDuplicateConfiguration(source.configuration);
  const createdSchedule = await requestJson('/schedules', {
    method: 'POST',
    body: JSON.stringify({
      title,
      schedule_type: scheduleType,
      timezone: source.timezone || 'UTC',
      color: source.color || null
    })
  });
  const scheduleId = createdSchedule?.id;
  if (typeof scheduleId !== 'string' || !scheduleId) {
    throw new Error('The server did not return an ID for the duplicated schedule.');
  }

  const createdEventIds = [];
  try {
    if (configuration.length) {
      await requestJson(`/schedules/${encodeURIComponent(scheduleId)}`, {
        method: 'PUT',
        body: JSON.stringify({ title, schedule_type: scheduleType, configuration })
      });
    }
    for (const event of sourceEvents) {
      const createdEvent = await requestJson(`/schedules/${encodeURIComponent(scheduleId)}/events`, {
        method: 'POST',
        body: JSON.stringify(getDuplicateEventInput(event))
      });
      if (typeof createdEvent?.id !== 'string' || !createdEvent.id) {
        throw new Error('The server did not return an ID for a duplicated dated event.');
      }
      createdEventIds.push(createdEvent.id);
    }
  } catch (error) {
    const cleanupErrors = [];
    for (const eventId of createdEventIds) {
      try {
        await requestJson(`/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError.message);
      }
    }
    try {
      await requestJson(`/schedules/${encodeURIComponent(scheduleId)}`, { method: 'DELETE' });
    } catch (cleanupError) {
      cleanupErrors.push(cleanupError.message);
    }
    if (cleanupErrors.length) {
      throw new Error(`${error.message} Cleanup was incomplete: ${cleanupErrors.join(' ')}`);
    }
    throw error;
  }

  const previousScheduleId = activeScheduleId;
  activeScheduleId = scheduleId;
  try {
    await loadBuilderSchedules();
  } catch (error) {
    activeScheduleId = previousScheduleId;
    throw new Error(`The copy was created, but the schedule list could not be refreshed: ${error.message}`);
  }
  if (typeof window.successPopup === 'function') {
    window.successPopup('The schedule was duplicated successfully.', 'Schedule duplicated');
  } else {
    setMessage('The schedule was duplicated successfully.');
  }
}

function confirmScheduleDuplicate(source) {
  const copyTitle = `Copy of ${source.title.trim()}`;
  const escapedCopyTitle = window.APP_UTILS?.escapeHtml
    ? window.APP_UTILS.escapeHtml(copyTitle)
    : 'Copy of the selected schedule';
  const message = `Duplicate this schedule, including its weekly blocks and dated events, as “${escapedCopyTitle}”?`;
  const duplicate = () => {
    duplicateSchedule(source).catch(error => {
      setMessage(error.message, true);
      showBuilderNotice('Review the builder message for details and try again.', 'Unable to duplicate schedule');
    });
  };

  if (typeof window.confirmPopup === 'function') {
    window.confirmPopup(message, duplicate, null, 'Copy schedule');
  } else if (window.confirm(`Duplicate this schedule, including its weekly blocks and dated events, as “${copyTitle}”?`)) {
    duplicate();
  }
}

function hasUnsavedWeeklyBlocks() {
  if (activeScheduleId === 'new') return events.length > 0;
  const savedSchedule = schedules.find(schedule => schedule.id === activeScheduleId);
  const savedBlocks = parseConfiguration(savedSchedule?.configuration);
  return JSON.stringify(events) !== JSON.stringify(savedBlocks);
}

function hasUnsavedBuilderChanges() {
  const savedSchedule = schedules.find(schedule => schedule.id === activeScheduleId);
  const savedTitle = activeScheduleId === 'new' ? 'My schedule' : savedSchedule?.title || '';
  return hasUnsavedWeeklyBlocks()
    || scheduleNameInput.value.trim() !== savedTitle.trim()
    || blockFormInputIds.some(id => document.getElementById(id)?.value.trim())
    || quickAddInput.value.trim()
    || smartScheduleTitle.value.trim()
    || editingBlockIndex !== null;
}

function updateUnsavedBlocksTip() {
  if (unsavedBlocksTip) unsavedBlocksTip.hidden = !hasUnsavedWeeklyBlocks();
}

let unsavedNavigationPromptOpen = false;
const unsavedNavigationDialog = document.getElementById('builder-unsaved-dialog');
let pendingUnsavedLeave = null;

document.getElementById('builder-unsaved-stay').addEventListener('click', () => {
  unsavedNavigationDialog.close();
  pendingUnsavedLeave = null;
  unsavedNavigationPromptOpen = false;
});
document.getElementById('builder-unsaved-leave').addEventListener('click', () => {
  const leave = pendingUnsavedLeave;
  pendingUnsavedLeave = null;
  unsavedNavigationDialog.close();
  leave?.();
});
unsavedNavigationDialog.addEventListener('cancel', () => {
  pendingUnsavedLeave = null;
  unsavedNavigationPromptOpen = false;
});

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest?.('a[href]');
  if (!link || link.target && link.target !== '_self' || link.hasAttribute('download')) return;
  if (!hasUnsavedBuilderChanges()) return;

  const destination = new URL(link.href, window.location.href);
  const current = new URL(window.location.href);
  if (!['http:', 'https:'].includes(destination.protocol)) return;
  if (destination.origin === current.origin
    && destination.pathname === current.pathname
    && destination.search === current.search) return;

  event.preventDefault();
  if (unsavedNavigationPromptOpen) return;
  unsavedNavigationPromptOpen = true;

  const leaveBuilder = () => {
    window.location.assign(destination.href);
  };
  const stayInBuilder = () => { unsavedNavigationPromptOpen = false; };
  const reminder = 'You have unsaved builder changes. Save your schedule before leaving. If you leave now, your changes will be lost.';
  if (typeof window.confirmPopup === 'function') {
    window.confirmPopup(reminder, leaveBuilder, stayInBuilder, 'Unsaved builder changes', 'warning');
  } else {
    pendingUnsavedLeave = leaveBuilder;
    unsavedNavigationDialog.showModal();
  }
}, true);

function addEvent() {
  const block = eventFromForm();
  const error = validateBlock(block);
  if (error) { showBuilderNotice(error, 'Weekly block details required'); return; }
  const conflict = findBlockConflict(block, events);
  if (conflict) {
    const weekday = block.weekdays.find(day => conflict.weekdays.includes(day));
    showBuilderNotice(`This block overlaps “${conflict.title}” on ${weekday}.`, 'Schedule conflict');
    return;
  }
  events.push(block);
  renderEvents();
  clearEventForm();
  showBuilderNotice('Weekly block added. Save the schedule to sync it.', 'Weekly block added');
}

function openWeeklyBlockEditor(index) {
  const block = events[index];
  if (!block) return;
  editingBlockIndex = index;
  editBlockTitleInput.value = block.title;
  editBlockWeekdayInput.value = block.weekdays[0] || '';
  editBlockModalityInput.value = block.modality;
  editBlockStartInput.value = block.start_time;
  editBlockEndInput.value = block.end_time;
  editBlockDescriptionInput.value = block.description || '';
  editWeeklyBlockDialog.showModal();
  editBlockTitleInput.focus();
}

function showWeeklyBlockEditError(message, title) {
  const index = editingBlockIndex;
  const draft = {
    title: editBlockTitleInput.value,
    weekday: editBlockWeekdayInput.value,
    modality: editBlockModalityInput.value,
    start: editBlockStartInput.value,
    end: editBlockEndInput.value,
    description: editBlockDescriptionInput.value
  };
  if (editWeeklyBlockDialog.open) editWeeklyBlockDialog.close();
  showBuilderNotice(message.startsWith('Error:') || message.toLowerCase().includes('conflict') ? message : `Error: ${message}`, title);
  const popup = document.querySelector('.custom-modal-overlay');
  let resumed = false;
  let escapeHandler;
  const resumeEditor = () => {
    if (resumed) return;
    resumed = true;
    if (escapeHandler) document.removeEventListener('keydown', escapeHandler);
    window.setTimeout(() => {
      if (!events[index]) return;
      editingBlockIndex = index;
      editBlockTitleInput.value = draft.title;
      editBlockWeekdayInput.value = draft.weekday;
      editBlockModalityInput.value = draft.modality;
      editBlockStartInput.value = draft.start;
      editBlockEndInput.value = draft.end;
      editBlockDescriptionInput.value = draft.description;
      editWeeklyBlockDialog.showModal();
      editBlockTitleInput.focus();
    }, 310);
  };
  popup?.querySelector('.custom-modal-actions button')?.addEventListener('click', resumeEditor, { once: true });
  popup?.addEventListener('click', event => { if (event.target === popup) resumeEditor(); }, { once: true });
  escapeHandler = function reopenAfterEscape(event) {
    if (event.key !== 'Escape') return;
    resumeEditor();
  };
  document.addEventListener('keydown', escapeHandler);
}

function saveWeeklyBlockEdit() {
  const index = editingBlockIndex;
  const original = events[index];
  if (!original) { editWeeklyBlockDialog.close(); return; }
  const updated = {
    ...original,
    title: editBlockTitleInput.value.trim(),
    weekdays: [editBlockWeekdayInput.value].filter(Boolean),
    modality: editBlockModalityInput.value,
    start_time: editBlockStartInput.value,
    end_time: editBlockEndInput.value,
    description: editBlockDescriptionInput.value.trim()
  };
  const error = validateBlock(updated);
  if (error) {
    showWeeklyBlockEditError(error, 'Weekly block details required');
    return;
  }
  const conflict = findBlockConflict(updated, events.filter((_, eventIndex) => eventIndex !== index));
  if (conflict) {
    const weekday = updated.weekdays.find(day => conflict.weekdays.includes(day));
    showWeeklyBlockEditError(`This block overlaps “${conflict.title}” on ${weekday}.`, 'Schedule conflict');
    return;
  }
  events[index] = updated;
  editingBlockIndex = null;
  renderEvents();
  editWeeklyBlockDialog.close();
  if (typeof window.successPopup === 'function') {
    window.successPopup('Weekly block updated. Save the schedule to sync your changes.', 'Weekly block updated');
  } else {
    showBuilderNotice('Weekly block updated. Save the schedule to sync your changes.', 'Weekly block updated');
  }
  updateSmartScheduleEligibility(false);
}

async function saveSchedule() {
  if (!events.length) {
    showBuilderNotice('Add at least one weekly block before saving.', 'Schedule is empty');
    return;
  }
  const title = scheduleNameInput.value.trim();
  if (!title) {
    showBuilderNotice('Enter a schedule title before saving.', 'Schedule title required');
    scheduleNameInput.focus();
    return;
  }
  const conflict = findScheduleConflict(events);
  if (conflict) {
    showBuilderNotice(conflict, 'Schedule conflict');
    return;
  }
  try {
    await persistSchedule(events, title);
    await loadBuilderSchedules();
    if (typeof window.successPopup === 'function') {
      window.successPopup('Schedule saved successfully.', 'Schedule saved');
    } else {
      showBuilderNotice('Schedule saved successfully.', 'Schedule saved');
    }
  } catch (error) {
    setMessage(error.message, true);
    showBuilderNotice(error.message, 'Unable to save schedule');
  }
}

async function persistSchedule(configuration, title) {
  let scheduleId = activeScheduleId;
  let createdScheduleId = null;
  if (scheduleId === 'new') {
    scheduleId = (await requestJson('/schedules', {
      method: 'POST',
      body: JSON.stringify({ title, schedule_type: scheduleType })
    })).id;
    createdScheduleId = scheduleId;
  }

  try {
    await requestJson(`/schedules/${scheduleId}`, {
      method: 'PUT',
      body: JSON.stringify({ title, schedule_type: scheduleType, configuration })
    });
  } catch (error) {
    if (createdScheduleId) {
      try {
        await requestJson(`/schedules/${createdScheduleId}`, { method: 'DELETE' });
      } catch (cleanupError) {
        throw new Error(`${error.message} The empty schedule could not be cleaned up: ${cleanupError.message}`);
      }
    }
    throw error;
  }

  activeScheduleId = scheduleId;
  const cachedSchedule = schedules.find(schedule => schedule.id === scheduleId);
  if (cachedSchedule) {
    cachedSchedule.title = title;
    cachedSchedule.configuration = configuration;
  } else {
    schedules.push({ id: scheduleId, title, configuration });
  }
  addScheduleSelectorOption({ id: scheduleId, title });
  scheduleSelector.value = scheduleId;
}

function closeBuilderActionsMenu() {
  builderActionsMenu.hidden = true;
  builderActionsToggle.setAttribute('aria-expanded', 'false');
}

async function importScheduleEvents(importedEvents) {
  const title = scheduleNameInput.value.trim();
  if (!title) throw new Error('Enter a schedule title before importing events.');

  const previousEvents = events;
  const nextEvents = [...events, ...importedEvents];
  events = nextEvents;
  renderEvents();
  try {
    await persistSchedule(nextEvents, title);
  } catch (error) {
    events = previousEvents;
    renderEvents();
    throw error;
  }
}

scheduleSelector.addEventListener('change', event => {
  if (event.target.value === DUPLICATE_SCHEDULE_OPTION) {
    scheduleSelector.value = activeScheduleId;
    const source = schedules.find(schedule => schedule.id === activeScheduleId);
    if (!source) {
      showBuilderNotice('Select a saved schedule before duplicating.', 'Schedule required');
      return;
    }
    confirmScheduleDuplicate(source);
    return;
  }
  selectSchedule(event.target.value);
});
eventsDayFilter.addEventListener('change', renderEvents);
blockFormInputIds.forEach(id => {
  const input = document.getElementById(id);
  input?.addEventListener('input', updateUnaddedBlockTip);
  input?.addEventListener('change', updateUnaddedBlockTip);
});
builderActionsToggle.addEventListener('click', () => {
  const isExpanded = builderActionsToggle.getAttribute('aria-expanded') === 'true';
  builderActionsMenu.hidden = isExpanded;
  builderActionsToggle.setAttribute('aria-expanded', String(!isExpanded));
});
document.addEventListener('click', event => {
  if (!event.target.closest('.builder-actions-dropdown')) closeBuilderActionsMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !builderActionsMenu.hidden) {
    closeBuilderActionsMenu();
    builderActionsToggle.focus();
  }
});
scheduleExcelButton.addEventListener('click', () => {
  closeBuilderActionsMenu();
  window.SchedulaScheduleExcel.open({
    getExistingEvents: () => events,
    onImport: importScheduleEvents,
    onClose: () => builderActionsToggle.focus()
  });
});
quickAddOpenButton.addEventListener('click', () => {
  closeBuilderActionsMenu();
  setQuickAddStatus('');
  quickAddDialog.showModal();
  quickAddInput.focus();
});
document.getElementById('quick-add-cancel').addEventListener('click', () => quickAddDialog.close());
quickAddDialog.addEventListener('close', () => builderActionsToggle.focus());
quickAddDialog.addEventListener('click', event => {
  if (event.target === quickAddDialog) quickAddDialog.close();
});
quickAddButton.addEventListener('click', runQuickAdd);
quickAddInput.addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    runQuickAdd();
  }
});
quickAddInput.addEventListener('input', () => setQuickAddStatus(''));
addEventButton.addEventListener('click', addEvent);
smartScheduleButton.addEventListener('click', () => openSmartScheduleDialog());
document.getElementById('smart-schedule-cancel').addEventListener('click', () => smartScheduleDialog.close());
smartScheduleDialog.addEventListener('click', event => {
  if (event.target === smartScheduleDialog) smartScheduleDialog.close();
});
smartScheduleGenerateButton.addEventListener('click', async () => {
  if (smartScheduleGenerateButton.disabled) return;
  if (activeScheduleId === 'new') {
    setSmartScheduleStatus('Save this schedule before requesting suggestions.', true);
    return;
  }
  const savedSchedule = schedules.find(schedule => schedule.id === activeScheduleId);
  const currentSnapshot = JSON.stringify(events);
  const savedSnapshot = JSON.stringify(parseConfiguration(savedSchedule?.configuration));
  if (currentSnapshot !== savedSnapshot) {
    setSmartScheduleStatus('Save your latest weekly blocks before requesting suggestions.', true);
    return;
  }
  const durationHours = Number(smartScheduleDuration.value);
  const type = smartScheduleType.value;
  const title = smartScheduleTitle.value.trim();
  const modality = smartScheduleModality.value;
  if (!title) {
    setSmartScheduleStatus('Enter a title before requesting suggestions.', true);
    smartScheduleTitle.focus();
    updateSmartScheduleEligibility(false);
    return;
  }
  if (!['onsite', 'online'].includes(modality)) {
    setSmartScheduleStatus('Choose onsite or online before requesting suggestions.', true);
    smartScheduleModality.focus();
    updateSmartScheduleEligibility(false);
    return;
  }
  if (!Number.isInteger(durationHours) || durationHours < 1 || durationHours > 15) {
    setSmartScheduleStatus('Choose a meeting duration from 1 to 15 hours.', true);
    smartScheduleDuration.focus();
    return;
  }
  if (!['project', 'event', 'meeting'].includes(type)) {
    setSmartScheduleStatus('Choose Project, Event, or Meeting.', true);
    smartScheduleType.focus();
    return;
  }

  eventTitleInput.value = title;
  eventModalityInput.value = modality;
  smartScheduleLoading = true;
  updateSmartScheduleEligibility(false);
  smartScheduleGenerateButton.textContent = 'Finding times…';
  smartScheduleGenerateButton.setAttribute('aria-busy', 'true');
  [smartScheduleTitle, smartScheduleModality, smartScheduleDuration, smartScheduleType].forEach(input => { input.disabled = true; });
  smartScheduleModel.hidden = true;
  smartScheduleResults.replaceChildren();
  smartScheduleWarnings.hidden = true;
  setSmartScheduleStatus('Waking the scheduling service if it is idle, then finding the top five available times…');
  try {
    const data = await requestJson(`/schedules/${encodeURIComponent(activeScheduleId)}/recommendations`, {
      method: 'POST',
      body: JSON.stringify({ meeting: { duration_minutes: durationHours * 60, modality, type }, limit: 5 })
    });
    if (JSON.stringify(events) !== currentSnapshot || activeScheduleId !== savedSchedule?.id) {
      setSmartScheduleStatus('Your schedule changed while suggestions were loading. Save it and request fresh suggestions.', true);
      return;
    }
    const activeConflict = data.recommendations?.some(item => {
      const candidate = {
        weekdays: [item.weekday], start_time: item.start_time, end_time: item.end_time
      };
      return Boolean(findBlockConflict(candidate, events));
    });
    if (activeConflict) {
      setSmartScheduleStatus('The schedule now conflicts with these suggestions. Save the latest schedule and request fresh suggestions.', true);
      return;
    }
    renderScheduleRecommendations(data);
  } catch (error) {
    setSmartScheduleStatus(`${error.message} Please retry.`, true);
  } finally {
    smartScheduleLoading = false;
    [smartScheduleTitle, smartScheduleModality, smartScheduleDuration, smartScheduleType].forEach(input => { input.disabled = false; });
    smartScheduleGenerateButton.textContent = 'Show the Best 5 Slots';
    updateSmartScheduleEligibility(false);
    smartScheduleGenerateButton.removeAttribute('aria-busy');
  }
});
saveScheduleButton.addEventListener('click', saveSchedule);
eventsList.addEventListener('click', event => {
  const button = event.target.closest('[data-event-action]');
  if (!button) return;
  const index = Number(button.dataset.eventIndex);
  if (!Number.isInteger(index) || index < 0 || index >= events.length) return;

  if (button.dataset.eventAction === 'edit') {
    openWeeklyBlockEditor(index);
    return;
  }
  if (button.dataset.eventAction !== 'remove') return;

  const removeBlock = () => {
    events.splice(index, 1);
    renderEvents();
  };
  const message = 'Remove this weekly block from the schedule? This change will be saved only when you save the schedule.';
  if (typeof window.confirmPopup === 'function') {
    window.confirmPopup(message, removeBlock, null, 'Remove weekly block', 'warning');
  } else if (window.confirm(message)) {
    removeBlock();
  }
});
document.getElementById('edit-block-cancel').addEventListener('click', () => {
  editingBlockIndex = null;
  editWeeklyBlockDialog.close();
});
document.getElementById('edit-block-save').addEventListener('click', saveWeeklyBlockEdit);
editWeeklyBlockDialog.addEventListener('click', event => {
  if (event.target === editWeeklyBlockDialog) {
    editingBlockIndex = null;
    editWeeklyBlockDialog.close();
  }
});
editWeeklyBlockDialog.addEventListener('close', () => { editingBlockIndex = null; });
deleteScheduleButton.addEventListener('click', () => {
  if (activeScheduleId === 'new') {
    showBuilderNotice('Select an existing schedule before deleting.', 'Schedule selection required');
    return;
  }
  if (typeof window.confirmPopup !== 'function') {
    showBuilderNotice('The confirmation dialog is unavailable. Reload the page and try again.', 'Unable to delete schedule');
    return;
  }
  window.confirmPopup(
    'Warning: This will permanently delete the schedule and all of its weekly blocks. This action cannot be undone.',
    async () => {
      try {
        await requestJson(`/schedules/${activeScheduleId}`, { method: 'DELETE' });
        activeScheduleId = 'new';
        await loadBuilderSchedules();
      } catch (error) {
        setMessage(error.message, true);
        showBuilderNotice(error.message, 'Unable to delete schedule');
      }
    },
    null,
    'Delete schedule?',
    'warning'
  );
});

document.addEventListener('DOMContentLoaded', async () => {
  if (!localStorage.getItem('token')) { window.location.href = 'login.html'; return; }
  try { await loadBuilderSchedules(); } catch (error) {
    eventsList.setAttribute('aria-busy', 'false');
    eventsList.innerHTML = `<p class="text-muted-light">${window.APP_UTILS?.escapeHtml(error.message) || 'Unable to load schedules.'}</p>`;
    setMessage(error.message, true);
    showBuilderNotice(error.message, 'Unable to load schedules');
  }
});
