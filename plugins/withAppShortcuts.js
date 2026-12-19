// Adds Alice's App Intent (plugins/native/AliceIntents.swift) to the main iPhone app target, so
// "Hey Siri, talk to Alice" works with no Shortcut to set up, even when Alice is closed.
const { withDangerousMod, withXcodeProject, IOSConfig } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const FILE = 'AliceIntents.swift';

module.exports = function withAppShortcuts(config) {
  config = withDangerousMod(config, ['ios', (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    fs.copyFileSync(path.join(c.modRequest.projectRoot, 'plugins', 'native', FILE), path.join(c.modRequest.platformProjectRoot, name, FILE));
    return c;
  }]);
  return withXcodeProject(config, (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    const rel = `${name}/${FILE}`;
    if (!c.modResults.hasFile(rel)) IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: rel, groupName: name, project: c.modResults });
    return c;
  });
};
