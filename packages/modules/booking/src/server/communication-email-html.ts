import type { BookingCommunicationLocale } from './communication-contracts';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/gu, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function paragraphHtml(paragraph: string): string {
  const lines = paragraph.split('\n');
  // Only a complete block of labelled facts becomes a details table. Other
  // paragraphs retain every line, including punctuation, in reading order.
  if (lines.length > 1 && lines.every((line) => /^[^:]+: .+/u.test(line))) {
    const rows = lines
      .map((line) => {
        const colon = line.indexOf(':');
        const label = escapeHtml(line.slice(0, colon + 1));
        const value = escapeHtml(line.slice(colon + 2));
        return `<tr><th scope="row" valign="top" style="padding:10px 12px 10px 0;border-bottom:1px solid #e4e7ec;text-align:left;font-size:15px;line-height:22px;font-weight:600;width:35%;overflow-wrap:anywhere;word-break:break-word;">${label}</th><td valign="top" style="padding:10px 0;border-bottom:1px solid #e4e7ec;font-size:15px;line-height:22px;overflow-wrap:anywhere;word-break:break-word;">${value}</td></tr>`;
      })
      .join('');
    return `<table width="100%" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;border-collapse:collapse;margin:0 0 24px;">${rows}</table>`;
  }
  return `<p style="margin:0 0 20px;font-size:16px;line-height:26px;overflow-wrap:anywhere;word-break:break-word;">${lines.map(escapeHtml).join('<br>')}</p>`;
}

/**
 * Immutable text-html-v1 presentation. Changes to this representation require
 * a new bodyFormat and template version: persisted rendered hashes bind these
 * bytes. Dynamic values enter only escaped text nodes, never HTML attributes.
 */
export function renderBookingEmailHtmlV1(
  locale: BookingCommunicationLocale,
  subject: string,
  text: string
): string {
  const paragraphs = text.split('\n\n');
  const summary =
    paragraphs.find((paragraph) => paragraph.endsWith('.')) ?? paragraphs[0]!;
  const separator = subject.indexOf(': ');
  const heading = separator < 0 ? subject : subject.slice(0, separator);
  const reference = separator < 0 ? '' : subject.slice(separator + 2);
  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light">',
    `<title>${escapeHtml(subject)}</title></head>`,
    '<body style="margin:0;padding:0;background-color:#f2f4f7;color:#1d2939;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;">',
    `<div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(summary)}</div>`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;background-color:#f2f4f7;"><tr><td align="center" style="padding:24px 12px;">',
    '<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->',
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;border-collapse:collapse;background-color:#ffffff;border:1px solid #e4e7ec;"><tr><td style="padding:28px 24px 16px;border-top:4px solid #344054;">',
    `<h1 style="margin:0;font-size:24px;line-height:32px;font-weight:700;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(heading)}</h1>`,
    reference
      ? `<p style="margin:8px 0 0;font-size:13px;line-height:20px;color:#475467;overflow-wrap:anywhere;word-break:break-word;">${escapeHtml(reference)}</p>`
      : '',
    '</td></tr><tr><td style="padding:12px 24px 8px;">',
    paragraphs.map(paragraphHtml).join(''),
    '</td></tr></table>',
    '<!--[if mso]></td></tr></table><![endif]-->',
    '</td></tr></table></body></html>'
  ].join('\n');
}
