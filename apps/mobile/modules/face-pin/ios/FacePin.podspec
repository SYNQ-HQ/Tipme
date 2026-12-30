Pod::Spec.new do |s|
  s.name             = 'FacePin'
  s.version          = '1.0.0'
  s.summary          = 'The withdrawal PIN, kept behind the face or fingerprint this phone knows'
  s.license          = 'UNLICENSED'
  s.author           = 'TipMe'
  s.homepage         = 'https://www.usetipme.xyz'
  s.platforms        = { :ios => '16.4' }
  s.swift_version    = '5.9'
  s.source           = { git: '' }
  s.static_framework = true
  s.frameworks = 'LocalAuthentication', 'Security'
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
