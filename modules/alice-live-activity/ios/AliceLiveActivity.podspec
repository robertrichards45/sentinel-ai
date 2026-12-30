Pod::Spec.new do |s|
  s.name           = 'AliceLiveActivity'
  s.version        = '1.0.0'
  s.summary        = 'iOS Lock Screen & Dynamic Island Live Activities for Alice'
  s.description    = 'Displays active PC background tasks, meeting recordings, and leave-by countdowns via ActivityKit.'
  s.author         = 'Alice'
  s.homepage       = 'https://github.com/robertrichards45/sentinel-ai'
  s.license        = 'MIT'
  s.platforms      = { :ios => '16.2' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.weak_frameworks = 'ActivityKit'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'SWIFT_COMPILATION_MODE' => 'wholemodule' }
  s.source_files = "**/*.{h,m,swift}"
end
