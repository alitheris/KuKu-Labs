// terms.js — Terms & Conditions.
const TERMS = [
  ["1. Acceptance of terms", "By accessing or using KUKU Labs you agree to these Terms. If you do not agree, do not use the service."],
  ["2. Accounts", "You sign in through Google. You are responsible for activity on your account and for keeping access to it secure."],
  ["3. Acceptable use", "You may not use KUKU Labs to deceive, harass or impersonate others, to infringe rights, or to generate unlawful content."],
  ["4. Voice cloning and consent", "You may only clone or synthesize a voice you own or have explicit permission to use. Misuse may lead to immediate suspension."],
  ["5. Your content", "You retain ownership of the inputs you provide. You grant KUKU Labs a limited licence to process them to deliver the service. Voice generation and cloning run on your own device: the first time you open the Studio your browser downloads the voice model and uses your device’s processor and memory, and your text and recordings are not uploaded to our servers."],
  ["6. Generated output", "You are responsible for how you use generated audio, images and text, including compliance with applicable laws."],
  ["7. Plans and pricing", "The Monthly plan costs $10 and includes unlimited text to speech and voice cloning for one month. Plans are activated by us after payment and end automatically when the month is over; access resumes only when we continue it. We may change prices and will give notice before any change applies."],
  ["8. Disclaimer and liability", "The service is provided “as is” without warranties. To the extent permitted by law, KUKU Labs is not liable for indirect or consequential damages."],
  ["9. Changes", "We may update these Terms. Continued use after changes means you accept the revised Terms."],
];

export function mount(view) {
  view.innerHTML = `
  <section class="sec-pad" style="max-width:720px;margin:0 auto">
    <h1 class="big-h2" style="margin:0;letter-spacing:-.05em;font-weight:600;animation:kin 1.2s cubic-bezier(.16,1,.3,1) both">Terms &amp; Conditions</h1>
    <p style="color:#86868b;font-size:15px;margin-top:14px">Last updated: October 4, 2026</p>
    <div style="margin-top:56px;display:flex;flex-direction:column;gap:40px">
      ${TERMS.map(([h, p]) => `<div data-r="1"><h3 style="margin:0;font-size:21px;font-weight:600;letter-spacing:-.02em">${h}</h3><p style="margin:10px 0 0;color:#515154;line-height:1.7;font-size:17px">${p}</p></div>`).join("")}
    </div>
  </section>`;
}
