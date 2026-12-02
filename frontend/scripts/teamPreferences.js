(function () {
  const dialog = document.getElementById('member-preferences-dialog');
  const list = document.getElementById('member-preferences-list');
  const caption = document.getElementById('member-preferences-caption');
  const closeButton = document.getElementById('close-member-preferences');
  if (!dialog || !list || !caption || !closeButton) return;

  function api(path) {
    return window.APP_API.request(path, {}, {
      contentType: false,
      emptyResponse: {},
      errorMessage: function ({ data }) { return data.error || 'Could not load team preferences.'; }
    });
  }

  function showMessage(message, error) {
    list.textContent = '';
    const note = document.createElement('p');
    note.className = 'preferences-message' + (error ? ' is-error' : '');
    note.textContent = message;
    list.appendChild(note);
  }

  function render(members) {
    list.textContent = '';
    if (!members.length) return showMessage('No member preferences are available.');
    members.forEach(function (member) {
      const preference = member.preferences || {};
      const section = document.createElement('section');
      section.className = 'member-preference-section';
      const heading = document.createElement('h3');
      heading.textContent = member.isSelf ? member.name + ' (You)' : member.name;
      section.appendChild(heading);

      const grid = document.createElement('dl');
      grid.className = 'member-preference-grid';
      [
        ['Preferred days', preference.days || 'No preferences set'],
        ['Preferred times', preference.times || 'No preferences set'],
        ['Modality', preference.modality || 'No preference'],
        ['Commute', preference.commute || 'No commute'],
        ['Preferred break', Number(preference.preferredBreakMinutes ?? 60) + ' minutes'],
        ['Back-to-back', String(preference.maxBackToBack ?? 0)]
      ].forEach(function ([label, value]) {
        const item = document.createElement('div');
        const term = document.createElement('dt');
        term.textContent = label;
        const description = document.createElement('dd');
        description.textContent = value;
        item.appendChild(term);
        item.appendChild(description);
        grid.appendChild(item);
      });
      section.appendChild(grid);
      list.appendChild(section);
    });
  }

  closeButton.addEventListener('click', function () { dialog.close(); });

  window.showTeamPreferences = async function (teamId, teamName) {
    caption.textContent = 'Preferences for ' + teamName;
    showMessage('Loading preferences…');
    if (!dialog.open) dialog.showModal();
    try {
      const result = await api('/teams/' + encodeURIComponent(teamId) + '/preferences');
      render(result.members || []);
    } catch (error) { showMessage(error.message, true); }
  };
})();
