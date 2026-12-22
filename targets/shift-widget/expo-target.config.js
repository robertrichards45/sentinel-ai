/** Alice's Home and Lock Screen widget: today's shift. Data comes from the app through the shared App Group. */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'widget',
  bundleIdentifier: '.widget',
  name: 'AliceShiftWidget',
  displayName: 'Alice Shift',
  deploymentTarget: '17.0',
  colors: { $accent: '#8C6BFF', $widgetBackground: '#0B0C1A', aliceCyan: '#59D8FF', aliceMint: '#4CF5B5', aliceAmber: '#FFC46B', aliceSub: '#A9B0D0' },
  entitlements: { 'com.apple.security.application-groups': config.ios.entitlements['com.apple.security.application-groups'] },
});
