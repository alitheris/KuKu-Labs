// netlify/functions/api.js — wraps the same Express app for Netlify.
const serverless = require("serverless-http");
const app = require("../../server/app");

module.exports.handler = serverless(app);
