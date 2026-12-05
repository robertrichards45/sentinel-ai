Pod::Spec.new do |s|
  s.name           = 'AliceNative'
  s.version        = '1.0.0'
  s.summary        = 'Alice: shortcut hand-off and the Lock Screen recording timer'
  s.description    = 'Reads the action picked from the Action button / Shortcuts / widgets, and runs the meeting Live Activity.'
  s.author         = 'Alice'
  s.homepage       = 'https://github.com/robertrichards45/sentinel-ai'
  s.license        = 'MIT'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'ActivityKit', 'PDFKit', 'Vision', 'QuickLook', 'UniformTypeIdentifiers'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
  s.source_files = "**/*.{h,m,swift}"
end
