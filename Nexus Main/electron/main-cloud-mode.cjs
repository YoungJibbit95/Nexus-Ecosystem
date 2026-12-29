'use strict'

// Only a private Main package can open a second, isolated cloud workspace.
// The normal release ignores command line flags and never registers this bridge.
function mainCloudMode(packaged, manifest, args) {
  const enabled = packaged === true && manifest.name === 'nexus' && manifest.nexusPrivateCloud === true
  const workspace = enabled && args.includes('--nexus-main-cloud')
  return { workspace, hub: enabled && !workspace }
}
module.exports = { mainCloudMode }
