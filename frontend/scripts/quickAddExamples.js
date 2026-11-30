(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.QuickAddExamples = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const examples = [
    {
      category: 'weekly_class',
      text: 'CS321 Mon/Wed 1-2:30pm rm 402 Sir Reyes',
      expect: { intent: 'block', action: null, context: null, title: 'CS321', weekdays: ['Monday', 'Wednesday'], start_time: '13:00', end_time: '14:30' }
    },
    {
      category: 'weekly_class',
      text: 'CS321 Mon 8-9am',
      expect: { intent: 'block', action: null, context: null, title: 'CS321', weekdays: ['Monday'], start_time: '08:00', end_time: '09:00' }
    },
    {
      category: 'weekly_class',
      text: 'BIO lunes 8-9am',
      expect: { intent: 'block', action: null, context: null, title: 'BIO', weekdays: ['Monday'], start_time: '08:00', end_time: '09:00' }
    },
    {
      category: 'weekly_class',
      text: 'Calculus TTh 10-11:30am',
      expect: { intent: 'block', action: null, context: null, title: 'Calculus', weekdays: ['Tuesday', 'Thursday'], start_time: '10:00', end_time: '11:30' }
    },
    {
      category: 'weekly_class',
      text: 'create a lab class on Friday 1pm to 4pm',
      expect: { intent: 'block', action: 'add', context: 'class', title: 'Lab class', weekdays: ['Friday'], start_time: '13:00', end_time: '16:00' }
    },
    {
      category: 'meeting_with_time',
      text: 'please add a meeting on Thursday 8am to 10am',
      expect: { intent: 'block', action: 'add', context: 'meeting', title: 'Meeting', weekdays: ['Thursday'], start_time: '08:00', end_time: '10:00' }
    },
    {
      category: 'meeting_with_time',
      text: 'schedule me a meeting with Ana on Friday 2pm-3pm',
      expect: { intent: 'block', action: 'add', context: 'meeting', title: 'Meeting with Ana', weekdays: ['Friday'], start_time: '14:00', end_time: '15:00' }
    },
    {
      category: 'meeting_with_time',
      text: 'set up a team sync Mon 4-5pm online',
      expect: { intent: 'block', action: 'add', context: 'meeting', title: 'Team sync', weekdays: ['Monday'], start_time: '16:00', end_time: '17:00' }
    },
    {
      category: 'meeting_request',
      text: 'find time for team mtg 2 hrs this week',
      expect: { intent: 'meeting', action: 'find_time', context: 'meeting', title: 'Team meeting', durationMinutes: 120 }
    },
    {
      category: 'meeting_request',
      text: 'schedule me a meeting tomorrow afternoon 1 hr',
      expect: { intent: 'meeting', action: 'add', context: 'meeting', title: 'Meeting', durationMinutes: 60, weekdays: ['Wednesday'], date: '2026-12-02', timeOfDay: 'afternoon' }
    },
    {
      category: 'meeting_request',
      text: 'may meeting tayo bukas ng hapon, 1 hr',
      expect: { intent: 'meeting', action: null, context: 'meeting', title: 'Meeting', durationMinutes: 60, weekdays: ['Wednesday'], date: '2026-12-02', timeOfDay: 'afternoon' }
    },
    {
      category: 'project',
      text: 'add capstone project work Sat 9am-12pm',
      expect: { intent: 'block', action: 'add', context: 'project', title: 'Capstone project work', weekdays: ['Saturday'], start_time: '09:00', end_time: '12:00' }
    },
    {
      category: 'project',
      text: 'block project time Tue/Thu 3-5pm',
      expect: { intent: 'block', action: 'add', context: 'project', title: 'Project time', weekdays: ['Tuesday', 'Thursday'], start_time: '15:00', end_time: '17:00' }
    },
    {
      category: 'project',
      text: 'schedule a project meeting Wednesday 2-4pm',
      expect: { intent: 'block', action: 'add', context: 'project', title: 'Project meeting', weekdays: ['Wednesday'], start_time: '14:00', end_time: '16:00' }
    },
    {
      category: 'event',
      text: 'add org event this weekend 1pm to 5pm',
      expect: { intent: 'block', action: 'add', context: 'event', title: 'Org event', weekdays: ['Saturday', 'Sunday'], start_time: '13:00', end_time: '17:00' }
    },
    {
      category: 'event',
      text: 'put a workshop on Sat 10am to 2pm online',
      expect: { intent: 'block', action: 'add', context: 'event', title: 'Workshop', weekdays: ['Saturday'], start_time: '10:00', end_time: '14:00' }
    },
    {
      category: 'event',
      text: 'seminar Fri 9am-12nn onsite',
      expect: { intent: 'block', action: null, context: 'event', title: 'Seminar', weekdays: ['Friday'], start_time: '09:00', end_time: '12:00' }
    },
    {
      category: 'weekly_context',
      text: 'Gym weekdays 6-7am in the morning',
      expect: { intent: 'block', action: null, context: null, title: 'Gym', weekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], start_time: '06:00', end_time: '07:00', timeOfDay: 'morning' }
    },
    {
      category: 'weekly_context',
      text: 'Review bukas ng hapon 1-3',
      expect: { intent: 'block', action: null, context: 'study', title: 'Review', weekdays: ['Wednesday'], date: '2026-12-02', start_time: '13:00', end_time: '15:00', timeOfDay: 'afternoon' }
    },
    {
      category: 'weekly_context',
      text: 'CS321 tomorrow 1-2pm',
      expect: { intent: 'block', action: null, context: null, title: 'CS321', weekdays: ['Wednesday'], date: '2026-12-02', start_time: '13:00', end_time: '14:00' }
    },
    {
      category: 'cancel',
      text: 'cancel my class tomorrow',
      expect: { intent: 'delete', action: 'cancel', context: 'class', weekdays: ['Wednesday'], weekday: 'Wednesday', subject: '' }
    },
    {
      category: 'cancel',
      text: 'please remove Tuesday Math 210',
      expect: { intent: 'delete', action: 'cancel', context: null, weekdays: ['Tuesday'], weekday: 'Tuesday', subject: 'Math 210' }
    },
    {
      category: 'cancel',
      text: 'kanselahin ang CS321 sa Lunes',
      expect: { intent: 'delete', action: 'cancel', context: null, weekdays: ['Monday'], weekday: 'Monday', subject: 'CS321' }
    },
    {
      category: 'taglish',
      text: 'gawa ka ng meeting sa Huwebes 8am hanggang 10am',
      expect: { intent: 'block', action: 'add', context: 'meeting', title: 'Meeting', weekdays: ['Thursday'], start_time: '08:00', end_time: '10:00' }
    },
    {
      category: 'taglish',
      text: 'lagay mo ang Math 210 sa Martes 9-10:30am',
      expect: { intent: 'block', action: 'add', context: null, title: 'Math 210', weekdays: ['Tuesday'], start_time: '09:00', end_time: '10:30' }
    },
    {
      category: 'unsupported',
      text: 'move my Friday class to Monday',
      expect: { intent: 'error', action: 'unsupported', context: 'class' }
    },
    {
      category: 'failure',
      text: 'random sentence without time',
      expect: { intent: 'error', action: null, context: null }
    }
  ];

  const FEATURED_CATEGORIES = ['weekly_class', 'meeting_with_time', 'meeting_request', 'project'];

  function getExamples(filter) {
    return filter ? examples.filter(filter) : examples.slice();
  }

  function getSuggestions(options) {
    const count = options && Number.isInteger(options.count) ? options.count : 2;
    const random = options && typeof options.random === 'function' ? options.random : Math.random;
    const candidates = examples.filter(example => example.expect.intent === 'block' || example.expect.intent === 'meeting');
    const available = candidates.slice();
    const suggestions = [];
    while (available.length && suggestions.length < count) {
      const index = Math.min(available.length - 1, Math.floor(random() * available.length));
      suggestions.push(available.splice(index, 1)[0].text);
    }
    return suggestions;
  }

  function mount(input, container, options) {
    if (!input || !container || typeof document === 'undefined') return function () {};
    const settings = options || {};
    const filter = typeof settings.filter === 'function' ? settings.filter : null;
    let pool = getExamples(filter);
    if (!pool.length) return function () {};
    const featured = settings.featuredCategories || FEATURED_CATEGORIES;
    const selected = featured.map(category => pool.find(example => example.category === category)).filter(Boolean);
    if (settings.filter) {
      pool.forEach(example => {
        if (!selected.includes(example) && selected.length < 4) selected.push(example);
      });
    }
    if (!selected.length) selected.push(pool[0]);
    let offset = 0;

    function drawChips() {
      container.replaceChildren();
      const visible = [];
      for (let index = 0; index < Math.min(4, pool.length); index += 1) {
        visible.push(pool[(offset + index) % pool.length]);
      }
      visible.forEach(example => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'quick-add-example-chip';
        button.textContent = example.text;
        button.setAttribute('aria-label', 'Fill request with example: ' + example.text);
        button.addEventListener('click', () => {
          input.value = example.text;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
        });
        container.append(button);
      });
      if (pool.length > 4) {
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'quick-add-example-more';
        more.textContent = 'More';
        more.setAttribute('aria-label', 'Show more Quick Add examples');
        more.addEventListener('click', () => {
          offset = (offset + 4) % pool.length;
          drawChips();
          const nextMore = container.querySelector('.quick-add-example-more');
          if (nextMore) nextMore.focus();
        });
        container.append(more);
      }
    }

    let placeholderIndex = 0;
    input.placeholder = selected[placeholderIndex % selected.length].text;
    drawChips();
    const timer = window.setInterval(() => {
      const dialog = container.closest('dialog');
      if (dialog && dialog.open && !input.value && document.activeElement !== input) {
        placeholderIndex = (placeholderIndex + 1) % selected.length;
        input.placeholder = selected[placeholderIndex].text;
      }
    }, 5000);
    return function unmount() {
      window.clearInterval(timer);
    };
  }

  return { examples, getExamples, getSuggestions, mount };
});
