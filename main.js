import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail, setPersistence, browserLocalPersistence, browserSessionPersistence } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getDatabase, ref, set, get, push, update, remove, onValue, serverTimestamp, query, orderByChild, equalTo } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyDDQfDV7LOVoOXOl3Q-UTpndHpxQmis26E",
  authDomain: "passcode-4be34.firebaseapp.com",
  databaseURL: "https://passcode-4be34-default-rtdb.firebaseio.com",
  projectId: "passcode-4be34",
  storageBucket: "passcode-4be34.firebasestorage.app",
  messagingSenderId: "189198673584",
  appId: "1:189198673584:web:74ce5a109bf71292dbbd75",
  measurementId: "G-Y400WPNE0Y"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

// Cloudinary config
const CLOUD_NAME = "dxvgxhmjc";
const UPLOAD_PRESET = "ml_default"; // Use unsigned preset; if unavailable, use signed

// Active listeners for cleanup
let activeListeners = [];

// Current state
let currentUser = null;
let currentUserData = null;
let qrScanner = null;
let currentSecurityAssignmentId = null;

// ================ UTILITY FUNCTIONS ================

window.showToast = function(msg, type = 'info') {
  const c = document.getElementById('toast-container');
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  const icon = type === 'success' ? 'fa-check-circle' : type === 'error' ? 'fa-times-circle' : 'fa-info-circle';
  t.innerHTML = `<i class="fas ${icon}" style="color:${type==='success'?'var(--green)':type==='error'?'var(--red)':'var(--accent)'}"></i><span>${msg}</span>`;
  c.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}

window.showLoading = () => document.getElementById('loading-overlay').classList.remove('hidden');
window.hideLoading = () => document.getElementById('loading-overlay').classList.add('hidden');

window.showPage = function(name) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${name}`).classList.add('active');
}

window.openModal = function(id) { document.getElementById(id).classList.add('open'); }
window.closeModal = function(id) { document.getElementById(id).classList.remove('open'); }

window.toggleUserMenu = function() {
  document.getElementById('user-menu').classList.toggle('open');
}
document.addEventListener('click', e => {
  if (!e.target.closest('.user-menu-wrap')) document.getElementById('user-menu').classList.remove('open');
});

window.toggleSidebar = function() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebar-overlay').classList.toggle('open');
}

function setNavItem(view) {
  document.querySelectorAll('.nav-item').forEach(i => i.classList.remove('active'));
  const target = document.querySelector(`.nav-item[data-view="${view}"]`);
  if (target) target.classList.add('active');
}

window.navigateTo = function(view) {
  // hide all views
  document.querySelectorAll('.view').forEach(v => v.style.display = 'none');
  const el = document.getElementById(`view-${view}`);
  if (el) el.style.display = 'block';
  setNavItem(view);
  document.getElementById('user-menu').classList.remove('open');
  // Close sidebar on mobile
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebar-overlay').classList.remove('open');
  // Load data for view
  if (view === 'dashboard') loadDashboard();
  else if (view === 'events') loadEvents();
  else if (view === 'office') loadOffice();
  else if (view === 'invitations') loadInvitations();
  else if (view === 'notifications') loadNotifications();
  else if (view === 'profile') loadProfile();
  else if (view === 'security') loadSecurityDashboard();
  else if (view === 'admin') loadAdmin();
}

function generatePasscode() {
  const n = Math.floor(100000 + Math.random() * 900000);
  return `PASS-${n}`;
}

function timeAgo(ts) {
  if (!ts) return '';
  const d = Date.now() - ts;
  const m = Math.floor(d / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h/24)}d ago`;
}

function makeAvatar(data, el, size='md') {
  if (!el) return;
  if (data && data.photoURL) {
    el.outerHTML = el.outerHTML; // reset
    const img = document.createElement('img');
    img.src = data.photoURL;
    img.className = el.className;
    img.style.width = el.style.width || '';
    img.style.height = el.style.height || '';
    img.style.borderRadius = '50%';
    img.style.objectFit = 'cover';
    img.alt = data.name || '';
    el.replaceWith(img);
  } else if (data && data.name) {
    el.textContent = data.name[0].toUpperCase();
  }
}

// ================ CLOUDINARY UPLOAD ================

async function uploadToCloudinary(file) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('upload_preset', 'ml_default');
  fd.append('cloud_name', CLOUD_NAME);
  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`, {
      method: 'POST', body: fd
    });
    const data = await res.json();
    if (data.secure_url) return data.secure_url;
    // Fallback: try without upload_preset (if unsigned not configured)
    throw new Error(data.error?.message || 'Upload failed');
  } catch(e) {
    // Fallback: use FileReader to store as Data URL (development fallback)
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
}

// Preview helpers
window.previewRegPhoto = function(input) {
  const file = input.files[0];
  if (!file) return;
  document.getElementById('reg-photo-label').textContent = file.name;
  const reader = new FileReader();
  reader.onload = e => {
    const img = document.getElementById('reg-photo-preview');
    img.src = e.target.result; img.style.display = 'block';
  };
  reader.readAsDataURL(file);
}
window.previewBanner = function(type, input) {
  const file = input.files[0]; if (!file) return;
  document.getElementById(`${type}-banner-label`).textContent = file.name;
  const reader = new FileReader();
  reader.onload = e => {
    const img = document.getElementById(`${type}-banner-preview`);
    img.src = e.target.result; img.style.display = 'block';
  };
  reader.readAsDataURL(file);
}
window.previewEditPhoto = function(input) {
  const file = input.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const img = document.getElementById('edit-photo-preview');
    img.src = e.target.result; img.style.display = 'block';
  };
  reader.readAsDataURL(file);
}

// ================ QR CODE ================

function generateUserQR(userId, passcode, containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = '';
  const payload = JSON.stringify({ userId, passcode });
  new QRCode(el, {
    text: payload,
    width: 160, height: 160,
    colorDark: "#000000",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.M
  });
}

window.downloadQR = function() {
  const canvas = document.querySelector('#dash-qr canvas') || document.querySelector('#profile-qr canvas');
  if (!canvas) { showToast('QR not available', 'error'); return; }
  const a = document.createElement('a');
  a.download = `passcode-qr-${currentUserData?.passcode || 'qr'}.png`;
  a.href = canvas.toDataURL();
  a.click();
}

window.shareQR = async function() {
  const canvas = document.querySelector('#dash-qr canvas') || document.querySelector('#profile-qr canvas');
  if (!canvas) { showToast('QR not available', 'error'); return; }
  canvas.toBlob(async blob => {
    if (navigator.share) {
      const file = new File([blob], 'my-passcode-qr.png', {type:'image/png'});
      try { await navigator.share({title:'My PASSCODE QR', files:[file]}); }
      catch(e) { showToast('Share cancelled', 'info'); }
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'passcode-qr.png'; a.click();
      URL.revokeObjectURL(url);
    }
  });
}

// ================ AUTH ================

window.doRegister = async function() {
  const name = document.getElementById('reg-name').value.trim();
  const email = document.getElementById('reg-email').value.trim();
  const phone = document.getElementById('reg-phone').value.trim();
  const password = document.getElementById('reg-password').value;
  const confirm = document.getElementById('reg-confirm').value;
  const photoInput = document.getElementById('reg-photo-input');

  if (!name || !email || !phone || !password) { showToast('All fields are required', 'error'); return; }
  if (password !== confirm) { showToast('Passwords do not match', 'error'); return; }
  if (password.length < 6) { showToast('Password must be at least 6 characters', 'error'); return; }

  showLoading();
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    const uid = cred.user.uid;
    const passcode = generatePasscode();

    let photoURL = '';
    if (photoInput.files[0]) {
      photoURL = await uploadToCloudinary(photoInput.files[0]);
    }

    const role = email === 'admin@gmail.com' ? 'super_admin' : 'user';

    const userData = {
      uid, name, email, phone, passcode, photoURL,
      role, createdAt: Date.now(), status: 'active'
    };

    await set(ref(db, `users/${uid}`), userData);

    // Store QR URL (we'll generate it client-side)
    await update(ref(db, `users/${uid}`), { qrPayload: JSON.stringify({ userId: uid, passcode }) });

    showToast('Account created successfully!', 'success');
  } catch(e) {
    showToast(e.message, 'error');
  } finally {
    hideLoading();
  }
}

window.doLogin = async function() {
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const remember = document.getElementById('login-remember').checked;

  if (!email || !password) { showToast('Enter email and password', 'error'); return; }

  showLoading();
  try {
    await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
    await signInWithEmailAndPassword(auth, email, password);
    // onAuthStateChanged handles redirect
  } catch(e) {
    showToast(e.message, 'error');
    hideLoading();
  }
}

window.doLogout = async function() {
  try { await signOut(auth); } catch(e) { showToast(e.message, 'error'); }
}

window.doPasswordReset = async function() {
  const email = document.getElementById('reset-email').value.trim();
  if (!email) { showToast('Enter your email', 'error'); return; }
  showLoading();
  try {
    await sendPasswordResetEmail(auth, email);
    showToast('Reset link sent! Check your email.', 'success');
    showPage('login');
  } catch(e) {
    showToast(e.message, 'error');
  } finally { hideLoading(); }
}

// ================ AUTH STATE ================

onAuthStateChanged(auth, async user => {
  hideLoading();
  if (user) {
    // Check if suspended
    const snap = await get(ref(db, `users/${user.uid}`));
    if (snap.exists()) {
      const data = snap.val();
      if (data.status === 'suspended') {
        showToast('Your account has been suspended.', 'error');
        await signOut(auth); return;
      }
      currentUser = user;
      currentUserData = data;
      if (!data.name) {
        // Admin auto-create
        if (user.email === 'admin@gmail.com') {
          const adminData = {
            uid: user.uid, name: 'Admin', email: user.email,
            phone: '', passcode: 'PASS-000000', photoURL: '',
            role: 'super_admin', createdAt: Date.now(), status: 'active'
          };
          await set(ref(db, `users/${user.uid}`), adminData);
          currentUserData = adminData;
        }
      }
    } else {
      // New user just registered
      currentUser = user;
      // Wait for data from registration
      const snap2 = await get(ref(db, `users/${user.uid}`));
      currentUserData = snap2.exists() ? snap2.val() : null;
    }

    showPage('app');
    setupApp();
  } else {
    currentUser = null; currentUserData = null;
    showPage('login');
  }
});

function setupApp() {
  if (!currentUserData) return;
  // Set navbar avatar
  setNavAvatarDisplay();
  // Show/hide admin & security nav
  if (currentUserData.role === 'super_admin') {
    document.getElementById('admin-nav').style.display = 'flex';
    document.getElementById('admin-section').style.display = 'block';
  }
  // Show security nav if has assignments
  checkSecurityNav();
  // Start notification listener
  listenNotifications();
  // Go to dashboard
  navigateTo('dashboard');
}

function setNavAvatarDisplay() {
  if (!currentUserData) return;
  const el = document.getElementById('nav-avatar');
  if (currentUserData.photoURL) {
    el.innerHTML = `<img src="${currentUserData.photoURL}" style="width:32px;height:32px;border-radius:50%;object-fit:cover">`;
  } else {
    el.textContent = (currentUserData.name || 'U')[0].toUpperCase();
  }
}

async function checkSecurityNav() {
  const snap = await get(ref(db, 'securityAssignments'));
  if (!snap.exists()) return;
  const vals = Object.values(snap.val());
  const hasAssignment = vals.some(a => a.userId === currentUser.uid);
  if (hasAssignment || currentUserData.role === 'super_admin') {
    document.getElementById('security-nav').style.display = 'flex';
    document.getElementById('security-section').style.display = 'block';
  }
}

// ================ NOTIFICATIONS ================

function listenNotifications() {
  if (!currentUser) return;
  const nRef = ref(db, `notifications/${currentUser.uid}`);
  onValue(nRef, snap => {
    let unread = 0;
    if (snap.exists()) {
      Object.values(snap.val()).forEach(n => { if (!n.read) unread++; });
    }
    const badge = document.getElementById('notif-badge');
    if (unread > 0) { badge.textContent = unread; badge.classList.add('show'); }
    else badge.classList.remove('show');
  });
}

window.loadNotifications = function() {
  const list = document.getElementById('notifications-list');
  list.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text3)"><div class="spinner" style="margin:0 auto"></div></div>';
  const nRef = ref(db, `notifications/${currentUser.uid}`);
  onValue(nRef, snap => {
    if (!snap.exists()) { list.innerHTML = '<div class="empty-state"><i class="fas fa-bell-slash"></i><h3>No notifications</h3><p>You\'re all caught up!</p></div>'; return; }
    const items = snap.val();
    const sorted = Object.entries(items).sort((a,b) => b[1].createdAt - a[1].createdAt);
    list.innerHTML = sorted.map(([id, n]) => `
      <div class="notif-item ${n.read ? '' : 'unread'}" onclick="markNotifRead('${id}', this)">
        <div class="notif-dot" style="${n.read ? 'opacity:0' : ''}"></div>
        <div style="flex:1">
          <div class="notif-text">${n.message}</div>
          <div class="notif-time">${timeAgo(n.createdAt)}</div>
          ${n.type === 'invitation_event' || n.type === 'invitation_office' ? `
            <div style="display:flex;gap:8px;margin-top:8px">
              <button class="btn-success btn-sm" onclick="respondInvitation('${n.invitationId}','${n.itemType}','accepted',event)">Accept</button>
              <button class="btn-danger btn-sm" onclick="respondInvitation('${n.invitationId}','${n.itemType}','declined',event)">Decline</button>
            </div>
          ` : ''}
        </div>
        <button class="btn-icon" onclick="deleteNotification('${id}', event)" style="color:var(--text3);background:none;font-size:12px"><i class="fas fa-times"></i></button>
      </div>
    `).join('');
  }, { onlyOnce: true });
}

window.markNotifRead = async function(id, el) {
  el.classList.remove('unread');
  el.querySelector('.notif-dot').style.opacity = '0';
  await update(ref(db, `notifications/${currentUser.uid}/${id}`), { read: true });
}

window.markAllRead = async function() {
  const snap = await get(ref(db, `notifications/${currentUser.uid}`));
  if (!snap.exists()) return;
  const updates = {};
  Object.keys(snap.val()).forEach(id => { updates[`${id}/read`] = true; });
  await update(ref(db, `notifications/${currentUser.uid}`), updates);
  showToast('All marked as read', 'success');
  loadNotifications();
}

window.deleteNotification = async function(id, e) {
  e.stopPropagation();
  await remove(ref(db, `notifications/${currentUser.uid}/${id}`));
  loadNotifications();
}

async function createNotification(userId, message, type, extra = {}) {
  if (!userId) return;
  const notifRef = push(ref(db, `notifications/${userId}`));
  await set(notifRef, { message, type, read: false, createdAt: Date.now(), ...extra });
}

// ================ DASHBOARD ================

window.loadDashboard = async function() {
  if (!currentUser || !currentUserData) return;
  const u = currentUserData;
  document.getElementById('dash-greeting').textContent = `Welcome back, ${u.name?.split(' ')[0] || 'User'}`;
  document.getElementById('dash-name').textContent = u.name;
  document.getElementById('dash-email').textContent = u.email;
  document.getElementById('dash-phone').textContent = u.phone;
  document.getElementById('dash-passcode').textContent = u.passcode;

  // Avatar
  const avatarEl = document.getElementById('dash-avatar');
  if (u.photoURL) {
    avatarEl.outerHTML = `<img id="dash-avatar" src="${u.photoURL}" style="width:80px;height:80px;border-radius:50%;object-fit:cover;border:2px solid var(--border2)">`;
  } else {
    avatarEl.textContent = u.name[0].toUpperCase();
  }

  // QR
  generateUserQR(u.uid, u.passcode, 'dash-qr');

  // Stats
  loadDashboardStats();
}

async function loadDashboardStats() {
  const uid = currentUser.uid;
  // Events created
  const evSnap = await get(ref(db, 'events'));
  let evCreated = 0, evAttended = 0;
  if (evSnap.exists()) {
    Object.entries(evSnap.val()).forEach(([id, ev]) => {
      if (ev.ownerId === uid) evCreated++;
    });
  }
  // Events attended (checked in via eventInvitations)
  const eiSnap = await get(ref(db, 'eventInvitations'));
  let invReceived = 0;
  if (eiSnap.exists()) {
    Object.values(eiSnap.val()).forEach(inv => {
      if (inv.userId === uid) {
        invReceived++;
        if (inv.status === 'checked_in') evAttended++;
      }
    });
  }
  // Office
  const ofSnap = await get(ref(db, 'officeCheckins'));
  let ofCreated = 0, ofAttended = 0;
  if (ofSnap.exists()) {
    Object.entries(ofSnap.val()).forEach(([id, of]) => {
      if (of.ownerId === uid) ofCreated++;
    });
  }
  const oiSnap = await get(ref(db, 'officeInvitations'));
  if (oiSnap.exists()) {
    Object.values(oiSnap.val()).forEach(inv => {
      if (inv.userId === uid) {
        invReceived++;
        if (inv.status === 'checked_in') ofAttended++;
      }
    });
  }
  // Security
  const saSnap = await get(ref(db, 'securityAssignments'));
  let secCount = 0;
  if (saSnap.exists()) {
    Object.values(saSnap.val()).forEach(a => { if (a.userId === uid) secCount++; });
  }

  document.getElementById('stat-events-created').textContent = evCreated;
  document.getElementById('stat-events-attended').textContent = evAttended;
  document.getElementById('stat-office-created').textContent = ofCreated;
  document.getElementById('stat-office-attended').textContent = ofAttended;
  document.getElementById('stat-invites').textContent = invReceived;
  document.getElementById('stat-security').textContent = secCount;
}

// ================ EVENTS ================

window.switchEventTab = function(tab) {
  ['my','all'].forEach(t => {
    document.getElementById(`etab-${t}`).classList.toggle('active', t===tab);
    document.getElementById(`etab-content-${t}`).classList.toggle('active', t===tab);
  });
}

window.loadEvents = async function() {
  const myGrid = document.getElementById('my-events-grid');
  const allGrid = document.getElementById('all-events-grid');
  myGrid.innerHTML = '<div style="padding:20px;text-align:center"><div class="spinner" style="margin:0 auto"></div></div>';
  allGrid.innerHTML = myGrid.innerHTML;

  const evSnap = await get(ref(db, 'events'));
  const eiSnap = await get(ref(db, 'eventInvitations'));
  
  const my = [];
  const invited = [];
  
  if (evSnap.exists()) {
    Object.entries(evSnap.val()).forEach(([id, ev]) => {
      ev._id = id;
      if (ev.ownerId === currentUser.uid) {
        my.push(ev);
      }
    });
  }
  
  // Get invited events (only invitations for current user)
  if (eiSnap.exists()) {
    const userInvitedEvents = new Set();
    Object.values(eiSnap.val()).forEach(inv => {
      if (inv.userId === currentUser.uid || inv.userEmail === currentUserData.email) {
        userInvitedEvents.add(inv.eventId);
      }
    });
    
    if (evSnap.exists()) {
      Object.entries(evSnap.val()).forEach(([id, ev]) => {
        if (userInvitedEvents.has(id)) {
          ev._id = id;
          invited.push(ev);
        }
      });
    }
  }
  
  renderEventGrid(my, myGrid, true);
  renderEventGrid(invited, allGrid, false);
}

function renderEventGrid(events, container, isOwner) {
  if (!events.length) {
    container.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><i class="fas fa-calendar-xmark"></i><h3>No events</h3><p>${isOwner ? 'Create your first event' : 'No invitations'}</p></div>`;
    return;
  }
  container.innerHTML = events.map(ev => `
    <div class="event-card">
      ${ev.bannerURL ? `<img class="event-card-banner" src="${ev.bannerURL}" alt="${ev.title}">` : `<div class="event-card-banner" style="display:flex;align-items:center;justify-content:center;color:var(--text3)"><i class="fas fa-image" style="font-size:32px"></i></div>`}
      <div class="event-card-body">
        <div class="event-card-title">${ev.title}</div>
        <div class="event-card-meta">
          <span><i class="fas fa-calendar"></i> ${ev.date || 'TBA'} ${ev.time ? '@ ' + ev.time : ''}</span>
          <span><i class="fas fa-map-pin"></i> ${ev.venue || 'TBA'}</span>
        </div>
        <div class="event-card-actions">
          <button class="btn-secondary btn-sm" onclick="openEventDetail('${ev._id}')">View Details</button>
          ${ev.ownerId === currentUser.uid ? `
            <button class="btn-secondary btn-sm" onclick="openEditEvent('${ev._id}')"><i class="fas fa-pen"></i></button>
            <button class="btn-danger btn-sm" onclick="confirmDelete('event','${ev._id}')"><i class="fas fa-trash"></i></button>
          ` : ''}
        </div>
      </div>
    </div>
  `).join('');
}

window.openCreateEvent = function() {
  document.getElementById('modal-event-title').textContent = 'Create Event';
  document.getElementById('edit-event-id').value = '';
  document.getElementById('event-form-title').value = '';
  document.getElementById('event-form-desc').value = '';
  document.getElementById('event-form-date').value = '';
  document.getElementById('event-form-time').value = '';
  document.getElementById('event-form-venue').value = '';
  document.getElementById('event-banner-preview').style.display = 'none';
  document.getElementById('event-banner-input').value = '';
  document.getElementById('event-banner-label').textContent = 'Upload banner image';
  openModal('modal-event');
}

window.openEditEvent = async function(id) {
  const snap = await get(ref(db, `events/${id}`));
  if (!snap.exists()) return;
  const ev = snap.val();
  document.getElementById('modal-event-title').textContent = 'Edit Event';
  document.getElementById('edit-event-id').value = id;
  document.getElementById('event-form-title').value = ev.title || '';
  document.getElementById('event-form-desc').value = ev.description || '';
  document.getElementById('event-form-date').value = ev.date || '';
  document.getElementById('event-form-time').value = ev.time || '';
  document.getElementById('event-form-venue').value = ev.venue || '';
  if (ev.bannerURL) {
    const img = document.getElementById('event-banner-preview');
    img.src = ev.bannerURL; img.style.display = 'block';
  }
  openModal('modal-event');
}

window.saveEvent = async function() {
  const id = document.getElementById('edit-event-id').value;
  const title = document.getElementById('event-form-title').value.trim();
  const desc = document.getElementById('event-form-desc').value.trim();
  const date = document.getElementById('event-form-date').value;
  const time = document.getElementById('event-form-time').value;
  const venue = document.getElementById('event-form-venue').value.trim();
  const bannerFile = document.getElementById('event-banner-input').files[0];

  if (!title) { showToast('Title is required', 'error'); return; }
  showLoading();
  try {
    let bannerURL = '';
    if (bannerFile) bannerURL = await uploadToCloudinary(bannerFile);
    const data = { title, description: desc, date, time, venue, ownerId: currentUser.uid, updatedAt: Date.now() };
    if (bannerURL) data.bannerURL = bannerURL;

    if (id) {
      await update(ref(db, `events/${id}`), data);
      showToast('Event updated!', 'success');
    } else {
      data.createdAt = Date.now();
      await push(ref(db, 'events'), data);
      showToast('Event created!', 'success');
    }
    closeModal('modal-event');
    loadEvents();
  } catch(e) { showToast(e.message, 'error'); }
  finally { hideLoading(); }
}

window.openEventDetail = async function(id) {
  navigateTo('event-detail');
  const snap = await get(ref(db, `events/${id}`));
  if (!snap.exists()) return;
  const ev = snap.val();
  const isOwner = ev.ownerId === currentUser.uid;
  const isAdmin = currentUserData.role === 'super_admin';

  // Get invitation count
  const eiSnap = await get(ref(db, 'eventInvitations'));
  let guestCount = 0, checkedIn = 0;
  if (eiSnap.exists()) {
    Object.values(eiSnap.val()).forEach(inv => {
      if (inv.eventId === id) { guestCount++; if (inv.status === 'checked_in') checkedIn++; }
    });
  }

  document.getElementById('event-detail-content').innerHTML = `
    ${ev.bannerURL ? `<img src="${ev.bannerURL}" style="width:100%;max-height:300px;object-fit:cover;border-radius:var(--radius);margin-bottom:20px">` : ''}
    <div class="card">
      <h2 style="font-size:22px;font-weight:700;margin-bottom:8px">${ev.title}</h2>
      <p style="color:var(--text2);margin-bottom:16px">${ev.description || ''}</p>
      <div style="display:flex;flex-wrap:wrap;gap:16px;margin-bottom:16px">
        <span style="color:var(--text2);font-size:13px"><i class="fas fa-calendar" style="color:var(--accent);margin-right:6px"></i>${ev.date || 'TBA'} ${ev.time ? '@ ' + ev.time : ''}</span>
        <span style="color:var(--text2);font-size:13px"><i class="fas fa-map-pin" style="color:var(--accent);margin-right:6px"></i>${ev.venue || 'TBA'}</span>
        ${(isOwner || isAdmin) ? `<span style="color:var(--text2);font-size:13px"><i class="fas fa-users" style="color:var(--accent);margin-right:6px"></i>${guestCount} guests / ${checkedIn} checked in</span>` : ''}
      </div>
      ${(isOwner || isAdmin) ? `
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn-secondary btn-sm" onclick="openGuestsModal('${id}','event')"><i class="fas fa-users"></i> Manage Guests</button>
          <button class="btn-secondary btn-sm" onclick="openSecurityAssignModal('${id}','event')"><i class="fas fa-shield-halved"></i> Assign Security</button>
          <button class="btn-secondary btn-sm" onclick="openEditEvent('${id}')"><i class="fas fa-pen"></i> Edit</button>
          <button class="btn-danger btn-sm" onclick="confirmDelete('event','${id}')"><i class="fas fa-trash"></i> Delete</button>
        </div>
      ` : ''}
    </div>
    ${(isOwner || isAdmin) ? `
      <div class="card" style="margin-top:16px">
        <h3 style="font-size:15px;font-weight:600;margin-bottom:14px">Guest List</h3>
        <div id="event-guests-table-wrap"></div>
      </div>
    ` : ''}
  `;
  // Only load guest table if owner or admin
  if (isOwner || isAdmin) {
    loadItemGuestTable(id, 'event', 'event-guests-table-wrap');
  }
}

async function loadItemGuestTable(itemId, type, containerId) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const invPath = type === 'event' ? 'eventInvitations' : 'officeInvitations';
  const snap = await get(ref(db, invPath));
  let rows = '';
  if (snap.exists()) {
    const invitations = Object.entries(snap.val()).filter(([,inv]) => inv[type === 'event' ? 'eventId' : 'officeId'] === itemId);
    if (invitations.length) {
      rows = invitations.map(([id, inv]) => `
        <tr>
          <td>${inv.userName || '—'}</td>
          <td>${inv.userEmail || '—'}</td>
          <td><span class="badge badge-${inv.status}">${inv.status}</span></td>
          <td>${inv.checkedInAt ? new Date(inv.checkedInAt).toLocaleString() : '—'}</td>
        </tr>
      `).join('');
    }
  }
  el.innerHTML = rows ? `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Check-In Time</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p style="color:var(--text3);font-size:13px">No guests yet.</p>';
}

// ================ OFFICE CHECK-INS ================

window.switchOfficeTab = function(tab) {
  ['my','all'].forEach(t => {
    document.getElementById(`otab-${t}`).classList.toggle('active', t===tab);
    document.getElementById(`otab-content-${t}`).classList.toggle('active', t===tab);
  });
}

window.loadOffice = async function() {
  const myGrid = document.getElementById('my-office-grid');
  const allGrid = document.getElementById('all-office-grid');
  myGrid.innerHTML = '<div style="padding:20px;text-align:center"><div class="spinner" style="margin:0 auto"></div></div>';
  allGrid.innerHTML = myGrid.innerHTML;

  const ofSnap = await get(ref(db, 'officeCheckins'));
  const oiSnap = await get(ref(db, 'officeInvitations'));
  
  const my = [];
  const invited = [];
  
  if (ofSnap.exists()) {
    Object.entries(ofSnap.val()).forEach(([id, of]) => {
      of._id = id;
      if (of.ownerId === currentUser.uid) {
        my.push(of);
      }
    });
  }
  
  // Get invited office check-ins (only invitations for current user)
  if (oiSnap.exists()) {
    const userInvitedOffices = new Set();
    Object.values(oiSnap.val()).forEach(inv => {
      if (inv.userId === currentUser.uid || inv.userEmail === currentUserData.email) {
        userInvitedOffices.add(inv.officeId);
      }
    });
    
    if (ofSnap.exists()) {
      Object.entries(ofSnap.val()).forEach(([id, of]) => {
        if (userInvitedOffices.has(id)) {
          of._id = id;
          invited.push(of);
        }
      });
    }
  }
  
  renderOfficeGrid(my, myGrid, true);
  renderOfficeGrid(invited, allGrid, false);
}

function renderOfficeGrid(items, container, isOwner) {
  if (!items.length) {
    container.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><i class="fas fa-building"></i><h3>No office check-ins</h3><p>${isOwner ? 'Create your first check-in' : 'No invitations'}</p></div>`;
    return;
  }
  container.innerHTML = items.map(of => `
    <div class="event-card">
      ${of.bannerURL ? `<img class="event-card-banner" src="${of.bannerURL}" alt="${of.title}">` : `<div class="event-card-banner" style="display:flex;align-items:center;justify-content:center;color:var(--text3)"><i class="fas fa-building" style="font-size:32px"></i></div>`}
      <div class="event-card-body">
        <div class="event-card-title">${of.title}</div>
        <div class="event-card-meta">
          <span><i class="fas fa-map-pin"></i> ${of.venue || 'TBA'}</span>
        </div>
        <div class="event-card-actions">
          <button class="btn-secondary btn-sm" onclick="openOfficeDetail('${of._id}')">View Details</button>
          ${of.ownerId === currentUser.uid ? `
            <button class="btn-secondary btn-sm" onclick="openEditOffice('${of._id}')"><i class="fas fa-pen"></i></button>
            <button class="btn-danger btn-sm" onclick="confirmDelete('office','${of._id}')"><i class="fas fa-trash"></i></button>
          ` : ''}
        </div>
      </div>
    </div>
  `).join('');
}

window.openCreateOffice = function() {
  document.getElementById('modal-office-title').textContent = 'Create Office Check-In';
  document.getElementById('edit-office-id').value = '';
  document.getElementById('office-form-title').value = '';
  document.getElementById('office-form-desc').value = '';
  document.getElementById('office-form-venue').value = '';
  document.getElementById('office-banner-preview').style.display = 'none';
  document.getElementById('office-banner-input').value = '';
  document.getElementById('office-banner-label').textContent = 'Upload banner image';
  openModal('modal-office');
}

window.openEditOffice = async function(id) {
  const snap = await get(ref(db, `officeCheckins/${id}`));
  if (!snap.exists()) return;
  const of = snap.val();
  document.getElementById('modal-office-title').textContent = 'Edit Office Check-In';
  document.getElementById('edit-office-id').value = id;
  document.getElementById('office-form-title').value = of.title || '';
  document.getElementById('office-form-desc').value = of.description || '';
  document.getElementById('office-form-venue').value = of.venue || '';
  if (of.bannerURL) {
    const img = document.getElementById('office-banner-preview');
    img.src = of.bannerURL; img.style.display = 'block';
  }
  openModal('modal-office');
}

window.saveOffice = async function() {
  const id = document.getElementById('edit-office-id').value;
  const title = document.getElementById('office-form-title').value.trim();
  const desc = document.getElementById('office-form-desc').value.trim();
  const venue = document.getElementById('office-form-venue').value.trim();
  const bannerFile = document.getElementById('office-banner-input').files[0];
  if (!title) { showToast('Title required', 'error'); return; }
  showLoading();
  try {
    let bannerURL = '';
    if (bannerFile) bannerURL = await uploadToCloudinary(bannerFile);
    const data = { title, description: desc, venue, ownerId: currentUser.uid, updatedAt: Date.now() };
    if (bannerURL) data.bannerURL = bannerURL;
    if (id) {
      await update(ref(db, `officeCheckins/${id}`), data);
      showToast('Office check-in updated!', 'success');
    } else {
      data.createdAt = Date.now();
      await push(ref(db, 'officeCheckins'), data);
      showToast('Office check-in created!', 'success');
    }
    closeModal('modal-office');
    loadOffice();
  } catch(e) { showToast(e.message, 'error'); }
  finally { hideLoading(); }
}

window.openOfficeDetail = async function(id) {
  navigateTo('office-detail');
  const snap = await get(ref(db, `officeCheckins/${id}`));
  if (!snap.exists()) return;
  const of = snap.val();
  const isOwner = of.ownerId === currentUser.uid;
  const isAdmin = currentUserData.role === 'super_admin';

  const oiSnap = await get(ref(db, 'officeInvitations'));
  let guestCount = 0, checkedIn = 0;
  if (oiSnap.exists()) {
    Object.values(oiSnap.val()).forEach(inv => {
      if (inv.officeId === id) { guestCount++; if (inv.status === 'checked_in') checkedIn++; }
    });
  }

  document.getElementById('office-detail-content').innerHTML = `
    ${of.bannerURL ? `<img src="${of.bannerURL}" style="width:100%;max-height:300px;object-fit:cover;border-radius:var(--radius);margin-bottom:20px">` : ''}
    <div class="card">
      <h2 style="font-size:22px;font-weight:700;margin-bottom:8px">${of.title}</h2>
      <p style="color:var(--text2);margin-bottom:16px">${of.description || ''}</p>
      <div style="display:flex;flex-wrap:wrap;gap:16px;margin-bottom:16px">
        <span style="color:var(--text2);font-size:13px"><i class="fas fa-map-pin" style="color:var(--accent);margin-right:6px"></i>${of.venue || 'TBA'}</span>
        ${(isOwner || isAdmin) ? `<span style="color:var(--text2);font-size:13px"><i class="fas fa-users" style="color:var(--accent);margin-right:6px"></i>${guestCount} guests / ${checkedIn} checked in</span>` : ''}
      </div>
      ${(isOwner || isAdmin) ? `
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn-secondary btn-sm" onclick="openGuestsModal('${id}','office')"><i class="fas fa-users"></i> Manage Guests</button>
          <button class="btn-secondary btn-sm" onclick="openSecurityAssignModal('${id}','office')"><i class="fas fa-shield-halved"></i> Assign Security</button>
          <button class="btn-secondary btn-sm" onclick="openEditOffice('${id}')"><i class="fas fa-pen"></i> Edit</button>
          <button class="btn-danger btn-sm" onclick="confirmDelete('office','${id}')"><i class="fas fa-trash"></i> Delete</button>
        </div>
      ` : ''}
    </div>
    ${(isOwner || isAdmin) ? `
      <div class="card" style="margin-top:16px">
        <h3 style="font-size:15px;font-weight:600;margin-bottom:14px">Guest List</h3>
        <div id="office-guests-table-wrap"></div>
      </div>
    ` : ''}
  `;
  // Only load guest table if owner or admin
  if (isOwner || isAdmin) {
    loadItemGuestTable(id, 'office', 'office-guests-table-wrap');
  }
}

// ================ DELETE ================

window.confirmDelete = function(type, id) {
  document.getElementById('confirm-title').textContent = `Delete ${type === 'event' ? 'Event' : 'Office Check-In'}`;
  document.getElementById('confirm-message').textContent = 'This will permanently delete the item and all related data. Continue?';
  document.getElementById('confirm-action-btn').onclick = () => doDelete(type, id);
  openModal('modal-confirm');
}

async function doDelete(type, id) {
  closeModal('modal-confirm');
  showLoading();
  try {
    if (type === 'event') {
      await remove(ref(db, `events/${id}`));
      // Remove related invitations
      const eiSnap = await get(ref(db, 'eventInvitations'));
      if (eiSnap.exists()) {
        for (const [iid, inv] of Object.entries(eiSnap.val())) {
          if (inv.eventId === id) await remove(ref(db, `eventInvitations/${iid}`));
        }
      }
      showToast('Event deleted', 'success');
      navigateTo('events');
    } else {
      await remove(ref(db, `officeCheckins/${id}`));
      const oiSnap = await get(ref(db, 'officeInvitations'));
      if (oiSnap.exists()) {
        for (const [iid, inv] of Object.entries(oiSnap.val())) {
          if (inv.officeId === id) await remove(ref(db, `officeInvitations/${iid}`));
        }
      }
      showToast('Office check-in deleted', 'success');
      navigateTo('office');
    }
  } catch(e) { showToast(e.message, 'error'); }
  finally { hideLoading(); }
}

// ================ GUESTS / INVITATIONS ================

window.openGuestsModal = async function(itemId, type) {
  document.getElementById('guests-item-id').value = itemId;
  document.getElementById('guests-item-type').value = type;
  const titleSnap = await get(ref(db, `${type === 'event' ? 'events' : 'officeCheckins'}/${itemId}`));
  const title = titleSnap.exists() ? titleSnap.val().title : '';
  document.getElementById('modal-guests-title').textContent = `Manage Guests — ${title}`;
  document.getElementById('invite-email-input').value = '';
  openModal('modal-guests');
  loadGuestsList(itemId, type);
}

async function loadGuestsList(itemId, type) {
  const container = document.getElementById('guests-list-container');
  const invPath = type === 'event' ? 'eventInvitations' : 'officeInvitations';
  const idField = type === 'event' ? 'eventId' : 'officeId';
  const snap = await get(ref(db, invPath));
  let rows = [];
  if (snap.exists()) {
    rows = Object.entries(snap.val()).filter(([,inv]) => inv[idField] === itemId);
  }
  if (!rows.length) { container.innerHTML = '<p style="color:var(--text3);font-size:13px;text-align:center;padding:20px">No guests invited yet</p>'; return; }
  container.innerHTML = `<div class="table-wrap"><table>
    <thead><tr><th>Name</th><th>Email</th><th>Status</th><th></th></tr></thead>
    <tbody>${rows.map(([id, inv]) => `
      <tr>
        <td>${inv.userName || '—'}</td>
        <td>${inv.userEmail}</td>
        <td><span class="badge badge-${inv.status}">${inv.status}</span></td>
        <td><button class="btn-danger btn-sm" onclick="removeGuest('${id}','${itemId}','${type}')"><i class="fas fa-times"></i></button></td>
      </tr>
    `).join('')}</tbody>
  </table></div>`;
}

window.addGuest = async function() {
  const email = document.getElementById('invite-email-input').value.trim();
  const itemId = document.getElementById('guests-item-id').value;
  const type = document.getElementById('guests-item-type').value;
  if (!email) { showToast('Enter an email', 'error'); return; }

  showLoading();
  try {
    // Find user by email
    const usersSnap = await get(ref(db, 'users'));
    let targetUser = null;
    if (usersSnap.exists()) {
      Object.values(usersSnap.val()).forEach(u => { if (u.email === email) targetUser = u; });
    }

    const invPath = type === 'event' ? 'eventInvitations' : 'officeInvitations';
    const idField = type === 'event' ? 'eventId' : 'officeId';

    // Check already invited
    const existSnap = await get(ref(db, invPath));
    if (existSnap.exists()) {
      const already = Object.values(existSnap.val()).find(inv => inv[idField] === itemId && inv.userEmail === email);
      if (already) { showToast('Already invited', 'error'); hideLoading(); return; }
    }

    // Get item title
    const itemPath = type === 'event' ? `events/${itemId}` : `officeCheckins/${itemId}`;
    const itemSnap = await get(ref(db, itemPath));
    const itemTitle = itemSnap.exists() ? itemSnap.val().title : '';

    const invData = {
      [idField]: itemId,
      userEmail: email,
      userName: targetUser ? targetUser.name : email,
      userId: targetUser ? targetUser.uid : null,
      status: 'pending',
      invitedBy: currentUser.uid,
      createdAt: Date.now()
    };

    const newInvRef = push(ref(db, invPath));
    await set(newInvRef, invData);

    // Notification
    if (targetUser) {
      await createNotification(targetUser.uid,
        `You have been invited to ${itemTitle}`,
        `invitation_${type}`,
        { invitationId: newInvRef.key, itemType: type }
      );
    }

    showToast(`Invitation sent to ${email}`, 'success');
    document.getElementById('invite-email-input').value = '';
    loadGuestsList(itemId, type);
  } catch(e) { showToast(e.message, 'error'); }
  finally { hideLoading(); }
}

window.removeGuest = async function(invId, itemId, type) {
  const invPath = type === 'event' ? 'eventInvitations' : 'officeInvitations';
  await remove(ref(db, `${invPath}/${invId}`));
  showToast('Guest removed', 'success');
  loadGuestsList(itemId, type);
}

// Respond to invitation
window.respondInvitation = async function(invId, type, response, e) {
  if (e) e.stopPropagation();
  const invPath = type === 'event' ? 'eventInvitations' : 'officeInvitations';
  await update(ref(db, `${invPath}/${invId}`), { status: response, respondedAt: Date.now() });

  // Get invitation to find item owner
  const snap = await get(ref(db, `${invPath}/${invId}`));
  if (snap.exists()) {
    const inv = snap.val();
    const itemPath = type === 'event' ? `events/${inv.eventId || inv.officeId}` : `officeCheckins/${inv.officeId}`;
    const itemSnap = await get(ref(db, itemPath));
    if (itemSnap.exists()) {
      const item = itemSnap.val();
      await createNotification(item.ownerId,
        `${currentUserData.name} ${response} your invitation to ${item.title}`,
        `invitation_${response}`,
        {}
      );
    }
  }
  showToast(`Invitation ${response}`, 'success');
  loadInvitations();
  loadNotifications();
}

// ================ INVITATIONS PAGE ================

window.switchInviteTab = function(tab) {
  ['events','office'].forEach(t => {
    document.getElementById(`itab-${t}`).classList.toggle('active', t===tab);
    document.getElementById(`itab-content-${t}`).classList.toggle('active', t===tab);
  });
}

window.loadInvitations = async function() {
  await loadEventInvitations();
  await loadOfficeInvitations();
}

async function loadEventInvitations() {
  const el = document.getElementById('event-invitations-list');
  const snap = await get(ref(db, 'eventInvitations'));
  let invs = [];
  if (snap.exists()) {
    invs = Object.entries(snap.val()).filter(([,inv]) => inv.userId === currentUser.uid || inv.userEmail === currentUserData.email);
  }
  renderInvitationList(invs, el, 'event');
}

async function loadOfficeInvitations() {
  const el = document.getElementById('office-invitations-list');
  const snap = await get(ref(db, 'officeInvitations'));
  let invs = [];
  if (snap.exists()) {
    invs = Object.entries(snap.val()).filter(([,inv]) => inv.userId === currentUser.uid || inv.userEmail === currentUserData.email);
  }
  renderInvitationList(invs, el, 'office');
}

async function renderInvitationList(invs, container, type) {
  if (!invs.length) {
    container.innerHTML = '<div class="empty-state"><i class="fas fa-envelope-open"></i><h3>No invitations</h3></div>';
    return;
  }
  // Enrich with item info
  const enriched = await Promise.all(invs.map(async ([id, inv]) => {
    const itemPath = type === 'event' ? `events/${inv.eventId}` : `officeCheckins/${inv.officeId}`;
    const snap = await get(ref(db, itemPath));
    const item = snap.exists() ? snap.val() : {};
    return { id, inv, item };
  }));
  container.innerHTML = `<div class="card" style="padding:0;overflow:hidden">
    ${enriched.map(({id, inv, item}) => `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px;border-bottom:1px solid var(--border)">
        <div>
          <div style="font-weight:600;font-size:14px">${item.title || 'Deleted Item'}</div>
          <div style="color:var(--text2);font-size:12px;margin-top:2px">${type === 'event' ? (item.date || '') : ''} ${item.venue ? '• ' + item.venue : ''}</div>
          <div style="margin-top:6px"><span class="badge badge-${inv.status}">${inv.status}</span></div>
        </div>
        ${inv.status === 'pending' ? `
          <div style="display:flex;gap:8px">
            <button class="btn-success btn-sm" onclick="respondInvitation('${id}','${type}','accepted')">Accept</button>
            <button class="btn-danger btn-sm" onclick="respondInvitation('${id}','${type}','declined')">Decline</button>
          </div>
        ` : ''}
      </div>
    `).join('')}
  </div>`;
}

// ================ SECURITY ASSIGNMENT ================

window.openSecurityAssignModal = async function(itemId, type) {
  document.getElementById('sec-assign-item-id').value = itemId;
  document.getElementById('sec-assign-item-type').value = type;
  document.getElementById('sec-assign-email').value = '';
  openModal('modal-security-assign');
  loadSecurityList(itemId, type);
}

async function loadSecurityList(itemId, type) {
  const el = document.getElementById('security-assigned-list');
  const snap = await get(ref(db, 'securityAssignments'));
  let rows = '';
  if (snap.exists()) {
    const assigns = Object.entries(snap.val()).filter(([,a]) => a.itemId === itemId && a.itemType === type);
    rows = assigns.map(([id, a]) => `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--border)">
        <span style="font-size:13px">${a.userEmail}</span>
        <button class="btn-danger btn-sm" onclick="removeSecurityAssign('${id}','${itemId}','${type}')"><i class="fas fa-times"></i></button>
      </div>
    `).join('');
  }
  el.innerHTML = rows || '<p style="color:var(--text3);font-size:13px">No security assigned</p>';
}

window.assignSecurity = async function() {
  const email = document.getElementById('sec-assign-email').value.trim();
  const itemId = document.getElementById('sec-assign-item-id').value;
  const type = document.getElementById('sec-assign-item-type').value;
  if (!email) { showToast('Enter email', 'error'); return; }

  // Find user
  const usersSnap = await get(ref(db, 'users'));
  let targetUser = null;
  if (usersSnap.exists()) Object.values(usersSnap.val()).forEach(u => { if (u.email === email) targetUser = u; });
  if (!targetUser) { showToast('User not found', 'error'); return; }

  showLoading();
  try {
    const assignRef = push(ref(db, 'securityAssignments'));
    await set(assignRef, {
      userId: targetUser.uid, userEmail: email,
      itemId, itemType: type, assignedBy: currentUser.uid, createdAt: Date.now()
    });
    // Notify
    const itemPath = type === 'event' ? `events/${itemId}` : `officeCheckins/${itemId}`;
    const itemSnap = await get(ref(db, itemPath));
    const title = itemSnap.exists() ? itemSnap.val().title : '';
    await createNotification(targetUser.uid, `You have been assigned as security for "${title}"`, 'security_assignment', {});
    showToast('Security assigned!', 'success');
    loadSecurityList(itemId, type);
    document.getElementById('sec-assign-email').value = '';
    // Refresh sidebar
    checkSecurityNav();
  } catch(e) { showToast(e.message, 'error'); }
  finally { hideLoading(); }
}

window.removeSecurityAssign = async function(assignId, itemId, type) {
  await remove(ref(db, `securityAssignments/${assignId}`));
  showToast('Removed', 'success');
  loadSecurityList(itemId, type);
}

// ================ SECURITY DASHBOARD ================

window.loadSecurityDashboard = async function() {
  const el = document.getElementById('security-assignment-select');
  el.innerHTML = '<option value="">Select an assignment...</option>';

  const snap = await get(ref(db, 'securityAssignments'));
  if (!snap.exists()) return;

  const isAdmin = currentUserData.role === 'super_admin';
  const assigns = Object.entries(snap.val()).filter(([,a]) => isAdmin || a.userId === currentUser.uid);

  for (const [id, a] of assigns) {
    const itemPath = a.itemType === 'event' ? `events/${a.itemId}` : `officeCheckins/${a.itemId}`;
    const itemSnap = await get(ref(db, itemPath));
    const title = itemSnap.exists() ? itemSnap.val().title : a.itemId;
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = `${a.itemType === 'event' ? '📅' : '🏢'} ${title}`;
    opt.dataset.itemId = a.itemId;
    opt.dataset.itemType = a.itemType;
    el.appendChild(opt);
  }
}

window.loadSecurityAssignment = function() {
  const sel = document.getElementById('security-assignment-select');
  const opt = sel.selectedOptions[0];
  if (!opt || !opt.dataset.itemId) { currentSecurityAssignmentId = null; return; }
  currentSecurityAssignmentId = { itemId: opt.dataset.itemId, itemType: opt.dataset.itemType };
  document.getElementById('verify-result').innerHTML = '';
}

let html5QrScanner = null;

window.startQRScanner = async function() {
  document.getElementById('start-scan-btn').style.display = 'none';
  document.getElementById('stop-scan-btn').style.display = '';
  html5QrScanner = new Html5QrcodeScanner("html5qr-code-full-region", { fps: 10, qrbox: 220 }, false);
  html5QrScanner.render(onQRScan, (err) => {});
}

window.stopQRScanner = function() {
  if (html5QrScanner) { html5QrScanner.clear().catch(()=>{}); html5QrScanner = null; }
  document.getElementById('start-scan-btn').style.display = '';
  document.getElementById('stop-scan-btn').style.display = 'none';
}

async function onQRScan(decodedText) {
  stopQRScanner();
  try {
    const payload = JSON.parse(decodedText);
    if (!payload.userId || !payload.passcode) { showVerifyFail('Invalid QR code'); return; }
    await verifyGuest(payload.userId, payload.passcode, null);
  } catch(e) { showVerifyFail('Invalid QR code format'); }
}

window.searchGuest = async function() {
  const query = document.getElementById('guest-search-input').value.trim();
  if (!query) { showToast('Enter a search term', 'error'); return; }
  if (!currentSecurityAssignmentId) { showToast('Select an assignment first', 'error'); return; }
  // Search by name, email, or passcode in users
  const snap = await get(ref(db, 'users'));
  let found = null;
  if (snap.exists()) {
    Object.values(snap.val()).forEach(u => {
      if (u.email === query || u.passcode === query || u.name?.toLowerCase() === query.toLowerCase()) found = u;
    });
  }
  if (!found) { showVerifyFail('User not found'); return; }
  await verifyGuest(found.uid, found.passcode, null);
}

async function verifyGuest(userId, passcode, qrData) {
  if (!currentSecurityAssignmentId) { showToast('Select an assignment first', 'error'); return; }
  const { itemId, itemType } = currentSecurityAssignmentId;
  const invPath = itemType === 'event' ? 'eventInvitations' : 'officeInvitations';
  const idField = itemType === 'event' ? 'eventId' : 'officeId';

  // Get user info
  const userSnap = await get(ref(db, `users/${userId}`));
  if (!userSnap.exists()) { showVerifyFail('User not found'); return; }
  const user = userSnap.val();

  // Find invitation
  const invSnap = await get(ref(db, invPath));
  let invId = null, inv = null;
  if (invSnap.exists()) {
    Object.entries(invSnap.val()).forEach(([id, i]) => {
      if (i[idField] === itemId && (i.userId === userId || i.userEmail === user.email)) { invId = id; inv = i; }
    });
  }

  // Get item name
  const itemPath = itemType === 'event' ? `events/${itemId}` : `officeCheckins/${itemId}`;
  const itemSnap = await get(ref(db, itemPath));
  const itemTitle = itemSnap.exists() ? itemSnap.val().title : 'Unknown';

  if (!inv) { showVerifyFail(`${user.name} is not on the guest list for ${itemTitle}`); return; }
  if (inv.status === 'declined') { showVerifyFail(`${user.name} declined this invitation`); return; }

  showVerifySuccess(user, inv, invId, invPath, itemTitle);
}

function showVerifySuccess(user, inv, invId, invPath, itemTitle) {
  const el = document.getElementById('verify-result');
  el.innerHTML = `
    <div class="verify-success">
      <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px">
        ${user.photoURL ? `<img src="${user.photoURL}" style="width:64px;height:64px;border-radius:50%;object-fit:cover">` : `<div class="avatar avatar-lg">${user.name[0]}</div>`}
        <div>
          <h3 style="font-weight:700;font-size:16px">${user.name}</h3>
          <p style="color:var(--text2);font-size:13px">${user.email}</p>
          <p style="color:var(--text2);font-size:12px">${user.passcode}</p>
        </div>
        <i class="fas fa-circle-check" style="font-size:32px;color:var(--green);margin-left:auto"></i>
      </div>
      <p style="font-size:13px;color:var(--text2);margin-bottom:8px"><strong>Item:</strong> ${itemTitle}</p>
      <p style="font-size:13px;margin-bottom:12px">Status: <span class="badge badge-${inv.status}">${inv.status}</span></p>
      ${inv.status !== 'checked_in' ? `
        <button class="btn-success" style="width:100%" onclick="checkInGuest('${invId}','${invPath}')">
          <i class="fas fa-check"></i> Check In Guest
        </button>
      ` : `<div style="background:rgba(34,197,94,.1);border-radius:var(--radius-sm);padding:10px;text-align:center;color:var(--green);font-size:13px"><i class="fas fa-check-double"></i> Already Checked In at ${inv.checkedInAt ? new Date(inv.checkedInAt).toLocaleTimeString() : ''}</div>`}
    </div>
  `;
}

function showVerifyFail(msg) {
  document.getElementById('verify-result').innerHTML = `
    <div class="verify-fail">
      <div style="display:flex;align-items:center;gap:12px">
        <i class="fas fa-times-circle" style="font-size:36px;color:var(--red)"></i>
        <div>
          <h3 style="color:var(--red);font-weight:700">Access Denied</h3>
          <p style="color:var(--text2);font-size:13px;margin-top:4px">${msg}</p>
        </div>
      </div>
    </div>
  `;
}

window.checkInGuest = async function(invId, invPath) {
  showLoading();
  try {
    await update(ref(db, `${invPath}/${invId}`), {
      status: 'checked_in',
      checkedInAt: Date.now(),
      checkedInBy: currentUser.uid
    });
    // Log
    await push(ref(db, 'attendanceLogs'), {
      invitationId: invId, invPath,
      checkedInBy: currentUser.uid,
      checkedInAt: Date.now()
    });
    showToast('Guest checked in!', 'success');
    // Refresh verify result
    const snap = await get(ref(db, `${invPath}/${invId}`));
    if (snap.exists()) {
      const inv = snap.val();
      const userSnap = await get(ref(db, `users/${inv.userId}`));
      const user = userSnap.exists() ? userSnap.val() : {};
      const idField = invPath === 'eventInvitations' ? 'eventId' : 'officeId';
      const itemType = invPath === 'eventInvitations' ? 'event' : 'office';
      const itemPath = itemType === 'event' ? `events/${inv[idField]}` : `officeCheckins/${inv[idField]}`;
      const itemSnap = await get(ref(db, itemPath));
      const itemTitle = itemSnap.exists() ? itemSnap.val().title : '';
      showVerifySuccess(user, inv, invId, invPath, itemTitle);
    }
  } catch(e) { showToast(e.message, 'error'); }
  finally { hideLoading(); }
}

// ================ PROFILE ================

window.loadProfile = async function() {
  const u = currentUserData;
  if (!u) return;

  document.getElementById('profile-name').textContent = u.name;
  document.getElementById('profile-passcode').textContent = u.passcode;
  document.getElementById('profile-email').textContent = u.email;
  document.getElementById('profile-phone').textContent = u.phone;

  const avatarEl = document.getElementById('profile-avatar');
  if (u.photoURL) {
    avatarEl.outerHTML = `<img id="profile-avatar" src="${u.photoURL}" style="width:100px;height:100px;border-radius:50%;object-fit:cover;border:2px solid var(--border2)">`;
  } else {
    avatarEl.textContent = u.name[0].toUpperCase();
  }

  generateUserQR(u.uid, u.passcode, 'profile-qr');

  // Stats
  const evSnap = await get(ref(db, 'events'));
  let ec = 0;
  if (evSnap.exists()) Object.values(evSnap.val()).forEach(ev => { if (ev.ownerId === currentUser.uid) ec++; });
  document.getElementById('p-events-created').textContent = ec;

  const eiSnap = await get(ref(db, 'eventInvitations'));
  let ea = 0;
  if (eiSnap.exists()) Object.values(eiSnap.val()).forEach(inv => { if (inv.userId === currentUser.uid && inv.status === 'checked_in') ea++; });
  document.getElementById('p-events-attended').textContent = ea;

  const ofSnap = await get(ref(db, 'officeCheckins'));
  let oc = 0;
  if (ofSnap.exists()) Object.values(ofSnap.val()).forEach(of => { if (of.ownerId === currentUser.uid) oc++; });
  document.getElementById('p-office-created').textContent = oc;

  const oiSnap = await get(ref(db, 'officeInvitations'));
  let oa = 0;
  if (oiSnap.exists()) Object.values(oiSnap.val()).forEach(inv => { if (inv.userId === currentUser.uid && inv.status === 'checked_in') oa++; });
  document.getElementById('p-office-attended').textContent = oa;

  const saSnap = await get(ref(db, 'securityAssignments'));
  let sc = 0;
  if (saSnap.exists()) Object.values(saSnap.val()).forEach(a => { if (a.userId === currentUser.uid) sc++; });
  document.getElementById('p-security').textContent = sc;
}

window.openEditProfile = function() {
  const u = currentUserData;
  document.getElementById('edit-name').value = u.name;
  document.getElementById('edit-phone').value = u.phone;
  document.getElementById('edit-photo-preview').style.display = 'none';
  document.getElementById('edit-photo-input').value = '';
  openModal('modal-edit-profile');
}

window.saveProfile = async function() {
  const name = document.getElementById('edit-name').value.trim();
  const phone = document.getElementById('edit-phone').value.trim();
  const photoFile = document.getElementById('edit-photo-input').files[0];
  if (!name) { showToast('Name required', 'error'); return; }
  showLoading();
  try {
    let photoURL = currentUserData.photoURL;
    if (photoFile) photoURL = await uploadToCloudinary(photoFile);
    const updates = { name, phone, photoURL };
    await update(ref(db, `users/${currentUser.uid}`), updates);
    currentUserData = { ...currentUserData, ...updates };
    closeModal('modal-edit-profile');
    showToast('Profile updated!', 'success');
    setNavAvatarDisplay();
    loadProfile();
  } catch(e) { showToast(e.message, 'error'); }
  finally { hideLoading(); }
}

// ================ ADMIN PANEL ================

window.switchAdminTab = function(tab) {
  ['users','events','office','security'].forEach(t => {
    document.getElementById(`atab-${t}`).classList.toggle('active', t===tab);
    document.getElementById(`atab-content-${t}`).classList.toggle('active', t===tab);
  });
}

window.loadAdmin = async function() {
  if (currentUserData?.role !== 'super_admin') { showToast('Access denied', 'error'); navigateTo('dashboard'); return; }
  // Stats
  const [usersSnap, evSnap, ofSnap, eiSnap, oiSnap, saSnap, alSnap] = await Promise.all([
    get(ref(db, 'users')), get(ref(db, 'events')), get(ref(db, 'officeCheckins')),
    get(ref(db, 'eventInvitations')), get(ref(db, 'officeInvitations')),
    get(ref(db, 'securityAssignments')), get(ref(db, 'attendanceLogs'))
  ]);
  document.getElementById('a-total-users').textContent = usersSnap.exists() ? Object.keys(usersSnap.val()).length : 0;
  document.getElementById('a-total-events').textContent = evSnap.exists() ? Object.keys(evSnap.val()).length : 0;
  document.getElementById('a-total-office').textContent = ofSnap.exists() ? Object.keys(ofSnap.val()).length : 0;
  let totalInv = 0;
  if (eiSnap.exists()) totalInv += Object.keys(eiSnap.val()).length;
  if (oiSnap.exists()) totalInv += Object.keys(oiSnap.val()).length;
  document.getElementById('a-total-invites').textContent = totalInv;
  document.getElementById('a-total-checkins').textContent = alSnap.exists() ? Object.keys(alSnap.val()).length : 0;
  // Unique security users
  let secUsers = new Set();
  if (saSnap.exists()) Object.values(saSnap.val()).forEach(a => secUsers.add(a.userId));
  document.getElementById('a-total-security').textContent = secUsers.size;

  // Render users table
  const tbody = document.getElementById('admin-users-body');
  if (!usersSnap.exists()) { tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text3)">No users</td></tr>'; }
  else {
    tbody.innerHTML = Object.entries(usersSnap.val()).map(([uid, u]) => `
      <tr>
        <td style="display:flex;align-items:center;gap:8px">
          ${u.photoURL ? `<img src="${u.photoURL}" style="width:32px;height:32px;border-radius:50%;object-fit:cover">` : `<div class="avatar">${(u.name||'U')[0]}</div>`}
          <span>${u.name || '—'}</span>
        </td>
        <td><code style="font-size:12px;color:var(--accent)">${u.passcode}</code></td>
        <td>${u.email}</td>
        <td>${u.phone || '—'}</td>
        <td><span class="badge badge-${u.status === 'active' ? 'accepted' : 'declined'}">${u.status}</span></td>
        <td>
          ${u.email !== 'admin@gmail.com' ? `
            <button class="btn-secondary btn-sm" onclick="adminToggleUser('${uid}','${u.status}')">${u.status === 'active' ? 'Suspend' : 'Activate'}</button>
            <button class="btn-danger btn-sm" onclick="adminDeleteUser('${uid}')">Delete</button>
          ` : '<span class="badge badge-admin">Admin</span>'}
        </td>
      </tr>
    `).join('');
  }

  // Events table
  const evTbody = document.getElementById('admin-events-body');
  if (!evSnap.exists()) { evTbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text3)">No events</td></tr>'; }
  else {
    const users = usersSnap.exists() ? usersSnap.val() : {};
    evTbody.innerHTML = Object.entries(evSnap.val()).map(([id, ev]) => `
      <tr>
        <td>${ev.title}</td>
        <td>${users[ev.ownerId]?.name || '—'}</td>
        <td>${ev.date || '—'}</td>
        <td>${ev.venue || '—'}</td>
        <td>${eiSnap.exists() ? Object.values(eiSnap.val()).filter(i => i.eventId === id).length : 0}</td>
        <td>
          <button class="btn-secondary btn-sm" onclick="openEditEvent('${id}')">Edit</button>
          <button class="btn-danger btn-sm" onclick="confirmDelete('event','${id}')">Delete</button>
        </td>
      </tr>
    `).join('');
  }

  // Office table
  const ofTbody = document.getElementById('admin-office-body');
  if (!ofSnap.exists()) { ofTbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text3)">No check-ins</td></tr>'; }
  else {
    const users = usersSnap.exists() ? usersSnap.val() : {};
    ofTbody.innerHTML = Object.entries(ofSnap.val()).map(([id, of]) => `
      <tr>
        <td>${of.title}</td>
        <td>${users[of.ownerId]?.name || '—'}</td>
        <td>${of.venue || '—'}</td>
        <td>${oiSnap.exists() ? Object.values(oiSnap.val()).filter(i => i.officeId === id).length : 0}</td>
        <td>
          <button class="btn-secondary btn-sm" onclick="openEditOffice('${id}')">Edit</button>
          <button class="btn-danger btn-sm" onclick="confirmDelete('office','${id}')">Delete</button>
        </td>
      </tr>
    `).join('');
  }

  // Security assignments table
  const secTbody = document.getElementById('admin-security-body');
  if (!saSnap.exists()) { secTbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text3)">No assignments</td></tr>'; }
  else {
    const users = usersSnap.exists() ? usersSnap.val() : {};
    secTbody.innerHTML = Object.entries(saSnap.val()).map(([id, sa]) => {
      const item = sa.itemType === 'event' && evSnap.exists() ? evSnap.val()[sa.itemId] : 
                   sa.itemType === 'office' && ofSnap.exists() ? ofSnap.val()[sa.itemId] : null;
      return `
        <tr>
          <td>${sa.userEmail}</td>
          <td>${users[sa.userId]?.name || '—'}</td>
          <td>${sa.itemType === 'event' ? '📅 Event' : '🏢 Office'}</td>
          <td>${item?.title || 'Deleted Item'}</td>
          <td>
            <button class="btn-danger btn-sm" onclick="adminRemoveSecurityAssign('${id}')">Remove</button>
          </td>
        </tr>
      `;
    }).join('');
  }
}

window.adminToggleUser = async function(uid, currentStatus) {
  const newStatus = currentStatus === 'active' ? 'suspended' : 'active';
  await update(ref(db, `users/${uid}`), { status: newStatus });
  showToast(`User ${newStatus}`, 'success');
  loadAdmin();
}

window.adminDeleteUser = function(uid) {
  document.getElementById('confirm-title').textContent = 'Delete User';
  document.getElementById('confirm-message').textContent = 'This will permanently delete this user account.';
  document.getElementById('confirm-action-btn').onclick = async () => {
    closeModal('modal-confirm');
    showLoading();
    try {
      await remove(ref(db, `users/${uid}`));
      showToast('User deleted', 'success');
      loadAdmin();
    } catch(e) { showToast(e.message, 'error'); }
    finally { hideLoading(); }
  };
  openModal('modal-confirm');
}

window.adminRemoveSecurityAssign = async function(assignId) {
  await remove(ref(db, `securityAssignments/${assignId}`));
  showToast('Assignment removed', 'success');
  loadAdmin();
}

// ================ ADMIN LOG ================

async function writeAdminLog(action, details) {
  await push(ref(db, 'adminLogs'), {
    adminId: currentUser.uid, action, details, timestamp: Date.now()
  });
}
