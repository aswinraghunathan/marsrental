// MARS Equipment's Chennai - Frontend Auth Client (customer + admin roles, real OTP verification)
const STORAGE_KEYS = {
  TOKEN: 'cer_auth_token',
  USER_CACHE: 'cer_cached_user'
};

const OFFLINE_MESSAGE = 'Cannot reach the server. Please check your internet connection and try again.';

async function apiRequest(url, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    return { ok: false, status: 0, data: { success: false, message: OFFLINE_MESSAGE } };
  }
  let data = {};
  try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data };
}

const fail = (r, fallback = 'Something went wrong. Please try again.') => ({
  success: false,
  status: r.status,
  message: r.data?.message || fallback
});

class AuthService {
  constructor() {
    this.currentUser = this.getCachedUser();
    this.configPromise = null;
    this.syncSession();
  }

  getCachedUser() {
    try {
      const cached = localStorage.getItem(STORAGE_KEYS.USER_CACHE);
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  }

  getToken() {
    return localStorage.getItem(STORAGE_KEYS.TOKEN) || null;
  }

  getCurrentUser() {
    return this.currentUser;
  }

  isAdmin() {
    return this.currentUser?.role === 'admin';
  }

  getConfig() {
    if (!this.configPromise) {
      this.configPromise = apiRequest('/api/config').then(r => (r.ok ? r.data : { phoneOtpRequired: true, demoAccounts: false }));
    }
    return this.configPromise;
  }

  _setSession(user, token) {
    this.currentUser = user;
    localStorage.setItem(STORAGE_KEYS.TOKEN, token);
    localStorage.setItem(STORAGE_KEYS.USER_CACHE, JSON.stringify(user));
    this._emit(user);
  }

  _clearSession() {
    this.currentUser = null;
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER_CACHE);
    this._emit(null);
  }

  _emit(user) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cer_auth_state_changed', { detail: { user } }));
    }
  }

  async syncSession() {
    const token = this.getToken();
    if (!token) {
      if (this.currentUser) this._clearSession();
      return null;
    }
    const r = await apiRequest('/api/auth/me', { token });
    if (r.ok && r.data.user) {
      const changed = JSON.stringify(this.currentUser) !== JSON.stringify(r.data.user);
      this.currentUser = r.data.user;
      localStorage.setItem(STORAGE_KEYS.USER_CACHE, JSON.stringify(r.data.user));
      if (changed) this._emit(r.data.user);
      return r.data.user;
    }
    if (r.status === 401) {
      this._clearSession();
      return null;
    }
    return this.currentUser; // server unreachable: keep cached user
  }

  // ---------- Registration (email OTP always, SMS OTP when enabled) ----------
  async initiateRegistration({ name, username, email, phone, password, company = '', gstin = '' }) {
    if (!name || !username || !email || !phone || !password) {
      return { success: false, message: 'All required fields must be filled.' };
    }
    const r = await apiRequest('/api/auth/register-init', {
      method: 'POST',
      body: { name, username, email, phone, password, company, gstin }
    });
    if (!r.ok || !r.data.success) return fail(r, 'Failed to send verification codes.');

    const d = r.data;
    sessionStorage.setItem('cer_pending_email', d.email);
    this.displayOtpNotification(d.email, d.phone, d.emailOtp, d.phoneOtp, d.emailPreviewUrl, d.whatsappLink, d.phoneOtpRequired !== false, d.emailDelivered, d.smsDelivered);
    return { success: true, ...d };
  }

  async verifyRegistrationOtps({ enteredEmailOtp, enteredPhoneOtp = '' }) {
    const email = sessionStorage.getItem('cer_pending_email');
    if (!email) return { success: false, message: 'Your session expired. Please register again.' };
    const r = await apiRequest('/api/auth/register-verify', {
      method: 'POST',
      body: { email, enteredEmailOtp, enteredPhoneOtp }
    });
    if (!r.ok || !r.data.success) return fail(r, 'Verification failed.');
    sessionStorage.removeItem('cer_pending_email');
    document.getElementById('cer-otp-simulator')?.remove();
    this._setSession(r.data.user, r.data.token);
    return { success: true, message: r.data.message, user: r.data.user };
  }

  async resendRegistrationOtps() {
    const email = sessionStorage.getItem('cer_pending_email');
    if (!email) return { success: false, message: 'No pending registration found. Please start over.' };
    const r = await apiRequest('/api/auth/resend-otp', { method: 'POST', body: { email } });
    if (!r.ok || !r.data.success) return fail(r, 'Could not resend the codes.');
    const d = r.data;
    this.displayOtpNotification(d.email, d.phone, d.emailOtp, d.phoneOtp, d.emailPreviewUrl, d.whatsappLink, d.phoneOtpRequired !== false, d.emailDelivered, d.smsDelivered);
    return { success: true, ...d };
  }

  // ---------- Login / logout (both customers and admins) ----------
  async login(identifier, password) {
    if (!identifier || !password) {
      return { success: false, message: 'Please enter your username/email and password.' };
    }
    const r = await apiRequest('/api/auth/login', { method: 'POST', body: { identifier, password } });
    if (!r.ok || !r.data.success) return fail(r, 'Sign in failed.');
    this._setSession(r.data.user, r.data.token);
    return { success: true, message: r.data.message, user: r.data.user, redirect: r.data.redirect };
  }

  async logout() {
    const token = this.getToken();
    if (token) await apiRequest('/api/auth/logout', { method: 'POST', token });
    this._clearSession();
    return { success: true };
  }

  // ---------- Password reset ----------
  async initiatePasswordReset(identifier) {
    if (!identifier) return { success: false, message: 'Please enter your username or email.' };
    const r = await apiRequest('/api/auth/forgot-password', { method: 'POST', body: { identifier } });
    if (!r.ok || !r.data.success) return fail(r);
    sessionStorage.setItem('cer_reset_identifier', identifier);
    if (r.data.resetOtp || r.data.emailPreviewUrl) {
      this.displayResetOtpNotification(r.data.maskedEmail, r.data.resetOtp, r.data.emailPreviewUrl);
    }
    return r.data;
  }

  async verifyPasswordReset({ enteredOtp, newPassword }) {
    const identifier = sessionStorage.getItem('cer_reset_identifier');
    if (!identifier) return { success: false, message: 'No password reset in progress. Please start again.' };
    const r = await apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: { identifier, otp: enteredOtp, newPassword }
    });
    if (!r.ok || !r.data.success) return fail(r);
    sessionStorage.removeItem('cer_reset_identifier');
    return r.data;
  }

  // ---------- Profile ----------
  async updateProfile({ name, company, gstin }) {
    const r = await apiRequest('/api/auth/profile', { method: 'PATCH', token: this.getToken(), body: { name, company, gstin } });
    if (!r.ok || !r.data.success) return fail(r);
    this.currentUser = r.data.user;
    localStorage.setItem(STORAGE_KEYS.USER_CACHE, JSON.stringify(r.data.user));
    this._emit(r.data.user);
    return { success: true, user: r.data.user };
  }

  async changePassword({ currentPassword, newPassword }) {
    const r = await apiRequest('/api/auth/change-password', {
      method: 'POST',
      token: this.getToken(),
      body: { currentPassword, newPassword }
    });
    if (!r.ok || !r.data.success) return fail(r);
    return { success: true, message: r.data.message };
  }

  // ---------- Bookings & inquiries ----------
  async getUserBookings() {
    const r = await apiRequest('/api/bookings', { token: this.getToken() });
    return r.ok ? (r.data.bookings || []) : [];
  }

  async getBooking(id) {
    const r = await apiRequest(`/api/bookings/${encodeURIComponent(id)}`, { token: this.getToken() });
    if (!r.ok || !r.data.success) return fail(r, 'Booking not found.');
    return { success: true, booking: r.data.booking, customer: r.data.customer };
  }

  // Returns the booking, or { error } when the server rejected it
  async addUserBooking(payload) {
    const r = await apiRequest('/api/bookings', { method: 'POST', token: this.getToken(), body: payload });
    if (r.ok && r.data.booking) return r.data.booking;
    return { error: r.data?.message || 'Could not save your booking. Please try again.' };
  }

  async cancelBooking(id) {
    const r = await apiRequest(`/api/bookings/${encodeURIComponent(id)}/cancel`, { method: 'POST', token: this.getToken() });
    if (!r.ok || !r.data.success) return fail(r);
    return { success: true, booking: r.data.booking };
  }

  // Returns the inquiry, or { error } when rejected
  async submitInquiry(payload) {
    const r = await apiRequest('/api/inquiries', { method: 'POST', body: payload });
    if (r.ok && r.data.inquiry) return r.data.inquiry;
    return { error: r.data?.message || 'Could not send your request. Please try again.' };
  }

  // ---------- OTP notification popup (only shows codes in dev mode; otherwise confirms delivery) ----------
  _popupContainer() {
    let container = document.getElementById('cer-otp-simulator');
    if (!container) {
      container = document.createElement('div');
      container.id = 'cer-otp-simulator';
      container.className = 'cer-otp-simulator-popup';
      document.body.appendChild(container);
    }
    return container;
  }

  displayOtpNotification(email, phone, emailOtp, phoneOtp, emailPreviewUrl = null, whatsappLink = null, phoneRequired = true, emailDelivered = false, smsDelivered = false) {
    if (typeof document === 'undefined') return;
    const hasDevCodes = Boolean(emailOtp || phoneOtp);
    // In real-delivery mode just confirm in the form UI; no popup needed
    if (!hasDevCodes && !emailPreviewUrl && !whatsappLink) {
      document.getElementById('cer-otp-simulator')?.remove();
      return;
    }

    const container = this._popupContainer();
    container.innerHTML = `
      <div class="otp-sim-card">
        <div class="otp-sim-header">
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <img src="assets/images/logo.jpg" alt="Logo" style="width: 24px; height: 24px; border-radius: 50%; object-fit: contain; background:#fff; border: 1px solid #FFC700;" />
            <strong>Developer Mode — Test OTP</strong>
          </div>
          <button class="otp-sim-close" type="button" onclick="document.getElementById('cer-otp-simulator').remove()">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="otp-sim-body">
          <div class="otp-sim-row">
            <div class="otp-sim-badge"><i class="fa-solid fa-envelope"></i> Email Code</div>
            <div class="otp-sim-dest">${email}</div>
            <div class="otp-sim-code">${emailOtp || (emailDelivered ? 'Sent' : '—')}</div>
            ${emailOtp ? `<button class="otp-sim-copy-btn" type="button" onclick="window.cerAuth?.autoFillEmailOtp('${emailOtp}')"><i class="fa-solid fa-copy"></i> Auto-fill</button>` : '<span></span>'}
          </div>
          ${emailPreviewUrl ? `
            <div style="text-align: right; margin-top: -4px;">
              <a href="${emailPreviewUrl}" target="_blank" rel="noopener noreferrer" style="font-size: 0.75rem; color: #38BDF8; text-decoration: underline;">
                <i class="fa-solid fa-arrow-up-right-from-square"></i> Open test email
              </a>
            </div>` : ''}
          ${phoneRequired ? `
          <div class="otp-sim-row">
            <div class="otp-sim-badge" style="background: rgba(37, 211, 102, 0.2); color: #4ADE80; border-color: rgba(37, 211, 102, 0.4);">
              <i class="fa-solid fa-mobile-screen"></i> SMS Code
            </div>
            <div class="otp-sim-dest">${phone}</div>
            <div class="otp-sim-code">${phoneOtp || (smsDelivered ? 'Sent' : '—')}</div>
            ${phoneOtp ? `<button class="otp-sim-copy-btn" type="button" onclick="window.cerAuth?.autoFillPhoneOtp('${phoneOtp}')"><i class="fa-solid fa-copy"></i> Auto-fill</button>` : '<span></span>'}
          </div>` : ''}
          ${whatsappLink ? `
            <div style="text-align: right; margin-top: -4px;">
              <a href="${whatsappLink}" target="_blank" rel="noopener noreferrer" style="font-size: 0.75rem; color: #4ADE80; text-decoration: underline;">
                <i class="fa-brands fa-whatsapp"></i> Send test code via WhatsApp
              </a>
            </div>` : ''}
        </div>
        <div class="otp-sim-footer">
          <span><i class="fa-solid fa-flask"></i> Shown only because real email/SMS delivery is not configured on this server.</span>
        </div>
      </div>`;
    container.style.display = 'block';
  }

  displayResetOtpNotification(maskedEmail, resetOtp, emailPreviewUrl = null) {
    if (typeof document === 'undefined') return;
    const container = this._popupContainer();
    container.innerHTML = `
      <div class="otp-sim-card">
        <div class="otp-sim-header">
          <div style="display: flex; align-items: center; gap: 0.5rem;">
            <img src="assets/images/logo.jpg" alt="Logo" style="width: 24px; height: 24px; border-radius: 50%; object-fit: contain; background:#fff; border: 1px solid #FFC700;" />
            <strong>Developer Mode — Reset Code</strong>
          </div>
          <button class="otp-sim-close" type="button" onclick="document.getElementById('cer-otp-simulator').remove()">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div class="otp-sim-body">
          <div class="otp-sim-row">
            <div class="otp-sim-badge"><i class="fa-solid fa-key"></i> Reset Code</div>
            <div class="otp-sim-dest">${maskedEmail || ''}</div>
            <div class="otp-sim-code">${resetOtp || '—'}</div>
            ${resetOtp ? `<button class="otp-sim-copy-btn" type="button" onclick="window.cerAuth?.autoFillResetOtp('${resetOtp}')"><i class="fa-solid fa-copy"></i> Auto-fill</button>` : '<span></span>'}
          </div>
          ${emailPreviewUrl ? `
            <div style="text-align: right; margin-top: -4px;">
              <a href="${emailPreviewUrl}" target="_blank" rel="noopener noreferrer" style="font-size: 0.75rem; color: #38BDF8; text-decoration: underline;">
                <i class="fa-solid fa-arrow-up-right-from-square"></i> Open test email
              </a>
            </div>` : ''}
        </div>
        <div class="otp-sim-footer"><span><i class="fa-solid fa-flask"></i> Shown only because real email delivery is not configured.</span></div>
      </div>`;
    container.style.display = 'block';
  }

  autoFillEmailOtp(code) {
    const inputs = document.querySelectorAll('.email-otp-input');
    if (inputs.length === 6) code.split('').forEach((digit, i) => { inputs[i].value = digit; });
  }

  autoFillPhoneOtp(code) {
    const inputs = document.querySelectorAll('.phone-otp-input');
    if (inputs.length === 6) code.split('').forEach((digit, i) => { inputs[i].value = digit; });
  }

  autoFillResetOtp(code) {
    const input = document.getElementById('fp-otp');
    if (input) input.value = code;
  }
}

export const authService = new AuthService();
if (typeof window !== 'undefined') {
  window.cerAuth = authService;
}
