/**
 * IPPU circuit — CommonJS bridge over ./core.mjs.
 *
 * The netlist + digest logic lives in core.mjs so that the browser (Vite,
 * ESM) and the Node dry-run (CommonJS, `require`) share ONE implementation
 * and cannot drift apart. This file keeps the familiar `require(...)`
 * surface used by scripts/e2e.js and lib/deweb.js.
 *
 * Netlist (see ../../circuit/NETLIST.md):
 *
 *     OUT = ARMED AND (digest16 == publishedPattern16)
 */

const core = require('./core.mjs');

module.exports = {
  netlist: core.netlist,
  digestFromRoot: core.digestFromRoot,
  toBinary16: core.toBinary16,
  normaliseHex4: core.normaliseHex4,
  localSim: core.localSim,
  checkSeal: core.checkSeal,
  generatorTAP10Commitment: core.generatorTAP10Commitment,
};
