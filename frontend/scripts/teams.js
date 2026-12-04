/**
 * Purpose: render team schedules and member availability on teams.html.
 * Requires APP_API, APP_UTILS, APP_CONFIG, popup helpers, and the team page DOM.
 * Provides window.getTeamProposalConflicts for teamProposals.js.
 */
document.addEventListener('DOMContentLoaded', async function () {
 if (!localStorage.getItem('token')) { location.href = 'login.html'; return; }

 var DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
 var $ = function (id) { return document.getElementById(id); };
 var TEAMS = [], team = null, viewMode = 'team', selectedMember = null, personalSchedules = [];
 // Keep an empty member timetable useful while populated views size to data.
 var FROM = 7, TO = 22;
 var memberSlider = $('member-slider');
 var statusTimer = null, statusHideTimer = null;

 async function api(path, options) {
  return window.APP_API.request(path, options || {}, {
   networkMessage: 'Unable to reach the Schedula server.',
   rejectEmpty: true,
   emptyMessage: 'The Teams server returned an invalid response.',
   errorMessage: function ({ response, rawBody, data }) {
    if (data && data.error) return data.error;
    if (path.indexOf('/shared-schedule') !== -1 && response.status === 404) {
     return 'The running backend does not recognize shared schedule imports yet. Restart the backend from this Schedula workspace, then try again.';
    }
    if (rawBody && !response.headers.get('content-type')?.includes('application/json')) {
     return 'The Teams server returned HTTP ' + response.status + ' without a JSON error. Restart the backend and retry the import.';
    }
    return 'The Teams request could not be completed (HTTP ' + response.status + ').';
   }
  });
 }
 function displayName(member) { return member.isSelf ? member.name + ' (You)' : member.name; }
 /** Return shared member schedule conflicts for a proposed team time. @param {string} teamId @param {string} weekday @param {string} startTime @param {string} endTime @returns {Array<string>} */
 window.getTeamProposalConflicts = function (teamId, weekday, startTime, endTime) {
  if (!team || String(team.id) !== String(teamId)) return [];
  var day = { Monday:'Mon', Tuesday:'Tue', Wednesday:'Wed', Thursday:'Thu', Friday:'Fri', Saturday:'Sat', Sunday:'Sun' }[weekday];
  if (!day) return [];
  var start = toHour(startTime), end = toHour(endTime);
  if (end <= start) return [];
  return team.members.filter(function (member) {
   if (member.isSelf) return false;
   return (member.busy && member.busy[day] || []).some(function (block) {
    return Array.isArray(block) && Number(block[0]) < end && Number(block[1]) > start;
   });
  }).map(function (member) { return member.name; }).filter(function (name, index, names) {
   return name && names.indexOf(name) === index;
  });
 };
 window.getTeamProposalOwnConflicts = function (teamId, weekday, startTime, endTime) {
  if (!team || String(team.id) !== String(teamId)) return [];
  var day = { Monday:'Mon', Tuesday:'Tue', Wednesday:'Wed', Thursday:'Thu', Friday:'Fri', Saturday:'Sat', Sunday:'Sun' }[weekday];
  if (!day) return [];
  var start = toHour(startTime), end = toHour(endTime);
  if (end <= start) return [];
  var self = team.members.find(function (member) { return member.isSelf; });
  var conflicts = (self && self.busy && self.busy[day] || []).filter(function (block) {
   return Array.isArray(block) && Number(block[0]) < end && Number(block[1]) > start;
  }).map(function (block) { return block[2] || 'your shared schedule'; });
  (team.events && team.events[day] || []).forEach(function (block) {
   if (Array.isArray(block) && Number(block[0]) < end && Number(block[1]) > start) conflicts.push(block[2] || 'a team event');
  });
  return conflicts.filter(function (title, index, titles) { return titles.indexOf(title) === index; });
 };
 function showStatus(message, isError) {
  var status = $('team-status');
  if (statusTimer) window.clearTimeout(statusTimer);
  if (statusHideTimer) window.clearTimeout(statusHideTimer);
  status.textContent = message || '';
  status.classList.toggle('is-error', Boolean(isError));
  status.classList.toggle('is-visible', Boolean(message));
  status.hidden = !message;
  if (message) {
   statusTimer = window.setTimeout(function () {
    status.classList.remove('is-visible');
    statusHideTimer = window.setTimeout(function () { status.hidden = true; }, 180);
   }, isError ? 5000 : 2800);
  }
 }
 async function loadTeams() {
  var result = await api('/teams');
  var teams = Array.isArray(result) ? result : (result.teams || []);
  return teams.map(function (item) {
   item.members = (item.members || []).map(function (member) {
    member.busy = member.busy || {};
    return member;
   });
   item.events = item.events || {};
   item.commitments = Array.isArray(item.commitments) ? item.commitments : [];
   item.proposals = item.proposals || [];
   return item;
  });
 }
 function setTeamLoading(loading) {
  $('team-content').setAttribute('aria-busy', String(loading));
  $('board').setAttribute('aria-busy', String(loading));
  $('team-loading-announcement').hidden = !loading;
  if (!loading && !team) $('board').textContent = '';
 }
 function t(h) { var H = Math.floor(h), p = H >= 12 ? 'PM' : 'AM'; return (H % 12 || 12) + ':' + (h % 1 ? '30' : '00') + ' ' + p; }
 function rng(a, b) { return t(a) + ' – ' + t(b); }
 function el(tag, cls, txt) { var e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
 function popupConfirm(message, title, confirmType) {
  return new Promise(function (resolve) {
   window.confirmPopup(window.APP_UTILS.escapePopup(message), function () { resolve(true); }, function () { resolve(false); }, window.APP_UTILS.escapePopup(title), confirmType || 'primary');
  });
 }
 function popupSuccess(message, title) { window.successPopup(window.APP_UTILS.escapePopup(message), window.APP_UTILS.escapePopup(title)); }
 function popupError(message, title) {
  var safeMessage = window.APP_UTILS.escapePopup(message), safeTitle = window.APP_UTILS.escapePopup(title || 'Team schedule error');
  if (typeof window.errorPopup === 'function') window.errorPopup(safeMessage, safeTitle);
  else window.alert('Error: ' + safeMessage, safeTitle, 'error');
 }
 function toHour(value) { var parts = String(value || '').split(':').map(Number); return (parts[0] || 0) + (parts[1] || 0) / 60; }
 function fullDay(shortDay) { return {Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Thu:'Thursday',Fri:'Friday',Sat:'Saturday',Sun:'Sunday'}[shortDay]; }
 function blocksForDay(shortDay) {
  // Pending proposals are shown in the review dialog. Rendering them over the
  // shared schedule duplicates the block for its proposer and each accepter.
  return (team.events[shortDay] || []).map(function (b) { return { s:b[0], e:b[1], title:b[2], description:b[3] || '', kind:b[4] || 'team', modality:b[5] || '' }; });
 }
 function commitmentsForDay(shortDay) {
  return (team.commitments || []).filter(function (commitment) { return commitment.day === shortDay; }).map(function (commitment) {
   return { s:commitment.s, e:commitment.e, title:commitment.title || 'Team commitment', description:commitment.description || '', kind:'commitment', modality:commitment.modality || '', acceptedMembers:commitment.acceptedMembers || [] };
  });
 }
 function blockFromBusy(block) {
  return { s:block[0], e:block[1], title:block[2] || 'Busy', description:block[3] || '', kind:block[4] || '', modality:block[5] || '', color:block[6] || '', memberName:block[7] || '' };
 }
 function isTeamBlockMirror(blockData, shortDay) {
  return blockData.kind === 'commitment' && (team.events[shortDay] || []).some(function (event) {
   return Number(event[0]) === Number(blockData.s) && Number(event[1]) === Number(blockData.e) && String(event[2]) === String(blockData.title);
  });
 }
 function isProposalCommitmentMirror(blockData, shortDay) {
  return blockData.kind === 'commitment' && commitmentsForDay(shortDay).some(function (commitment) {
   return Number(commitment.s) === Number(blockData.s) && Number(commitment.e) === Number(blockData.e) && String(commitment.title) === String(blockData.title);
  });
 }
 function colorText(color) {
  var hex = String(color || '').replace('#','');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return '#251331';
  var channels = [0,2,4].map(function (index) { var value=parseInt(hex.slice(index,index+2),16)/255; return value<=0.04045?value/12.92:Math.pow((value+0.055)/1.055,2.4); });
  return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722 > 0.28 ? '#251331' : '#ffffff';
 }
 function applyTeamBlockColor(block, color) {
  // A CSS background shorthand can leave its gradient image layered above
  // background-color. Set the complete background so the saved group color
  // paints the full shared block in both themes.
  block.style.setProperty('background', color, 'important');
  block.style.setProperty('border-color', color, 'important');
  block.style.setProperty('color', colorText(color), 'important');
 }
 function appendBlockDetails(element, blockData) {
  if (blockData.description) element.appendChild(el('small', 'team-block-description', blockData.description));
  if (blockData.modality) element.appendChild(el('small', 'team-block-modality', blockData.modality.charAt(0).toUpperCase() + blockData.modality.slice(1)));
  element.appendChild(el('small', 'team-block-time', rng(blockData.s, blockData.e)));
 }
 function sortBlocksByTime(blocks) {
  return blocks.sort(function (a, b) {
   return a.s - b.s || a.e - b.e || String(a.title || '').localeCompare(String(b.title || ''));
  });
 }

 function revealMember(button) {
  if (!button || memberSlider.hidden) return;
  var sliderRect = memberSlider.getBoundingClientRect();
  var buttonRect = button.getBoundingClientRect();
  var visibleLeft = sliderRect.left + memberSlider.clientLeft;
  var visibleRight = visibleLeft + memberSlider.clientWidth;
  if (buttonRect.left < visibleLeft) {
   memberSlider.scrollBy({ left: buttonRect.left - visibleLeft, behavior:'smooth' });
  } else if (buttonRect.right > visibleRight) {
   memberSlider.scrollBy({ left: buttonRect.right - visibleRight, behavior:'smooth' });
  }
 }

 function updateTeamProposalAvailability() {
  var button = $('prop');
  if (!button) return;
  var memberCount = team && Array.isArray(team.members) ? team.members.length : 0;
  var unavailable = memberCount < 2;
  button.dataset.memberCount = String(memberCount);
  button.disabled = unavailable;
  button.setAttribute('aria-disabled', unavailable ? 'true' : 'false');
  button.title = unavailable ? 'At least two team members are required to make a proposal.' : '';
 }

 function render() {
  updateTeamProposalAvailability();
  var bd = $('board'); bd.textContent = '';
  bd.classList.toggle('team-view-mode', viewMode === 'team');
  bd.classList.toggle('member-view-mode', viewMode === 'member');
  $('team-view-button').classList.toggle('is-active', viewMode === 'team');
  $('team-view-button').setAttribute('aria-pressed', viewMode === 'team' ? 'true' : 'false');
  $('member-view-button').classList.toggle('is-active', viewMode === 'member');
  $('member-view-button').setAttribute('aria-pressed', viewMode === 'member' ? 'true' : 'false');
  memberSlider.hidden = viewMode !== 'member';
  if (viewMode === 'member') revealMember(memberSlider.querySelector('[aria-pressed="true"]'));

  if (viewMode === 'member') {
   var selected = team.members.find(function (member) { return member.id === selectedMember; }) || team.members[0];
   if (selected) {
    selectedMember = selected.id;
    bd.setAttribute('aria-label', displayName(selected) + "'s weekly timetable");
    var timetable = el('div', 'member-timetable');
    var timetableHeader = el('div', 'team-table-header');
    timetableHeader.appendChild(el('div', 'member-heading', displayName(selected)));
    ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].forEach(function (label) {
     timetableHeader.appendChild(el('div', '', label));
    });
    timetable.appendChild(timetableHeader);

    var timetableRow = el('div', 'member-timetable-body');
    var axis = el('div', 'member-time-axis team-member-cell');
    var dayBlocks = {};
    var earliestMinute = 24 * 60, latestMinute = 0, hasBlocks = false;
    DAYS.forEach(function (shortDay) {
     var blocks = sortBlocksByTime((selected.busy[shortDay] || []).map(blockFromBusy).filter(function (block) { return !isTeamBlockMirror(block, shortDay); })
      .concat(blocksForDay(shortDay)));
     dayBlocks[shortDay] = blocks;
     blocks.forEach(function (blockData) {
      earliestMinute = Math.min(earliestMinute, Math.floor(blockData.s * 60));
      latestMinute = Math.max(latestMinute, Math.ceil(blockData.e * 60));
      hasBlocks = true;
     });
    });
    var timelineStart = hasBlocks ? Math.max(0, Math.floor(earliestMinute / 60) * 60 - 60) : FROM * 60;
    var timelineEnd = hasBlocks ? Math.min(24 * 60, Math.ceil(latestMinute / 60) * 60 + 60) : TO * 60;
    var timelineHeight = Math.max(60, timelineEnd - timelineStart);
    timetable.style.setProperty('--member-timeline-height', timelineHeight + 'px');
    for (var minute = timelineStart; minute < timelineEnd; minute += 60) {
     var hour = Math.floor(minute / 60) % 24;
     var hourLabel = (hour % 12 || 12) + (hour < 12 ? ' AM' : ' PM');
     var tick = el('span', '', hourLabel);
     tick.style.top = (minute - timelineStart) + 'px';
     axis.appendChild(tick);
    }
    timetableRow.appendChild(axis);
    var timetableGrid = el('div', 'member-timetable-grid');
    DAYS.forEach(function (shortDay) {
     var fullDay = {Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Thu:'Thursday',Fri:'Friday',Sat:'Saturday',Sun:'Sunday'}[shortDay];
     var column = el('div', 'member-day-column team-day-cell');
     column.setAttribute('aria-label', fullDay);
     dayBlocks[shortDay].forEach(function (blockData) {
      var blockStart = Math.max(timelineStart, Math.floor(blockData.s * 60));
      var blockEnd = Math.min(timelineEnd, Math.ceil(blockData.e * 60));
      if (blockEnd <= blockStart) return;
      var block = el('div', 'team-block member-week-block ' + blockData.kind);
      if (blockData.kind !== 'team' && blockData.color) block.style.setProperty('background-color', blockData.color, 'important');
      if (blockData.kind === 'team') {
       applyTeamBlockColor(block, team.teamBlockColor);
      }
      if (blockData.kind === 'commitment') block.title = ['Commitment', blockData.title, blockData.description, blockData.modality, rng(blockData.s, blockData.e)].filter(Boolean).join(' · ');
      block.style.top = (blockStart - timelineStart) + 'px';
      block.style.height = Math.max(12, blockEnd - blockStart) + 'px';
      block.appendChild(el('b', '', blockData.title));
      appendBlockDetails(block, blockData);
      column.appendChild(block);
     });
     timetableGrid.appendChild(column);
    });
    timetableRow.appendChild(timetableGrid);
    timetable.appendChild(timetableRow);
    bd.appendChild(timetable);
   }
  } else {
   bd.setAttribute('aria-label', 'Team schedules for ' + team.members.map(displayName).join(', '));
   var table = el('div', 'team-table');
   table.style.setProperty('--team-member-count', '1');
   var header = el('div', 'team-table-header');
   header.appendChild(el('div', 'member-heading', 'Team schedule'));
   ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].forEach(function (label) {
    header.appendChild(el('div', '', label));
   });
   table.appendChild(header);
   (function () {
    var row = el('div', 'team-table-row');
    var busiestDayCount = Math.max.apply(null, DAYS.map(function (day) {
     return team.members.reduce(function (count, member) { return count + (member.busy[day] || []).length; }, 0) + blocksForDay(day).length + commitmentsForDay(day).length;
    }));
    row.style.minHeight = Math.max(112, busiestDayCount * 40 + 20) + 'px';
    var memberCell = el('div', 'team-member-cell');
    var memberName = el('span', 'team-member-name');
    memberName.appendChild(el('span', 'team-member-label', team.members.length + (team.members.length === 1 ? ' member' : ' members')));
    memberCell.appendChild(memberName);
    row.appendChild(memberCell);
    DAYS.forEach(function (shortDay) {
     var fullDay = {Mon:'Monday',Tue:'Tuesday',Wed:'Wednesday',Thu:'Thursday',Fri:'Friday',Sat:'Saturday',Sun:'Sunday'}[shortDay];
     var cell = el('div', 'team-day-cell');
     var memberBlocks = team.members.reduce(function (all, member) {
      return all.concat((member.busy[shortDay] || []).map(blockFromBusy).filter(function (block) { return !isTeamBlockMirror(block, shortDay) && !isProposalCommitmentMirror(block, shortDay); }).map(function (block) {
       block.title = (block.memberName ? block.memberName + ': ' : '') + block.title;
       return block;
      }));
     }, []);
     var blocks = sortBlocksByTime(memberBlocks.concat(blocksForDay(shortDay).concat(commitmentsForDay(shortDay)).map(function (block) {
      block.color = team.teamBlockColor;
      return block;
     })));
     if (!blocks.length) cell.appendChild(el('span', 'team-empty', 'No blocks added'));
     blocks.forEach(function (blockData) {
      var block = el('div', 'team-block ' + blockData.kind);
      if (blockData.kind === 'team' || blockData.kind === 'commitment') {
       applyTeamBlockColor(block, team.teamBlockColor);
      } else if (blockData.color) block.style.setProperty('background-color', blockData.color, 'important');
      if (blockData.kind === 'commitment') block.title = ['Commitment', blockData.title, blockData.description, blockData.modality, rng(blockData.s, blockData.e)].filter(Boolean).join(' · ');
      block.appendChild(el('b', '', blockData.title));
      appendBlockDetails(block, blockData);
      if (blockData.kind === 'commitment' && Array.isArray(blockData.acceptedMembers) && blockData.acceptedMembers.length) {
       block.appendChild(el('small', 'team-block-accepted-members', 'Accepted by: ' + blockData.acceptedMembers.join(', ')));
      }
      cell.appendChild(block);
     });
     cell.setAttribute('aria-label', fullDay);
     row.appendChild(cell);
    });
    table.appendChild(row);
   })();
   bd.appendChild(table);
  }

  renderProposals();
 }

 function renderProposals() {
  var container = $('team-proposal-review'), count = $('team-proposal-review-count');
  var currentMember = (team.members || []).find(function (member) { return member.isSelf; });
  var currentUserId = currentMember && String(currentMember.id);
  var proposals = (team.proposals || []).filter(function (proposal) {
   return proposal.status === 'pending' && !proposal.current_user_response &&
    (!currentUserId || String(proposal.proposed_by_user_id) !== currentUserId);
  });
  container.hidden = proposals.length === 0;
  count.textContent = proposals.length + (proposals.length === 1 ? ' Proposal to Review' : ' Proposals to Review');
  var list = $('team-proposal-review-list');
  list.textContent = '';
  proposals.forEach(function (proposal) {
   var row = el('article', 'team-proposal');
   var detail = el('div', 'team-proposal-detail');
   detail.appendChild(el('strong', '', proposal.title || 'Team meeting'));
   detail.appendChild(el('span', '', proposal.weekday + ' · ' + proposal.start_time + '–' + proposal.end_time));
   if (proposal.description) detail.appendChild(el('span', 'team-proposal-description', proposal.description));
   row.appendChild(detail);
   [['decline', 'Reject', 'danger'], ['accept', 'Accept', 'success']].forEach(function (choice) {
    var button = el('button', 'key sm ' + choice[2], choice[1]);
    button.type = 'button';
    button.addEventListener('click', async function () {
     button.disabled = true;
     var rowButtons = row.querySelectorAll('button');
     rowButtons.forEach(function (item) { item.disabled = true; });
     $('team-proposal-review-status').hidden = false;
     $('team-proposal-review-status').textContent = choice[0] === 'accept' ? 'Adding this block to your personal schedule shared with this team…' : 'Removing this proposal for everyone…';
     try {
      await api('/teams/' + encodeURIComponent(team.id) + '/proposals/' + encodeURIComponent(proposal.id) + '/responses', {
       method:'POST', body:JSON.stringify({ response:choice[0] })
      });
      var teamId = team.id;
      await refreshTeams(teamId);
      if ($('team-proposal-review-dialog').open) {
       $('team-proposal-review-status').textContent = choice[0] === 'accept'
        ? 'Added to your personal schedule shared with this team.' : 'Proposal rejected and removed for everyone.';
       showStatus(choice[0] === 'accept' ? 'Weekly block added to your personal schedule shared with this team.' : 'Proposal rejected for everyone.');
      }
      if (choice[0] === 'accept') {
       popupSuccess('The proposed block was added to your personal schedule shared with this team.', 'Proposal accepted');
      }
     } catch (error) {
      if (choice[0] === 'accept' && /^schedule conflict:/i.test(error.message)) {
       $('team-proposal-review-status').hidden = true;
       $('team-proposal-review-status').textContent = '';
       $('team-proposal-review-status').classList.remove('is-error');
       popupError(error.message, 'Schedule conflict');
      } else {
       $('team-proposal-review-status').hidden = false;
       $('team-proposal-review-status').textContent = error.message;
       $('team-proposal-review-status').classList.add('is-error');
      }
      rowButtons.forEach(function (item) { item.disabled = false; });
     }
    });
    row.appendChild(button);
   });
   list.appendChild(row);
  });
  if (!proposals.length && $('team-proposal-review-dialog').open) {
   list.appendChild(el('p', 'team-proposal-review-empty', 'You’re all caught up.'));
  }
 }

 $('team-proposal-review-open').addEventListener('click', function () {
  $('team-proposal-review-status').hidden = true;
  $('team-proposal-review-status').classList.remove('is-error');
  renderProposals();
  $('team-proposal-review-dialog').showModal();
  var firstAction = $('team-proposal-review-list').querySelector('button');
  ($('team-proposal-review-close')).focus();
  if (firstAction) firstAction.focus();
 });
 $('team-proposal-review-close').addEventListener('click', function () { $('team-proposal-review-dialog').close(); $('team-proposal-review-open').focus(); });
 $('team-proposal-review-dialog').addEventListener('click', function (event) {
  if (event.target === this) { this.close(); $('team-proposal-review-open').focus(); }
 });

 var sel = $('team');
 function fill() { sel.textContent = ''; var newTeam = el('option', '', '+ New Team'); newTeam.value = '__new_team__'; sel.appendChild(newTeam); TEAMS.forEach(function (x) { var o = el('option', '', x.name); o.value = x.id; sel.appendChild(o); }); if (team) sel.value = team.id; }
 function updateSettingsLink() { $('team-settings-link').href = 'teams-settings.html'; }
 $('team-settings-link').addEventListener('click', function () {
  if (team) sessionStorage.setItem('schedula.settings.teamId', String(team.id));
 });

 function renderSharedScheduleOptions() {
  var select = $('team-shared-schedule');
  if (!select || !team) return;
  select.textContent = '';
  var blank = el('option', '', 'Do not share a schedule');
  blank.value = '';
  select.appendChild(blank);
  personalSchedules.forEach(function (schedule) {
   var option = el('option', '', schedule.title || 'Untitled schedule');
   option.value = schedule.id;
   select.appendChild(option);
  });
  if (team.sharedScheduleId && !personalSchedules.some(function (schedule) { return schedule.id === team.sharedScheduleId; })) {
   var existing = el('option', '', 'Current shared schedule (unavailable)');
   existing.value = team.sharedScheduleId;
   select.appendChild(existing);
  }
  select.value = team.sharedScheduleId || '';
  $('import-team-schedule').disabled = personalSchedules.length === 0 && !team.sharedScheduleId;
 }

 async function loadPersonalSchedules() {
  try {
   var applyPersonal = function (list) {
    personalSchedules = (Array.isArray(list) ? list : (list?.schedules || [])).filter(function (schedule) { return !schedule.group_id; });
    renderSharedScheduleOptions();
   };
   var result = window.APP_SCHEDULES
    ? (await window.APP_SCHEDULES.load({ view: 'summary', onCached: applyPersonal }))
    : { list: await api('/schedules?view=summary'), changed: true };
   if (result.changed) applyPersonal(result.list);
  } catch (error) {
   personalSchedules = [];
   renderSharedScheduleOptions();
   popupError(error.message, 'Could not load saved schedules');
  }
 }

 function fillMembers() {
  memberSlider.textContent = '';
  if (!team.members.some(function (m) { return m.id === selectedMember; })) {
   var self = team.members.find(function (m) { return m.isSelf; });
   selectedMember = self ? self.id : (team.members[0] && team.members[0].id);
  }
  team.members.forEach(function (m) {
   var button = el('button', 'member-slide');
   button.type = 'button';
   button.appendChild(el('span', 'member-slide-name', displayName(m)));
   button.dataset.memberId = m.id;
   button.setAttribute('aria-pressed', m.id === selectedMember ? 'true' : 'false');
   button.onclick = function () {
    selectedMember = m.id;
    memberSlider.querySelectorAll('.member-slide').forEach(function (memberButton) {
     memberButton.setAttribute('aria-pressed', memberButton === button ? 'true' : 'false');
    });
    render();
   };
   memberSlider.appendChild(button);
  });
 }
 function syncScheduleDetailsButton() {
  var button = $('toggle-team-schedule-visibility');
  if (!button) return;
  var hasSharedSchedule = Boolean(team && team.sharedScheduleId);
  var detailsVisible = Boolean(team && team.sharedScheduleDetails);
  button.disabled = !hasSharedSchedule;
  button.setAttribute('aria-pressed', detailsVisible ? 'true' : 'false');
  button.textContent = detailsVisible ? 'Hide Details' : 'Show Details';
  button.title = hasSharedSchedule ? '' : 'Share a personal schedule with this team first.';
 }
 async function refreshTeams(preferredId) {
  if (!team) setTeamLoading(true);
  try {
   TEAMS = await loadTeams();
   if (!TEAMS.length) {
    team = null;
    sel.textContent = '';
    $('main-content').hidden = false;
    setTeamLoading(false);
    document.body.classList.add('no-team-mode');
    showStatus('Create a team or join with a code to get started.');
    showNoTeamDialog();
    return;
   }
   var requestedId = preferredId || new URLSearchParams(location.search).get('team') || (team && team.id);
   team = TEAMS.find(function (item) { return String(item.id) === String(requestedId); }) || TEAMS[0];
   if (noTeamDialog && noTeamDialog.open) noTeamDialog.close();
   document.body.classList.remove('no-team-mode');
   $('main-content').hidden = false;
   fill();
   fillMembers();
   syncScheduleDetailsButton();
   updateSettingsLink();
   render();
   renderSharedScheduleOptions();
   setTeamLoading(false);
   showStatus('');
  } catch (error) {
   $('main-content').hidden = false;
   setTeamLoading(false);
   showStatus(error.message, true);
  }
 }
 $('team-view-button').onclick = function () { viewMode = 'team'; render(); };
 $('member-view-button').onclick = function () { viewMode = 'member'; render(); };
 $('toggle-team-schedule-visibility').onclick = async function () {
  if (!team || !team.sharedScheduleId) {
   showStatus('Share a personal schedule with this team before showing its details.', true);
   return;
  }
  var showDetails = !team.sharedScheduleDetails;
  if (showDetails) {
   var approved = await popupConfirm(
    'Your shared schedule titles, descriptions, and modalities will be visible to this team. Each member controls whether their own schedule details are shown.',
    'Show your schedule details?',
    'warning'
   );
   if (!approved) return;
  }
  var button = this;
  button.disabled = true;
  try {
   await api('/teams/' + encodeURIComponent(team.id) + '/shared-schedule/details', {
    method:'PUT', body:JSON.stringify({ show_details:showDetails })
   });
   await refreshTeams(team.id);
  } catch (error) {
   showStatus(error.message, true);
  } finally {
   syncScheduleDetailsButton();
  }
 };
 $('show-member-preferences').onclick = function () { window.showTeamPreferences(team.id, team.name); };

 // Create and join use the authenticated Teams API.
 var dlg = $('dlg'), noTeamDialog = $('no-team-dialog'), joinDialog = $('team-join-dialog'), mode = 'create', pendingJoinCode = '';
 var joinDialogMode = 'join', pendingShareTeamId = null;
 function showNoTeamDialog() {
  noTeamDialog.classList.remove('is-choice');
  $('close-new-team-dialog').hidden = true;
  $('no-team-title').textContent = 'No Team Yet';
  if (!noTeamDialog.open) {
   if (typeof noTeamDialog.show === 'function') noTeamDialog.show();
   else noTeamDialog.setAttribute('open', '');
  }
 }
 function showTeamChoices() {
  $('no-team-title').textContent = '+ New Team';
  $('close-new-team-dialog').hidden = false;
  noTeamDialog.classList.add('is-choice');
  if (noTeamDialog.open) noTeamDialog.close();
  noTeamDialog.showModal();
 }
 function openTeamForm(nextMode) {
  mode = nextMode;
  $('dt').textContent = mode === 'create' ? 'Create a team' : 'Join with a code';
  $('dl').textContent = mode === 'create' ? 'Team name' : 'Invite code';
  $('dv').maxLength = mode === 'create' ? 100 : 8;
  $('dv').value = '';
  $('dm').textContent = '';
  noTeamDialog.classList.remove('is-choice');
  $('close-new-team-dialog').hidden = true;
  noTeamDialog.close();
  dlg.showModal();
  $('dv').focus();
 }
 document.querySelectorAll('[data-dlg]').forEach(function (b) { b.onclick = function () { openTeamForm(b.dataset.dlg); }; });
 $('create-team-from-empty').onclick = function () { openTeamForm('create'); };
 $('join-team-from-empty').onclick = function () { openTeamForm('join'); };
 $('close-new-team-dialog').onclick = function () {
  noTeamDialog.close();
  noTeamDialog.classList.remove('is-choice');
  $('close-new-team-dialog').hidden = true;
  $('no-team-title').textContent = 'No Team Yet';
  if (!TEAMS.length) showNoTeamDialog();
 };
 noTeamDialog.addEventListener('cancel', function (event) {
  if (!TEAMS.length) event.preventDefault();
 });
 window.addEventListener('schedula:team-proposal-created', async function (event) {
  if (!team || String(event.detail && event.detail.teamId) !== String(team.id)) return;
  await refreshTeams(team.id);
  showStatus('Proposal sent and saved to your personal schedule shared with this team.');
 });

 $('import-team-schedule').addEventListener('click', async function () {
  if (!team) return;
  var scheduleId = $('team-shared-schedule').value || null;
  if (scheduleId === team.sharedScheduleId) {
   window.noticePopup('This schedule is already shared with the team.', 'Shared schedule');
   return;
  }
  var selectedSchedule = personalSchedules.find(function (schedule) { return schedule.id === scheduleId; });
  var warning = scheduleId
   ? 'This will replace your currently shared schedule with "' + (selectedSchedule ? selectedSchedule.title : 'the selected schedule') + '".'
   : 'This will stop sharing your current schedule with the team.';
  var approved = await popupConfirm(warning, 'Update shared schedule?', 'warning');
  if (!approved) { $('team-shared-schedule').value = team.sharedScheduleId || ''; return; }
  var button = this;
  button.disabled = true;
  try {
   var result = await api('/teams/' + encodeURIComponent(team.id) + '/shared-schedule', {
    method:'PUT', body:JSON.stringify({ schedule_id:scheduleId })
   });
   team = result.team;
   syncScheduleDetailsButton();
   render();
   renderSharedScheduleOptions();
   popupSuccess(scheduleId ? 'Your saved schedule is now shared with the team.' : 'Your schedule is no longer shared with the team.', 'Shared schedule updated');
  } catch (error) {
   $('team-shared-schedule').value = team.sharedScheduleId || '';
   popupError(error.message, 'Could not update shared schedule');
  } finally { button.disabled = false; }
 });
 noTeamDialog.addEventListener('cancel', function (event) {
  if (!noTeamDialog.classList.contains('is-choice')) event.preventDefault();
 });
 dlg.addEventListener('cancel', function (event) {
  if (!TEAMS.length) {
   event.preventDefault();
   dlg.close();
   showNoTeamDialog();
  }
 });
 $('dno').onclick = function () {
  dlg.close();
  if (!TEAMS.length) showNoTeamDialog();
 };
 async function submitJoin(scheduleId) {
  var joinButton = $('confirm-team-join');
  var payload = { code:pendingJoinCode };
  if (scheduleId) payload.schedule_id = scheduleId;
  joinButton.disabled = true;
  $('join-schedule-feedback').textContent = 'Joining team…';
  try {
   var result = await api('/teams/join', { method:'POST', body:JSON.stringify(payload) });
   joinDialog.close();
   noTeamDialog.close();
   await refreshTeams(result.team && result.team.id);
   showStatus('You joined the team.');
  } catch (error) {
   $('join-schedule-feedback').textContent = error.message;
  } finally { joinButton.disabled = false; }
 }
 function configureJoinDialog(nextMode) {
  joinDialogMode = nextMode;
  var creating = nextMode === 'share';
  $('team-join-title').textContent = 'Share a schedule?';
  $('join-schedule-description').textContent = creating
   ? 'Choose a schedule for the new team, or skip to keep it blank. You can share a schedule later.'
   : 'Select a schedule to share with this team, or skip to start with a blank shared schedule.';
  $('confirm-team-join').textContent = creating ? 'Share schedule' : 'Share & join';
 }
 async function prepareCreatedTeamShare(teamId) {
  configureJoinDialog('share');
  pendingShareTeamId = teamId;
  var select = $('join-schedule-select');
  var feedback = $('join-schedule-feedback');
  var shareButton = $('confirm-team-join');
  select.textContent = '';
  select.onchange = function () { shareButton.disabled = !this.value; };
  feedback.textContent = 'Loading your schedules…';
  shareButton.disabled = true;
  try {
   var result = window.APP_SCHEDULES
    ? (await window.APP_SCHEDULES.load({ view: 'summary', maxAgeMs: 30000 })).list
    : await api('/schedules?view=summary');
   var schedules = (Array.isArray(result) ? result : result.schedules || []).filter(function (schedule) { return !schedule.group_id; });
   if (!schedules.length) {
    feedback.textContent = 'No personal schedules available. Skip to start with a blank shared schedule.';
   } else {
    var prompt = el('option', '', 'Choose a schedule');
    prompt.value = '';
    prompt.disabled = true;
    prompt.selected = true;
    select.appendChild(prompt);
    schedules.forEach(function (schedule) {
     var option = el('option', '', schedule.title || 'Untitled schedule');
     option.value = schedule.id;
     select.appendChild(option);
    });
    feedback.textContent = '';
   }
  } catch (error) {
   feedback.textContent = error.message + ' You can skip and share a schedule later.';
  }
  dlg.close();
  joinDialog.showModal();
 }
 async function shareScheduleWithCreatedTeam(scheduleId) {
  var shareButton = $('confirm-team-join');
  shareButton.disabled = true;
  $('join-schedule-feedback').textContent = 'Sharing schedule…';
  try {
   await api('/teams/' + encodeURIComponent(pendingShareTeamId) + '/shared-schedule', {
    method:'PUT', body:JSON.stringify({ schedule_id:scheduleId })
   });
   joinDialog.close();
   await refreshTeams(pendingShareTeamId);
   pendingShareTeamId = null;
   showStatus('Team created and schedule shared.');
  } catch (error) {
   $('join-schedule-feedback').textContent = error.message;
  } finally { shareButton.disabled = false; }
 }
 async function prepareJoin(code) {
  configureJoinDialog('join');
  pendingShareTeamId = null;
  pendingJoinCode = code.toUpperCase();
  var select = $('join-schedule-select');
  var feedback = $('join-schedule-feedback');
  var shareButton = $('confirm-team-join');
  select.textContent = '';
  feedback.textContent = 'Loading your schedules…';
  shareButton.disabled = true;
  try {
   var schedules = window.APP_SCHEDULES
    ? (await window.APP_SCHEDULES.load({ view: 'summary', maxAgeMs: 30000 })).list
    : await api('/schedules?view=summary');
   schedules = (Array.isArray(schedules) ? schedules : schedules.schedules || []).filter(function (schedule) { return !schedule.group_id; });
   if (!schedules.length) {
    feedback.textContent = 'No personal schedules available. Skip to join with a blank shared schedule.';
   } else {
    var prompt = el('option', '', 'Choose a schedule');
    prompt.value = '';
    prompt.disabled = true;
    prompt.selected = true;
    select.appendChild(prompt);
    schedules.forEach(function (schedule) {
     var option = el('option', '', schedule.title);
     option.value = schedule.id;
     select.appendChild(option);
    });
    feedback.textContent = '';
    select.onchange = function () { shareButton.disabled = !this.value; };
   }
   dlg.close();
   joinDialog.showModal();
  } catch (error) {
   $('dm').textContent = error.message;
  }
 }
 $('confirm-team-join').onclick = function () {
  if (!$('join-schedule-select').value) {
   $('join-schedule-feedback').textContent = 'Choose a schedule or skip sharing.';
   return;
  }
  if (joinDialogMode === 'share') shareScheduleWithCreatedTeam($('join-schedule-select').value);
  else submitJoin($('join-schedule-select').value);
 };
 $('skip-team-join').onclick = function () {
  if (joinDialogMode === 'share') {
   joinDialog.close();
   pendingShareTeamId = null;
   showStatus('Team created.');
  } else submitJoin(null);
 };
 $('cancel-team-join').onclick = function () {
  joinDialog.close();
  if (joinDialogMode === 'share') {
   pendingShareTeamId = null;
   showStatus('Team created. You can share a schedule later.');
  } else if (!TEAMS.length) showNoTeamDialog();
 };
 joinDialog.addEventListener('cancel', function (event) {
  event.preventDefault();
  joinDialog.close();
  if (joinDialogMode === 'share') {
   pendingShareTeamId = null;
   showStatus('Team created. You can share a schedule later.');
  } else if (!TEAMS.length) showNoTeamDialog();
 });
 $('dok').onclick = async function () {
  var value = $('dv').value.trim();
  if (!value) { $('dm').textContent = mode === 'create' ? 'Enter a team name.' : 'Enter the invite code.'; return; }
  var button = $('dok');
  button.disabled = true;
  $('dm').textContent = mode === 'create' ? 'Creating team…' : 'Checking schedules…';
  try {
   if (mode === 'join') { await prepareJoin(value); return; }
   var result = await api('/teams', { method:'POST', body:JSON.stringify({ name:value }) });
   dlg.close();
   noTeamDialog.close();
   await refreshTeams(result.team && result.team.id);
   await prepareCreatedTeamShare(result.team.id);
  } catch (error) {
   $('dm').textContent = error.message;
  } finally { button.disabled = false; }
 };
 sel.addEventListener('change', function () {
  if (this.value === '__new_team__') {
   this.value = team ? team.id : '';
   showTeamChoices();
   return;
  }
  team = TEAMS.find(function (item) { return String(item.id) === this.value; }, this);
  if (!team) return;
  selectedMember = null;
  fillMembers();
  updateSettingsLink();
  render();
 });
 (async function initialize() {
  await refreshTeams();
  await loadPersonalSchedules();
  var requestedAction = new URLSearchParams(location.search).get('action');
  if (new URLSearchParams(location.search).get('create') === '1') requestedAction = 'create';
  if (requestedAction === 'create' || requestedAction === 'join') openTeamForm(requestedAction);
  else if (requestedAction === 'choose') showTeamChoices();
 })();
});

