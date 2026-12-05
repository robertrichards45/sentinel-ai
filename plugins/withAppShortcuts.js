// Adds Alice's App Intents (plugins/native/AliceIntents.swift) to the main iPhone app target, so
// "Talk to Alice" and friends show up for the Action button, Siri, Spotlight and Shortcuts.
const { withDangerousMod, withXcodeProject, IOSConfig } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const FILE = 'AliceIntents.swift';

module.exports = function withAppShortcuts(config) {
  config = withDangerousMod(config, ['ios', (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    const dest = path.join(c.modRequest.platformProjectRoot, name, FILE);
    fs.copyFileSync(path.join(c.modRequest.projectRoot, 'plugins', 'native', FILE), dest);
    return c;
  }]);
  return withXcodeProject(config, (c) => {
    const name = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    const rel = `${name}/${FILE}`;
    if (!c.modResults.hasFile(rel)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: rel, groupName: name, project: c.modResults });
    }
    return c;
  });
};
