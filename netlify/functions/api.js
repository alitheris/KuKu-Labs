// netlify/functions/api.js — wraps the same Express app for Netlify.
const serverless = require("serverless-http");
const app = require("../../server/app");

// Audio from Cloud voices must go back as binary (base64), not as text, or it arrives corrupted.
module.exports.handler = serverless(app, { binary: ["audio/*"] });
