/**
 * 文件说明：邮件发送服务（基于 Nodemailer + Gmail SMTP，真实发送 6 位密码重置验证码；未配置 SMTP 时安全回退开发模式）
 */

const nodemailer = require('nodemailer');

function getSmtpConfig() {
  const user = String(process.env.SMTP_USER || process.env.MAIL_USERNAME || '').trim();
  const pass = String(process.env.SMTP_PASS || process.env.MAIL_PASSWORD || '').trim();
  const host = String(process.env.SMTP_HOST || process.env.MAIL_HOST || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || process.env.MAIL_PORT || 587);
  const fromAddr = String(process.env.MAIL_FROM_ADDRESS || user).trim();
  const fromName = String(process.env.MAIL_FROM_NAME || 'Tracker System App').trim();
  const from = String(process.env.SMTP_FROM || (fromAddr ? `${fromName} <${fromAddr}>` : '')).trim();
  return { user, pass, host, port, from, configured: Boolean(user && pass) };
}

// 1. 发送 6 位重置密码验证码邮件到用户真实邮箱（Gmail / 任意 SMTP；自动化测试 NODE_ENV=test 下自动跳过真实外发）
async function sendPasswordResetEmail({ to, fullName, code }) {
  if (process.env.NODE_ENV === 'test') {
    return { sent: false, reason: 'TEST_MODE_SKIPPED' };
  }
  const cfg = getSmtpConfig();
  if (!cfg.configured) {
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

  const safeName = String(fullName || 'User');
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #0f172a;">Tracker System App — Password Reset</h2>
      <p style="color: #334155; font-size: 14px; line-height: 1.6;">
        Hi <strong>${safeName}</strong>,
      </p>
      <p style="color: #334155; font-size: 14px; line-height: 1.6;">
        Use the 6-digit verification code below to reset your password. This code expires in <strong>15 minutes</strong>.
      </p>
      <div style="margin: 20px 0; padding: 16px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; text-align: center;">
        <span style="font-size: 28px; font-weight: bold; letter-spacing: 6px; color: #0f172a; font-family: monospace;">${code}</span>
      </div>
      <p style="color: #64748b; font-size: 12px;">
        If you did not request a password reset, you can safely ignore this email.
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: cfg.from,
    to,
    subject: `[Tracker System App] Your Password Reset Code: ${code}`,
    text: `Hi ${safeName},\n\nYour 6-digit password reset verification code is: ${code}\nThis code expires in 15 minutes.\n`,
    html,
  });

  return { sent: true };
}

module.exports = { sendPasswordResetEmail, getSmtpConfig };
