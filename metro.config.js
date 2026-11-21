const { getDefaultConfig } = require('expo/metro-config')
const path = require('node:path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// The shared data layer lives in the sibling gvm monorepo so the web app and
// this app can never drift apart.
config.watchFolders = [path.resolve(__dirname, '../gvm/shared')]
config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, 'node_modules'),
  path.resolve(__dirname, '../gvm/node_modules'),
]

module.exports = config
