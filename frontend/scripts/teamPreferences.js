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
    const table = document.createElement('table');
    table.className = 'preferences-table';
    const thead = document.createElement('thead');
    const heading = document.createElement('tr');
    ['Member','Preferred days','Preferred times','Modality','Commute','Preferred break','Back-to-back'].forEach(function (label) {
      const th = document.createElement('th'); th.scope = 'col'; th.textContent = label; heading.appendChild(th);
    });
    thead.appendChild(heading); table.appendChild(thead);
    const tbody = document.createElement('tbody');
    members.forEach(function (member) {
      const preference = member.preferences || {};
      const row = document.createElement('tr');
      const name = document.createElement('th'); name.scope='row'; name.textContent=member.isSelf ? member.name + ' (You)' : member.name; row.appendChild(name);
      [preference.days || 'No preferences set', preference.times || 'No preferences set', preference.modality || 'No preference', preference.commute || 'No commute', Number(preference.preferredBreakMinutes ?? 60) + ' minutes', String(preference.maxBackToBack ?? 0)].forEach(function (value, index) {
        const cell=document.createElement('td'); cell.textContent=value; cell.dataset.label=['Preferred days','Preferred times','Modality','Commute','Preferred break','Back-to-back'][index]; row.appendChild(cell);
      });
      tbody.appendChild(row);
    });
    table.appendChild(tbody); list.appendChild(table);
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
