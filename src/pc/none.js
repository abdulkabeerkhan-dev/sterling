'use strict';
// Stands in for windows.js on other systems, so the rest of the app still runs there.
const no = () => false;
module.exports = { missing: true, list: () => [], rect: () => ({ x: 0, y: 0, w: 0, h: 0 }), gone: () => true, place: no, show: no, focus: no, close: no, press: no, lock: no, sleep: no };
