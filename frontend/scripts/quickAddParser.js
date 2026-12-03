(function (root, factory) {
  const examples = typeof module !== 'undefined' && module.exports
    ? require('./quickAddExamples')
    : root && root.QuickAddExamples;
  const api = factory(examples);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.QuickAddParser = api;
})(typeof window !== 'undefined' ? window : globalThis, function (examples) {
  'use strict';

  const DAY_NAMES = {
    mon: 'Monday', monday: 'Monday',
    tue: 'Tuesday', tues: 'Tuesday', tuesday: 'Tuesday',
    wed: 'Wednesday', wednesday: 'Wednesday',
    thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', thursday: 'Thursday',
    fri: 'Friday', friday: 'Friday',
    sat: 'Saturday', saturday: 'Saturday',
    sun: 'Sunday', sunday: 'Sunday',
    lunes: 'Monday',
    martes: 'Tuesday',
    miercoles: 'Wednesday', miércoles: 'Wednesday', miyerkules: 'Wednesday',
    jueves: 'Thursday', huwebes: 'Thursday',
    viernes: 'Friday', biyernes: 'Friday',
    sabado: 'Saturday', sábado: 'Saturday',
    domingo: 'Sunday', linggo: 'Sunday'
  };
  const DAY_PATTERN = '\\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun|lunes|martes|miercoles|miércoles|miyerkules|huwebes|jueves|viernes|biyernes|sabado|sábado|domingo|linggo)\\b';
  const TAGLISH_STOP_WORDS = new Set([
    'ako', 'ang', 'at', 'ba', 'din', 'dito', 'doon', 'ito', 'iyan', 'iyon',
    'ka', 'kami', 'kanila', 'kayo', 'ko', 'kundi', 'kung', 'lang', 'mga',
    'mo', 'na', 'namin', 'natin', 'ni', 'nila', 'o', 'pa', 'po', 'rin',
    'sa', 'sila', 'si', 'tayo', 'ng', 'yung', 'yun'
  ]);
  const TAGLISH_SCHEDULE_RULES = [
    [/\b(?:bukas|tomorrow)\b/gi, ' tomorrow '],
    [/\b(?:ng\s+)?hapon\b/gi, ' afternoon '],
    [/\b(?:ng\s+)?umaga\b/gi, ' morning '],
    [/\b(?:ng\s+)?gabi\b/gi, ' evening '],
    [/\b(?:mtg|reunion)\b/gi, ' meeting '],
    [/\b(?:oras|hour|hours|hrs|hr)\b/gi, ' hour '],
    [/\b(?:miyerkules|huwebes|biyernes|linggo|miercoles|miércoles|jueves|viernes|sabado|sábado|domingo)\b/gi, value => ' ' + (DAY_NAMES[value.toLowerCase()] || value) + ' ']
  ];
  const FRAME_PATTERNS = [
    /\b(?:can|could|would)\s+you\b/gi,
    /\bi\s+(?:need|want)\s+to\b/gi,
    /\bhelp\s+me\b/gi,
    /\bfor\s+me\b/gi,
    /\b(?:please|pls|kindly|paki)\b/gi
  ];
  const FUNCTION_WORDS = new Set([
    'a', 'an', 'the', 'on', 'at', 'for', 'to', 'my', 'me', 'ng', 'sa',
    'ang', 'yung', 'yun', 'ka', 'tayo', 'ako', 'ikaw', 'kami', 'kayo',
    'ko', 'mo', 'namin', 'natin', 'sila', 'si', 'ni', 'mga'
  ]);
  const CONTEXT_RULES = [
    { context: 'meeting', pattern: /\b(?:meeting|meet|mtg|sync|huddle|stand[\s-]?up|catch[\s-]?up|call|reunion|usap)\b|1:1/i },
    { context: 'project', pattern: /\b(?:project|capstone|thesis|deliverable|milestone|defense|group\s+work)\b/i },
    { context: 'event', pattern: /\b(?:event|seminar|webinar|workshop|orientation|activity|practice)\b/i },
    { context: 'class', pattern: /\b(?:class|lecture|lab|recitation|course)\b/i },
    { context: 'study', pattern: /\b(?:study|review|exam|quiz)\b/i }
  ];
  const ACTION_RULES = [
    { action: 'cancel', pattern: /\b(?:cancel|delete|remove|drop|clear|scrap|kanselahin|alisin|burahin|i-cancel)\b/i },
    { action: 'unsupported', pattern: /\b(?:move|reschedule|edit|rename)\b/i },
    { action: 'find_time', pattern: /\b(?:find(?:\s+(?:a\s+)?(?:time|slot))?(?:\s+(?:for|to))?|suggest(?:\s+(?:a\s+)?(?:time|slot))?(?:\s+for)?|look\s+for(?:\s+(?:a\s+)?(?:time|slot))?(?:\s+for)?|when\s+can\s+we|what\s+time\s+works(?:\s+for)?|hanap(?:\s+ng)?)\b/i },
    { action: 'add', pattern: /\b(?:block\s+off|block|add|create|make|set\s+up|book|put|plan|reserve|magdagdag|idagdag|gawa|lagay)\b/i }
  ];
  const CLOCK_TOKEN = '(?:12\\s*nn|noon|midnight|\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|nn)?)';
  const DURATION_PATTERN = /\b(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m|oras)\b/i;
  const WINK_NLP_URL = typeof document !== 'undefined' && document.currentScript?.src ? new URL('../vendor/wink-nlp.mjs', document.currentScript.src).href : null;
  const WINK_ENGLISH_MODEL_URL = typeof document !== 'undefined' && document.currentScript?.src ? new URL('../vendor/wink-eng-lite-web-model.mjs', document.currentScript.src).href : null;
  let nlpPromise;

  function normalizeInput(value) {
    return String(value || '')
      .normalize('NFKC')
      .replace(/[’‘]/g, "'")
      .replace(/[–—]/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function normalizeScheduleText(text) {
    let normalized = text.toLocaleLowerCase('en');
    TAGLISH_SCHEDULE_RULES.forEach(([pattern, replacement]) => {
      normalized = normalized.replace(pattern, replacement);
    });
    return normalized.replace(/\btth\b/gi, ' tuesday thursday ').replace(/\s+/g, ' ').trim();
  }

  function fallbackTokens(text) {
    return (text.match(/[a-zÀ-ÿ0-9]+(?:['-][a-zÀ-ÿ0-9]+)*/gi) || []).map(value => {
      const normal = value.toLocaleLowerCase('en');
      return {
        normal,
        lemma: normal,
        stem: normal,
        stopWord: TAGLISH_STOP_WORDS.has(normal) || /^(?:a|an|for|in|is|my|the|to|with)$/i.test(normal),
        pos: ''
      };
    });
  }

  function buildAnalysis(text, runtime) {
    const normalizedInput = normalizeInput(text).toLocaleLowerCase('en');
    const scheduleText = normalizeScheduleText(normalizedInput);
    let records = [];
    if (runtime && runtime.nlp && typeof runtime.nlp.readDoc === 'function') {
      const doc = runtime.nlp.readDoc(scheduleText);
      const its = runtime.nlp.its || {};
      const tokens = doc.tokens();
      const values = tokens.out(its.value);
      const normals = tokens.out(its.normal);
      const lemmas = tokens.out(its.lemma);
      const stems = tokens.out(its.stem);
      const stopWords = tokens.out(its.stopWordFlag);
      let partsOfSpeech = [];
      if (its.pos) {
        try {
          partsOfSpeech = tokens.out(its.pos);
        } catch (_error) {
          partsOfSpeech = [];
        }
      }
      records = values.map((value, index) => {
        const normal = String(normals[index] || value).toLocaleLowerCase('en');
        const lemma = String(lemmas[index] || normal).toLocaleLowerCase('en');
        const stem = String(stems[index] || normal).toLocaleLowerCase('en');
        return {
          normal,
          lemma,
          stem,
          stopWord: normal !== 'may' && (Boolean(stopWords[index]) || TAGLISH_STOP_WORDS.has(normal)),
          pos: String(partsOfSpeech[index] || '')
        };
      });
    } else {
      records = fallbackTokens(scheduleText);
    }
    const meaningful = records.filter(token => !token.stopWord);
    const forms = new Set(meaningful.flatMap(token => [token.normal, token.lemma, token.stem]));
    const semanticText = meaningful.map(token => token.lemma || token.normal).join(' ');
    return {
      normalizedInput,
      scheduleText,
      semanticText,
      records,
      has(word) {
        return forms.has(String(word).toLocaleLowerCase('en'));
      }
    };
  }

  function loadNLP() {
    if (!WINK_NLP_URL || !WINK_ENGLISH_MODEL_URL) return Promise.resolve(null);
    if (!nlpPromise) {
      nlpPromise = Promise.all([
        import(WINK_NLP_URL),
        import(WINK_ENGLISH_MODEL_URL)
      ]).then(([winkModule, modelModule]) => {
        const winkNLP = winkModule.default;
        const model = modelModule.default;
        if (typeof winkNLP !== 'function' || !model) {
          return null;
        }
        return { nlp: winkNLP(model, ['pos']), model };
      }).catch(() => null);
    }
    return nlpPromise;
  }

  function consumeMatch(text, expression) {
    const match = expression.exec(text);
    if (!match) return { match: null, remaining: text };
    return {
      match,
      remaining: text.slice(0, match.index) + ' ' + text.slice(match.index + match[0].length)
    };
  }

  function consumeExact(text, value) {
    if (!value) return text;
    const index = text.toLocaleLowerCase('en').indexOf(value.toLocaleLowerCase('en'));
    if (index < 0) return text;
    return text.slice(0, index) + ' ' + text.slice(index + value.length);
  }

  function cleanFramePhrases(text) {
    let cleaned = text;
    FRAME_PATTERNS.forEach(pattern => {
      cleaned = cleaned.replace(pattern, ' ');
    });
    return cleaned.replace(/\s+/g, ' ').trim();
  }

  function detectContext(text) {
    let best = null;
    CONTEXT_RULES.forEach(rule => {
      const match = rule.pattern.exec(text);
      if (match && (!best || match.index < best.index)) {
        best = { context: rule.context, index: match.index };
      }
    });
    return best ? best.context : null;
  }

  function detectAction(text, analysis) {
    for (const rule of ACTION_RULES) {
      const match = rule.pattern.exec(text);
      if (match) return { action: rule.action, matched: match[0], index: match.index };
    }

    const scheduleMatch = /\bschedule\b/i.exec(text);
    if (scheduleMatch) {
      const before = text.slice(0, scheduleMatch.index);
      const after = text.slice(scheduleMatch.index + scheduleMatch[0].length).trimStart();
      const startsWithRequestObject = /^(?:me|a|an|the|my)\b/i.test(after);
      const startsWithContext = CONTEXT_RULES.some(rule => {
        const match = rule.pattern.exec(after);
        return match && match.index < 4;
      });
      const scheduleNoun = /\bclass\s*$/i.test(before)
        || /\b(?:class|weekly|my)\s*$/i.test(before);
      if (!scheduleNoun && (scheduleMatch.index === 0 || startsWithRequestObject || startsWithContext)) {
        return { action: 'add', matched: scheduleMatch[0], index: scheduleMatch.index };
      }
    }

    const leading = text.match(/^\s*([a-zÀ-ÿ][a-zÀ-ÿ'-]*)\b/i);
    if (leading && analysis && Array.isArray(analysis.records)) {
      const token = analysis.records.find(record => record.normal === leading[1].toLocaleLowerCase('en'));
      const rest = text.slice(leading.index + leading[0].length).trim();
      const commandObject = /^(?:my|our|your|a|an|the|this|that)\b/i.test(rest)
        || CONTEXT_RULES.some(rule => {
          const match = rule.pattern.exec(rest);
          return match && match.index === 0;
        });
      const leadingIsContext = CONTEXT_RULES.some(rule => {
        const match = rule.pattern.exec(text);
        return match && match.index === leading.index + leading[0].indexOf(leading[1]);
      });
      if (token && /^(?:VB|VERB)/i.test(token.pos) && commandObject && !leadingIsContext) {
        return { action: 'unsupported', matched: leading[1], index: leading.index + leading[0].indexOf(leading[1]), unknown: true };
      }
    }
    return null;
  }

  function parseClockToken(token) {
    const value = String(token || '').trim().toLocaleLowerCase('en').replace(/\s+/g, '');
    if (value === 'noon' || value === '12nn' || value === '12n') return { minutes: 12 * 60, period: 'pm', midnight: false };
    if (value === 'midnight') return { minutes: 0, period: 'am', midnight: true };
    const match = value.match(/^(\d{1,2})(?::(\d{2}))?(am|pm|nn)?$/);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2] || 0);
    const suffix = match[3] || '';
    if (minute > 59) return null;
    if (suffix === 'nn') {
      if (hour !== 12) return null;
      return { minutes: 12 * 60 + minute, period: 'pm', midnight: false };
    }
    if (suffix === 'am' || suffix === 'pm') {
      if (hour < 1 || hour > 12) return null;
      hour = hour % 12 + (suffix === 'pm' ? 12 : 0);
      return { minutes: hour * 60 + minute, period: suffix, midnight: false };
    }
    if (hour > 23) return null;
    return { minutes: hour * 60 + minute, period: hour > 12 ? '24h' : '', midnight: false };
  }

  function timeOfDayHint(text) {
    const match = text.match(/\b(morning|afternoon|evening|umaga|hapon|gabi)\b/i);
    if (!match) return null;
    const raw = match[1].toLocaleLowerCase('en');
    if (raw === 'umaga') return 'morning';
    if (raw === 'hapon') return 'afternoon';
    if (raw === 'gabi') return 'evening';
    return raw;
  }

  function applyClockHint(clock, hint, inferredPeriod) {
    if (!clock || clock.period === '24h' || clock.period === 'am' || clock.period === 'pm') return clock;
    const period = inferredPeriod || (hint === 'morning' ? 'am' : (hint === 'afternoon' || hint === 'evening' ? 'pm' : ''));
    if (!period) return clock;
    const hour = Math.floor(clock.minutes / 60);
    const minute = clock.minutes % 60;
    if (hour > 12) return clock;
    const adjusted = hour % 12 + (period === 'pm' ? 12 : 0);
    return { minutes: adjusted * 60 + minute, period, midnight: false };
  }

  function parseTimeRangeSlots(text, hint) {
    const rangePattern = new RegExp('\\b(?:from\\s+)?(' + CLOCK_TOKEN + ')\\s*(?:-|\\bto\\b|\\buntil\\b|\\btill\\b|\\bthrough\\b|\\bhanggang\\b)\\s*(' + CLOCK_TOKEN + ')\\b', 'i');
    const range = rangePattern.exec(text);
    if (range) {
      let startClock = parseClockToken(range[1]);
      let endClock = parseClockToken(range[2]);
      if (!startClock || !endClock) return null;
      const startHasPeriod = /(?:am|pm|nn)$/i.test(range[1]) || /^(?:noon|midnight)$/i.test(range[1]);
      const endHasPeriod = /(?:am|pm|nn)$/i.test(range[2]) || /^(?:noon|midnight)$/i.test(range[2]);
      let startPeriod = startClock.period;
      let endPeriod = endClock.period;
      if (startPeriod === '24h' || endPeriod === '24h') {
        if (startPeriod !== '24h' && startPeriod !== 'am' && startPeriod !== 'pm') startClock = parseClockToken(range[1]);
        if (endPeriod !== '24h' && endPeriod !== 'am' && endPeriod !== 'pm') endClock = parseClockToken(range[2]);
      } else {
        const inferred = startPeriod === 'am' || startPeriod === 'pm'
          ? startPeriod
          : (endPeriod === 'am' || endPeriod === 'pm' ? endPeriod : '');
        startClock = applyClockHint(startClock, hint, inferred);
        endClock = applyClockHint(endClock, hint, inferred);
        startPeriod = startClock.period;
        endPeriod = endClock.period;
        if (startHasPeriod && !endHasPeriod && startPeriod === 'am') {
          const unmarkedEnd = parseClockToken(range[2]);
          if (unmarkedEnd && unmarkedEnd.minutes <= startClock.minutes && unmarkedEnd.minutes < 12 * 60) {
            endClock = applyClockHint(unmarkedEnd, hint, 'pm');
            endPeriod = endClock.period;
          }
        }
        if (startPeriod === 'pm' && !/pm|am|nn/i.test(range[1]) && Math.floor(startClock.minutes / 60) === 12) {
          startClock = { minutes: 12 * 60 + startClock.minutes % 60, period: 'pm', midnight: false };
        }
      }
      let start = startClock.minutes;
      let end = endClock.minutes;
      if (/^midnight$/i.test(range[2]) && start > 0) end = 24 * 60;
      if (startPeriod !== '24h' && end <= start && endPeriod !== 'am' && endPeriod !== 'pm') end += 12 * 60;
      if (end <= start && startPeriod !== '24h' && endPeriod === 'pm' && start < 12 * 60) end += 12 * 60;
      if (start < 0 || start >= 24 * 60 || end <= start || end > 24 * 60) return null;
      return {
        start_time: formatTime(start),
        end_time: formatTime(end),
        start_minutes: start,
        end_minutes: end,
        matched: range[0]
      };
    }

    const startWithDurationPattern = new RegExp('\\b(?:at\\s+)?(' + CLOCK_TOKEN + ')\\s+for\\s+(\\d+(?:\\.\\d+)?)\\s*(hours?|hrs?|h|minutes?|mins?|m|oras)\\b', 'i');
    const startWithDuration = startWithDurationPattern.exec(text);
    if (!startWithDuration) return null;
    const startClock = parseClockToken(startWithDuration[1]);
    if (!startClock) return null;
    const start = applyClockHint(startClock, hint).minutes;
    const amount = Number(startWithDuration[2]);
    const unit = startWithDuration[3].toLocaleLowerCase('en');
    const duration = /^(?:h|hr|hrs|hour|hours|oras)$/i.test(unit) ? amount * 60 : amount;
    if (!Number.isInteger(duration) || duration <= 0 || duration > 900) return null;
    const end = start + duration;
    if (start < 0 || start >= 24 * 60 || end <= start || end > 24 * 60) return null;
    return {
      start_time: formatTime(start),
      end_time: formatTime(end),
      start_minutes: start,
      end_minutes: end,
      matched: startWithDuration[0]
    };
  }

  function parseTimeRange(text, hint) {
    const timeRange = parseTimeRangeSlots(text, hint);
    if (!timeRange) return null;
    return {
      start_time: timeRange.start_time,
      end_time: timeRange.end_time,
      matched: timeRange.matched
    };
  }

  function formatTime(minutes) {
    return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
  }

  function parseDurationInfo(text) {
    const match = DURATION_PATTERN.exec(text);
    if (!match) return null;
    const amount = Number(match[1]);
    const unit = match[2].toLocaleLowerCase('en');
    const minutes = /^(?:h|hr|hrs|hour|hours|oras)$/i.test(unit) ? amount * 60 : amount;
    return Number.isInteger(minutes) && minutes >= 60 && minutes <= 900 && minutes % 60 === 0
      ? { minutes, matched: match[0] }
      : { minutes: null, matched: match[0] };
  }

  function parseDuration(text) {
    const duration = parseDurationInfo(text);
    return duration ? duration.minutes : null;
  }

  function dateForRelativeDay(relativeDay, now) {
    if (!relativeDay) return null;
    const date = new Date(now.getTime());
    if (relativeDay === 'tomorrow') date.setDate(date.getDate() + 1);
    return date;
  }

  function formatDate(date) {
    if (!date) return null;
    return String(date.getFullYear()).padStart(4, '0') + '-'
      + String(date.getMonth() + 1).padStart(2, '0') + '-'
      + String(date.getDate()).padStart(2, '0');
  }

  function weekdayForDate(date) {
    return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()];
  }

  function parseDayMentions(text) {
    const found = [];
    const expression = new RegExp(DAY_PATTERN, 'gi');
    let match;
    while ((match = expression.exec(text))) {
      const day = DAY_NAMES[match[0].toLocaleLowerCase('en')];
      if (day && !found.includes(day)) found.push(day);
    }
    if (/\btth\b/i.test(text)) {
      ['Tuesday', 'Thursday'].forEach(day => { if (!found.includes(day)) found.push(day); });
    }
    if (/\bweekdays?\b/i.test(text)) {
      ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].forEach(day => { if (!found.includes(day)) found.push(day); });
    }
    if (/\bweekends?\b/i.test(text)) {
      ['Saturday', 'Sunday'].forEach(day => { if (!found.includes(day)) found.push(day); });
    }
    return found;
  }

  function buildWhen(text, now) {
    const relativeMatch = text.match(/\b(today|tomorrow|bukas)\b/i);
    const relativeDay = relativeMatch
      ? (/^(?:tomorrow|bukas)$/i.test(relativeMatch[1]) ? 'tomorrow' : 'today')
      : null;
    const relativeDate = dateForRelativeDay(relativeDay, now);
    let weekdays = parseDayMentions(text);
    if (relativeDate) {
      const relativeWeekday = weekdayForDate(relativeDate);
      if (!weekdays.includes(relativeWeekday)) weekdays.push(relativeWeekday);
    }
    const weekMatch = text.match(/\b(?:this|next)\s+week\b/i);
    const weekendMatch = text.match(/\b(?:this|next)\s+weekend\b/i);
    const week = weekendMatch ? weekendMatch[0].toLocaleLowerCase('en') : weekMatch ? weekMatch[0].toLocaleLowerCase('en') : null;
    return {
      value: {
        date: formatDate(relativeDate),
        relativeDay,
        week,
        weekdays,
        timeOfDay: timeOfDayHint(text),
        preferredStartTime: null
      },
      remaining: text
    };
  }

  function shouldConsumeDaypart(text, match, timeRange, when) {
    const before = text.slice(0, match.index);
    const explicitPhrase = /^(?:in\s+the|ng)\s+/i.test(match[0]) || /\b(?:in\s+the|ng)\s*$/i.test(before);
    if (explicitPhrase) return true;
    if (when.relativeDay && match.index >= 0) return true;
    const dayBefore = new RegExp('(?:' + DAY_PATTERN + ')\\s*$', 'i').test(before);
    if (dayBefore) return true;
    if (timeRange) {
      const timeIndex = text.toLocaleLowerCase('en').indexOf(timeRange.matched.toLocaleLowerCase('en'));
      if (timeIndex >= 0 && match.index > timeIndex) return true;
    }
    return false;
  }

  function extractWhen(text, now, timeRange) {
    const initial = buildWhen(text, now);
    let remaining = text;
    const datePattern = /\b(?:today|tomorrow|bukas)\b/gi;
    remaining = remaining.replace(datePattern, ' ');
    remaining = remaining.replace(/\b(?:this|next)\s+(?:week|weekend)\b/gi, ' ');
    remaining = remaining.replace(/\b(?:weekdays?|weekends?)\b/gi, ' ');
    remaining = remaining.replace(/\btth\b/gi, ' ');
    remaining = remaining.replace(new RegExp(DAY_PATTERN, 'gi'), ' ');

    const daypartPattern = /\b(?:(?:in\s+the|ng)\s+)?(morning|afternoon|evening|umaga|hapon|gabi)\b/gi;
    const matches = [];
    let match;
    while ((match = daypartPattern.exec(text))) {
      if (shouldConsumeDaypart(text, match, timeRange, initial.value)) matches.push(match[0]);
    }
    matches.forEach(value => {
      remaining = consumeExact(remaining, value);
    });
    return {
      value: initial.value,
      remaining: remaining.replace(/\s+/g, ' ').trim()
    };
  }

  function extractModality(text) {
    const result = consumeMatch(text, /\b(?:online|onsite|on-site|in\s+person|in-person|zoom|google\s+meet|teams)\b/i);
    const modality = !result.match ? null : /\b(?:online|zoom|google\s+meet|teams)\b/i.test(result.match[0]) ? 'online' : 'onsite';
    return { modality, matched: result.match ? result.match[0] : null, remaining: result.remaining };
  }

  function extractRoom(text) {
    const result = consumeMatch(text, /\b(?:room|rm\.?)\s*#?[\w-]+\b/i);
    return { value: result.match ? result.match[0].replace(/\s+/g, ' ').trim() : null, remaining: result.remaining };
  }

  function extractInstructor(text) {
    const result = consumeMatch(text, /\b(?:sir|prof(?:essor)?|mr|mrs|ms)\.?\s+[a-z][\w'-]*(?:\s+[a-z][\w'-]*)?/i);
    return { value: result.match ? result.match[0].replace(/\s+/g, ' ').trim() : null, remaining: result.remaining };
  }

  function trimFunctionWords(text) {
    let cleaned = text.replace(/[;,]+/g, ' ').replace(/[\\/]+/g, ' ').replace(/\s+/g, ' ').trim();
    let previous = '';
    while (cleaned !== previous) {
      previous = cleaned;
      const words = cleaned.split(' ').filter(Boolean);
      if (words.length && FUNCTION_WORDS.has(words[0].toLocaleLowerCase('en'))) words.shift();
      if (words.length && FUNCTION_WORDS.has(words[words.length - 1].toLocaleLowerCase('en'))) words.pop();
      cleaned = words.join(' ').replace(/^[\s,;:.!?-]+|[\s,;:.!?-]+$/g, '').trim();
    }
    return cleaned;
  }

  function capitalizeTitle(text) {
    const cleaned = trimFunctionWords(text);
    return cleaned ? cleaned.charAt(0).toLocaleUpperCase('en') + cleaned.slice(1) : '';
  }

  function actionTextRemaining(text, actionInfo) {
    if (!actionInfo || !actionInfo.matched) return text;
    return consumeExact(text, actionInfo.matched);
  }

  function exampleSuggestions() {
    if (examples && typeof examples.getSuggestions === 'function') {
      return examples.getSuggestions({ count: 2 });
    }
    return [
      'CS321 Mon/Wed 1-2:30pm rm 402 Sir Reyes',
      'please add a meeting on Thursday 8am to 10am'
    ];
  }

  function withSuggestions(message) {
    const suggestions = exampleSuggestions();
    if (!suggestions.length) return message;
    return message + ' Try “' + suggestions[0] + '” or “' + suggestions[1] + '”.';
  }

  function result(intent, action, context, when, payload) {
    return Object.assign({
      intent,
      action: action || null,
      context: context || null,
      when: when || { date: null, relativeDay: null, week: null, weekdays: [], timeOfDay: null, preferredStartTime: null }
    }, payload || {});
  }

  function createMeetingResult(fields) {
    const durationMinutes = fields.duration && fields.duration.minutes
      ? fields.duration.minutes
      : fields.timeRange ? fields.timeRange.end_minutes - fields.timeRange.start_minutes : null;
    const title = fields.title || (fields.context ? fields.context.charAt(0).toLocaleUpperCase('en') + fields.context.slice(1) : 'Meeting');
    const constraints = [];
    if (fields.when.relativeDay) constraints.push(fields.when.relativeDay);
    else if (fields.when.weekdays.length) constraints.push('a specific weekday');
    if (fields.when.timeOfDay) constraints.push('a time of day');
    if (fields.when.week) constraints.push('a specific week');
    if (fields.timeRange) {
      fields.when.preferredStartTime = fields.timeRange.start_time;
      constraints.push('a preferred start time');
    }
    return result('meeting', fields.action, fields.context || 'meeting', fields.when, {
      title,
      durationMinutes,
      constraints: Array.from(new Set(constraints)),
      needsDuration: durationMinutes === null
    });
  }

  function parseWithAnalysis(input, analysis, options) {
    const text = normalizeInput(input);
    const now = options && options.now instanceof Date ? options.now : new Date();
    const emptyWhen = { date: null, relativeDay: null, week: null, weekdays: [], timeOfDay: null, preferredStartTime: null };
    if (!text) return result('error', null, null, emptyWhen, { message: 'Type a schedule request first.' });
    if (text.length > 240) return result('error', null, null, emptyWhen, { message: 'Keep Quick Add under 240 characters.' });

    let framedText = cleanFramePhrases(text);
    if (/^\s*may\s+(?:a\s+)?(?:meeting|meet|mtg|sync|huddle|call)\b/i.test(framedText)
      && /\b(?:tayo|bukas|ng\s+(?:hapon|umaga|gabi)|hapon|umaga|gabi)\b/i.test(framedText)) {
      framedText = framedText.replace(/^\s*may\s+/i, '');
    }
    const context = detectContext(framedText);
    const actionInfo = detectAction(framedText, analysis);
    const action = actionInfo ? actionInfo.action : null;
    const timeHint = timeOfDayHint(framedText);
    const timeRange = parseTimeRangeSlots(framedText, timeHint);
    const rawDuration = parseDurationInfo(framedText);

    let remaining = framedText;
    if (timeRange) remaining = consumeExact(remaining, timeRange.matched);
    const durationSlot = consumeMatch(remaining, DURATION_PATTERN);
    remaining = durationSlot.remaining;
    const duration = rawDuration;
    const whenSlot = extractWhen(remaining, now, timeRange);
    remaining = whenSlot.remaining;
    const modalitySlot = extractModality(remaining);
    remaining = modalitySlot.remaining;
    const roomSlot = extractRoom(remaining);
    remaining = roomSlot.remaining;
    const instructorSlot = extractInstructor(remaining);
    remaining = instructorSlot.remaining;
    remaining = actionTextRemaining(remaining, actionInfo);
    remaining = remaining.replace(/\b(?:weekly|recurring|every\s+week)\b/gi, ' ');
    remaining = remaining.replace(/\bmtg\b/gi, 'meeting');
    const title = capitalizeTitle(remaining);
    const when = whenSlot.value;

    if (action === 'unsupported') {
      const message = actionInfo && actionInfo.unknown
        ? 'Quick Add cannot handle “' + actionInfo.matched + '” requests yet.'
        : 'Moving blocks isn’t supported yet.';
      return result('error', action, context, when, { message });
    }

    if (action === 'cancel') {
      const rawSubject = trimFunctionWords(remaining);
      const genericSubject = /^(?:class|classes|course|courses|lecture|lectures|block|blocks)$/i.test(rawSubject);
      const subject = genericSubject ? '' : rawSubject;
      const label = rawSubject || '';
      return result('delete', action, context, when, {
        weekday: when.weekdays.length === 1 ? when.weekdays[0] : null,
        weekdays: when.weekdays,
        subject,
        subjectLabel: label
      });
    }

    const hasMeetingContext = CONTEXT_RULES[0].pattern.test(framedText);
    const requestsSmartSchedule = action === 'find_time' || (hasMeetingContext && action !== 'add');
    if (hasMeetingContext && (!timeRange || !when.weekdays.length) && (action === 'add' || action === 'find_time' || action === null || requestsSmartSchedule)) {
      return createMeetingResult({
        action,
        context,
        when,
        timeRange,
        duration,
        title
      });
    }

    if (timeRange && when.weekdays.length && action !== 'find_time') {
      const details = [roomSlot.value, instructorSlot.value].filter(Boolean);
      const block = {
        title: title || (context ? context.charAt(0).toLocaleUpperCase('en') + context.slice(1) : ''),
        description: details.join(' · '),
        weekdays: when.weekdays,
        start_time: timeRange.start_time,
        end_time: timeRange.end_time,
        modality: modalitySlot.modality || 'onsite'
      };
      if (!block.title) {
        return result('error', action, context, when, { message: 'Add a class or event name to the request.' });
      }
      return result('block', action, context, when, {
        blocks: when.weekdays.map(weekday => Object.assign({}, block, { weekdays: [weekday] }))
      });
    }

    let message;
    if (!timeRange && !when.weekdays.length) {
      message = 'Describe a weekly block with a weekday and time range, or ask for a meeting suggestion.';
    } else if (!timeRange) {
      message = 'Add a time range to create a weekly block.';
    } else {
      message = 'Add a weekday to create a weekly block.';
    }
    return result('error', action, context, when, { message: withSuggestions(message) });
  }

  function parseWithRuntime(input, runtime, options) {
    const text = normalizeInput(input);
    const analysis = buildAnalysis(text, runtime);
    return parseWithAnalysis(text, analysis, options);
  }

  async function parse(input, options) {
    const text = normalizeInput(input);
    if (!text) return parseWithRuntime(text, null, options);
    if (text.length > 240) return parseWithRuntime(text, null, options);
    const runtime = await loadNLP();
    return parseWithRuntime(text, runtime, options);
  }

  return {
    parse,
    parseWithRuntime,
    parseWithAnalysis,
    buildAnalysis,
    parseTimeRange,
    parseDuration,
    parseDays: parseDayMentions,
    normalizeScheduleText,
    loadNLP
  };
});
