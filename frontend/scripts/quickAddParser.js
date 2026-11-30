(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.QuickAddParser = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const DAY_NAMES = {
    mon: 'Monday', monday: 'Monday',
    tue: 'Tuesday', tues: 'Tuesday', tuesday: 'Tuesday',
    wed: 'Wednesday', wednesday: 'Wednesday',
    thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', thursday: 'Thursday',
    fri: 'Friday', friday: 'Friday',
    sat: 'Saturday', saturday: 'Saturday',
    sun: 'Sunday', sunday: 'Sunday',
    lunes: 'Monday', martes: 'Tuesday', miercoles: 'Wednesday', miércoles: 'Wednesday',
    jueves: 'Thursday', viernes: 'Friday', sabado: 'Saturday', sábado: 'Saturday',
    domingo: 'Sunday'
  };
  const DAY_PATTERN = '\\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun|lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo)\\b';
  const TAGLISH_STOP_WORDS = new Set([
    'ako', 'ang', 'at', 'ba', 'din', 'dito', 'doon', 'ito', 'iyan', 'iyon',
    'ka', 'kami', 'kanila', 'kayo', 'ko', 'kundi', 'kung', 'lang', 'may', 'mga',
    'mo', 'na', 'namin', 'natin', 'ni', 'nila', 'o', 'pa', 'po', 'rin',
    'sa', 'sila', 'si', 'tayo', 'the', 'ng', 'yung', 'yun'
  ]);
  const TAGLISH_SCHEDULE_RULES = [
    [/\b(?:bukas|tomorrow)\b/gi, ' tomorrow '],
    [/\b(?:ng\s+)?hapon\b/gi, ' afternoon '],
    [/\b(?:ng\s+)?umaga\b/gi, ' morning '],
    [/\b(?:ng\s+)?gabi\b/gi, ' evening '],
    [/\b(?:mtg|reunion)\b/gi, ' meeting '],
    [/\b(?:oras|hour|hours|hrs|hr)\b/gi, ' hour '],
    [/\b(?:mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun|lunes|martes|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo)\b/gi, value => ` ${DAY_NAMES[value.toLowerCase()] || value} `]
  ];
  const WINK_NLP_URL = 'https://esm.sh/wink-nlp@2.4.0';
  const WINK_ENGLISH_MODEL_URL = 'https://esm.sh/wink-eng-lite-web-model@1.8.1';
  let nlpPromise;

  function loadNLP() {
    if (!nlpPromise) {
      nlpPromise = Promise.all([
        import(WINK_NLP_URL),
        import(WINK_ENGLISH_MODEL_URL)
      ]).then(([winkModule, modelModule]) => {
        const winkNLP = winkModule.default;
        const model = modelModule.default;
        if (typeof winkNLP !== 'function' || !model) {
          throw new Error('The language tools returned an unsupported module.');
        }
        return { nlp: winkNLP(model, ['pos']), model };
      }).catch(error => {
        nlpPromise = null;
        throw new Error(`Unable to load Quick Add language tools. Check your connection and try again. ${error.message}`);
      });
    }
    return nlpPromise;
  }

  function buildAnalysis(text, runtime) {
    const normalizedInput = text.normalize('NFKC')
      .replace(/[’‘]/g, "'")
      .replace(/[–—]/g, '-')
      .toLocaleLowerCase('en');
    let scheduleText = normalizedInput;
    TAGLISH_SCHEDULE_RULES.forEach(([pattern, replacement]) => {
      scheduleText = scheduleText.replace(pattern, replacement);
    });

    const doc = runtime.nlp.readDoc(scheduleText);
    const its = runtime.nlp.its;
    const tokens = doc.tokens();
    const values = tokens.out(its.value);
    const normals = tokens.out(its.normal);
    const lemmas = tokens.out(its.lemma);
    const stems = tokens.out(its.stem);
    const stopWords = tokens.out(its.stopWordFlag);
    const records = values.map((value, index) => {
      const normal = String(normals[index] || value).toLocaleLowerCase('en');
      const lemma = String(lemmas[index] || normal).toLocaleLowerCase('en');
      const stem = String(stems[index] || normal).toLocaleLowerCase('en');
      return {
        normal,
        lemma,
        stem,
        stopWord: Boolean(stopWords[index]) || TAGLISH_STOP_WORDS.has(normal)
      };
    });
    const meaningful = records.filter(token => !token.stopWord);
    const forms = new Set(meaningful.flatMap(token => [token.normal, token.lemma, token.stem]));
    const semanticText = meaningful.map(token => token.lemma || token.normal).join(' ');
    const has = word => forms.has(word);
    return { normalizedInput, scheduleText, semanticText, has };
  }

  function matchesScheduleIntent(analysis, expression, terms) {
    return expression.test(analysis.semanticText) || terms.some(analysis.has);
  }

  function parseTimeRange(text) {
    const match = text.match(/(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\s*(?:-|–|to|until)\s*(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?/i);
    if (!match) return null;
    let startHour = Number(match[1]);
    let endHour = Number(match[4]);
    const startMinute = Number(match[2] || 0);
    const endMinute = Number(match[5] || 0);
    const startPeriod = match[3]?.toLowerCase() || '';
    const endPeriod = match[6]?.toLowerCase() || '';
    const is24Hour = !startPeriod && !endPeriod && (startHour > 12 || endHour > 12);

    if (!is24Hour) {
      if (startHour < 1 || startHour > 12 || endHour < 1 || endHour > 12) return null;
      const period = startPeriod || endPeriod;
      if (period) {
        if (!startPeriod && period === 'pm' && startHour < 12) startHour += 12;
        if (!startPeriod && period === 'am' && startHour === 12) startHour = 0;
        if (!endPeriod && period === 'pm' && endHour < 12) endHour += 12;
        if (!endPeriod && period === 'am' && endHour === 12) endHour = 0;
      }
      if (startPeriod) startHour = startHour % 12 + (startPeriod === 'pm' ? 12 : 0);
      if (endPeriod) endHour = endHour % 12 + (endPeriod === 'pm' ? 12 : 0);
      if (!startPeriod && !endPeriod && endHour <= startHour) endHour += 12;
    }

    const start = startHour * 60 + startMinute;
    const end = endHour * 60 + endMinute;
    if (start < 0 || start >= 1440 || end <= start || end > 1440) return null;
    return {
      start_time: `${String(Math.floor(start / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`,
      end_time: `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`,
      matched: match[0]
    };
  }

  function parseDuration(text) {
    const match = text.match(/\b(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h|oras)\b/i)
      || text.match(/\b(\d+)\s*(?:minutes?|mins?)\b/i);
    if (!match) return null;
    const amount = Number(match[1]);
    const minutes = /^(?:\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h|oras)\b/i.test(match[0])
      ? amount * 60
      : amount;
    return Number.isInteger(minutes) && minutes >= 60 && minutes <= 900 && minutes % 60 === 0
      ? minutes
      : null;
  }

  function parseDays(text) {
    const found = [];
    const expression = new RegExp(DAY_PATTERN, 'gi');
    let match;
    while ((match = expression.exec(text))) {
      const day = DAY_NAMES[match[0].toLowerCase()];
      if (!found.includes(day)) found.push(day);
    }
    return found;
  }

  function parseWithAnalysis(input, analysis) {
    const text = String(input || '').trim();
    if (!text) return { intent: 'error', message: 'Type a schedule request first.' };
    if (text.length > 240) return { intent: 'error', message: 'Keep Quick Add under 240 characters.' };

    const deletePattern = new RegExp(`^\\s*(?:cancel|delete|remove)\\s+(?:my\\s+)?(?:(${DAY_PATTERN})\\s+)?(.+?)\\s*$`, 'i');
    const deleteMatch = text.match(deletePattern);
    const taglishDeleteMatch = !deleteMatch
      && matchesScheduleIntent(analysis, /\b(?:kanselahin|i-cancel)\b/, ['kanselahin', 'i-cancel'])
      ? text.match(/^\s*(?:kanselahin|i-cancel)\s+(.+?)\s*$/i)
      : null;
    if (deleteMatch || taglishDeleteMatch) {
      const weekday = deleteMatch?.[1] ? DAY_NAMES[deleteMatch[1].toLowerCase()] : parseDays(text)[0] || null;
      const subject = (deleteMatch?.[2] || taglishDeleteMatch?.[1] || '').trim();
      return {
        intent: 'delete',
        weekday,
        subject: /^(?:class|classes|course|courses|lecture|lectures)$/i.test(subject) ? '' : subject,
        subjectLabel: subject
      };
    }

    const time = parseTimeRange(text);
    const weekdays = parseDays(text);
    const requestLike = matchesScheduleIntent(
      analysis,
      /\b(?:find\s+(?:a\s+)?time|smart\s+schedule|meeting|meet)\b/i,
      ['meeting', 'meet']
    );
    if (requestLike && !time) {
      const durationMinutes = parseDuration(text);
      const meetingName = text.match(/\b(?:for|about)\s+(.+?)(?=\s+\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?)\b|\s+(?:this|next)\s+week\b|$)/i);
      const title = meetingName?.[1]?.replace(/\b(?:team|group)\s+mtg\b/i, 'team meeting').trim()
        || (/\bteam\s+mtg\b/i.test(text) ? 'Team meeting' : 'Meeting');
      const constraints = [];
      if (/\btomorrow\b/i.test(analysis.scheduleText)) constraints.push('tomorrow');
      if (/\b(?:morning|afternoon|evening)\b/i.test(analysis.scheduleText)) constraints.push('a time of day');
      if (/\b(?:this|next)\s+week\b/i.test(text)) constraints.push('a specific week');
      if (weekdays.length) constraints.push('a specific weekday');
      return {
        intent: 'meeting',
        title,
        durationMinutes,
        constraints: [...new Set(constraints)],
        needsDuration: durationMinutes === null
      };
    }

    if (!time || !weekdays.length) {
      return {
        intent: 'error',
        message: 'Try “CS321 Mon/Wed 1-2:30pm rm 402 Sir Reyes”, “find time for team mtg 2 hrs this week”, or “cancel my friday class”.'
      };
    }

    let title = text
      .replace(time.matched, ' ')
      .replace(new RegExp(DAY_PATTERN, 'gi'), ' ')
      .replace(/\b(?:every|on|add|schedule|class|block)\b/gi, ' ');
    const details = [];
    title = title.replace(/\b(?:room|rm\.?)\s*#?[\w-]+\b/gi, value => {
      details.push(value.replace(/\s+/g, ' ').trim());
      return ' ';
    });
    title = title.replace(/\b(?:sir|prof(?:essor)?|mr|mrs|ms)\.?\s+[a-z][\w'-]*(?:\s+[a-z][\w'-]*)?/gi, value => {
      details.push(value.replace(/\s+/g, ' ').trim());
      return ' ';
    });
    title = title.replace(/\b(?:onsite|on-site|online)\b/gi, ' ').replace(/[\/,\s]+/g, ' ').trim();
    if (!title) return { intent: 'error', message: 'Add a class or event name to the request.' };

    return {
      intent: 'block',
      blocks: weekdays.map(weekday => ({
        title,
        description: details.join(' · '),
        weekdays: [weekday],
        start_time: time.start_time,
        end_time: time.end_time,
        modality: /\bonline\b/i.test(text) ? 'online' : 'onsite'
      }))
    };
  }

  function parseWithRuntime(input, runtime) {
    const text = String(input || '').trim();
    if (!text) return { intent: 'error', message: 'Type a schedule request first.' };
    if (text.length > 240) return { intent: 'error', message: 'Keep Quick Add under 240 characters.' };
    return parseWithAnalysis(text, buildAnalysis(text, runtime));
  }

  async function parse(input) {
    const text = String(input || '').trim();
    if (!text) return { intent: 'error', message: 'Type a schedule request first.' };
    if (text.length > 240) return { intent: 'error', message: 'Keep Quick Add under 240 characters.' };
    return parseWithRuntime(text, await loadNLP());
  }

  return { parse, parseWithRuntime, parseWithAnalysis, buildAnalysis, parseTimeRange, parseDuration, parseDays };
});
