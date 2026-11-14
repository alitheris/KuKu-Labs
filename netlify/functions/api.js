// netlify/functions/api.js — wraps the same Express app for Netlify.
const serverless = require("serverless-http");
const app = require("../../server/app");

// Audio (cloud voices, voice samples) and images are sent as bytes: Netlify needs them base64-encoded, which serverless-http does for these types.
module.exports.handler = serverless(app, { binary: ["audio/*", "image/*", "application/octet-stream"] });
