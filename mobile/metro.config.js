// @ts-check
const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)

// The phone app takes some of the desktop app's own code, which has nothing
// of Node or Electron in it: how sessions are named, and what their lights
// show, as the desktop shows them.
config.watchFolders = [...config.watchFolders, path.resolve(__dirname, '../src')]

// The development server serves what an `import()` loads as a bundle of its own, by its path from
// this folder, which `../src`, where the messages of each language are, has none of. Without
// those bundles all of it is in the app's one bundle, as in a release.
const { rewriteRequestUrl } = config.server
config.server.rewriteRequestUrl = (url) =>
  rewriteRequestUrl(url).replace(/([?&])lazy=true/, '$1lazy=false')

// What the phone's JavaScript engine lacks, before any module runs.
const { getPolyfills } = config.serializer
config.serializer.getPolyfills = (options) => [
  ...getPolyfills(options),
  path.resolve(__dirname, 'polyfills.js'),
]

module.exports = config
