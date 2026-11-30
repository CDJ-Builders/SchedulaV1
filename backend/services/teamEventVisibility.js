'use strict';

function filterTeamScopedBlocks(blocks, teamId) {
  if (!Array.isArray(blocks) || teamId === undefined || teamId === null) return blocks;

  return blocks.filter(block => {
    if (!block || typeof block !== 'object' || !Object.prototype.hasOwnProperty.call(block, 'team_event') || block.team_event == null) {
      return true;
    }

    const teamEvent = block.team_event;
    return typeof teamEvent === 'object'
      && !Array.isArray(teamEvent)
      && String(teamEvent.team_id) === String(teamId);
  });
}

module.exports = filterTeamScopedBlocks;
