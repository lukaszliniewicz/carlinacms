// Node-only bridge: native loading preserves jsdom's package-relative resources.
// The server validator resolves this declared package export at runtime.
module.exports = { JSDOM: require('jsdom').JSDOM };
