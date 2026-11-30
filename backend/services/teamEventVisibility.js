'use strict';

function isTeamEventForTeam(block, teamId) {
  const teamEvent = block && typeof block === 'object' ? block.team_event : null;
  return Boolean(teamEvent && typeof teamEvent === 'object' && !Array.isArray(teamEvent)
    && teamId !== undefined && teamId !== null
    && String(teamEvent.team_id) === String(teamId));
}

module.exports = isTeamEventForTeam;
