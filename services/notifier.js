// MARS Equipment's Chennai - Email & SMS Notification Service
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
dotenv.config();

const isProd = () => process.env.NODE_ENV === 'production';

function isPlaceholder(val) {
  if (!val || typeof val !== 'string') return true;
  const v = val.trim().toLowerCase();
  return !v || v.startsWith('your_') || v.startsWith('your-') || v.includes('app_password') || v.includes('app-password') || v.includes('change_this');
}

const isSmtpConfigured = () => !isPlaceholder(process.env.SMTP_USER) && !isPlaceholder(process.env.SMTP_PASS);
const isResendConfigured = () => !isPlaceholder(process.env.RESEND_API_KEY);
const isBrevoConfigured = () => !isPlaceholder(process.env.BREVO_API_KEY);
export const isEmailConfigured = () => isResendConfigured() || isBrevoConfigured() || isSmtpConfigured();
export const isSmsConfigured = () =>
  !isPlaceholder(process.env.FAST2SMS_API_KEY) ||
  (!isPlaceholder(process.env.TWILIO_ACCOUNT_SID) && !isPlaceholder(process.env.TWILIO_AUTH_TOKEN) && !isPlaceholder(process.env.TWILIO_PHONE_NUMBER));

const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const BRAND = "MARS Equipment's Chennai";
const PHONE_DISPLAY = '+91 97507 77577';
const ADDRESS = '5/14, Nehru Nagar, Saligramam, Chennai, Tamil Nadu 600093';

let transporter = null;
let transporterMode = 'none'; // 'smtp' | 'ethereal'

export async function getTransporter() {
  if (transporter) return { mailer: transporter, mode: transporterMode };

  if (isSmtpConfigured()) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    });
    transporterMode = 'smtp';
    console.log(`✅ SMTP configured for ${process.env.SMTP_USER}`);
  } else if (!isProd()) {
    // Development only: Ethereal test inbox (never used in production)
    const testAccount = await nodemailer.createTestAccount();
    transporter = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: { user: testAccount.user, pass: testAccount.pass },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000
    });
    transporterMode = 'ethereal';
    console.log(`📬 Dev mail sandbox active (Ethereal: ${testAccount.user})`);
  } else {
    throw new Error('SMTP is not configured (set SMTP_USER and SMTP_PASS).');
  }
  return { mailer: transporter, mode: transporterMode };
}

function senderEmail() {
  if (!isPlaceholder(process.env.EMAIL_FROM)) return process.env.EMAIL_FROM.trim();
  if (!isPlaceholder(process.env.SMTP_USER)) return process.env.SMTP_USER.trim();
  return 'onboarding@resend.dev';
}

function fromAddress() {
  return `"${BRAND}" <${senderEmail()}>`;
}

// Unified email delivery: HTTPS APIs (Resend / Brevo) work on Render Free Tier where SMTP ports are blocked.
async function deliverEmail({ to, subject, html }) {
  if (isResendConfigured()) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ from: fromAddress(), to: [to], subject, html }),
      signal: AbortSignal.timeout(10000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Resend HTTP ${res.status}`);
    return { mode: 'resend', isRealEmail: true, messageId: data.id || null, previewUrl: null };
  }

  if (isBrevoConfigured()) {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': process.env.BREVO_API_KEY.trim(),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sender: { name: BRAND, email: senderEmail() },
        to: [{ email: to }],
        subject,
        htmlContent: html
      }),
      signal: AbortSignal.timeout(10000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || `Brevo HTTP ${res.status}`);
    return { mode: 'brevo', isRealEmail: true, messageId: data.messageId || null, previewUrl: null };
  }

  const { mailer, mode } = await getTransporter();
  const info = await mailer.sendMail({ from: fromAddress(), to, subject, html });
  return {
    mode,
    isRealEmail: mode === 'smtp',
    messageId: info.messageId,
    previewUrl: nodemailer.getTestMessageUrl(info) || null
  };
}

function emailShell(bodyHtml, preheader = '') {
  return `
  <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:580px;margin:0 auto;background:#091321;color:#F8FAFC;border-radius:14px;padding:28px;border:1px solid #1E3E62;">
    <span style="display:none;opacity:0;height:0;overflow:hidden;">${esc(preheader)}</span>
    <div style="text-align:center;margin-bottom:22px;">
      <h2 style="color:#FF5722;font-size:22px;font-weight:800;letter-spacing:1px;margin:0 0 6px 0;">MARS EQUIPMENT'S CHENNAI</h2>
      <div style="color:#FFC700;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;">Heavy Machinery Rentals • Since 2007</div>
    </div>
    ${bodyHtml}
    <div style="margin-top:22px;padding-top:14px;border-top:1px solid #162E4D;text-align:center;font-size:12px;color:#64748B;">
      <p style="margin:4px 0;">Need machinery urgently? Call / WhatsApp: <strong>${PHONE_DISPLAY}</strong></p>
      <p style="margin:4px 0;">${ADDRESS}</p>
      <p style="margin:8px 0 0 0;color:#475569;">© 2007 - ${new Date().getFullYear()} ${BRAND}. All rights reserved.</p>
    </div>
  </div>`;
}

// 1. Email OTP (registration / password reset)
export async function sendEmailOtp({ email, name, emailOtp, purpose = 'registration' }) {
  try {
    const isReset = purpose === 'password_reset';
    const subject = isReset
      ? `${emailOtp} is your password reset code - ${BRAND}`
      : `${emailOtp} is your verification code - ${BRAND}`;
    const intro = isReset
      ? `We received a request to reset the password for your <strong>${BRAND}</strong> account. Enter this 6-digit code to set a new password:`
      : `Thank you for registering with <strong>${BRAND}</strong>. Enter this 6-digit code to verify your email and activate your account:`;

    const html = emailShell(`
      <div style="background:#10243E;padding:24px;border-radius:10px;border:1px solid #234775;text-align:center;">
        <p style="font-size:15px;color:#9DB2CE;margin-top:0;">Hello <strong>${esc(name || 'Valued Customer')}</strong>,</p>
        <p style="font-size:14px;color:#E2E8F0;line-height:1.6;">${intro}</p>
        <div style="margin:22px auto;background:#091321;border:2px dashed #FFC700;border-radius:8px;padding:14px 20px;display:inline-block;">
          <span style="font-family:'Courier New',monospace;font-size:34px;font-weight:900;letter-spacing:8px;color:#FFC700;">${esc(emailOtp)}</span>
        </div>
        <p style="font-size:12px;color:#94A3B8;margin-bottom:0;">This code is valid for <strong>${isReset ? '10' : '5'} minutes</strong>. Never share this code with anyone — our team will never ask for it.</p>
      </div>`, `Your verification code is ${emailOtp}`);

    const info = await deliverEmail({ to: email, subject, html });
    console.log(`✉️  Email OTP sent to ${email} (${info.mode})`);
    return { success: true, mode: info.mode, isRealSmtp: info.isRealEmail, messageId: info.messageId, previewUrl: info.previewUrl };
  } catch (err) {
    console.warn('Email OTP dispatch failed:', err.message);
    return { success: false, mode: 'none', isRealSmtp: false, error: err.message, previewUrl: null };
  }
}

// 2. SMS OTP (Fast2SMS / Twilio). WhatsApp-link fallback exists for development only.
export async function sendPhoneOtp({ phone, name, phoneOtp }) {
  const rawDigits = String(phone || '').replace(/\D/g, '');
  const indianNumber = rawDigits.slice(-10);

  if (!isPlaceholder(process.env.FAST2SMS_API_KEY) && indianNumber.length === 10) {
    try {
      const response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: { authorization: process.env.FAST2SMS_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ route: 'otp', variables_values: phoneOtp, numbers: indianNumber }),
        signal: AbortSignal.timeout(10000)
      });
      const data = await response.json();
      if (data.return) {
        console.log(`📱 [Fast2SMS] OTP delivered to +91 ${indianNumber}`);
        return { success: true, isRealSms: true, method: 'fast2sms' };
      }
      console.warn('Fast2SMS rejected request:', data.message || data);
    } catch (smsErr) {
      console.warn('Fast2SMS error:', smsErr.message);
    }
  }

  if (!isPlaceholder(process.env.TWILIO_ACCOUNT_SID) && !isPlaceholder(process.env.TWILIO_AUTH_TOKEN) && !isPlaceholder(process.env.TWILIO_PHONE_NUMBER)) {
    try {
      const url = `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`;
      const auth = 'Basic ' + Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64');
      const body = new URLSearchParams({
        To: `+91${indianNumber}`,
        From: process.env.TWILIO_PHONE_NUMBER,
        Body: `${BRAND}: Your verification code is ${phoneOtp}. Valid for 5 minutes. Do not share it.`
      });
      const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(10000)
      });
      if (response.ok) {
        console.log(`📱 [Twilio] OTP delivered to +91 ${indianNumber}`);
        return { success: true, isRealSms: true, method: 'twilio' };
      }
      console.warn('Twilio rejected request:', response.status);
    } catch (twilioErr) {
      console.warn('Twilio error:', twilioErr.message);
    }
  }

  if (isProd()) {
    return { success: false, isRealSms: false, method: 'none' };
  }

  const waText = encodeURIComponent(`Your ${BRAND} verification OTP is: *${phoneOtp}*\nValid for 5 minutes.`);
  return {
    success: true,
    isRealSms: false,
    method: 'dev_whatsapp_link',
    whatsappLink: `https://api.whatsapp.com/send?phone=91${indianNumber}&text=${waText}`
  };
}

// 3. Booking / inquiry / dispatch alert emails (separate copies for staff and customer)
export async function sendBookingAlertEmail({ eventType = 'NEW_BOOKING', record, customerEmail = null }) {
  try {
    const adminEmail = !isPlaceholder(process.env.ADMIN_EMAIL)
      ? process.env.ADMIN_EMAIL
      : (!isPlaceholder(process.env.SMTP_USER) ? process.env.SMTP_USER : null);

    const titles = {
      NEW_BOOKING: `New booking ${record.id}`,
      NEW_INQUIRY: `New quote inquiry ${record.id}`,
      STATUS_UPDATE: `Booking ${record.id} is now "${record.status}"`,
      BOOKING_CANCELLED: `Booking ${record.id} cancelled`
    };
    const title = titles[eventType] || `Update ${record.id}`;

    const detailsHtml = (forStaff) => emailShell(`
      <div style="background:#10243E;padding:18px;border-radius:10px;border:1px solid #234775;font-size:14px;line-height:1.7;">
        <p style="margin:0 0 10px 0;font-size:16px;"><strong>${esc(title)}</strong></p>
        <p style="margin:0 0 6px 0;"><strong>Status:</strong> <span style="color:#FFC700;">${esc(record.status)}</span></p>
        <p style="margin:0 0 6px 0;"><strong>Equipment:</strong> ${esc(record.equipmentName)}</p>
        ${forStaff ? `<p style="margin:0 0 6px 0;"><strong>Client:</strong> ${esc(record.userName || record.name || 'Customer')} ${record.phone || record.userPhone ? `(${esc(record.phone || record.userPhone)})` : ''}</p>` : ''}
        <p style="margin:0 0 6px 0;"><strong>Zone / Site:</strong> ${esc(record.zone || 'Chennai')} ${record.site ? `(${esc(record.site)})` : ''}</p>
        <p style="margin:0 0 6px 0;"><strong>Duration:</strong> ${Number(record.durationDays) || 1} day(s) • <strong>Operator:</strong> Always Included • <strong>Diesel:</strong> ${record.dieselLevel === 'half' ? 'Half Tank (50%)' : 'Full Tank (100%)'}</p>
        ${record.totalAmount ? `<p style="margin:0 0 6px 0;"><strong>Rental Total (incl. GST):</strong> ₹${Number(record.totalAmount).toLocaleString('en-IN')}</p>` : ''}
        ${record.advancePayable ? `<p style="margin:0;"><strong>100% Advance Payable (incl. Deposit):</strong> ₹${Number(record.advancePayable).toLocaleString('en-IN')}</p>` : ''}
      </div>
      ${forStaff ? '' : '<p style="font-size:13px;color:#9DB2CE;margin-top:14px;">Our dispatch team will contact you shortly. You can track this booking any time in My Rentals Dashboard.</p>'}`, title);

    const sends = [];
    if (adminEmail) {
      sends.push(deliverEmail({ to: adminEmail, subject: `[Dispatch] ${title}`, html: detailsHtml(true) }));
    }
    if (customerEmail && customerEmail !== adminEmail) {
      sends.push(deliverEmail({ to: customerEmail, subject: `${title} - ${BRAND}`, html: detailsHtml(false) }));
    }
    if (sends.length === 0) return { success: false };
    await Promise.all(sends);
    return { success: true };
  } catch (err) {
    console.warn('Booking alert email skipped:', err.message);
    return { success: false };
  }
}

// 4. Welcome email after successful registration
export async function sendWelcomeEmail({ email, name }) {
  try {
    await deliverEmail({
      to: email,
      subject: `Welcome to ${BRAND}`,
      html: emailShell(`
        <div style="background:#10243E;padding:22px;border-radius:10px;border:1px solid #234775;font-size:14px;line-height:1.7;">
          <p style="margin-top:0;">Hello <strong>${esc(name)}</strong>,</p>
          <p>Your account is verified. You can now book heavy machinery online, track dispatch status in real time and download rental quotations.</p>
          <p style="margin-bottom:0;">For urgent requirements call or WhatsApp <strong>${PHONE_DISPLAY}</strong>.</p>
        </div>`, 'Your account is ready')
    });
    return { success: true };
  } catch (err) {
    return { success: false };
  }
}
