const escapeHtml = (value: string): string => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#039;')

function layout(title: string, body: string, actionLink: string): string {
  const safeLink = escapeHtml(actionLink)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head><body style="margin:0;background:#f4f8f8;color:#17323a;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-top:6px solid #20b9c9"><tr><td style="padding:30px 32px"><div style="font-size:26px;font-weight:800;letter-spacing:-1px;color:#0a4660">Blink<span style="color:#0fb5c8">Web</span></div><div style="height:1px;background:#dce9eb;margin:24px 0"></div>${body}<p style="margin:28px 0 8px;color:#5f767c;font-size:13px">If the button does not work, copy and paste this link into your browser:</p><p style="word-break:break-all;font-size:12px"><a href="${safeLink}" style="color:#147d8b">${safeLink}</a></p><p style="margin:28px 0 0;color:#8a9ea3;font-size:12px">This message was sent by BlinkWeb. If you did not request it, you can safely ignore it.</p></td></tr></table><p style="color:#8a9ea3;font-size:12px">Share the moment. Leave less behind.</p></td></tr></table></body></html>`
}

export function verificationEmailHtml(link: string): string {
  return layout(
    'Verify your BlinkWeb email',
    '<h1 style="margin:0 0 12px;font-size:30px">Welcome to BlinkWeb</h1><p style="font-size:16px;line-height:1.6">One quick step: verify your email address so you can start sharing moments with your friends.</p><p style="margin:28px 0"><a href="' + escapeHtml(link) + '" style="display:inline-block;padding:14px 22px;background:#20b9c9;color:#0b2e35;text-decoration:none;font-weight:700">Verify email address</a></p><p style="font-size:13px;line-height:1.6;color:#53696f">This link is intended for your BlinkWeb account and will expire according to Firebase’s email-action rules.</p>',
    link,
  )
}

export function passwordResetEmailHtml(link: string): string {
  return layout(
    'Reset your BlinkWeb password',
    '<h1 style="margin:0 0 12px;font-size:30px">Reset your password</h1><p style="font-size:16px;line-height:1.6">We received a request to choose a new password for your BlinkWeb account.</p><p style="margin:28px 0"><a href="' + escapeHtml(link) + '" style="display:inline-block;padding:14px 22px;background:#20b9c9;color:#0b2e35;text-decoration:none;font-weight:700">Reset password</a></p><p style="font-size:13px;line-height:1.6;color:#53696f">If you did not request this, ignore this email. Your password will not change unless the link is used.</p>',
    link,
  )
}
