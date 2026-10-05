// server/index.js — local development entry point (`npm run dev`).
// On Netlify this file isn't used; see netlify/functions/api.js.
const app = require("./app");

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n  KUKU Labs running → http://localhost:${PORT}\n`);
});
