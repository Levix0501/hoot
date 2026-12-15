// @ts-check
const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const config = getDefaultConfig(__dirname)

// The phone app takes some of the desktop app's own code, which has nothing
// of Node or Electron in it: how sessions are named, and what their lights
// show, as the desktop shows them.
config.watchFolders = [...config.watchFolders, path.resolve(__dirname, '../src')]

// What the phone's JavaScript engine lacks, before any module runs.
const { getPolyfills } = config.serializer
config.serializer.getPolyfills = (options) => [
  ...getPolyfills(options),
  path.resolve(__dirname, 'polyfills.js'),
]

module.exports = config
