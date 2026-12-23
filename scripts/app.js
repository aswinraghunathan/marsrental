// MARS Equipment's Chennai - Core Application Logic
import { EQUIPMENT_DATA, EQUIPMENT_CATEGORIES, CHENNAI_ZONES, TESTIMONIALS, FAQS } from './equipment-data.js';
import { authService } from './auth.js';
import { calculateRentalCost } from './pricing.js';

// App State
let liveEquipment = [...EQUIPMENT_DATA];

const state = {
  activeCategory: 'all',
  searchQuery: '',
  selectedEquipmentId: EQUIPMENT_DATA[0].id,
  rentalDurationDays: 7,
  dieselLevel: 'full',
  selectedZoneId: CHENNAI_ZONES[0].id,
  bookingEquipmentId: null
};

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// DOM Initializer
document.addEventListener('DOMContentLoaded', () => {
  initHeader();
  initAuthNavbar();
  initCategoryPills();
  renderEquipmentCatalog();
  initSearchAndFilter();
  initCalculator();
  renderZones();
  renderTestimonials();
  renderFAQs();
  initModals();
  initQuickQuoteWidget();
  initRealtimeSync();

  // Listen to global auth state changes
  window.addEventListener('cer_auth_state_changed', () => {
    initAuthNavbar();
  });

  // Single global listener to close user dropdown on outside click
  document.addEventListener('click', () => {
    document.getElementById('user-dropdown-menu-list')?.classList.remove('show');
  });
});

/* ==========================================================================
   Realtime SSE Sync (Live Fleet Availability & Dispatch Status Updates)
   ========================================================================== */
function formatReturnDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function populateEquipmentDropdowns() {
  const calcSelect = document.getElementById('calc-equipment-select');
  if (calcSelect && liveEquipment.length) {
    if (!liveEquipment.some(e => e.id === state.selectedEquipmentId)) {
      state.selectedEquipmentId = liveEquipment[0].id;
    }
    calcSelect.innerHTML = liveEquipment.map(item => `
      <option value="${escapeHtml(item.id)}" ${item.id === state.selectedEquipmentId ? 'selected' : ''}>
        ${escapeHtml(item.shortName)} - ₹${Number(item.dailyRate).toLocaleString('en-IN')}/day
      </option>
    `).join('');
  }

  const heroSelect = document.getElementById('hero-quick-equip');
  if (heroSelect && liveEquipment.length) {
    const prev = heroSelect.value;
    heroSelect.innerHTML = liveEquipment.map(e => `
      <option value="${escapeHtml(e.id)}" ${e.id === prev ? 'selected' : ''}>${escapeHtml(e.shortName)} (₹${Number(e.dailyRate).toLocaleString('en-IN')}/d)</option>
    `).join('');
  }
}

function replaceFleet(equipmentList) {
  if (!Array.isArray(equipmentList) || equipmentList.length === 0) return;
  liveEquipment = equipmentList;
  populateEquipmentDropdowns();
  renderEquipmentCatalog();
  updateCalculatorResults();
}

function applyEquipmentStatuses(statuses) {
  if (!statuses || typeof statuses !== 'object') return;
  let changed = false;
  liveEquipment.forEach(item => {
    const live = statuses[item.id];
    if (live && typeof live.available === 'boolean') {
      if (item.available !== live.available || item.expectedReturnDate !== (live.expectedReturnDate || '')) changed = true;
      item.available = live.available;
      item.expectedReturnDate = live.expectedReturnDate || '';
    }
  });
  if (changed) {
    renderEquipmentCatalog();
  }
}

function initRealtimeSync() {
  const bannerStatus = document.getElementById('realtime-banner-status');

  fetch('/api/equipment')
    .then(r => r.ok ? r.json() : null)
    .then(data => {
      if (Array.isArray(data?.equipment) && data.equipment.length) replaceFleet(data.equipment);
      if (data?.statuses) applyEquipmentStatuses(data.statuses);
    })
    .catch(() => {});

  if (typeof EventSource === 'undefined') return;

  const token = authService.getToken();
  const es = new EventSource(token ? `/api/realtime/events?token=${encodeURIComponent(token)}` : '/api/realtime/events');

  es.addEventListener('connected', (e) => {
    if (bannerStatus) bannerStatus.textContent = 'Live Realtime Active';
    try {
      const payload = JSON.parse(e.data);
      if (Array.isArray(payload.equipment) && payload.equipment.length) replaceFleet(payload.equipment);
      if (payload.statuses) applyEquipmentStatuses(payload.statuses);
    } catch {}
  });

  es.addEventListener('fleet_changed', (e) => {
    try {
      const payload = JSON.parse(e.data);
      if (Array.isArray(payload.equipment)) {
        replaceFleet(payload.equipment);
      }
    } catch {}
  });

  es.addEventListener('equipment_updated', (e) => {
    try {
      const itemStatus = JSON.parse(e.data);
      const target = liveEquipment.find(eq => eq.id === itemStatus.id);
      if (target && typeof itemStatus.available === 'boolean') {
        target.available = itemStatus.available;
        target.expectedReturnDate = itemStatus.expectedReturnDate || '';
        renderEquipmentCatalog();
        const ret = !target.available && target.expectedReturnDate ? ` (Back ${formatReturnDate(target.expectedReturnDate)})` : '';
        showToast(`${target.shortName} is now ${target.available ? 'Ready to Dispatch' : 'Currently On Site' + ret}`);
      }
    } catch {}
  });

  es.addEventListener('booking_updated', (e) => {
    try {
      const payload = JSON.parse(e.data);
      const user = authService.getCurrentUser();
      if (user) {
        showToast(`Live Dispatch Update: ${payload.id} is now "${payload.status}"`);
        const dashModal = document.getElementById('customer-dashboard-modal');
        if (dashModal?.classList.contains('active')) {
          openCustomerDashboard();
        }
      }
    } catch {}
  });

  es.addEventListener('booking_created', (e) => {
    try {
      const payload = JSON.parse(e.data);
      const user = authService.getCurrentUser();
      if (user) {
        const dashModal = document.getElementById('customer-dashboard-modal');
        if (dashModal?.classList.contains('active')) {
          openCustomerDashboard();
        }
      }
    } catch {}
  });

  es.onerror = () => {
    if (bannerStatus) bannerStatus.textContent = 'Active Now';
  };
}

/* ==========================================================================
   Authentication & User Profile Header
   ========================================================================== */
function initAuthNavbar() {
  const container = document.getElementById('auth-nav-action-container');
  const mobileAuthItem = document.getElementById('mobile-auth-nav-item');
  if (!container) return;

  const user = authService.getCurrentUser();
  if (mobileAuthItem) {
    mobileAuthItem.style.display = user ? 'none' : '';
  }

  if (user) {
    const safeName = escapeHtml(user.name);
    const safeFirst = escapeHtml((user.name || 'User').split(' ')[0]);
    const safeEmail = escapeHtml(user.email);
    const safeCompany = escapeHtml(user.company);

    container.innerHTML = `
      <div class="user-profile-menu">
        <button class="user-profile-btn" id="user-menu-toggle-btn" type="button">
          <img src="${escapeHtml(user.avatar || 'assets/images/logo.jpg')}" alt="${safeName}" class="user-avatar-img" />
          <span class="user-profile-name">${safeFirst}</span>
          <i class="fa-solid fa-chevron-down" style="font-size: 0.72rem; color: var(--accent-yellow);"></i>
        </button>

        <div class="user-dropdown-menu" id="user-dropdown-menu-list">
          <div class="dropdown-user-info">
            <div class="dropdown-user-name">${safeName}</div>
            <div class="dropdown-user-email">${safeEmail}</div>
            ${user.company ? `<div style="font-size: 0.7rem; color: var(--accent-yellow); margin-top: 2px;">${safeCompany}</div>` : ''}
          </div>
          ${user.role === 'admin' ? `
          <a href="admin.html" class="dropdown-item">
            <i class="fa-solid fa-satellite-dish" style="color: var(--accent-yellow);"></i> Admin Dispatch Console
          </a>` : `
          <a href="javascript:void(0)" class="dropdown-item" id="open-dash-btn">
            <i class="fa-solid fa-gauge-high" style="color: var(--accent-yellow);"></i> My Rentals Dashboard
          </a>`}
          <a href="#calculator" class="dropdown-item">
            <i class="fa-solid fa-calculator" style="color: var(--primary);"></i> Request Machine Quote
          </a>
          <a href="javascript:void(0)" class="dropdown-item danger" id="user-logout-btn">
            <i class="fa-solid fa-right-from-bracket"></i> Sign Out
          </a>
        </div>
      </div>
    `;

    const toggleBtn = document.getElementById('user-menu-toggle-btn');
    const menuList = document.getElementById('user-dropdown-menu-list');
    const openDashBtn = document.getElementById('open-dash-btn');
    const logoutBtn = document.getElementById('user-logout-btn');

    if (toggleBtn && menuList) {
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        menuList.classList.toggle('show');
      });
    }

    if (openDashBtn) {
      openDashBtn.addEventListener('click', () => {
        menuList?.classList.remove('show');
        openCustomerDashboard();
      });
    }

    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        authService.logout();
        showToast('You have been signed out.');
      });
    }
  } else {
    container.innerHTML = `
      <a href="login.html" class="btn btn-outline" style="padding: 0.55rem 1rem;">
        <i class="fa-solid fa-user"></i> Sign In / Register
      </a>
    `;
  }
}

/* ==========================================================================
   Customer Portal Dashboard Drawer
   ========================================================================== */
async function openCustomerDashboard() {
  const user = authService.getCurrentUser();
  if (!user) {
    window.location.href = 'login.html';
    return;
  }

  const modal = document.getElementById('customer-dashboard-modal');
  const nameDisplay = document.getElementById('dash-modal-user-name');
  const emailDisplay = document.getElementById('dash-modal-user-email');
  const body = document.getElementById('dash-modal-body');

  if (!modal || !body) return;

  nameDisplay.textContent = user.name || 'Contractor Portal';
  emailDisplay.textContent = `${user.email || ''} • ${user.phone || ''}`;
  body.innerHTML = `
    <div style="text-align: center; padding: 3rem 1rem; color: var(--text-secondary);">
      <i class="fa-solid fa-spinner fa-spin" style="font-size: 1.75rem; color: var(--primary); margin-bottom: 0.75rem;"></i>
      <p>Loading your rental history...</p>
    </div>
  `;
  modal.classList.add('active');

  const bookings = await authService.getUserBookings(user.id);
  const activeBookings = bookings.filter(b => !['Completed', 'Cancelled'].includes(b.status));

  const bookingsHtml = bookings.length > 0 ? bookings.map(b => `
    <div class="booking-item-card">
      <div>
        <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem;">
          <span class="badge ${b.status === 'Active on Site' ? 'badge-green' : b.status === 'Completed' ? 'badge-blue' : 'badge-yellow'}">
            ${escapeHtml(b.status)}
          </span>
          <span style="font-family: var(--font-mono); font-size: 0.78rem; color: var(--text-muted);">${escapeHtml(b.id)}</span>
        </div>
        <h4 class="booking-item-title">${escapeHtml(b.equipmentName)}</h4>
        <div class="booking-item-meta">
          <i class="fa-solid fa-location-dot" style="color: var(--primary);"></i> ${escapeHtml(b.zone)} • 
          <i class="fa-solid fa-clock"></i> ${Number(b.durationDays) || 1} Days • 
          <i class="fa-solid fa-user-shield"></i> Operator Included •
          <i class="fa-solid fa-gas-pump"></i> Diesel: ${b.dieselLevel === 'half' ? 'Half (50%)' : 'Full (100%)'}
          ${b.endDate ? ` • <i class="fa-solid fa-calendar-check" style="color: var(--accent-yellow);"></i> Return: ${escapeHtml(b.endDate)}` : ''}
        </div>
      </div>
      <div style="text-align: right;">
        <div style="font-family: var(--font-heading); font-size: 1.15rem; font-weight: 800; color: var(--accent-yellow);">
          ₹${(Number(b.totalAmount) || 0).toLocaleString('en-IN')}
        </div>
        <div style="display: flex; gap: 0.4rem; justify-content: flex-end; flex-wrap: wrap; margin-top: 0.35rem;">
          <a class="btn btn-outline btn-sm" style="font-size: 0.75rem; padding: 0.3rem 0.6rem;" href="invoice.html?id=${encodeURIComponent(b.id)}" target="_blank" rel="noopener">
            <i class="fa-solid fa-file-invoice"></i> Quotation
          </a>
          ${b.status === 'Under Dispatch Review' ? `
          <button type="button" class="btn btn-outline btn-sm cancel-booking-btn" data-id="${escapeHtml(b.id)}" style="font-size: 0.75rem; padding: 0.3rem 0.6rem; color: #F87171;">
            <i class="fa-solid fa-xmark"></i> Cancel
          </button>` : ''}
        </div>
        <button class="btn btn-outline btn-sm" style="margin-top: 0.35rem; font-size: 0.75rem; padding: 0.3rem 0.6rem;" onclick="window.open('https://wa.me/919750777577?text=${encodeURIComponent('Hello MARS Equipment\'s Chennai, I have an inquiry regarding Booking ID ' + (b.id || ''))}', '_blank')">
          <i class="fa-brands fa-whatsapp"></i> Live Support
        </button>
      </div>
    </div>
  `).join('') : `
    <div style="text-align: center; padding: 3rem 1rem; background: rgba(10, 22, 38, 0.5); border-radius: var(--radius-sm); border: 1px dashed var(--border-medium);">
      <i class="fa-solid fa-truck-ramp-box" style="font-size: 2.5rem; color: var(--primary); margin-bottom: 1rem;"></i>
      <h4 style="font-size: 1.1rem; margin-bottom: 0.4rem;">No Active Equipment Hires</h4>
      <p style="font-size: 0.85rem; color: var(--text-secondary); margin-bottom: 1.25rem;">You haven't rented any machines yet. Explore our 150+ fleet inventory.</p>
      <a href="#catalog" class="btn btn-primary" onclick="document.getElementById('customer-dashboard-modal').classList.remove('active')">
        Browse Equipment Catalog
      </a>
    </div>
  `;

  const memberSince = user.createdAt ? new Date(user.createdAt).toLocaleDateString() : 'Active Member';

  body.innerHTML = `
    <!-- Stats Row -->
    <div class="dashboard-stats-grid">
      <div class="dash-stat-card">
        <div class="dash-stat-num">${activeBookings.length}</div>
        <div class="dash-stat-lbl">Active / Pending Rentals</div>
      </div>
      <div class="dash-stat-card">
        <div class="dash-stat-num">${bookings.length}</div>
        <div class="dash-stat-lbl">Total Rental Bookings</div>
      </div>
      <div class="dash-stat-card">
        <div class="dash-stat-num" style="color: var(--accent-green);">18% ITC</div>
        <div class="dash-stat-lbl">GST Invoice Claim Ready</div>
      </div>
    </div>

    <!-- Company Details Card -->
    <div style="background: rgba(10, 22, 38, 0.7); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 1.25rem; margin-bottom: 1.5rem;">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
        <h4 style="font-size: 0.95rem; font-weight: 700; color: #FFFFFF;"><i class="fa-solid fa-building" style="color: var(--accent-yellow);"></i> Registered Contractor Profile</h4>
        <span class="badge badge-green"><i class="fa-solid fa-circle-check"></i> Verified Contractor</span>
      </div>
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.75rem; font-size: 0.85rem;">
        <div><span style="color: var(--text-muted);">Company:</span> <strong style="color: #FFFFFF;">${escapeHtml(user.company) || 'Individual Contractor'}</strong></div>
        <div><span style="color: var(--text-muted);">GSTIN:</span> <strong style="color: #FFFFFF;">${escapeHtml(user.gstin) || 'Unregistered / Consumer'}</strong></div>
        <div><span style="color: var(--text-muted);">Registered Phone:</span> <strong style="color: #FFFFFF;">${escapeHtml(user.phone)}</strong></div>
        <div><span style="color: var(--text-muted);">Member Since:</span> <strong style="color: #FFFFFF;">${escapeHtml(memberSince)}</strong></div>
      </div>
    </div>

    <!-- Bookings List Header -->
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
      <h4 style="font-size: 1.05rem; font-weight: 700; color: #FFFFFF;"><i class="fa-solid fa-list-check" style="color: var(--primary);"></i> Your Equipment Hire History</h4>
      <a href="#calculator" class="btn btn-outline btn-sm" onclick="document.getElementById('customer-dashboard-modal').classList.remove('active')">
        <i class="fa-solid fa-plus"></i> Hire New Machine
      </a>
    </div>

    <div class="dashboard-bookings-list">
      ${bookingsHtml}
    </div>

    <!-- Account Settings -->
    <div style="margin-top: 2rem; background: rgba(10, 22, 38, 0.7); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 1.25rem;">
      <h4 style="font-size: 1.05rem; font-weight: 700; color: #FFFFFF; margin-bottom: 1rem;"><i class="fa-solid fa-user-gear" style="color: var(--primary);"></i> Account Settings</h4>

      <form id="profile-form" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.85rem; margin-bottom: 0.5rem;">
        <div><label class="form-label">Full Name</label><input type="text" id="pf-name" class="form-control" required minlength="2" value="${escapeHtml(user.name)}" /></div>
        <div><label class="form-label">Company</label><input type="text" id="pf-company" class="form-control" value="${escapeHtml(user.company)}" /></div>
        <div><label class="form-label">GSTIN</label><input type="text" id="pf-gstin" class="form-control" maxlength="15" value="${escapeHtml(user.gstin)}" /></div>
        <div style="grid-column: 1 / -1; display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap;">
          <button type="submit" class="btn btn-primary btn-sm"><i class="fa-solid fa-floppy-disk"></i> Save Profile</button>
          <span id="pf-msg" style="font-size: 0.82rem;"></span>
        </div>
      </form>

      <hr style="border: none; border-top: 1px solid var(--border-subtle); margin: 1.25rem 0;" />

      <form id="password-form" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 0.85rem;">
        <div><label class="form-label">Current Password</label><input type="password" id="pw-current" class="form-control" required autocomplete="current-password" /></div>
        <div><label class="form-label">New Password (8+ chars, letters & numbers)</label><input type="password" id="pw-new" class="form-control" required minlength="8" autocomplete="new-password" /></div>
        <div style="grid-column: 1 / -1; display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap;">
          <button type="submit" class="btn btn-outline btn-sm"><i class="fa-solid fa-key"></i> Change Password</button>
          <span id="pw-msg" style="font-size: 0.82rem;"></span>
        </div>
      </form>
    </div>
  `;

  attachDashboardHandlers(body);
}

function setInlineMsg(el, text, ok) {
  if (!el) return;
  el.textContent = text;
  el.style.color = ok ? '#6EE7B7' : '#FCA5A5';
}

function attachDashboardHandlers(body) {
  body.querySelectorAll('.cancel-booking-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('Cancel this booking request?')) return;
      btn.disabled = true;
      const res = await authService.cancelBooking(btn.dataset.id);
      if (!res.success) {
        btn.disabled = false;
        showToast(res.message);
        return;
      }
      showToast('Booking cancelled.');
      openCustomerDashboard();
    });
  });

  body.querySelector('#profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = body.querySelector('#pf-msg');
    const res = await authService.updateProfile({
      name: body.querySelector('#pf-name').value,
      company: body.querySelector('#pf-company').value,
      gstin: body.querySelector('#pf-gstin').value
    });
    setInlineMsg(msg, res.success ? 'Profile saved.' : res.message, res.success);
    if (res.success) document.getElementById('dash-modal-user-name').textContent = res.user.name;
  });

  body.querySelector('#password-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = body.querySelector('#pw-msg');
    const res = await authService.changePassword({
      currentPassword: body.querySelector('#pw-current').value,
      newPassword: body.querySelector('#pw-new').value
    });
    setInlineMsg(msg, res.success ? res.message : res.message, res.success);
    if (res.success) e.target.reset();
  });
}

/* ==========================================================================
   Header & Mobile Navigation
   ========================================================================== */
function initHeader() {
  const header = document.querySelector('.site-header');
  const mobileToggle = document.querySelector('.mobile-toggle');
  const navMenu = document.querySelector('.nav-menu');

  window.addEventListener('scroll', () => {
    if (window.scrollY > 40) {
      header.classList.add('scrolled');
    } else {
      header.classList.remove('scrolled');
    }
  });

  if (mobileToggle && navMenu) {
    mobileToggle.addEventListener('click', () => {
      navMenu.classList.toggle('mobile-open');
      const icon = mobileToggle.querySelector('i');
      if (icon) {
        icon.classList.toggle('fa-bars');
        icon.classList.toggle('fa-xmark');
      }
    });

    // Close mobile nav when clicking a nav link
    navMenu.querySelectorAll('.nav-link').forEach(link => {
      link.addEventListener('click', () => {
        navMenu.classList.remove('mobile-open');
        const icon = mobileToggle.querySelector('i');
        if (icon) {
          icon.classList.add('fa-bars');
          icon.classList.remove('fa-xmark');
        }
      });
    });
  }
}

/* ==========================================================================
   Category Filter Tabs
   ========================================================================== */
function initCategoryPills() {
  const container = document.getElementById('category-pills-container');
  if (!container) return;

  container.innerHTML = EQUIPMENT_CATEGORIES.map(cat => `
    <button class="category-pill ${cat.id === state.activeCategory ? 'active' : ''}" data-category="${cat.id}">
      <i class="fa-solid ${cat.icon}"></i>
      <span>${cat.name}</span>
    </button>
  `).join('');

  container.querySelectorAll('.category-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      container.querySelectorAll('.category-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeCategory = btn.dataset.category;
      renderEquipmentCatalog();
    });
  });
}

/* ==========================================================================
   Equipment Search & Filter
   ========================================================================== */
function initSearchAndFilter() {
  const searchInput = document.getElementById('catalog-search-input');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value.toLowerCase().trim();
      renderEquipmentCatalog();
    });
  }
}

/* ==========================================================================
   Equipment Catalog Renderer
   ========================================================================== */
function renderEquipmentCatalog() {
  const grid = document.getElementById('equipment-grid');
  const countDisplay = document.getElementById('catalog-results-count');
  if (!grid) return;

  let filtered = liveEquipment.filter(item => {
    const matchesCategory = state.activeCategory === 'all' || item.category === state.activeCategory;
    const matchesSearch = !state.searchQuery ||
      (item.name || '').toLowerCase().includes(state.searchQuery) ||
      (item.shortName || '').toLowerCase().includes(state.searchQuery) ||
      (item.capacity || '').toLowerCase().includes(state.searchQuery) ||
      (item.idealFor || '').toLowerCase().includes(state.searchQuery);

    return matchesCategory && matchesSearch;
  });

  if (countDisplay) {
    countDisplay.textContent = `Showing ${filtered.length} equipment units available in Chennai`;
  }

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 4rem 1rem; background: var(--bg-card); border-radius: var(--radius-md); border: 1px dashed var(--border-medium);">
        <i class="fa-solid fa-triangle-exclamation" style="font-size: 2.5rem; color: var(--primary); margin-bottom: 1rem;"></i>
        <h3 style="font-size: 1.3rem; margin-bottom: 0.5rem;">No Equipment Found</h3>
        <p style="color: var(--text-secondary); margin-bottom: 1.5rem;">We couldn't find any machines matching "${escapeHtml(state.searchQuery)}". Contact our 24/7 desk for custom equipment sourcing.</p>
        <button class="btn btn-primary" onclick="window.open('https://wa.me/919750777577?text=Hi%20MARS%20Equipment%27s%20Chennai%2C%20I%20am%20looking%20for%20specialized%20equipment%20rental', '_blank')">
          <i class="fa-brands fa-whatsapp"></i> Inquire Custom Equipment
        </button>
      </div>
    `;
    return;
  }

  grid.innerHTML = filtered.map(item => `
    <div class="equipment-card" data-id="${escapeHtml(item.id)}">
      <div class="card-image-wrap">
        <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" loading="lazy" />
        <span class="badge badge-yellow card-badge-top">${escapeHtml(item.badge)}</span>
        <div class="card-status-badge ${item.available === false ? 'status-busy' : ''}">
          <span class="pulse-dot ${item.available === false ? 'busy-dot' : ''}"></span> ${item.available === false
            ? (item.expectedReturnDate ? `On Site • Back ${escapeHtml(formatReturnDate(item.expectedReturnDate))}` : 'Currently On Site')
            : 'Ready to Dispatch'}
        </div>
      </div>
      <div class="card-body">
        <div class="card-cat-rating">
          <span class="card-category-tag">${item.categoryLabel}</span>
          <div class="card-rating">
            <i class="fa-solid fa-star"></i>
            <span>${item.rating}</span>
            <span style="color: var(--text-muted); font-size: 0.75rem;">(${item.reviewsCount})</span>
          </div>
        </div>
        <h3 class="card-title">${item.name}</h3>
        <div class="card-capacity-chip">
          <i class="fa-solid fa-gears" style="color: var(--primary);"></i>
          <span>${item.capacity}</span>
        </div>
        
        <div class="card-specs-mini">
          <div class="mini-spec-item">
            <span class="mini-spec-k">Fuel / Power:</span>
            <span class="mini-spec-v">${item.fuelType.split('/')[0]}</span>
          </div>
          <div class="mini-spec-item">
            <span class="mini-spec-k">Operator:</span>
            <span class="mini-spec-v" style="color: #6EE7B7;">Always Included</span>
          </div>
        </div>

        <div class="card-pricing-bar">
          <div>
            <div class="pricing-unit">Daily Rate (+18% GST)</div>
            <div class="pricing-amount">₹${item.dailyRate.toLocaleString('en-IN')}<span class="pricing-unit"> / day</span></div>
            <div class="pricing-deposit">Deposit: <strong>₹${(item.deposit || 0).toLocaleString('en-IN')}</strong></div>
          </div>
          <div style="text-align: right;">
            <div class="pricing-deposit">Weekly: <strong>₹${(item.weeklyRate || item.dailyRate * 6).toLocaleString('en-IN')}</strong></div>
            <div class="pricing-deposit">Monthly: <strong>₹${item.monthlyRate.toLocaleString('en-IN')}</strong></div>
            <div class="pricing-deposit" style="color: #34D399; font-weight: 600;">100% Advance</div>
          </div>
        </div>

        <div class="card-actions-row">
          <button class="btn btn-outline btn-sm view-specs-btn" data-id="${item.id}">
            <i class="fa-solid fa-circle-info"></i> Full Specs
          </button>
          <button class="btn btn-primary btn-sm book-now-btn" data-id="${item.id}">
            <i class="fa-solid fa-calendar-check"></i> Book / Quote
          </button>
        </div>
      </div>
    </div>
  `).join('');

  // Attach event listeners to card buttons
  grid.querySelectorAll('.view-specs-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = e.currentTarget.dataset.id;
      openSpecsModal(id);
    });
  });

  grid.querySelectorAll('.book-now-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const id = e.currentTarget.dataset.id;
      openBookingModal(id);
    });
  });
}

/* ==========================================================================
   Interactive Rental Cost Calculator
   ========================================================================== */
function initCalculator() {
  const equipSelect = document.getElementById('calc-equipment-select');
  const zoneSelect = document.getElementById('calc-zone-select');
  const durationSlider = document.getElementById('calc-duration-slider');
  const durationDisplay = document.getElementById('calc-duration-display');
  const dieselSelect = document.getElementById('calc-diesel-select');
  const whatsappCalcBtn = document.getElementById('calc-whatsapp-btn');
  const bookCalcBtn = document.getElementById('calc-book-modal-btn');

  if (!equipSelect || !durationSlider) return;

  // Populate equipment dropdown
  populateEquipmentDropdowns();

  // Populate zones dropdown
  if (zoneSelect) {
    zoneSelect.innerHTML = CHENNAI_ZONES.map(z => `
      <option value="${z.id}" ${z.id === state.selectedZoneId ? 'selected' : ''}>
        ${z.name} (${z.time} dispatch) - ₹${z.transport.toLocaleString('en-IN')}
      </option>
    `).join('');
  }

  // Event Listeners
  equipSelect.addEventListener('change', (e) => {
    state.selectedEquipmentId = e.target.value;
    updateCalculatorResults();
  });

  if (zoneSelect) {
    zoneSelect.addEventListener('change', (e) => {
      state.selectedZoneId = e.target.value;
      updateCalculatorResults();
    });
  }

  durationSlider.addEventListener('input', (e) => {
    state.rentalDurationDays = parseInt(e.target.value, 10);
    if (durationDisplay) {
      durationDisplay.textContent = `${state.rentalDurationDays} ${state.rentalDurationDays === 1 ? 'Day' : 'Days'}`;
    }
    updateCalculatorResults();
  });

  if (dieselSelect) {
    dieselSelect.addEventListener('change', (e) => {
      state.dieselLevel = e.target.value === 'half' ? 'half' : 'full';
      updateCalculatorResults();
    });
  }

  if (whatsappCalcBtn) {
    whatsappCalcBtn.addEventListener('click', () => {
      sendCalculatorToWhatsApp();
    });
  }

  if (bookCalcBtn) {
    bookCalcBtn.addEventListener('click', () => {
      openBookingModal(state.selectedEquipmentId, state.rentalDurationDays, state.selectedZoneId, state.dieselLevel);
    });
  }

  // Initial calculation
  updateCalculatorResults();
}

function updateCalculatorResults() {
  const equip = liveEquipment.find(i => i.id === state.selectedEquipmentId) || liveEquipment[0];
  const zone = CHENNAI_ZONES.find(z => z.id === state.selectedZoneId) || CHENNAI_ZONES[0];
  const {
    discountPercent,
    discountNote,
    rawEquipmentCost,
    discountAmount,
    dieselLabel,
    transportCost,
    gst,
    grandTotal,
    deposit,
    advancePayable
  } = calculateRentalCost(equip, zone, state.rentalDurationDays, state.dieselLevel);

  // Update DOM elements
  const elName = document.getElementById('calc-summary-equip-name');
  const elCat = document.getElementById('calc-summary-equip-cat');
  const elBase = document.getElementById('calc-summary-base-rate');
  const elDiscount = document.getElementById('calc-summary-discount');
  const elDiesel = document.getElementById('calc-summary-diesel');
  const elTransport = document.getElementById('calc-summary-transport');
  const elGst = document.getElementById('calc-summary-gst');
  const elDeposit = document.getElementById('calc-summary-deposit');
  const elTotal = document.getElementById('calc-summary-total-price');
  const elAdvance = document.getElementById('calc-summary-advance-total');

  if (elName) elName.textContent = equip.name;
  if (elCat) elCat.textContent = `${equip.categoryLabel} • ${discountNote}`;
  if (elBase) elBase.textContent = `₹${rawEquipmentCost.toLocaleString('en-IN')}`;

  if (elDiscount) {
    if (discountPercent > 0) {
      elDiscount.innerHTML = `<span style="color: #34D399;">- ₹${discountAmount.toLocaleString('en-IN')} (${discountPercent}% off)</span>`;
      elDiscount.parentElement.style.display = 'flex';
    } else {
      elDiscount.parentElement.style.display = 'none';
    }
  }

  if (elDiesel) elDiesel.textContent = dieselLabel;
  if (elTransport) elTransport.textContent = `₹${transportCost.toLocaleString('en-IN')} (${zone.name})`;
  if (elGst) elGst.textContent = `₹${gst.toLocaleString('en-IN')}`;
  if (elDeposit) elDeposit.textContent = `₹${deposit.toLocaleString('en-IN')} (100% Refundable)`;
  if (elTotal) elTotal.textContent = `₹${grandTotal.toLocaleString('en-IN')}`;
  if (elAdvance) elAdvance.textContent = `₹${advancePayable.toLocaleString('en-IN')}`;
}

function sendCalculatorToWhatsApp() {
  const equip = liveEquipment.find(i => i.id === state.selectedEquipmentId) || liveEquipment[0];
  const zone = CHENNAI_ZONES.find(z => z.id === state.selectedZoneId) || CHENNAI_ZONES[0];
  const calc = calculateRentalCost(equip, zone, state.rentalDurationDays, state.dieselLevel);
  const currentUser = authService.getCurrentUser();

  const message = `Hello MARS Equipment's Chennai! 🚜
• *Client Name:* ${currentUser ? currentUser.name : 'Contractor / Builder'}
• *Equipment:* ${equip.name}
• *Rental Duration:* ${calc.days} Days
• *Delivery Zone:* ${zone.name}
• *Operator:* Always Included
• *Diesel Tank Level:* ${calc.dieselLabel}
• *Rental Total (Inc. 18% GST):* ₹${calc.grandTotal.toLocaleString('en-IN')}
• *Refundable Deposit:* ₹${calc.deposit.toLocaleString('en-IN')}
• *100% Advance Payable:* ₹${calc.advancePayable.toLocaleString('en-IN')}

Please confirm availability and dispatch schedule. Thank you!`;

  const encoded = encodeURIComponent(message);
  window.open(`https://wa.me/919750777577?text=${encoded}`, '_blank');
}

/* ==========================================================================
   Hero Quick Booking Widget
   ========================================================================== */
function initQuickQuoteWidget() {
  const equipSelect = document.getElementById('hero-quick-equip');
  const zoneSelect = document.getElementById('hero-quick-zone');
  const quickForm = document.getElementById('hero-quick-form');

  if (equipSelect) {
    equipSelect.innerHTML = liveEquipment.map(e => `
      <option value="${escapeHtml(e.id)}">${escapeHtml(e.shortName)} (₹${Number(e.dailyRate).toLocaleString('en-IN')}/d)</option>
    `).join('');
  }

  if (zoneSelect) {
    zoneSelect.innerHTML = CHENNAI_ZONES.map(z => `
      <option value="${z.id}">${z.name}</option>
    `).join('');
  }

  if (quickForm) {
    quickForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const selectedId = equipSelect.value;
      const selectedZone = zoneSelect ? zoneSelect.value : state.selectedZoneId;
      const duration = document.getElementById('hero-quick-duration')?.value || 3;
      openBookingModal(selectedId, parseInt(duration, 10), selectedZone, state.dieselLevel);
    });
  }
}

/* ==========================================================================
   Chennai Zones Renderer
   ========================================================================== */
function renderZones() {
  const container = document.getElementById('chennai-zones-grid');
  if (!container) return;

  container.innerHTML = CHENNAI_ZONES.map(zone => `
    <div class="zone-card" style="cursor: pointer;" onclick="selectZoneForCalc('${zone.id}')">
      <div class="zone-header">
        <h4 class="zone-name">${zone.name}</h4>
        <span class="zone-time-badge"><i class="fa-solid fa-truck-fast"></i> ${zone.time}</span>
      </div>
      <p class="zone-details">Express mobilization from nearest yard. Flat mobilization base: ₹${zone.transport.toLocaleString('en-IN')}.</p>
      <div style="margin-top: auto; display: flex; justify-content: space-between; align-items: center; font-size: 0.82rem; color: var(--accent-yellow);">
        <span><i class="fa-solid fa-location-dot"></i> Check Coverage</span>
        <i class="fa-solid fa-arrow-right"></i>
      </div>
    </div>
  `).join('');
}

window.selectZoneForCalc = function(zoneId) {
  state.selectedZoneId = zoneId;
  const zoneSelect = document.getElementById('calc-zone-select');
  if (zoneSelect) {
    zoneSelect.value = zoneId;
    updateCalculatorResults();
  }
  const calcSection = document.getElementById('calculator');
  if (calcSection) {
    calcSection.scrollIntoView({ behavior: 'smooth' });
    showToast(`Zone selected: ${CHENNAI_ZONES.find(z => z.id === zoneId)?.name}`);
  }
};

/* ==========================================================================
   Testimonials Renderer
   ========================================================================== */
function renderTestimonials() {
  const grid = document.getElementById('testimonials-grid');
  if (!grid) return;

  grid.innerHTML = TESTIMONIALS.map(t => `
    <div class="testimonial-card">
      <div style="display: flex; gap: 0.3rem; color: #FFD54F; font-size: 0.9rem; margin-bottom: 0.5rem;">
        ${'<i class="fa-solid fa-star"></i>'.repeat(t.rating)}
      </div>
      <p class="testimonial-quote">"${t.content}"</p>
      <div class="testimonial-author">
        <span class="author-name">${t.name}</span>
        <span class="author-role">${t.role} • ${t.location}</span>
        <span class="author-equipment"><i class="fa-solid fa-wrench"></i> Rented: ${t.equipment}</span>
      </div>
    </div>
  `).join('');
}

/* ==========================================================================
   FAQ Accordion Renderer & Handler
   ========================================================================== */
function renderFAQs() {
  const container = document.getElementById('faq-accordion-container');
  if (!container) return;

  container.innerHTML = FAQS.map((faq, index) => `
    <div class="faq-item ${index === 0 ? 'active' : ''}">
      <button class="faq-question-btn" type="button">
        <span>${faq.q}</span>
        <i class="fa-solid fa-chevron-down faq-icon"></i>
      </button>
      <div class="faq-answer" style="${index === 0 ? 'max-height: 250px;' : ''}">
        <div class="faq-answer-inner">${faq.a}</div>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.faq-question-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const item = btn.closest('.faq-item');
      const answer = item.querySelector('.faq-answer');
      const isActive = item.classList.contains('active');

      // Close other open items
      container.querySelectorAll('.faq-item').forEach(other => {
        if (other !== item) {
          other.classList.remove('active');
          other.querySelector('.faq-answer').style.maxHeight = null;
        }
      });

      if (!isActive) {
        item.classList.add('active');
        answer.style.maxHeight = answer.scrollHeight + 50 + 'px';
      } else {
        item.classList.remove('active');
        answer.style.maxHeight = null;
      }
    });
  });
}

/* ==========================================================================
   Modals & Interaction
   ========================================================================== */
function initModals() {
  const overlay = document.getElementById('modal-overlay');
  const dashModal = document.getElementById('customer-dashboard-modal');

  // Close on backdrop click
  [overlay, dashModal].forEach(m => {
    if (m) {
      m.addEventListener('click', (e) => {
        if (e.target === m) {
          closeAllModals();
        }
      });
    }
  });

  // Close on escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllModals();
  });
}

function closeAllModals() {
  const overlay = document.getElementById('modal-overlay');
  const dashModal = document.getElementById('customer-dashboard-modal');
  if (overlay) overlay.classList.remove('active');
  if (dashModal) dashModal.classList.remove('active');
}

function openSpecsModal(equipmentId) {
  const equip = liveEquipment.find(i => i.id === equipmentId);
  if (!equip) return;

  const overlay = document.getElementById('modal-overlay');
  const modalContent = document.getElementById('modal-dynamic-content');
  if (!overlay || !modalContent) return;

  const specsRows = Object.entries(equip.specs).map(([key, val]) => `
    <tr>
      <td>${key}</td>
      <td>${val}</td>
    </tr>
  `).join('');

  const featuresList = equip.features.map(f => `
    <li style="display: flex; align-items: center; gap: 0.6rem; margin-bottom: 0.5rem; font-size: 0.88rem; color: var(--text-secondary);">
      <i class="fa-solid fa-circle-check" style="color: var(--accent-green);"></i>
      <span>${f}</span>
    </li>
  `).join('');

  modalContent.innerHTML = `
    <div class="modal-header">
      <div>
        <span class="badge badge-yellow" style="margin-bottom: 0.4rem;">${equip.categoryLabel}</span>
        <h3 style="font-size: 1.35rem; color: #FFFFFF;">${equip.name}</h3>
      </div>
      <button class="modal-close-btn" onclick="document.getElementById('modal-overlay').classList.remove('active')">
        <i class="fa-solid fa-xmark"></i>
      </button>
    </div>
    <div class="modal-body">
      <div style="border-radius: var(--radius-md); overflow: hidden; height: 260px; margin-bottom: 1.5rem; background: #081321;">
        <img src="${equip.image}" alt="${equip.name}" style="width: 100%; height: 100%; object-fit: cover;" />
      </div>

      <h4 style="font-size: 1.05rem; margin-bottom: 0.5rem; color: #FFFFFF;">Rental Price Details</h4>
      <table class="specs-table" style="margin-bottom: 1.5rem;">
        <tbody>
          <tr><td>Daily Rate</td><td>₹${Number(equip.dailyRate).toLocaleString('en-IN')} / day (+18% GST)</td></tr>
          <tr><td>Weekly Rate (7+ Days)</td><td>₹${Number(equip.weeklyRate || equip.dailyRate * 6).toLocaleString('en-IN')} (15% Off)</td></tr>
          <tr><td>Monthly Rate (30+ Days)</td><td>₹${Number(equip.monthlyRate || equip.dailyRate * 21).toLocaleString('en-IN')} (30% Off)</td></tr>
          <tr><td>Refundable Security Deposit</td><td style="color: var(--accent-yellow);">₹${Number(equip.deposit || 0).toLocaleString('en-IN')}</td></tr>
          <tr><td>Certified Operator</td><td style="color: #6EE7B7;">Always Included with Machine</td></tr>
          <tr><td>Payment Terms</td><td style="color: var(--accent-yellow);">100% Advance Payment Prior to Dispatch</td></tr>
        </tbody>
      </table>

      <h4 style="font-size: 1.05rem; margin-bottom: 0.5rem; color: #FFFFFF;">Technical Specifications</h4>
      <table class="specs-table">
        <tbody>
          ${specsRows}
        </tbody>
      </table>

      <h4 style="font-size: 1.05rem; margin-top: 1.5rem; margin-bottom: 0.75rem; color: #FFFFFF;">Key Features & Inclusions</h4>
      <ul style="list-style: none; padding: 0; margin-bottom: 1.5rem;">
        ${featuresList}
      </ul>

      <div style="background: rgba(10, 22, 38, 0.8); border: 1px solid var(--border-subtle); padding: 1.25rem; border-radius: var(--radius-sm); margin-bottom: 1.5rem;">
        <h5 style="font-size: 0.9rem; color: var(--accent-yellow); margin-bottom: 0.25rem;">Ideal Project Applications:</h5>
        <p style="font-size: 0.85rem; color: var(--text-secondary);">${equip.idealFor}</p>
      </div>

      <div style="display: flex; gap: 1rem;">
        <button class="btn btn-outline" type="button" style="flex: 1;" onclick="document.getElementById('modal-overlay').classList.remove('active')">Close</button>
        <button class="btn btn-primary" type="button" id="specs-book-btn" style="flex: 1.5;">
          <i class="fa-solid fa-calendar-check"></i> Book This Machine
        </button>
      </div>
    </div>
  `;

  document.getElementById('specs-book-btn')?.addEventListener('click', () => {
    openBookingModal(equip.id, state.rentalDurationDays, state.selectedZoneId, state.dieselLevel);
  });

  overlay.classList.add('active');
}

function openBookingModal(equipmentId, initialDays = 7, initialZoneId = state.selectedZoneId, initialDiesel = state.dieselLevel) {
  const equip = liveEquipment.find(i => i.id === equipmentId) || liveEquipment[0];
  const overlay = document.getElementById('modal-overlay');
  const modalContent = document.getElementById('modal-dynamic-content');
  if (!overlay || !modalContent) return;

  const currentUser = authService.getCurrentUser();

  modalContent.innerHTML = `
    <div class="modal-header">
      <div>
        <span class="badge badge-orange" style="margin-bottom: 0.4rem;"><i class="fa-solid fa-bolt"></i> Fast Booking Request</span>
        <h3 style="font-size: 1.35rem; color: #FFFFFF;">Rent ${escapeHtml(equip.shortName)}</h3>
      </div>
      <button class="modal-close-btn" type="button" onclick="document.getElementById('modal-overlay').classList.remove('active')">
        <i class="fa-solid fa-xmark"></i>
      </button>
    </div>
    <div class="modal-body">
      ${currentUser ? `
        <div style="background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.3); padding: 0.75rem 1rem; border-radius: var(--radius-sm); margin-bottom: 1.25rem; font-size: 0.82rem; color: #6EE7B7; display: flex; align-items: center; justify-content: space-between;">
          <span><i class="fa-solid fa-user-check"></i> Logged in as <strong>${escapeHtml(currentUser.name)}</strong></span>
          <span style="color: var(--accent-yellow); font-size: 0.75rem;">${escapeHtml(currentUser.company) || 'Verified Account'}</span>
        </div>
      ` : `
        <div style="background: rgba(255, 199, 0, 0.1); border: 1px solid rgba(255, 199, 0, 0.3); padding: 0.75rem 1rem; border-radius: var(--radius-sm); margin-bottom: 1.25rem; font-size: 0.82rem; color: #FFD54F; display: flex; align-items: center; justify-content: space-between;">
          <span><i class="fa-solid fa-circle-info"></i> Have an account? <a href="login.html" style="text-decoration: underline; font-weight: 700;">Sign In</a> for priority dispatch</span>
        </div>
      `}

      <form id="lead-booking-form" style="display: flex; flex-direction: column; gap: 1.25rem;">
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem;">
          <div>
            <label class="form-label">Full Name *</label>
            <input type="text" id="lead-name" class="form-control" required value="${currentUser ? escapeHtml(currentUser.name) : ''}" placeholder="e.g. Ramesh Kumar" />
          </div>
          <div>
            <label class="form-label">Phone Number *</label>
            <input type="tel" id="lead-phone" class="form-control" required value="${currentUser ? escapeHtml(currentUser.phone) : ''}" placeholder="+91 97507 77577" />
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1rem;">
          <div>
            <label class="form-label">Delivery Zone (Chennai) *</label>
            <select id="lead-zone" class="form-select">
              ${CHENNAI_ZONES.map(z => `<option value="${z.id}" ${z.id === initialZoneId ? 'selected' : ''}>${escapeHtml(z.name)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="form-label">Rental Duration (Days) *</label>
            <input type="number" id="lead-days" class="form-control" min="1" max="180" value="${initialDays}" required />
          </div>
        </div>

        <div>
          <label class="form-label">Company / Site Location Details</label>
          <input type="text" id="lead-site" class="form-control" value="${currentUser ? escapeHtml(currentUser.company || '') : ''}" placeholder="e.g. Metro Construction Phase 2, Porur" />
        </div>

        <div>
          <label class="form-label"><i class="fa-solid fa-gas-pump"></i> Diesel Tank Level at Dispatch *</label>
          <select id="lead-diesel" class="form-select">
            <option value="full" ${initialDiesel !== 'half' ? 'selected' : ''}>Full Tank (100% Diesel)</option>
            <option value="half" ${initialDiesel === 'half' ? 'selected' : ''}>Half Tank (50% Diesel)</option>
          </select>
          <div style="font-size: 0.78rem; color: #6EE7B7; margin-top: 0.3rem;">
            <i class="fa-solid fa-user-shield"></i> Certified operator always comes included with every machine
          </div>
        </div>

        <div id="lead-estimate-banner" style="background: rgba(16, 36, 62, 0.85); border: 1px solid var(--border-medium); padding: 0.9rem 1rem; border-radius: var(--radius-sm); display: flex; flex-direction: column; gap: 0.4rem;">
          <div style="display: flex; justify-content: space-between; font-size: 0.82rem; color: var(--text-secondary);">
            <span>Rental + Mobilization + 18% GST:</span>
            <strong id="lead-rental-value" style="color: #FFFFFF;">₹0</strong>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 0.82rem; color: var(--text-secondary);">
            <span>Refundable Security Deposit:</span>
            <strong style="color: var(--accent-yellow);">₹${Number(equip.deposit || 0).toLocaleString('en-IN')}</strong>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--border-subtle); padding-top: 0.45rem;">
            <span style="font-size: 0.86rem; font-weight: 700; color: #FFFFFF;">100% Advance Payable:</span>
            <strong id="lead-estimate-value" style="font-family: var(--font-heading); font-size: 1.25rem; color: var(--accent-yellow);">₹0</strong>
          </div>
        </div>

        <div style="background: rgba(255, 199, 0, 0.1); border: 1px solid rgba(255, 199, 0, 0.35); padding: 1rem; border-radius: var(--radius-sm); font-size: 0.85rem; color: #FFD54F;">
          <i class="fa-solid fa-shield-halved" style="margin-right: 0.4rem;"></i>
          <strong>100% Advance Payment:</strong> Full rental amount + refundable security deposit is payable prior to site dispatch.
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1.2fr; gap: 1rem; margin-top: 0.5rem;">
          <button type="button" class="btn btn-outline" onclick="document.getElementById('modal-overlay').classList.remove('active')">Cancel</button>
          <button type="submit" class="btn btn-whatsapp">
            <i class="fa-brands fa-whatsapp"></i> Instant WhatsApp Dispatch
          </button>
        </div>
      </form>
    </div>
  `;

  overlay.classList.add('active');

  const updateModalEstimate = () => {
    const zoneId = document.getElementById('lead-zone')?.value;
    const zoneObj = CHENNAI_ZONES.find(z => z.id === zoneId) || CHENNAI_ZONES[0];
    const daysVal = parseInt(document.getElementById('lead-days')?.value, 10) || 1;
    const dieselVal = document.getElementById('lead-diesel')?.value === 'half' ? 'half' : 'full';
    const calc = calculateRentalCost(equip, zoneObj, daysVal, dieselVal);
    const rentalEl = document.getElementById('lead-rental-value');
    const estEl = document.getElementById('lead-estimate-value');
    if (rentalEl) rentalEl.textContent = `₹${calc.grandTotal.toLocaleString('en-IN')}`;
    if (estEl) estEl.textContent = `₹${calc.advancePayable.toLocaleString('en-IN')}`;
    return { zoneObj, calc, dieselVal };
  };

  updateModalEstimate();
  document.getElementById('lead-zone')?.addEventListener('change', updateModalEstimate);
  document.getElementById('lead-days')?.addEventListener('input', updateModalEstimate);
  document.getElementById('lead-diesel')?.addEventListener('change', updateModalEstimate);

  const form = document.getElementById('lead-booking-form');
  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('lead-name').value.trim();
      const phone = document.getElementById('lead-phone').value.trim();
      const site = document.getElementById('lead-site').value.trim() || 'Chennai City Site';
      const { zoneObj, calc, dieselVal } = updateModalEstimate();

      let savedBooking = null;
      let savedInquiry = null;
      if (currentUser) {
        savedBooking = await authService.addUserBooking({
          equipmentId: equip.id,
          zoneId: zoneObj.id,
          durationDays: calc.days,
          dieselLevel: dieselVal,
          site
        });
        if (savedBooking?.error) {
          showToast(savedBooking.error);
          return;
        }
      } else {
        savedInquiry = await authService.submitInquiry({
          name,
          phone,
          equipmentId: equip.id,
          zoneId: zoneObj.id,
          durationDays: calc.days,
          site,
          dieselLevel: dieselVal
        });
        if (savedInquiry?.error) savedInquiry = null; // WhatsApp below still delivers the lead
      }

      const waMessage = `*New Equipment Rental Inquiry - MARS Equipment's Chennai* 🚜
• *Client Name:* ${name}
• *Phone:* ${phone}
• *Equipment:* ${equip.name}
• *Duration:* ${calc.days} Days
• *Site / Zone:* ${zoneObj.name} (${site})
• *Operator:* Always Included
• *Diesel Tank Level:* ${calc.dieselLabel}
• *Rental Total (Inc. GST):* ₹${calc.grandTotal.toLocaleString('en-IN')}
• *Refundable Deposit:* ₹${calc.deposit.toLocaleString('en-IN')}
• *100% Advance Payable:* ₹${calc.advancePayable.toLocaleString('en-IN')}

Please confirm machine availability and 100% advance payment details.`;

      overlay.classList.remove('active');
      showToast(savedBooking
        ? 'Booking saved & dispatched in real time! Opening WhatsApp...'
        : (savedInquiry
          ? 'Inquiry sent to dispatch desk in real time! Opening WhatsApp...'
          : 'Opening WhatsApp with your dispatch request...')
      );

      setTimeout(() => {
        window.open(`https://wa.me/919750777577?text=${encodeURIComponent(waMessage)}`, '_blank');
      }, 600);
    });
  }
}

window.openBookingModal = openBookingModal;

/* ==========================================================================
   Toast Notification Helper
   ========================================================================== */
function showToast(message) {
  let container = document.querySelector('.toast-container');
  if (!container) {
    container = document.createElement('div');
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.innerHTML = `<i class="fa-solid fa-circle-check" style="color: var(--primary);"></i> <span>${message}</span>`;
  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s ease';
    setTimeout(() => toast.remove(), 300);
  }, 3500);
}
