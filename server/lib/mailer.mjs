import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { FETCH_TIMEOUT_MS } from './config.mjs';
import { HttpError, escapeHtml } from './security.mjs';

export function rewriteOobLinkToActionPage(oobLink, origin) {
  const raw = String(oobLink || '').trim();
  if (!raw) return '';
  try {
    const src = new URL(raw);
    const dest = new URL(`${String(origin || 'https://bingeitstore.vercel.app').replace(/\/$/, '')}/auth-action`);
    for (const key of ['mode', 'oobCode', 'apiKey', 'continueUrl', 'lang']) {
      const val = src.searchParams.get(key);
      if (val) dest.searchParams.set(key, val);
    }
    return dest.toString();
  } catch {
    return raw;
  }
}

export function buildBrandedAuthEmail({
  kind,
  actionUrl,
  email,
  requesterIpMasked = '',
  requesterUaSummary = '',
}) {
  const is2fa = kind === 'EMAIL_SIGNIN';
  const isVerify = kind === 'VERIFY_EMAIL';
  const subject = is2fa
    ? 'Approve BingeIt Admin Console 2FA Request'
    : isVerify
      ? 'Verify your BingeIt email address'
      : 'Reset your BingeIt account password';
  const kicker = is2fa
    ? 'BINGEIT ADMIN · 2FA SECURITY CHECK'
    : isVerify
      ? 'BINGEIT ACCOUNT · EMAIL VERIFICATION'
      : 'BINGEIT ACCOUNT · PASSWORD RESET';
  const headline = is2fa
    ? 'Approve Admin Pass Generator Access'
    : isVerify
      ? 'Verify Your BingeIt Email'
      : 'Reset Your BingeIt Password';
  const bodyCopy = is2fa
    ? 'Someone entered your BingeIt owner passcode and requested admin access to generate or grant passes.'
    : isVerify
      ? `Confirm ${email} belongs to you to unlock the Dec 1–15 Free 15-Day Launch Pass and referral rewards.`
      : `We received a request to reset the BingeIt password for ${email}. Click below to choose a new password.`;
  const ctaLabel = is2fa
    ? 'Review & Approve 2FA Request'
    : isVerify
      ? 'Verify Email Address'
      : 'Reset BingeIt Password';

  const metaHtml = is2fa && (requesterUaSummary || requesterIpMasked)
    ? `<p style="margin:14px 0 0;padding:12px 14px;background:#18181b;border:1px solid #27272a;border-radius:10px;color:#d4d4d8;font-size:13px;line-height:1.5;">
         <strong>Device:</strong> ${escapeHtml(requesterUaSummary || 'Browser')}<br/>
         <strong>Network:</strong> ${escapeHtml(requesterIpMasked || 'unknown')} · Expires in 10 minutes
       </p>`
    : '<p style="margin:14px 0 0;color:#a1a1aa;font-size:13px;line-height:1.5;">If you did not request this, you can safely ignore this email.</p>';

  const html = `<!doctype html>
<html>
<body style="margin:0;padding:32px 16px;background:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:540px;margin:0 auto;background:#111114;border:1px solid #27272a;border-radius:16px;padding:32px;">
    <div style="font-size:11px;letter-spacing:0.14em;font-weight:700;color:#d9ae80;text-transform:uppercase;">${escapeHtml(kicker)}</div>
    <h1 style="margin:10px 0 12px;font-size:24px;line-height:1.25;color:#ffffff;">${escapeHtml(headline)}</h1>
    <p style="margin:0;color:#d4d4d8;font-size:15px;line-height:1.6;">${escapeHtml(bodyCopy)}</p>
    ${metaHtml}
    <div style="margin:26px 0;">
      <a href="${escapeHtml(actionUrl)}" style="display:inline-block;padding:13px 22px;background:#faf0e0;color:#080706;text-decoration:none;font-weight:700;font-size:14px;letter-spacing:0.04em;border-radius:10px;">
        ${escapeHtml(ctaLabel)}
      </a>
    </div>
    <p style="margin:18px 0 0;color:#71717a;font-size:12px;line-height:1.5;word-break:break-all;">
      Direct link: <a href="${escapeHtml(actionUrl)}" style="color:#a1a1aa;">${escapeHtml(actionUrl)}</a>
    </p>
  </div>
</body>
</html>`;

  const text = `${headline}\n\n${bodyCopy}\n\nOpen this link to continue:\n${actionUrl}\n\nIf you did not request this, you can ignore this email.\n`;
  return { subject, html, text };
}

function readSmtpReply(socket) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      for (let i = 0; i < lines.length - 1; i++) {
        const m = lines[i].match(/^(\d{3})([ -])/);
        if (m && m[2] === ' ') {
          cleanup();
          resolve({ code: Number(m[1]), message: buffer.trim() });
          return;
        }
      }
    };
    const onErr = (err) => { cleanup(); reject(err); };
    const onClose = () => { cleanup(); reject(new Error('SMTP connection closed unexpectedly.')); };
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onErr);
      socket.off('close', onClose);
    };
    socket.on('data', onData);
    socket.once('error', onErr);
    socket.once('close', onClose);
  });
}

async function sendSmtpMail(cfg, { to, subject, html, text, replyTo }) {
  const fromMatch = cfg.mailFrom.match(/<([^>]+)>/);
  const fromAddr = (fromMatch ? fromMatch[1] : cfg.smtpUser || cfg.mailFrom).trim();
  const port = Number(cfg.smtpPort || 587);
  let sock = cfg.smtpSecure
    ? tls.connect({ host: cfg.smtpHost, port, servername: cfg.smtpHost, timeout: FETCH_TIMEOUT_MS })
    : net.connect({ host: cfg.smtpHost, port, timeout: FETCH_TIMEOUT_MS });

  const expectCode = async (validCodes) => {
    const reply = await readSmtpReply(sock);
    if (!validCodes.includes(reply.code)) {
      throw new Error(`SMTP rejected step (${reply.code}): ${reply.message}`);
    }
    return reply;
  };
  const sendCmd = async (line, validCodes) => {
    sock.write(`${line}\r\n`);
    return expectCode(validCodes);
  };

  try {
    await expectCode([220]);
    const ehloHost = cfg.appOrigin.replace(/^https?:\/\//, '').split('/')[0] || 'localhost';
    await sendCmd(`EHLO ${ehloHost}`, [250]);
    if (!cfg.smtpSecure) {
      await sendCmd('STARTTLS', [220]);
      sock = await new Promise((resolve, reject) => {
        const tlsSock = tls.connect(
          { socket: sock, host: cfg.smtpHost, servername: cfg.smtpHost, timeout: FETCH_TIMEOUT_MS },
          () => resolve(tlsSock)
        );
        tlsSock.once('error', reject);
      });
      await sendCmd(`EHLO ${ehloHost}`, [250]);
    }
    await sendCmd('AUTH LOGIN', [334]);
    await sendCmd(Buffer.from(cfg.smtpUser, 'utf8').toString('base64'), [334]);
    await sendCmd(Buffer.from(cfg.smtpPass, 'utf8').toString('base64'), [235]);
    await sendCmd(`MAIL FROM:<${fromAddr}>`, [250]);
    await sendCmd(`RCPT TO:<${to}>`, [250, 251]);
    await sendCmd('DATA', [354]);
    const boundary = `bi_${crypto.randomBytes(8).toString('hex')}`;
    const mime = [
      `From: ${cfg.mailFrom}`,
      `To: ${to}`,
      ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
      `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(text, 'utf8').toString('base64'),
      '',
      `--${boundary}`,
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(html, 'utf8').toString('base64'),
      '',
      `--${boundary}--`,
      '.',
    ].join('\r\n');
    await sendCmd(mime, [250]);
    await sendCmd('QUIT', [221]).catch(() => {});
  } finally {
    sock.destroy();
  }
}

export function createMailer(cfg, repo) {
  function hasCustomMailer() {
    return Boolean(
      cfg.sendCustomMailHook ||
      cfg.resendApiKey ||
      (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass)
    );
  }

  async function dispatchBrandedMail({ to, subject, html, text }) {
    if (cfg.sendCustomMailHook) {
      await cfg.sendCustomMailHook({ to, subject, html, text, replyTo: cfg.adminApproverEmail });
      return true;
    }
    if (cfg.resendApiKey) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: cfg.mailFrom,
          to: [to],
          reply_to: cfg.adminApproverEmail,
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        throw new HttpError(502, `Email delivery failed (${res.status}): ${errBody.slice(0, 120)}`);
      }
      return true;
    }
    if (cfg.smtpHost && cfg.smtpUser && cfg.smtpPass) {
      await sendSmtpMail(cfg, {
        to,
        subject,
        html,
        text,
        replyTo: cfg.adminApproverEmail,
      });
      return true;
    }
    return false;
  }

  async function sendAdminApprovalEmail({
    email,
    continueUrl,
    challengeId,
    origin = '',
    requesterIpMasked = '',
    requesterUaSummary = '',
  }) {
    if (cfg.sendAdminEmailHook) {
      await cfg.sendAdminEmailHook({ email, continueUrl, challengeId });
      return;
    }
    if (hasCustomMailer() && repo.useFirestore()) {
      const oobLink = await repo.mintFirebaseOobLink({
        requestType: 'EMAIL_SIGNIN',
        email,
        continueUrl,
        canHandleCodeInApp: true,
      });
      if (oobLink) {
        const brandedUrl = rewriteOobLinkToActionPage(oobLink, origin || cfg.appOrigin);
        const mail = buildBrandedAuthEmail({
          kind: 'EMAIL_SIGNIN',
          actionUrl: brandedUrl,
          email,
          requesterIpMasked,
          requesterUaSummary,
        });
        await dispatchBrandedMail({ to: email, ...mail });
        return;
      }
    }
    if (!cfg.firebaseApiKey) {
      throw new HttpError(503, 'Firebase API key required to send admin 2FA verification email.');
    }
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(cfg.firebaseApiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestType: 'EMAIL_SIGNIN',
        email,
        continueUrl,
        canHandleCodeInApp: true,
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new HttpError(502, errData?.error?.message || `Could not send 2FA verification email (${res.status}).`);
    }
  }

  return {
    hasCustomMailer,
    dispatchBrandedMail,
    sendAdminApprovalEmail,
    rewriteOobLinkToActionPage,
    buildBrandedAuthEmail,
  };
}
