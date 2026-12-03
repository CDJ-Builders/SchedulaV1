(() => {
  const STORAGE_KEY = 'schedula_demo_v1';
  const SCHEMA_VERSION = 2;
  const GRID_START = 420; // 07:00
  const GRID_END = 840;   // 14:00 (2:00 PM)
  const STEP = 30;
  const FIXED_DURATION = 60;
  const MAX_MY_BLOCKS = 20;
  const DAYS = ['Monday', 'Tuesday', 'Wednesday'];
  const DAYS_SHORT = ['Mon', 'Tue', 'Wed'];

  const SAMPLE_BLOCKS = [
    { id: 'b1', title: 'Machine Learning', day: 0, start: 540, end: 630, type: 'class', owner: 'me' },
    { id: 'b2', title: 'Capstone Team Sync', day: 0, start: 600, end: 690, type: 'meeting', owner: 'me' },
    { id: 'b3', title: 'Lunch Break', day: 0, start: 720, end: 780, type: 'break', owner: 'me' },
    { id: 'b4', title: 'Database Systems', day: 1, start: 540, end: 630, type: 'class', owner: 'me' },
    { id: 'b5', title: 'Discrete Math', day: 1, start: 660, end: 750, type: 'class', owner: 'me' },
    { id: 'b6', title: 'Software Engineering', day: 2, start: 600, end: 690, type: 'class', owner: 'me' }
  ];

  const root = document.getElementById('demo');
  if (!root) return;

  const gridEl = document.getElementById('demo-grid');
  const dayTabsEl = document.getElementById('demo-day-tabs');
  const summaryEl = document.getElementById('demo-conflict-summary');
  const noticeEl = document.getElementById('demo-notice');
  const addBtn = document.getElementById('demo-add-btn');
  const resetBtn = document.getElementById('demo-reset-btn');

  const modalBackdrop = document.getElementById('demo-modal-backdrop');
  const formEl = document.getElementById('demo-form');
  const titleInput = document.getElementById('demo-input-title');
  const daySelect = document.getElementById('demo-input-day');
  const timeWheel = document.getElementById('demo-time-wheel');
  const timePrevBtn = document.getElementById('demo-time-prev');
  const timeNextBtn = document.getElementById('demo-time-next');
  const timeValueEl = document.getElementById('demo-time-value');
  const errorEl = document.getElementById('demo-form-error');
  const cancelBtn = document.getElementById('demo-cancel-btn');

  let blocks = loadState();
  let activeDay = 0;
  let selectedStart = 540; // 9:00 AM
  let lastTrigger = null;

  function cloneSample() {
    return SAMPLE_BLOCKS.map((b) => ({ ...b }));
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return cloneSample();
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.version !== SCHEMA_VERSION || !Array.isArray(parsed.blocks)) {
        return cloneSample();
      }
      return parsed.blocks;
    } catch {
      return cloneSample();
    }
  }

  function saveState() {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ version: SCHEMA_VERSION, blocks })
      );
    } catch {
      // In-memory fallback when localStorage is unavailable
    }
  }

  function formatTime(minutes) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return h12 + ':' + (m < 10 ? '0' : '') + m + ' ' + period;
  }

  function formatRange(start, end) {
    return formatTime(start) + ' – ' + formatTime(end);
  }

  function detectConflicts(visibleBlocks) {
    const conflictIds = new Set();
    let count = 0;
    for (let i = 0; i < visibleBlocks.length; i += 1) {
      for (let j = i + 1; j < visibleBlocks.length; j += 1) {
        const a = visibleBlocks[i];
        const b = visibleBlocks[j];
        if (a.day === b.day && a.start < b.end && b.start < a.end) {
          conflictIds.add(a.id);
          conflictIds.add(b.id);
          count += 1;
        }
      }
    }
    return { conflictIds, count };
  }

  function updateTimeWheel(nextStart) {
    const maxStart = GRID_END - FIXED_DURATION;
    if (nextStart < GRID_START) {
      selectedStart = maxStart;
    } else if (nextStart > maxStart) {
      selectedStart = GRID_START;
    } else {
      selectedStart = nextStart;
    }
    const text = formatRange(selectedStart, selectedStart + FIXED_DURATION);
    timeValueEl.textContent = text;
    timeWheel.setAttribute('aria-valuenow', String(selectedStart));
    timeWheel.setAttribute('aria-valuetext', text);
  }

  function populateSelects() {
    daySelect.textContent = '';
    DAYS.forEach((name, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = name;
      daySelect.appendChild(opt);
    });
  }

  function showNotice(msg) {
    if (!msg) {
      noticeEl.hidden = true;
      noticeEl.textContent = '';
      return;
    }
    noticeEl.textContent = msg;
    noticeEl.hidden = false;
  }

  function attachDrag(el, block) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-dragging');

      const duration = block.end - block.start;
      const startY = e.clientY;
      const startX = e.clientX;
      const origStart = block.start;
      const origDay = block.day;
      const rowHeight = 60;
      const dayCols = Array.from(gridEl.querySelectorAll('.demo-day-col'));
      const colWidth = dayCols[0] ? dayCols[0].getBoundingClientRect().width : 160;

      function onMove(ev) {
        const dy = ev.clientY - startY;
        const dx = ev.clientX - startX;
        const stepDelta = Math.round((dy / rowHeight) * 2) * STEP;
        const nextStart = Math.max(GRID_START, Math.min(GRID_END - duration, origStart + stepDelta));
        const dayDelta = colWidth > 0 ? Math.round(dx / colWidth) : 0;
        const nextDay = Math.max(0, Math.min(DAYS.length - 1, origDay + dayDelta));

        block.start = nextStart;
        block.end = nextStart + duration;
        block.day = nextDay;

        el.style.top = 'calc(var(--demo-row) * ' + ((block.start - GRID_START) / 60) + ' + 2px)';
        const meta = el.querySelector('.demo-block-meta');
        if (meta) meta.textContent = formatRange(block.start, block.end);
      }

      function onUp() {
        el.classList.remove('is-dragging');
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        saveState();
        render();
      }

      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onUp);
    });

    el.addEventListener('keydown', (e) => {
      const duration = block.end - block.start;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        block.start = Math.max(GRID_START, block.start - STEP);
        block.end = block.start + duration;
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        block.start = Math.min(GRID_END - duration, block.start + STEP);
        block.end = block.start + duration;
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        block.day = Math.max(0, block.day - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        block.day = Math.min(DAYS.length - 1, block.day + 1);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        blocks = blocks.filter((b) => b.id !== block.id);
      } else {
        return;
      }
      saveState();
      render();
    });
  }

  function render() {
    const { conflictIds, count } = detectConflicts(blocks);

    summaryEl.textContent = count === 0
      ? 'No Conflicts'
      : count + (count === 1 ? ' Conflict Found' : ' Conflicts Found');
    summaryEl.className = 'demo-conflict-summary' + (count > 0 ? ' demo-conflict-summary--warn' : '');

    dayTabsEl.textContent = '';
    DAYS_SHORT.forEach((label, idx) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'demo-day-tab';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(idx === activeDay));
      tab.textContent = label;
      tab.addEventListener('click', () => {
        activeDay = idx;
        render();
      });
      dayTabsEl.appendChild(tab);
    });

    gridEl.textContent = '';

    const timeCol = document.createElement('div');
    timeCol.className = 'demo-time-col';
    const timeHeader = document.createElement('div');
    timeHeader.className = 'demo-time-header';
    timeCol.appendChild(timeHeader);
    for (let h = GRID_START; h < GRID_END; h += 60) {
      const lbl = document.createElement('div');
      lbl.className = 'demo-time-label';
      const hour12 = Math.floor(h / 60) % 12 || 12;
      lbl.textContent = hour12 + ':00';
      timeCol.appendChild(lbl);
    }
    gridEl.appendChild(timeCol);

    DAYS.forEach((dayName, dayIdx) => {
      const col = document.createElement('div');
      col.className = 'demo-day-col' + (dayIdx === activeDay ? ' is-active' : '');

      const header = document.createElement('div');
      header.className = 'demo-day-header';
      header.textContent = DAYS_SHORT[dayIdx];
      col.appendChild(header);

      const lane = document.createElement('div');
      lane.className = 'demo-day-lane';

      for (let t = GRID_START; t < GRID_END; t += STEP) {
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = 'demo-slot-btn';
        slot.style.top = 'calc(var(--demo-row) * ' + ((t - GRID_START) / 60) + ')';
        slot.setAttribute('aria-label', 'Add block on ' + dayName + ' at ' + formatTime(t));
        slot.addEventListener('click', () => openAddModal(dayIdx, t, slot));
        lane.appendChild(slot);
      }

      blocks
        .filter((b) => b.day === dayIdx)
        .forEach((b) => {
          const isConflict = conflictIds.has(b.id);
          const el = document.createElement('div');
          el.tabIndex = 0;
          el.setAttribute('role', 'button');
          el.className = 'demo-block' + (isConflict ? ' demo-block--conflict' : '');
          el.style.top = 'calc(var(--demo-row) * ' + ((b.start - GRID_START) / 60) + ' + 2px)';
          el.style.height = 'calc(var(--demo-row) * ' + ((b.end - b.start) / 60) + ' - 4px)';

          const ariaConflict = isConflict ? ', conflict detected' : '';
          el.setAttribute(
            'aria-label',
            b.title + ', ' + dayName + ' ' + formatRange(b.start, b.end) + ariaConflict + '. Drag or use arrow keys to move.'
          );

          const titleSpan = document.createElement('span');
          titleSpan.className = 'demo-block-title';
          titleSpan.textContent = b.title;
          el.appendChild(titleSpan);

          const metaSpan = document.createElement('span');
          metaSpan.className = 'demo-block-meta';
          metaSpan.textContent = formatRange(b.start, b.end);
          el.appendChild(metaSpan);

          if (isConflict) {
            const badge = document.createElement('span');
            badge.className = 'demo-block-badge';
            badge.textContent = '⚠ Conflict';
            el.appendChild(badge);
          }

          attachDrag(el, b);
          lane.appendChild(el);
        });

      col.appendChild(lane);
      gridEl.appendChild(col);
    });
  }

  function openAddModal(dayIdx = activeDay, startMin = 540, trigger = addBtn) {
    if (blocks.length >= MAX_MY_BLOCKS) {
      showNotice('Demo limit reached: maximum ' + MAX_MY_BLOCKS + ' blocks. Delete or reset to add more.');
      return;
    }
    showNotice('');
    lastTrigger = trigger;
    titleInput.value = '';
    daySelect.value = String(dayIdx);
    const clampedStart = Math.max(GRID_START, Math.min(GRID_END - FIXED_DURATION, startMin));
    updateTimeWheel(clampedStart);
    errorEl.hidden = true;
    errorEl.textContent = '';
    modalBackdrop.hidden = false;
    titleInput.focus();
  }

  function closeModal() {
    modalBackdrop.hidden = true;
    if (lastTrigger && typeof lastTrigger.focus === 'function') {
      lastTrigger.focus();
    }
    lastTrigger = null;
  }

  timePrevBtn.addEventListener('click', () => updateTimeWheel(selectedStart - STEP));
  timeNextBtn.addEventListener('click', () => updateTimeWheel(selectedStart + STEP));
  timeWheel.addEventListener('wheel', (e) => {
    e.preventDefault();
    updateTimeWheel(selectedStart + (e.deltaY > 0 ? STEP : -STEP));
  }, { passive: false });
  timeWheel.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      updateTimeWheel(selectedStart - STEP);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      updateTimeWheel(selectedStart + STEP);
    }
  });

  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    const day = Number(daySelect.value);
    const start = selectedStart;
    const end = selectedStart + FIXED_DURATION;

    if (!title || title.length > 40) {
      errorEl.textContent = 'Title must be between 1 and 40 characters.';
      errorEl.hidden = false;
      titleInput.focus();
      return;
    }

    blocks.push({
      id: 'u_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      title,
      day,
      start,
      end,
      type: 'class',
      owner: 'me'
    });

    saveState();
    closeModal();
    render();
  });

  cancelBtn.addEventListener('click', closeModal);
  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (modalBackdrop.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.key === 'Tab') {
      const focusables = Array.from(
        modalBackdrop.querySelectorAll('input, select, button:not([hidden]), [tabindex="0"]')
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  addBtn.addEventListener('click', () => openAddModal(activeDay, 540, addBtn));
  resetBtn.addEventListener('click', () => {
    blocks = cloneSample();
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    showNotice('');
    render();
  });

  populateSelects();
  render();

  const goTo = (path) => { window.location.href = path; };
  const navRoutes = {
    'login-btn': './pages/login.html',
    'signup-btn': './pages/signup.html',
    'get-started-btn': './pages/signup.html',
    'login-hero-btn': './pages/login.html'
  };
  Object.entries(navRoutes).forEach(([id, path]) => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', () => goTo(path));
  });
})();
