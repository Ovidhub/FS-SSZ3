'use strict';

/**
 * Vercel serverless entry point — the whole app (API + static + SPA) runs
 * as one Express function. See vercel.json for the routing.
 */
module.exports = require('../server/index');
