Pod::Spec.new do |s|
  s.name           = 'HootTls'
  s.version        = '0.1.0'
  s.summary        = 'TLS for the protocol between Hoots'
  s.description    = 'TLS 1.3 with pinned certificates, ALPN and the channel binding of the TLS exporter, for Hoot on a phone.'
  s.license        = 'MIT'
  s.author         = 'Hoot'
  s.homepage       = 'https://github.com/Levix0501/hoot'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/Levix0501/hoot.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Network', 'Security', 'CryptoKit'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
