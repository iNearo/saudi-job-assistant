/* RFC 5322 / MIME builder for Gmail API (base64url "raw"). UTF-8 safe for Arabic subjects, bodies and file names. */
(function (g) {
  const HA = g.HA;
  const wrap = (b64) => b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
  const encWord = (s) => (/^[\x20-\x7E]*$/.test(s) ? s : `=?UTF-8?B?${HA.utf8b64(s)}?=`);
  const safeHeader = (s) => String(s || "").replace(/[\r\n]+/g, " ").trim();
  HA.buildRaw = ({ from, fromName, to, subject, text, attachments = [], inReplyTo }) => {
    const b = "ha_" + HA.uid(), alt = [];
    const hdr = [
      `From: ${fromName ? `${encWord(safeHeader(fromName))} <${safeHeader(from)}>` : safeHeader(from)}`,
      `To: ${safeHeader(to)}`,
      `Subject: ${encWord(safeHeader(subject))}`,
      "MIME-Version: 1.0",
    ];
    if (inReplyTo) hdr.push(`In-Reply-To: ${safeHeader(inReplyTo)}`, `References: ${safeHeader(inReplyTo)}`);
    hdr.push(`Content-Type: multipart/mixed; boundary="${b}"`);
    alt.push(`--${b}`, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", wrap(HA.utf8b64(String(text || ""))));
    for (const a of attachments) {
      const fn = safeHeader(a.name || "attachment"), ascii = fn.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
      alt.push(`--${b}`, `Content-Type: ${a.type || "application/octet-stream"}; name="${ascii}"`,
        `Content-Disposition: attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fn)}`, "Content-Transfer-Encoding: base64", "", wrap(a.b64));
    }
    alt.push(`--${b}--`, "");
    const raw = hdr.join("\r\n") + "\r\n\r\n" + alt.join("\r\n");
    return HA.b64url(new TextEncoder().encode(raw));
  };
})(globalThis);
