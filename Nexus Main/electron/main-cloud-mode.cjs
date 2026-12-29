'use strict'

// Only a signed-off private Main package exposes the native bridge. The
// legacy command line switch no longer selects another process or userData.
function mainCloudMode(packaged, manifest) {
  const hub = packaged === true && manifest.name === 'nexus' && manifest.nexusPrivateCloud === true
  return { hub }
}
module.exports = { mainCloudMode }
