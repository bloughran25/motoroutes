// Cross-platform (Mac/Windows/Linux) wrapper for the Expo CLI.
// Applies the Node compatibility shim to this process and any child processes,
// so the app runs even on older Node versions. Usage: node scripts/expo.cjs start --web
const path = require('path');
const shim = path.join(__dirname, 'node-compat.cjs');
process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS || ''} --require "${shim}"`.trim();
require(shim);
require('expo/bin/cli');
