/**
 * Email bodies, as plain text and simple HTML. Inline styles only (email clients drop <style> and
 * external CSS). Everything that comes from users or the database is escaped.
 */

export interface EmailBody { subject: string; text: string; html: string }
export interface DigestItem { title: string; body: string; url: string; when: Date }
export interface FooterLinks { manage: string; unsubscribe: string; privacy: string }

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** One line, no control characters, at most `max` characters (subjects and previews). */
export function oneLine(s: string, max = 140) {
  const t = s.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const fmtDay = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Accra" });

function layout(preheader: string, inner: string, footer: string) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ghazette</title></head>
<body style="margin:0;padding:0;background:#f4f1ea;font-family:Georgia,'Times New Roman',serif;color:#1d1b16">
<span style="display:none!important;opacity:0;color:transparent;height:0;width:0;overflow:hidden">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f1ea"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2ddd2;border-radius:8px">
<tr><td style="padding:18px 24px;border-bottom:1px solid #e2ddd2;font-size:13px;letter-spacing:.08em;font-weight:bold;color:#6b5f45">GAZETTE</td></tr>
<tr><td style="padding:20px 24px;font-size:16px;line-height:1.55">${inner}</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e2ddd2;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#6b665c">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

function button(url: string, label: string) {
  return `<a href="${escapeHtml(url)}" style="display:inline-block;background:#1f4e3d;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;font-family:Arial,sans-serif;font-size:14px">${escapeHtml(label)}</a>`;
}

function footer(links: FooterLinks, why: string) {
  return {
    html: `${escapeHtml(why)}<br><a href="${escapeHtml(links.manage)}" style="color:#6b665c">Email settings</a> · <a href="${escapeHtml(links.unsubscribe)}" style="color:#6b665c">Unsubscribe</a> · <a href="${escapeHtml(links.privacy)}" style="color:#6b665c">Privacy</a>`,
    text: `${why}\nEmail settings: ${links.manage}\nUnsubscribe: ${links.unsubscribe}\nPrivacy: ${links.privacy}`,
  };
}

/** One notification, sent as it happens. */
export function noticeEmail(n: { title: string; body: string; url: string }, links: FooterLinks): EmailBody {
  const f = footer(links, "You get this because you turned on email notifications on Ghazette.");
  const subject = oneLine(n.title, 120);
  return {
    subject,
    text: `${n.title}\n\n${n.body}\n\nOpen on Ghazette: ${n.url}\n\n--\n${f.text}\n`,
    html: layout(oneLine(n.body), `<h1 style="font-size:20px;line-height:1.3;margin:0 0 12px">${escapeHtml(n.title)}</h1><p style="margin:0 0 18px;white-space:pre-line">${escapeHtml(n.body)}</p>${button(n.url, "Open on Ghazette")}`, f.html),
  };
}

/** Several notifications in one email, once a day or once a week. */
export function digestEmail(items: DigestItem[], period: "daily" | "weekly", more: number, links: FooterLinks): EmailBody {
  const total = items.length + more;
  const subject = `Ghazette ${period === "daily" ? "daily" : "weekly"} digest: ${total} update${total === 1 ? "" : "s"}`;
  const f = footer(links, `You get this ${period === "daily" ? "daily" : "weekly"} digest because you chose it in your Ghazette email settings.`);
  const text = items.map((i) => `* ${i.title} (${fmtDay(i.when)})\n  ${oneLine(i.body, 300)}\n  ${i.url}`).join("\n\n");
  const html = items.map((i) =>
    `<tr><td style="padding:12px 0;border-bottom:1px solid #eee8dc"><a href="${escapeHtml(i.url)}" style="color:#1f4e3d;font-weight:bold;text-decoration:none">${escapeHtml(i.title)}</a> <span style="color:#8a8477;font-size:13px">${escapeHtml(fmtDay(i.when))}</span><div style="font-size:15px;margin-top:4px">${escapeHtml(oneLine(i.body, 300))}</div></td></tr>`).join("");
  const moreText = more ? `\n\n…and ${more} more in your notifications: ${links.manage.replace(/\/account.*$/, "/notifications")}` : "";
  const moreHtml = more ? `<p style="margin:14px 0 0">…and ${more} more in <a href="${escapeHtml(links.manage.replace(/\/account.*$/, "/notifications"))}" style="color:#1f4e3d">your notifications</a>.</p>` : "";
  return {
    subject,
    text: `${subject}\n\n${text}${moreText}\n\n--\n${f.text}\n`,
    html: layout(subject, `<h1 style="font-size:20px;margin:0 0 4px">Your ${period} digest</h1><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${html}</table>${moreHtml}`, f.html),
  };
}

/** Confirm the address before anything else is sent to it. */
export function verifyEmail(url: string, privacy: string): EmailBody {
  const subject = "Confirm your email for Ghazette notifications";
  const why = "Someone (we hope you) added this address to a Gazette account. If it wasn't you, ignore this email: nothing more will be sent and the address is deleted within 7 days.";
  return {
    subject,
    text: `${subject}\n\nOpen this link to start getting Ghazette notifications by email (it works for 48 hours):\n${url}\n\n--\n${why}\nPrivacy: ${privacy}\n`,
    html: layout(subject,
      `<h1 style="font-size:20px;margin:0 0 12px">Confirm your email</h1><p style="margin:0 0 18px">Press the button to start getting Ghazette notifications by email. The link works for 48 hours.</p>${button(url, "Confirm my email")}`,
      `${escapeHtml(why)}<br><a href="${escapeHtml(privacy)}" style="color:#6b665c">Privacy</a>`),
  };
}
