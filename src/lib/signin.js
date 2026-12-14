/* Silent sign-in check: reads a site's page with the browser's own cookies (no tab, no window — nothing moves on screen) and decides from the HTML.
   Returns {ready, loggedIn, wall, canApply}.  ready:false = «can't tell from the page text alone» (e.g. pages drawn by JavaScript only, like Jadarat):
   the caller then looks at a tab that is ALREADY open, and otherwise says it could not confirm — it never opens pages just to look. */
(function (g) {
  const HA = g.HA || (g.HA = {});
  const WALL = /just a moment|cf-chl|challenge-platform\/(?!scripts\/jsd)|verify (that )?you are (a )?human|unusual traffic|px-captcha|attention required|access denied|التحقق من أنك/i;
  const has = (re, h) => re.test(h);
  const link = (re) => new RegExp(`<a[^>]+href=["'][^"']*(?:${re})`, "i");
  const txt = (re) => new RegExp(`>\\s*(?:${re})\\s*<`, "i");
  const MEMBER = { common: [link("logout|log-out|signout|sign-out"), txt("log ?out|sign ?out|تسجيل الخروج|my account|my profile")] };
  const GUEST = [txt("log ?in|sign ?in|login|تسجيل الدخول|تسجيل دخول|دخول")];
  const APPLY = /easy apply|apply now|apply for this job|التقديم السهل|قدّم الآن|تقديم الآن|>\s*(apply|تقديم)\s*</i;
  /* pages that only a signed-in member can reach (a guest is redirected to the login / authwall) */
  const MEMBER_PATH = { linkedin: /^\/(feed|mynetwork|messaging|notifications|me|jobs\/(tracker|application-settings|saved)|in\/[^/]+\/(edit|details|overlay))(\/|$)/ };
  const SITE_HOST = { linkedin: /(^|\.)linkedin\.com$/ };
  function urlSaysIn(pl, url) {
    try { const u = new URL(url); return !!MEMBER_PATH[pl] && SITE_HOST[pl].test(u.hostname) && MEMBER_PATH[pl].test(u.pathname); } catch { return false; }
  }
  /* the member's top bar links to these; a guest page doesn't (class names change often, these paths don't) */
  const liMemberNav = (html) => ["/mynetwork", "/messaging", "/notifications"].every((p) => new RegExp(`href=["'](?:https?://www\\.linkedin\\.com)?${p}`, "i").test(html));
  function fromHtml(pl, html, url, status) {
    html = String(html || "");
    let u = null; try { u = new URL(url); } catch { /* */ }
    const blocked = status === 403 || status === 429 || status === 503 || (status >= 400 && WALL.test(html));
    if (blocked || (status === 200 && WALL.test(html.slice(0, 4000)) && html.length < 60000)) return { ready: true, wall: true, loggedIn: null };
    if (status >= 400) return { ready: false };
    const canApply = APPLY.test(html);
    if (pl === "jadarat") return { ready: false };                                   // drawn by JavaScript only: the page text says nothing about the sign-in
    if (pl === "linkedin") {
      if (u && /^\/(login|authwall|checkpoint|uas\/|signup)/.test(u.pathname)) return { ready: true, loggedIn: false };
      if (urlSaysIn("linkedin", url)) return { ready: true, loggedIn: true, canApply };                // a guest can't stay on /feed, /mynetwork, … — it bounces to the login
      if (has(/id=["']global-nav|class=["'][^"']*global-nav|data-test-global-nav|feed-identity-module|nav-settings__sign-out|href=["'][^"']*\/m\/logout/i, html) || liMemberNav(html)) return { ready: true, loggedIn: true, canApply };
      if (has(/session_key|login__form|guest_homepage|sign-in-form|authwall/i, html)) return { ready: true, loggedIn: false };
      return { ready: false };
    }
    if (pl === "indeed") {
      if (u && /secure\.indeed\.com\/(auth|account\/login)/.test(u.href)) return { ready: true, loggedIn: false };
      if (has(/data-gnav-element-name=["']SignOut|href=["'][^"']*(logout|signout)|data-gnav-element-name=["']Account/i, html)) return { ready: true, loggedIn: true, canApply };
      if (has(/data-gnav-element-name=["']SignIn|>\s*Sign in\s*</i, html)) return { ready: true, loggedIn: false };
      return { ready: false };
    }
    /* bayt, gulftalent, naukrigulf: a logout link / «My account» = signed in; a Log in link and no logout = guest */
    if (MEMBER.common.some((re) => re.test(html))) return { ready: true, loggedIn: true, canApply };
    if (GUEST.some((re) => re.test(html))) return { ready: true, loggedIn: false };
    return { ready: false };
  }
  HA.signin = { fromHtml, urlSaysIn };
})(globalThis);
