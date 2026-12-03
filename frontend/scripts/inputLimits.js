(function () {
  'use strict';

  const limitErrors = new Map();
  const submitActionId = /^(?:login-btn|signup-btn|login-hero-btn|get-started-btn|forgot-submit-btn|reset-submit-btn|add-event-btn|save-schedule-btn|quick-add-submit|smart-schedule-generate|team-smart-schedule-generate|edit-block-save|setup-next-btn|setup-quick-add-submit|filter-users|filter-audit|filter-errors|dok|confirm-team-join|prune-logs|clear-sessions|save-profile-btn|save-preferences-btn|save-team-name|team-proposal-submit)$/i;

  function getLimit(input) {
    const limit = Number(input.maxLength);
    return Number.isInteger(limit) && limit > 0 ? limit : null;
  }

  function addStatus(input) {
    let status = input._inputLimitStatus;
    if (status?.isConnected) return status;

    const field = input.closest('.time-picker') || input;
    status = document.createElement('small');
    status.className = 'input-limit-status';
    status.id = `input-limit-status-${Math.random().toString(36).slice(2)}`;
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.hidden = true;
    field.insertAdjacentElement('afterend', status);
    input._inputLimitStatus = status;

    const describedBy = new Set((input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    describedBy.add(status.id);
    input.setAttribute('aria-describedby', [...describedBy].join(' '));
    return status;
  }

  function getSubmitButtons() {
    return [...document.querySelectorAll('button, input[type="submit"]')].filter(button =>
      button.matches('button[type="submit"], input[type="submit"], [data-input-limit-submit]')
      || submitActionId.test(button.id || '')
      || button.matches('.login-btn, .signup-btn')
    );
  }

  function syncSubmitButtons() {
    const locked = limitErrors.size > 0;
    getSubmitButtons().forEach(button => {
      if (locked) {
        if (button.dataset.inputLimitLock !== 'true') {
          button.dataset.inputLimitWasDisabled = String(button.disabled);
          button.dataset.inputLimitHadAriaDisabled = String(button.getAttribute('aria-disabled') === 'true');
          button.dataset.inputLimitLock = 'true';
        }
        button.disabled = true;
        button.setAttribute('aria-disabled', 'true');
      } else if (button.dataset.inputLimitLock === 'true') {
        button.disabled = button.dataset.inputLimitWasDisabled === 'true';
        delete button.dataset.inputLimitWasDisabled;
        delete button.dataset.inputLimitLock;
        if (button.dataset.inputLimitHadAriaDisabled === 'true') button.setAttribute('aria-disabled', 'true');
        else if (!button.disabled) button.removeAttribute('aria-disabled');
        delete button.dataset.inputLimitHadAriaDisabled;
      }
    });
  }

  function updateField(input, clearError = false) {
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement)) return;
    if (input.readOnly || input.disabled || input.type === 'hidden' || input.type === 'file') {
      limitErrors.delete(input);
      syncSubmitButtons();
      return;
    }
    const limit = getLimit(input);
    const minimum = input.type === 'number' && input.hasAttribute('min') ? Number(input.min) : null;
    const maximum = input.type === 'number' && input.hasAttribute('max') ? Number(input.max) : null;
    let error = null;

    if (input.type === 'number' && input.value !== '' && Number.isFinite(input.valueAsNumber)) {
      if (maximum !== null && Number.isFinite(maximum) && input.valueAsNumber > maximum) {
        input.value = String(maximum);
        error = `Maximum allowed: ${maximum}. Value was reduced to this limit; lower it to continue.`;
      } else if (minimum !== null && Number.isFinite(minimum) && input.valueAsNumber < minimum) {
        input.value = String(minimum);
        error = `Minimum allowed: ${minimum}. Value was raised to this limit; adjust it to continue.`;
      }
    }

    if (limit && input.value.length > limit) {
      input.value = input.value.slice(0, limit);
      error = `Maximum allowed: ${limit} characters. Shorten this field to continue.`;
    }
    if (error) limitErrors.set(input, error);
    else if (clearError) limitErrors.delete(input);
    else if (!limitErrors.has(input)) return;

    const message = limitErrors.get(input);
    const hasError = Boolean(message);
    const status = addStatus(input);
    status.textContent = message || '';
    status.hidden = !hasError;
    input.classList.toggle('is-at-character-limit', hasError);
    if (hasError) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    syncSubmitButtons();
  }

  const limitedFieldSelector = 'input[maxlength], textarea[maxlength], input[min], input[max], textarea[min], textarea[max], input[data-time-picker], textarea[data-time-picker]';

  function scan(root = document) {
    if (root.matches?.(limitedFieldSelector)) updateField(root);
    root.querySelectorAll?.(limitedFieldSelector).forEach(updateField);
    syncSubmitButtons();
  }

  function release(root) {
    const removed = [];
    if (root.matches?.(limitedFieldSelector)) removed.push(root);
    root.querySelectorAll?.(limitedFieldSelector).forEach(input => removed.push(input));
    removed.forEach(input => {
      limitErrors.delete(input);
      input._inputLimitStatus?.remove();
      delete input._inputLimitStatus;
    });
  }

  const style = document.createElement('style');
  style.textContent = `
    .input-limit-status { display:block; margin:4px 0 0; color:#b42318; font-size:.75rem; line-height:1.35; }
    .input-limit-status[hidden] { display:none; }
    .is-at-character-limit { border-color:#b42318 !important; }
  `;
  document.head.appendChild(style);

  document.addEventListener('beforeinput', event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) || input.readOnly || input.disabled) return;
    const limit = getLimit(input);
    if (input.type === 'number' || !limit || !event.inputType?.startsWith('insert')) return;
    let insertion = event.data;
    if (insertion == null) insertion = event.dataTransfer?.getData('text/plain');
    if (insertion == null) insertion = '';
    let start = input.value.length;
    let end = start;
    try {
      start = input.selectionStart ?? start;
      end = input.selectionEnd ?? start;
    } catch {
      // Some input types, such as email, do not expose selection offsets.
    }
    if (input.value.length - (end - start) + insertion.length > limit) {
      event.preventDefault();
      limitErrors.set(input, `Maximum allowed: ${limit} characters. Shorten this field to continue.`);
      updateField(input);
    }
  });
  document.addEventListener('input', event => updateField(event.target, true));
  document.addEventListener('submit', event => {
    scan();
    if (limitErrors.size > 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  new MutationObserver(records => {
    records.forEach(record => {
      record.removedNodes.forEach(node => { if (node.nodeType === Node.ELEMENT_NODE) release(node); });
      record.addedNodes.forEach(node => { if (node.nodeType === Node.ELEMENT_NODE) scan(node); });
    });
    syncSubmitButtons();
  }).observe(document.documentElement, { childList: true, subtree: true });

  scan();
})();
