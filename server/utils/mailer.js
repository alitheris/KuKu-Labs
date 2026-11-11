// server/utils/mailer.js — builds and sends the owner's update emails.
//
// The message is written by the owner as plain text. It is turned into a clean HTML email (text is
// escaped, web addresses become links, "{{name}}" becomes the person's first name) plus a plain-text
// twin, and every message carries the headers Gmail / Apple Mail / Outlook use to show a one-click
// "Unsubscribe" button (RFC 8058), and a visible unsubscribe link.
const nodemailer = require("nodemailer");
const { emailConfig, legalConfig, devMailLog } = require("./config");

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** A subject can never carry a line break (that would let text smuggle in extra mail headers). */
const cleanSubject = (s) => String(s || "").replace(/[\r\n\u2028\u2029]+/g, " ").trim().slice(0, 150);

const firstName = (name, email) => {
  const n = String(name || "").trim().split(/\s+/)[0];
  return n || String(email || "").split("@")[0] || "there";
};

function linkify(escapedLine) {
  // after escaping, so a link can never inject markup; the trailing punctuation stays outside the link
  return escapedLine.replace(/(https?:\/\/[^\s<]+?)([.,;:!?)]*)(?=\s|$)/g, (m, url, tail) => `<a href="${url}" style="color:#0066FF">${url}</a>${tail}`);
}

function renderEmail({ subject, body, name, email, unsubscribeUrl, legal }) {
  const first = firstName(name, email);
  const textBody = String(body).replace(/\{\{\s*name\s*\}\}/gi, first).replace(/\r\n/g, "\n");
  const footerText = [
    "—",
    `You're receiving this because you signed in to ${legal.name}.`,
    `Unsubscribe: ${unsubscribeUrl}`,
    [legal.legalName, legal.country].filter(Boolean).join(", ") + (legal.email ? ` · ${legal.email}` : ""),
  ].join("\n");
  const text = `${textBody.trim()}\n\n${footerText}\n`;

  const paragraphs = esc(String(body).replace(/\r\n/g, "\n"))
    .replace(/\{\{\s*name\s*\}\}/gi, esc(first))
    .trim()
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1d1d1f">${linkify(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f5f5f7">
<div style="max-width:600px;margin:0 auto;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
  <div style="font-size:18px;font-weight:600;letter-spacing:-.02em;color:#1d1d1f;margin:0 0 16px 4px">${esc(legal.name)}</div>
  <div style="background:#ffffff;border-radius:18px;padding:32px 28px">${paragraphs}</div>
  <div style="margin:18px 8px 0;font-size:12.5px;line-height:1.6;color:#86868b">
    You're receiving this because you signed in to ${esc(legal.name)}.
    <a href="${esc(unsubscribeUrl)}" style="color:#86868b">Unsubscribe</a><br>
    ${esc([legal.legalName, legal.country].filter(Boolean).join(", "))}${legal.email ? ` · ${esc(legal.email)}` : ""}
  </div>
</div></body></html>`;
  return { subject: cleanSubject(subject), text, html };
}

let cached = null, cachedKey = "";
function transport() {
  const c = emailConfig();
  const key = JSON.stringify([c.host, c.port, c.user, c.pass, c.secure]);
  if (!cached || key !== cachedKey) {
    cached = nodemailer.createTransport({
      host: c.host,
      port: c.port,
      secure: c.secure,
      auth: c.user ? { user: c.user, pass: c.pass } : undefined,
      pool: false,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
    });
    cachedKey = key;
  }
  return cached;
}

/** Turns the technical failure into something an owner can act on. */
function explainMailError(e) {
  const code = String((e && e.code) || ""), msg = String((e && e.message) || e);
  if (code === "EAUTH" || /535|Invalid login|Username and Password not accepted|authentication/i.test(msg)) return "The email server rejected the username or password (SMTP_USER / SMTP_PASS). For Gmail you need an App Password, not your normal password.";
  if (code === "ECONNECTION" || code === "ESOCKET" || code === "ETIMEDOUT" || code === "ECONNREFUSED" || code === "ENOTFOUND") return "Couldn't reach the email server. Check SMTP_HOST and SMTP_PORT.";
  if (/EENVELOPE|invalid recipient|550|553|5\.1\.1/i.test(code + msg)) return "The email server refused this address.";
  if (/sender|From address|not authorized|5\.7\./i.test(msg)) return "The email server doesn't allow this sender address. EMAIL_FROM must be an address your email account is allowed to send from.";
  return "The email server returned an error: " + msg.slice(0, 160);
}

/**
 * Sends one update email to one person.
 * @param {{email:string,name:string,token:string}} to
 */
async function sendUpdate({ to, subject, body, req }) {
  const cfg = emailConfig();
  if (!cfg.configured) throw Object.assign(new Error("Email isn't set up yet."), { code: "NOT_CONFIGURED" });
  const legal = legalConfig(req);
  const unsubscribeUrl = `${legal.siteUrl}/unsubscribe?t=${encodeURIComponent(to.token)}`;
  const m = renderEmail({ subject, body, name: to.name, email: to.email, unsubscribeUrl, legal });
  const headers = {
    "List-Unsubscribe": `<${unsubscribeUrl}>${legal.email ? `, <mailto:${legal.email}?subject=unsubscribe>` : ""}`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    "X-Auto-Response-Suppress": "OOF, AutoReply",
  };
  return transport().sendMail({ from: cfg.from, to: to.name ? { name: to.name.replace(/["\r\n]/g, ""), address: to.email } : to.email, subject: m.subject, text: m.text, html: m.html, headers });
}

/** A plain one-off message to the owner (a payout request, an alert). No unsubscribe footer: it is not marketing. */
async function sendNotice({ to, subject, text, replyTo }) {
  const cfg = emailConfig();
  if (!cfg.configured) throw Object.assign(new Error("Email isn't set up yet."), { code: "NOT_CONFIGURED" });
  return transport().sendMail({ from: cfg.from, to, subject: cleanSubject(subject), text, replyTo: replyTo || undefined });
}

/**
 * The sign-in link. Plain text first, one link, nothing else. With no email server on a developer's own computer the link is printed in
 * the server's console instead (never on a live site).
 */
async function sendLoginLink({ to, link, req }) {
  const cfg = emailConfig();
  const legal = legalConfig(req);
  const text = `Sign in to ${legal.name}:\n\n${link}\n\nThe link works once, for 15 minutes. If you didn't ask for it, ignore this email: nobody can sign in without the link.\n\n${legal.name}\n`;
  if (!cfg.configured) {
    if (devMailLog()) { console.log(`[auth] (no email server: development only) sign-in link for ${to}: ${link}`); return { dev: true }; }
    throw Object.assign(new Error("Email isn't set up yet."), { code: "NOT_CONFIGURED" });
  }
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f5f5f7"><div style="max-width:560px;margin:0 auto;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
  <div style="font-size:18px;font-weight:600;color:#1d1d1f;margin:0 0 16px 4px">${esc(legal.name)}</div>
  <div style="background:#ffffff;border-radius:18px;padding:32px 28px">
    <p style="margin:0 0 20px;font-size:16px;line-height:1.6;color:#1d1d1f">Press the button to sign in. The link works once, for 15 minutes.</p>
    <p style="margin:0 0 20px"><a href="${esc(link)}" style="display:inline-block;background:#1d1d1f;color:#ffffff;text-decoration:none;font-size:16px;font-weight:500;padding:14px 28px;border-radius:999px">Sign in to ${esc(legal.name)}</a></p>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#6e6e73">If you didn’t ask for this, ignore this email: nobody can sign in without the link.</p>
  </div></div></body></html>`;
  return transport().sendMail({ from: cfg.from, to, subject: `Your sign-in link for ${legal.name}`, text, html, headers: { "X-Auto-Response-Suppress": "OOF, AutoReply" } });
}

module.exports = { sendLoginLink, renderEmail, cleanSubject, explainMailError, sendUpdate, sendNotice };
