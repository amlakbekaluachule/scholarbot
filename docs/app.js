/* ScholarBot live demo.
 * Clean product UI, static, no build step.
 * Accounts, sessions, and learning progress persist in the browser
 * (localStorage / sessionStorage) — demo only, never a real password.
 * An optional deployed ScholarBot backend can supply the live catalog
 * (GET /api/courses) with graceful local fallback. */
(function () {
  'use strict';

  var COURSES = window.SCHOLARBOT_COURSES || [];
  var Tutor = window.ScholarBotTutor;
  var STATE_PREFIX = 'scholarbot-demo-v1';
  var ACCOUNTS_KEY = 'scholarbot-demo-accounts-v1';
  var SESSION_KEY = 'scholarbot-demo-session';
  var API_KEY = 'scholarbot-demo-api-base';

  /* ================= accounts & session ================= */
  function loadAccounts() {
    try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function saveAccounts(accounts) {
    try { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts)); } catch (e) {}
  }
  // Demo-grade obfuscation only. The full app hashes passwords server-side.
  function hashPassword(password) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57, s = 'scholarbot-demo::' + password;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(16) + (h1 >>> 0).toString(16);
  }
  var AVATAR_COLORS = ['#0071e3', '#248a3d', '#8944ab', '#c93400', '#0a7ea4', '#b25000', '#3636c9', '#a4133c'];
  function defaultPrefs() {
    return { reminders: true, weeklyReport: true, tutorTips: true, publicProfile: false };
  }
  function currentUser() {
    var email = null;
    try {
      email = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
    } catch (e) {}
    if (!email) return null;
    var account = loadAccounts()[email];
    return account || null;
  }
  function setSession(email, remember) {
    try {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
      if (email) {
        if (remember) localStorage.setItem(SESSION_KEY, email);
        else sessionStorage.setItem(SESSION_KEY, email);
      }
    } catch (e) {}
  }
  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2)
      .map(function (w) { return w.charAt(0).toUpperCase(); }).join('') || '?';
  }
  function avatarHtml(user, large) {
    var cls = 'avatar' + (large ? ' avatar-large' : '');
    if (user.avatarImage) {
      return '<span class="' + cls + '"><img src="' + user.avatarImage + '" alt="" /></span>';
    }
    return '<span class="' + cls + '" style="background:' + esc(user.avatarColor || AVATAR_COLORS[0]) +
      '" aria-hidden="true">' + esc(initials(user.name)) + '</span>';
  }

  /* ================= learning state (per account) ================= */
  function freshState() {
    return {
      enrolled: {}, completed: {}, xp: 0, activity: {}, cards: {},
      quiz: { played: 0, correct: 0, total: 0, best: 0 },
      tutorAsks: 0, lastLesson: null, unlocked: {},
    };
  }
  function stateKey() {
    var user = currentUser();
    return user ? STATE_PREFIX + ':' + user.email : STATE_PREFIX + ':guest';
  }
  var state = freshState();
  function loadState() {
    state = freshState();
    try {
      var saved = JSON.parse(localStorage.getItem(stateKey()) || 'null');
      if (!saved && stateKey() === STATE_PREFIX + ':guest') {
        // Migrate pre-account demo progress.
        saved = JSON.parse(localStorage.getItem(STATE_PREFIX) || 'null');
      }
      if (saved && typeof saved === 'object') state = Object.assign(freshState(), saved);
    } catch (e) { /* corrupted storage -> fresh */ }
  }
  function save() {
    try { localStorage.setItem(stateKey(), JSON.stringify(state)); } catch (e) {}
  }
  function todayKey(offsetDays) {
    var d = new Date();
    d.setDate(d.getDate() + (offsetDays || 0));
    return d.toISOString().slice(0, 10);
  }
  function addXp(amount, label) {
    state.xp += amount;
    var t = todayKey(0);
    state.activity[t] = (state.activity[t] || 0) + amount;
    save(); renderXp();
    if (label) toast('+' + amount + ' XP — ' + label);
    checkAchievements();
  }
  function levelFor(xp) {
    var level = 1;
    while (100 * level * (level + 1) / 2 <= xp) level++;
    var floor = 100 * (level - 1) * level / 2;
    var ceil = 100 * level * (level + 1) / 2;
    return { level: level, pct: Math.round(((xp - floor) / (ceil - floor)) * 100) };
  }
  function streak() {
    var n = 0;
    var offset = state.activity[todayKey(0)] ? 0 : -1;
    while (state.activity[todayKey(offset - n)]) n++;
    return n;
  }

  /* ================= helpers ================= */
  function $(sel) { return document.querySelector(sel); }
  function $$(sel) { return Array.from(document.querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function courseById(id) { return COURSES.find(function (c) { return c.id === id; }); }
  function lessonById(course, lessonId) {
    return course.lessons.find(function (l) { return l.id === lessonId; });
  }
  function courseProgress(course) {
    var done = course.lessons.filter(function (l) { return state.completed[l.id]; }).length;
    return { done: done, total: course.lessons.length, pct: Math.round((done / course.lessons.length) * 100) };
  }
  function totalLessons() { return COURSES.reduce(function (n, c) { return n + c.lessons.length; }, 0); }
  function completedCount() {
    return Object.keys(state.completed).filter(function (k) { return state.completed[k]; }).length;
  }
  function enrolledCount() {
    return Object.keys(state.enrolled).filter(function (k) { return state.enrolled[k]; }).length;
  }
  var toastTimer = null;
  function toast(text) {
    var el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3400);
  }
  function validEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email); }

  /* Course artwork: flat tint + line icon per category. */
  var ART = {
    'Web Development': { bg: '#e8f2fd', fg: '#0071e3', path: '<rect x="14" y="18" width="68" height="52" rx="8"/><path d="M14 32h68M24 25h.01M33 25h.01M38 44l-8 8 8 8M58 44l8 8-8 8"/>' },
    'AI & ML': { bg: '#f1eafd', fg: '#6d3bd1', path: '<circle cx="28" cy="30" r="7"/><circle cx="68" cy="30" r="7"/><circle cx="48" cy="66" r="7"/><path d="M34 34l9 25M62 34l-9 25M35 30h26"/>' },
    'Mathematics': { bg: '#e7f6ec', fg: '#248a3d', path: '<path d="M20 76V22M20 76h58M28 64c12-26 22-34 42-38"/><circle cx="70" cy="26" r="4"/>' },
    'Computer Science': { bg: '#fdf0e4', fg: '#b25000', path: '<rect x="18" y="18" width="26" height="26" rx="6"/><rect x="52" y="52" width="26" height="26" rx="6"/><path d="M44 31h20a8 8 0 0 1 8 8v13M52 65H32a8 8 0 0 1-8-8V44"/>' },
  };
  function courseArt(course) {
    var art = ART[course.category] || ART['Computer Science'];
    return '<div class="course-art" style="background:' + art.bg + '">' +
      '<span class="course-level-tag">' + esc(course.level) + '</span>' +
      '<svg viewBox="0 0 96 96" fill="none" stroke="' + art.fg + '" stroke-width="3.5" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + art.path + '</svg></div>';
  }

  /* ================= navigation ================= */
  var currentView = 'catalog';
  var currentCourseId = null;
  var currentLessonId = null;
  function show(view) {
    currentView = view;
    closeAccountMenu();
    $$('.view').forEach(function (v) { v.classList.remove('is-active'); });
    var el = $('#view-' + view);
    if (el) el.classList.add('is-active');
    $$('.nav-link[data-nav]').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.nav === view ||
        (view === 'course' || view === 'lesson') && b.dataset.nav === 'catalog');
    });
    window.scrollTo({ top: 0 });
    if (view === 'dashboard') renderDashboard();
    if (view === 'flashcards') renderFlashcards();
    if (view === 'achievements') renderAchievements();
    if (view === 'catalog') renderCatalog();
    if (view === 'quiz') renderQuizSetup();
    if (view === 'profile') renderProfile();
    if (view === 'help') renderFaq();
  }
  document.addEventListener('click', function (e) {
    var nav = e.target.closest('[data-nav]');
    if (nav) { e.preventDefault(); show(nav.dataset.nav); }
  });

  /* ================= account area / menu ================= */
  function renderAccountArea() {
    var user = currentUser();
    var area = $('#accountArea');
    if (!user) {
      area.innerHTML =
        '<button class="nav-link" data-nav="signin">Sign in</button>' +
        '<button class="btn btn-primary" data-nav="signup" style="padding:7px 16px;font-size:14px">Create account</button>';
      return;
    }
    area.innerHTML =
      '<button class="avatar" id="avatarBtn" aria-haspopup="menu" aria-expanded="false" ' +
        'aria-label="Account menu for ' + esc(user.name) + '"' +
        (user.avatarImage ? '' : ' style="background:' + esc(user.avatarColor || AVATAR_COLORS[0]) + '"') + '>' +
        (user.avatarImage ? '<img src="' + user.avatarImage + '" alt="" />' : esc(initials(user.name))) +
      '</button>' +
      '<div class="account-menu" id="accountMenu" role="menu" hidden>' +
        '<div class="account-menu-head"><strong>' + esc(user.name) + '</strong>' +
        '<small>' + esc(user.email) + '</small></div>' +
        '<button role="menuitem" data-nav="profile">Profile</button>' +
        '<button role="menuitem" data-nav="dashboard">My Learning</button>' +
        '<button role="menuitem" data-nav="achievements">Achievements</button>' +
        '<button role="menuitem" data-nav="help">Help</button>' +
        '<button role="menuitem" class="menu-danger" id="menuSignOutBtn">Sign out</button>' +
      '</div>';
    $('#avatarBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      var menu = $('#accountMenu');
      var open = menu.hidden;
      menu.hidden = !open;
      this.setAttribute('aria-expanded', String(open));
    });
    $('#menuSignOutBtn').addEventListener('click', signOut);
  }
  function closeAccountMenu() {
    var menu = $('#accountMenu');
    if (menu) menu.hidden = true;
    var btn = $('#avatarBtn');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }
  document.addEventListener('click', function (e) {
    if (!e.target.closest('#accountArea')) closeAccountMenu();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeAccountMenu(); closeApiModal(); closeForgot(); }
  });

  function afterAuthChange(message) {
    loadState();
    renderAccountArea();
    renderXp();
    renderCatalog();
    renderQuizSetup();
    checkAchievements();
    if (message) toast(message);
  }
  function signOut() {
    var user = currentUser();
    setSession(null);
    afterAuthChange(user ? 'Signed out. See you soon, ' + user.name.split(' ')[0] + '.' : 'Signed out.');
    show('catalog');
  }

  /* ================= auth forms ================= */
  function formError(id, message) {
    var el = $(id);
    el.textContent = message || '';
    el.hidden = !message;
    return !message;
  }
  $$('[data-show-password]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = document.getElementById(btn.dataset.showPassword);
      var showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? 'Show' : 'Hide';
      input.focus();
    });
  });
  function passwordScore(pw) {
    var score = 0;
    if (pw.length >= 8) score++;
    if (pw.length >= 12) score++;
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    return score; // 0..5
  }
  $('#signupPassword').addEventListener('input', function () {
    var score = passwordScore(this.value);
    var fill = $('#passwordStrengthFill');
    var labels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong', 'Excellent'];
    var colors = ['#d70015', '#d70015', '#e07b00', '#c9a100', '#248a3d', '#248a3d'];
    fill.style.width = (score * 20) + '%';
    fill.style.background = colors[score];
    $('#passwordStrengthLabel').textContent = this.value
      ? 'Password strength: ' + labels[score] + '.'
      : 'Use 8 or more characters with a mix of letters and numbers.';
  });

  $('#signupForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var name = $('#signupName').value.trim();
    var email = $('#signupEmail').value.trim().toLowerCase();
    var password = $('#signupPassword').value;
    var confirm = $('#signupConfirm').value;
    var goal = Number($('#signupGoal').value) || 5;
    if (name.length < 2) return formError('#signupError', 'Please enter your full name.');
    if (!validEmail(email)) return formError('#signupError', 'Please enter a valid email address.');
    if (password.length < 8) return formError('#signupError', 'Your password needs at least 8 characters.');
    if (password !== confirm) return formError('#signupError', 'Those passwords do not match. Try again.');
    if (!$('#signupTerms').checked) return formError('#signupError', 'Please agree to the demo terms to continue.');
    var accounts = loadAccounts();
    if (accounts[email]) {
      return formError('#signupError', 'An account with that email already exists. Sign in instead.');
    }
    formError('#signupError', '');
    // Adopt any guest progress so nothing is lost by creating an account.
    var guestState = null;
    try { guestState = localStorage.getItem(STATE_PREFIX + ':guest'); } catch (err) {}
    accounts[email] = {
      name: name, email: email,
      passwordHash: hashPassword(password),
      goalHours: goal, interests: [],
      avatarColor: AVATAR_COLORS[Math.abs(email.length + name.length) % AVATAR_COLORS.length],
      avatarImage: null, prefs: defaultPrefs(),
      createdAt: todayKey(0),
    };
    saveAccounts(accounts);
    setSession(email, true);
    if (guestState) {
      try { localStorage.setItem(STATE_PREFIX + ':' + email, guestState); } catch (err) {}
    }
    this.reset();
    $('#passwordStrengthFill').style.width = '0';
    afterAuthChange('Welcome to ScholarBot, ' + name.split(' ')[0] + '. Your account is ready.');
    show('profile');
  });

  $('#signinForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('#signinEmail').value.trim().toLowerCase();
    var password = $('#signinPassword').value;
    if (!validEmail(email)) return formError('#signinError', 'Please enter a valid email address.');
    if (!password) return formError('#signinError', 'Please enter your password.');
    var account = loadAccounts()[email];
    if (!account) {
      return formError('#signinError', 'No account uses that email yet. Create one — it takes a minute.');
    }
    if (account.passwordHash !== hashPassword(password)) {
      return formError('#signinError', 'That password is not right for this account. Try again, or reset it below.');
    }
    formError('#signinError', '');
    setSession(email, $('#rememberMe').checked);
    $('#signinPassword').value = '';
    afterAuthChange('Welcome back, ' + account.name.split(' ')[0] + '.');
    show('dashboard');
  });

  /* forgot password */
  function closeForgot() { $('#forgotModal').hidden = true; }
  $('#forgotBtn').addEventListener('click', function () {
    $('#forgotEmail').value = $('#signinEmail').value.trim();
    formError('#forgotError', '');
    $('#forgotModal').hidden = false;
    $('#forgotEmail').focus();
  });
  $('#forgotCancelBtn').addEventListener('click', closeForgot);
  $('#forgotModal').addEventListener('click', function (e) { if (e.target === this) closeForgot(); });
  $('#forgotForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var email = $('#forgotEmail').value.trim().toLowerCase();
    var password = $('#forgotPassword').value;
    if (!validEmail(email)) return formError('#forgotError', 'Please enter a valid email address.');
    if (password.length < 8) return formError('#forgotError', 'Your new password needs at least 8 characters.');
    var accounts = loadAccounts();
    if (!accounts[email]) return formError('#forgotError', 'No account uses that email. Check it, or create an account.');
    accounts[email].passwordHash = hashPassword(password);
    saveAccounts(accounts);
    this.reset();
    closeForgot();
    $('#signinEmail').value = email;
    toast('Password reset. Sign in with your new password.');
    show('signin');
  });

  /* ================= profile ================= */
  var profileDraftColor = null;
  var profileDraftImage = undefined; // undefined = unchanged, null = removed, string = new
  function renderProfile() {
    var root = $('#profileRoot');
    var user = currentUser();
    if (!user) {
      root.innerHTML =
        '<section class="card guest-card">' +
          '<h1>Your learning, in one place.</h1>' +
          '<p>Create a free demo account to keep your courses, streak, flashcards, ' +
          'and achievements together — or sign in if you already have one.</p>' +
          '<div class="guest-actions">' +
            '<button class="btn btn-primary btn-large" data-nav="signup">Create account</button>' +
            '<button class="btn btn-large" data-nav="signin">Sign in</button>' +
          '</div>' +
        '</section>';
      return;
    }
    profileDraftColor = user.avatarColor || AVATAR_COLORS[0];
    profileDraftImage = undefined;
    var info = levelFor(state.xp);
    var unlocked = ACHIEVEMENTS.filter(function (a) { return state.unlocked[a.id]; }).length;
    var memberSince = user.createdAt
      ? new Date(user.createdAt + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : 'today';
    var cats = Array.from(new Set(COURSES.map(function (c) { return c.category; })));
    var prefs = Object.assign(defaultPrefs(), user.prefs || {});

    root.innerHTML =
      '<div class="profile-hero">' + avatarHtml(user, true) +
        '<div><h1>' + esc(user.name) + '</h1>' +
        '<p class="muted">' + esc(user.email) + ' · Member since ' + esc(memberSince) +
        ' · Level ' + info.level + '</p></div>' +
      '</div>' +

      '<div class="dash-cards">' +
        '<div class="dash-card"><span>Experience</span><strong>' + state.xp + ' XP</strong></div>' +
        '<div class="dash-card"><span>Current streak</span><strong>' + streak() + ' day' + (streak() === 1 ? '' : 's') + '</strong></div>' +
        '<div class="dash-card"><span>Courses enrolled</span><strong>' + enrolledCount() + '</strong></div>' +
        '<div class="dash-card"><span>Lessons completed</span><strong>' + completedCount() + ' / ' + totalLessons() + '</strong></div>' +
        '<div class="dash-card"><span>Achievements</span><strong>' + unlocked + ' / ' + ACHIEVEMENTS.length + '</strong></div>' +
        '<div class="dash-card"><span>Weekly goal</span><strong>' + (user.goalHours || 5) + ' hrs</strong></div>' +
      '</div>' +

      '<div class="profile-grid">' +
        '<section class="card">' +
          '<h2>Profile</h2>' +
          '<form id="profileForm" novalidate>' +
            '<label class="field field-block">Full name' +
              '<input id="profileName" type="text" autocomplete="name" value="' + esc(user.name) + '" /></label>' +
            '<label class="field field-block">Email' +
              '<input id="profileEmail" type="email" autocomplete="email" value="' + esc(user.email) + '" /></label>' +
            '<p class="field" style="margin-bottom:8px">Avatar color</p>' +
            '<div class="avatar-picker" id="avatarPicker" role="group" aria-label="Avatar color">' +
              AVATAR_COLORS.map(function (color) {
                return '<button type="button" class="avatar-swatch' +
                  (color === profileDraftColor ? ' is-active' : '') + '" data-avatar-color="' + color +
                  '" style="background:' + color + '" aria-label="Use avatar color ' + color + '">' +
                  esc(initials(user.name)) + '</button>';
              }).join('') +
            '</div>' +
            '<div class="profile-actions" style="margin-bottom:22px">' +
              '<label class="btn" for="avatarUpload">Upload photo</label>' +
              '<input id="avatarUpload" type="file" accept="image/*" hidden />' +
              (user.avatarImage ? '<button type="button" class="btn" id="avatarRemoveBtn">Remove photo</button>' : '') +
            '</div>' +
            '<p class="form-error" id="profileError" role="alert" hidden></p>' +
            '<button class="btn btn-primary" type="submit">Save profile</button>' +
          '</form>' +
        '</section>' +

        '<section class="card">' +
          '<h2>Learning preferences</h2>' +
          '<label class="field field-block">Weekly learning goal' +
            '<select id="profileGoal">' +
              [2, 5, 10, 20].map(function (h) {
                return '<option value="' + h + '"' + (h === (user.goalHours || 5) ? ' selected' : '') +
                  '>' + h + ' hours a week</option>';
              }).join('') +
            '</select></label>' +
          '<p class="field" style="margin-bottom:10px">Interests</p>' +
          '<div class="pills" id="interestPills" style="margin-top:0">' +
            cats.map(function (cat) {
              var active = (user.interests || []).indexOf(cat) !== -1;
              return '<button type="button" class="pill' + (active ? ' is-active' : '') +
                '" data-interest="' + esc(cat) + '" aria-pressed="' + active + '">' + esc(cat) + '</button>';
            }).join('') +
          '</div>' +
          '<p class="muted">Interests personalize which courses we surface first in the catalog.</p>' +
        '</section>' +

        '<section class="card">' +
          '<h2>Settings</h2>' +
          settingRow('reminders', 'Study reminders', 'A gentle nudge on days you have not learned yet.', prefs.reminders) +
          settingRow('weeklyReport', 'Weekly progress report', 'A summary of XP, streak, and mastery each week.', prefs.weeklyReport) +
          settingRow('tutorTips', 'Tutor tips', 'Occasional suggestions from your lesson tutor.', prefs.tutorTips) +
          settingRow('publicProfile', 'Public profile', 'Let other learners see your achievements.', prefs.publicProfile) +
        '</section>' +

        '<section class="card">' +
          '<h2>Account</h2>' +
          '<p class="muted" style="margin-bottom:22px">Signed in as ' + esc(user.email) +
          '. Progress is tied to this account in this browser.</p>' +
          '<div class="profile-actions">' +
            '<button class="btn" data-nav="dashboard">My Learning</button>' +
            '<button class="btn" data-nav="achievements">Achievements</button>' +
            '<button class="btn" id="profileSignOutBtn">Sign out</button>' +
          '</div>' +
        '</section>' +

        '<section class="card danger-zone">' +
          '<h2>Delete account</h2>' +
          '<p class="muted" style="margin-bottom:22px">Permanently removes this demo account and ' +
          'its learning progress from this browser. This cannot be undone.</p>' +
          '<div id="deleteAccountArea">' +
            '<button class="btn btn-danger" id="deleteAccountBtn">Delete account</button>' +
          '</div>' +
        '</section>' +
      '</div>';

    function settingRow(key, title, desc, on) {
      return '<div class="setting-row"><div><strong>' + title + '</strong><small>' + desc + '</small></div>' +
        '<label class="switch"><input type="checkbox" data-pref="' + key + '"' + (on ? ' checked' : '') +
        ' aria-label="' + title + '" /><span class="track"></span></label></div>';
    }

    $$('#avatarPicker .avatar-swatch').forEach(function (btn) {
      btn.addEventListener('click', function () {
        profileDraftColor = btn.dataset.avatarColor;
        profileDraftImage = null;
        $$('#avatarPicker .avatar-swatch').forEach(function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        toast('Avatar color selected. Save your profile to apply it.');
      });
    });
    $('#avatarUpload').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      if (file.size > 1500000) { toast('That image is too large for the demo (1.5 MB max).'); return; }
      var reader = new FileReader();
      reader.onload = function () {
        profileDraftImage = String(reader.result);
        toast('Photo ready. Save your profile to apply it.');
      };
      reader.readAsDataURL(file);
    });
    var removeBtn = $('#avatarRemoveBtn');
    if (removeBtn) removeBtn.addEventListener('click', function () {
      profileDraftImage = null;
      toast('Photo will be removed when you save.');
    });

    $('#profileForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('#profileName').value.trim();
      var email = $('#profileEmail').value.trim().toLowerCase();
      if (name.length < 2) return formError('#profileError', 'Please enter your full name.');
      if (!validEmail(email)) return formError('#profileError', 'Please enter a valid email address.');
      var accounts = loadAccounts();
      var me = currentUser();
      if (email !== me.email && accounts[email]) {
        return formError('#profileError', 'Another account already uses that email.');
      }
      formError('#profileError', '');
      var updated = Object.assign({}, me, { name: name, email: email, avatarColor: profileDraftColor });
      if (profileDraftImage !== undefined) updated.avatarImage = profileDraftImage;
      if (email !== me.email) {
        // Move account + learning state to the new email.
        delete accounts[me.email];
        try {
          var savedState = localStorage.getItem(STATE_PREFIX + ':' + me.email);
          if (savedState) localStorage.setItem(STATE_PREFIX + ':' + email, savedState);
          localStorage.removeItem(STATE_PREFIX + ':' + me.email);
        } catch (err) {}
        var remember = !!localStorage.getItem(SESSION_KEY);
        setSession(email, remember);
      }
      accounts[email] = updated;
      saveAccounts(accounts);
      loadState();
      renderAccountArea();
      renderProfile();
      toast('Profile saved.');
    });
    $('#profileGoal').addEventListener('change', function () {
      updateAccount({ goalHours: Number(this.value) });
      toast('Weekly goal set to ' + this.value + ' hours.');
      renderProfile();
    });
    $$('#interestPills [data-interest]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var me = currentUser();
        var interests = (me.interests || []).slice();
        var cat = btn.dataset.interest;
        var idx = interests.indexOf(cat);
        if (idx === -1) interests.push(cat); else interests.splice(idx, 1);
        updateAccount({ interests: interests });
        btn.classList.toggle('is-active', idx === -1);
        btn.setAttribute('aria-pressed', String(idx === -1));
      });
    });
    $$('[data-pref]').forEach(function (input) {
      input.addEventListener('change', function () {
        var me = currentUser();
        var prefs = Object.assign(defaultPrefs(), me.prefs || {});
        prefs[input.dataset.pref] = input.checked;
        updateAccount({ prefs: prefs });
        toast('Setting saved.');
      });
    });
    $('#profileSignOutBtn').addEventListener('click', signOut);
    $('#deleteAccountBtn').addEventListener('click', function () {
      $('#deleteAccountArea').innerHTML =
        '<p style="margin-bottom:16px"><strong>Delete this account and all its progress?</strong></p>' +
        '<div class="profile-actions">' +
          '<button class="btn btn-danger" id="deleteConfirmBtn">Yes, delete everything</button>' +
          '<button class="btn" id="deleteCancelBtn">Keep my account</button>' +
        '</div>';
      $('#deleteCancelBtn').addEventListener('click', renderProfile);
      $('#deleteConfirmBtn').addEventListener('click', function () {
        var me = currentUser();
        var accounts = loadAccounts();
        delete accounts[me.email];
        saveAccounts(accounts);
        try { localStorage.removeItem(STATE_PREFIX + ':' + me.email); } catch (err) {}
        setSession(null);
        afterAuthChange('Account deleted. You are browsing as a guest.');
        show('catalog');
      });
    });
  }
  function updateAccount(patch) {
    var me = currentUser();
    if (!me) return;
    var accounts = loadAccounts();
    accounts[me.email] = Object.assign({}, me, patch);
    saveAccounts(accounts);
    renderAccountArea();
  }

  /* ================= help / FAQ ================= */
  var FAQ = [
    ['Do I need an account to use ScholarBot?',
     'No. The catalog, lessons, tutor, flashcards, and quiz all work as a guest. ' +
     'Creating a free demo account ties your progress to your name and email in this ' +
     'browser, and unlocks your profile, preferences, and settings.'],
    ['Where is my progress stored?',
     'In this browser, using localStorage. Guest progress and each account have ' +
     'separate records. Clearing site data removes them. The full ScholarBot ' +
     'application stores progress server-side in PostgreSQL.'],
    ['Is my password safe here?',
     'This is a front-end demo: accounts never leave your browser, and the password ' +
     'is stored only as a salted hash. Still, never reuse a real password in a demo. ' +
     'The production app uses proper server-side authentication.'],
    ['How does the tutor answer questions?',
     'In demo mode the tutor is extractive: it ranks sentences from the lesson you ' +
     'are reading and builds a structured answer from them, so it cannot invent ' +
     'material. Connected to a deployed ScholarBot backend, the hosted AI tutor ' +
     'answers instead.'],
    ['How do flashcards decide when to come back?',
     'Spaced repetition (SM-2 lite). Recall a card and its interval grows; miss it ' +
     'and it returns in ten minutes. Cards are generated from each lesson’s key terms.'],
    ['What does XP do?',
     'XP tracks learning activity: enrolling, completing lessons, recalling ' +
     'flashcards, quiz answers, and tutor questions all earn it. Levels rise on a ' +
     'simple curve, and your streak counts consecutive days with any activity.'],
    ['Can I connect this demo to a real backend?',
     'Yes. Use Connect in the top bar and enter a deployed ScholarBot URL. The demo ' +
     'checks GET /api/health and loads the live catalog from GET /api/courses, ' +
     'falling back to local data if the backend is unreachable.'],
  ];
  function renderFaq() {
    $('#faqList').innerHTML = FAQ.map(function (item, i) {
      return '<div class="faq-item' + (i === 0 ? ' open' : '') + '">' +
        '<button class="faq-q" aria-expanded="' + (i === 0) + '">' + esc(item[0]) +
        '<span class="faq-chevron" aria-hidden="true">›</span></button>' +
        '<div class="faq-a"' + (i === 0 ? '' : ' hidden') + '>' + esc(item[1]) + '</div></div>';
    }).join('');
    $$('.faq-item').forEach(function (item) {
      item.querySelector('.faq-q').addEventListener('click', function () {
        var open = item.classList.toggle('open');
        item.querySelector('.faq-a').hidden = !open;
        this.setAttribute('aria-expanded', String(open));
      });
    });
  }

  /* ================= XP chip / hero ================= */
  function renderXp() {
    var info = levelFor(state.xp);
    $('#xpLevel').textContent = 'Level ' + info.level;
    $('#xpFill').style.width = info.pct + '%';
    $('#xpText').textContent = state.xp + ' XP';
    var due = dueCards().length;
    var badge = $('#dueBadge');
    badge.hidden = due === 0;
    badge.textContent = due;
  }
  function renderHero() {
    var learners = COURSES.reduce(function (n, c) { return n + c.learners; }, 0);
    var stats = [
      [COURSES.length, 'courses'],
      [totalLessons(), 'lessons'],
      [learners.toLocaleString(), 'learners'],
      [streak(), 'day streak'],
      [completedCount() + ' of ' + totalLessons(), 'lessons finished'],
    ];
    $('#heroStats').innerHTML = stats.map(function (s) {
      return '<div><dt>' + esc(s[0]) + '</dt><dd>' + esc(s[1]) + '</dd></div>';
    }).join('');
    var user = currentUser();
    $('#continueBtn').innerHTML = state.lastLesson
      ? 'Continue where you left off <span aria-hidden="true">›</span>'
      : (user ? 'Start learning <span aria-hidden="true">›</span>'
              : 'Start learning — no sign-up <span aria-hidden="true">›</span>');
  }
  $('#continueBtn').addEventListener('click', function () {
    if (state.lastLesson && courseById(state.lastLesson.courseId)) {
      openLesson(state.lastLesson.courseId, state.lastLesson.lessonId);
    } else if (COURSES[0]) {
      openCourse(COURSES[0].id);
    }
  });
  $('#browseBtn').addEventListener('click', function () {
    document.getElementById('catalogSection').scrollIntoView({ behavior: 'smooth' });
  });
  $('#previewOpenBtn').addEventListener('click', function () {
    openLesson('ml-foundations', 'ml-gradient');
  });
  $('#previewTutorBtn').addEventListener('click', function () {
    openLesson('ml-foundations', 'ml-gradient');
    setTimeout(function () { $('#chatInput').focus(); }, 60);
  });

  /* ================= catalog ================= */
  var activeCategory = '';
  function renderCategoryChips() {
    var cats = [''].concat(Array.from(new Set(COURSES.map(function (c) { return c.category; }))));
    $('#categoryChips').innerHTML = cats.map(function (cat) {
      return '<button class="pill' + (cat === activeCategory ? ' is-active' : '') +
        '" data-cat="' + esc(cat) + '" aria-pressed="' + (cat === activeCategory) + '">' +
        esc(cat || 'All courses') + '</button>';
    }).join('');
    $$('#categoryChips .pill').forEach(function (chip) {
      chip.addEventListener('click', function () {
        activeCategory = chip.dataset.cat;
        renderCategoryChips();
        renderCatalog();
      });
    });
  }
  function filteredCourses() {
    var q = $('#searchInput').value.trim().toLowerCase();
    var level = $('#levelSelect').value;
    var enrolledOnly = $('#enrolledOnly').checked;
    var list = COURSES.filter(function (c) {
      if (activeCategory && c.category !== activeCategory) return false;
      if (level && c.level !== level) return false;
      if (enrolledOnly && !state.enrolled[c.id]) return false;
      if (!q) return true;
      var hay = (c.title + ' ' + c.description + ' ' + c.category + ' ' +
        c.lessons.map(function (l) { return l.title + ' ' + l.description; }).join(' ')).toLowerCase();
      return q.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; });
    });
    var sort = $('#sortSelect').value;
    var user = currentUser();
    var interests = user ? (user.interests || []) : [];
    list.sort(function (a, b) {
      // Signed-in interests surface first within the chosen sort.
      var ai = interests.indexOf(a.category) !== -1 ? 0 : 1;
      var bi = interests.indexOf(b.category) !== -1 ? 0 : 1;
      if (ai !== bi) return ai - bi;
      if (sort === 'rating') return b.rating - a.rating;
      if (sort === 'duration') return a.duration - b.duration;
      if (sort === 'progress') return courseProgress(b).pct - courseProgress(a).pct;
      return b.learners - a.learners;
    });
    return list;
  }
  function renderCatalog() {
    renderHero();
    var list = filteredCourses();
    $('#emptyCatalog').hidden = list.length > 0;
    $('#resultCount').textContent = list.length + (list.length === 1 ? ' course' : ' courses');
    $('#courseGrid').innerHTML = list.map(function (c) {
      var p = courseProgress(c);
      var enrolled = !!state.enrolled[c.id];
      return '<article class="course-card">' + courseArt(c) +
        '<div class="course-body">' +
          '<span class="course-cat">' + esc(c.category) + '</span>' +
          '<h3>' + esc(c.title) + '</h3>' +
          '<p class="course-desc">' + esc(c.description) + '</p>' +
          '<div class="course-meta">' +
            '<span><strong>' + c.rating.toFixed(1) + '</strong> rating</span>' +
            '<span>' + c.learners.toLocaleString() + ' learners</span>' +
            '<span>' + c.duration + ' hours</span>' +
            '<span>' + c.lessons.length + ' lessons</span>' +
          '</div>' +
          '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p.pct + '" aria-label="Progress in ' + esc(c.title) + '"><span style="width:' + p.pct + '%"></span></div>' +
          '<div class="course-progress-label"><span>' + p.done + ' of ' + p.total + ' lessons</span>' +
            (enrolled ? '<span class="enrolled-tag">Enrolled</span>' : '<span>' + p.pct + '%</span>') + '</div>' +
          '<div class="course-actions">' +
            '<button class="btn btn-primary" data-open-course="' + c.id + '">' +
              (p.done > 0 ? 'Continue' : 'View course') + '</button>' +
            (enrolled
              ? '<button class="btn btn-quiet" data-unenroll="' + c.id + '">Unenroll</button>'
              : '<button class="btn" data-enroll="' + c.id + '">Enroll free</button>') +
          '</div>' +
        '</div></article>';
    }).join('');
    $$('[data-open-course]').forEach(function (b) {
      b.addEventListener('click', function () { openCourse(b.dataset.openCourse); });
    });
    $$('[data-enroll]').forEach(function (b) {
      b.addEventListener('click', function () { enroll(b.dataset.enroll, true); });
    });
    $$('[data-unenroll]').forEach(function (b) {
      b.addEventListener('click', function () {
        delete state.enrolled[b.dataset.unenroll];
        save(); renderCatalog(); toast('Unenrolled. Your progress is kept.');
      });
    });
  }
  ['searchInput', 'levelSelect', 'sortSelect', 'enrolledOnly'].forEach(function (id) {
    $('#' + id).addEventListener('input', renderCatalog);
    $('#' + id).addEventListener('change', renderCatalog);
  });
  $('#clearFiltersBtn').addEventListener('click', function () {
    $('#searchInput').value = '';
    $('#levelSelect').value = '';
    $('#enrolledOnly').checked = false;
    activeCategory = '';
    renderCategoryChips();
    renderCatalog();
  });
  function enroll(courseId, celebrate) {
    if (state.enrolled[courseId]) return;
    state.enrolled[courseId] = true;
    save();
    if (celebrate) addXp(25, 'Enrolled in ' + courseById(courseId).title);
    checkAchievements();
    if (currentView === 'catalog') renderCatalog();
    if (currentView === 'course') openCourse(courseId, true);
  }

  /* ================= course detail ================= */
  function openCourse(courseId, keepScroll) {
    var c = courseById(courseId);
    if (!c) return;
    currentCourseId = courseId;
    var p = courseProgress(c);
    var enrolled = !!state.enrolled[c.id];
    var nextLesson = c.lessons.find(function (l) { return !state.completed[l.id]; }) || c.lessons[0];
    $('#courseDetail').innerHTML =
      '<div class="course-hero">' +
        '<span class="course-cat">' + esc(c.category) + ' · ' + esc(c.level) + '</span>' +
        '<h1>' + esc(c.title) + '</h1>' +
        '<p class="lede">' + esc(c.description) + '</p>' +
        '<div class="course-meta">' +
          '<span><strong>' + c.rating.toFixed(1) + '</strong> rating</span>' +
          '<span>' + c.learners.toLocaleString() + ' learners</span>' +
          '<span>' + c.duration + ' hours</span>' +
          '<span>' + c.lessons.length + ' lessons</span>' +
          '<span>Taught by ' + esc(c.instructor) + '</span>' +
        '</div>' +
        '<div class="course-hero-actions">' +
          (enrolled
            ? '<button class="btn btn-primary btn-large" id="detailContinueBtn">' +
              (p.done > 0 ? 'Continue course' : 'Start first lesson') + '</button>' +
              '<span class="enrolled-tag">You are enrolled</span>'
            : '<button class="btn btn-primary btn-large" id="detailEnrollBtn">Enroll free</button>' +
              '<span class="muted">Free previews included. No payment, ever, in this demo.</span>') +
        '</div>' +
        '<div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p.pct + '"><span style="width:' + p.pct + '%"></span></div>' +
        '<p class="course-progress-label" style="max-width:460px"><span>' + p.done + ' of ' + p.total + ' lessons complete</span><span>' + p.pct + '%</span></p>' +
      '</div>' +
      '<div class="lesson-list">' +
        c.lessons.map(function (l, i) {
          var done = !!state.completed[l.id];
          return '<button class="lesson-row' + (done ? ' done' : '') + '" data-lesson="' + l.id + '">' +
            '<span class="lesson-num">' + (done
              ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 13 4 4L19 7"/></svg>'
              : i + 1) + '</span>' +
            '<span class="grow"><strong>' + esc(l.title) + '</strong>' +
              '<small>' + esc(l.description) + ' · ' + l.duration + ' min</small></span>' +
            (l.isFree ? '<span class="free-tag">Free preview</span>' : '') +
            '<span class="lesson-chevron" aria-hidden="true">›</span></button>';
        }).join('') +
      '</div>';
    var enrollBtn = $('#detailEnrollBtn');
    if (enrollBtn) enrollBtn.addEventListener('click', function () { enroll(c.id, true); });
    var continueBtn = $('#detailContinueBtn');
    if (continueBtn) continueBtn.addEventListener('click', function () { openLesson(c.id, nextLesson.id); });
    $$('#courseDetail [data-lesson]').forEach(function (b) {
      b.addEventListener('click', function () { openLesson(c.id, b.dataset.lesson); });
    });
    show('course');
    if (keepScroll) window.scrollTo(0, 0);
  }
  $('#backToCourseBtn').addEventListener('click', function () {
    if (currentCourseId) openCourse(currentCourseId);
    else show('catalog');
  });

  /* ================= lesson + tutor ================= */
  var chatHistory = [];
  function openLesson(courseId, lessonId) {
    var c = courseById(courseId);
    var l = c && lessonById(c, lessonId);
    if (!c || !l) return;
    currentCourseId = courseId;
    currentLessonId = lessonId;
    state.lastLesson = { courseId: courseId, lessonId: lessonId };
    save();
    var idx = c.lessons.indexOf(l);
    var p = courseProgress(c);
    $('#lessonHead').innerHTML =
      '<span class="lesson-head-cat">' + esc(c.title) + ' · Lesson ' + (idx + 1) + ' of ' + c.lessons.length + '</span>' +
      '<h1>' + esc(l.title) + '</h1>' +
      '<p class="lesson-sub">' + esc(l.description) + ' · ' + l.duration + ' min' +
        (l.isFree ? ' · <span class="free-tag">Free preview</span>' : '') + '</p>';
    $('#lessonProgressFill').style.width = p.pct + '%';
    $('#lessonProgressBar').setAttribute('aria-valuenow', String(p.pct));
    $('#lessonBody').innerHTML = l.content;
    $('#lessonTerms').innerHTML =
      '<div class="terms"><h2>Key terms</h2><div class="term-grid">' +
      l.terms.map(function (t) {
        return '<div class="term-card"><strong>' + esc(t[0]) + '</strong><p>' + esc(t[1]) + '</p></div>';
      }).join('') + '</div></div>';
    var done = !!state.completed[l.id];
    var completeBtn = $('#completeLessonBtn');
    completeBtn.disabled = done;
    completeBtn.textContent = done ? 'Completed' : 'Mark complete · +50 XP';
    $('#prevLessonBtn').disabled = idx === 0;
    $('#nextLessonBtn').disabled = idx === c.lessons.length - 1;
    $('#prevLessonBtn').onclick = function () { if (idx > 0) openLesson(courseId, c.lessons[idx - 1].id); };
    $('#nextLessonBtn').onclick = function () {
      if (idx < c.lessons.length - 1) openLesson(courseId, c.lessons[idx + 1].id);
    };
    completeBtn.onclick = function () {
      if (state.completed[l.id]) return;
      state.completed[l.id] = true;
      if (!state.enrolled[courseId]) state.enrolled[courseId] = true;
      save();
      addXp(50, 'Lesson complete: ' + l.title);
      openLesson(courseId, lessonId);
    };
    chatHistory = [];
    $('#chatLog').innerHTML = '';
    var user = currentUser();
    pushChat('bot',
      (user ? 'Hi ' + user.name.split(' ')[0] + ' — I' : 'I') +
      ' am your tutor for **' + l.title + '**. Ask me to explain a concept, ' +
      'summarize the lesson, give an example, or quiz you. In demo mode I answer ' +
      'from the lesson content itself.');
    show('lesson');
  }
  function renderMarkdownish(text) {
    return esc(text)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/_([^_]+)_/g, '<em>$1</em>')
      .replace(/^&gt; (.*)$/gm, '<blockquote>$1</blockquote>')
      .replace(/\n/g, '<br />');
  }
  function pushChat(role, text) {
    var log = $('#chatLog');
    var div = document.createElement('div');
    div.className = 'bubble ' + (role === 'user' ? 'bubble-user' : 'bubble-bot');
    div.innerHTML = renderMarkdownish(text);
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    return div;
  }
  function tutorContext() {
    var c = courseById(currentCourseId);
    var l = c && lessonById(c, currentLessonId);
    if (!c || !l) return {};
    return {
      courseTitle: c.title, courseDescription: c.description,
      lessonTitle: l.title, lessonDescription: l.description, lessonContent: l.content,
    };
  }
  function askTutor(message) {
    if (!message.trim()) return;
    pushChat('user', message);
    var typing = pushChat('bot', 'Thinking…');
    typing.classList.add('typing');
    state.tutorAsks += 1;
    save();
    setTimeout(function () {
      var reply = Tutor.generateLocalTutorResponse(message, chatHistory, tutorContext());
      typing.remove();
      pushChat('bot', reply);
      chatHistory.push({ role: 'user', content: message });
      chatHistory.push({ role: 'assistant', content: reply });
      addXp(5, 'Tutor question');
    }, 420);
  }
  $('#chatForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var input = $('#chatInput');
    askTutor(input.value);
    input.value = '';
  });
  $$('.quick button').forEach(function (b) {
    b.addEventListener('click', function () { askTutor(b.dataset.prompt); });
  });

  /* ================= dashboard ================= */
  function renderDashboard() {
    var user = currentUser();
    var head = document.querySelector('#view-dashboard .page-head p');
    if (head) {
      head.textContent = user
        ? 'Welcome back, ' + user.name.split(' ')[0] + '. Here is where your learning stands.'
        : 'Your progress across every course, saved in this browser. Create an account to tie it to your profile.';
    }
    var info = levelFor(state.xp);
    var cards = [
      ['Level', String(info.level) + ' · ' + state.xp + ' XP'],
      ['Current streak', streak() + ' day' + (streak() === 1 ? '' : 's')],
      ['Lessons completed', completedCount() + ' of ' + totalLessons()],
      ['Courses enrolled', String(enrolledCount())],
      ['Quiz accuracy', state.quiz.total ? Math.round((state.quiz.correct / state.quiz.total) * 100) + '%' : '—'],
      ['Tutor questions', String(state.tutorAsks)],
    ];
    $('#dashCards').innerHTML = cards.map(function (c) {
      return '<div class="dash-card"><span>' + esc(c[0]) + '</span><strong>' + esc(c[1]) + '</strong></div>';
    }).join('');
    $('#courseBars').innerHTML = COURSES.map(function (c) {
      var p = courseProgress(c);
      return '<div class="bar-row"><div class="bar-label"><span>' + esc(c.title) +
        '</span><span>' + p.pct + '%</span></div>' +
        '<div class="progress"><span style="width:' + p.pct + '%"></span></div></div>';
    }).join('');
    var next = [];
    COURSES.forEach(function (c) {
      var l = c.lessons.find(function (x) { return !state.completed[x.id]; });
      if (l && (state.enrolled[c.id] || next.length < 2)) next.push({ course: c, lesson: l });
    });
    $('#nextUp').innerHTML = next.length
      ? next.slice(0, 4).map(function (n) {
          return '<div class="next-item"><span><strong>' + esc(n.lesson.title) + '</strong><br />' +
            '<small>' + esc(n.course.title) + ' · ' + n.lesson.duration + ' min</small></span>' +
            '<button class="btn" data-next-lesson="' + n.course.id + ':' + n.lesson.id + '">Open</button></div>';
        }).join('')
      : '<p class="muted">Every lesson is complete. Remarkable.</p>';
    $$('[data-next-lesson]').forEach(function (b) {
      b.addEventListener('click', function () {
        var parts = b.dataset.nextLesson.split(':');
        openLesson(parts[0], parts[1]);
      });
    });
    drawRadar();
    drawWeek();
  }
  function drawRadar() {
    var cats = Array.from(new Set(COURSES.map(function (c) { return c.category; })));
    var values = cats.map(function (cat) {
      var lessons = COURSES.filter(function (c) { return c.category === cat; })
        .reduce(function (acc, c) { return acc.concat(c.lessons); }, []);
      var done = lessons.filter(function (l) { return state.completed[l.id]; }).length;
      return lessons.length ? done / lessons.length : 0;
    });
    var cx = 210, cy = 170, R = 112;
    function point(i, r) {
      var a = (Math.PI * 2 * i) / cats.length - Math.PI / 2;
      return (cx + Math.cos(a) * r).toFixed(1) + ',' + (cy + Math.sin(a) * r).toFixed(1);
    }
    var rings = [0.25, 0.5, 0.75, 1].map(function (ring) {
      return '<polygon points="' + cats.map(function (_, i) { return point(i, R * ring); }).join(' ') +
        '" fill="none" stroke="#e8e8ed" stroke-width="1"/>';
    }).join('');
    var spokes = cats.map(function (_, i) {
      var p = point(i, R).split(',');
      return '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0] + '" y2="' + p[1] + '" stroke="#e8e8ed"/>';
    }).join('');
    var labels = cats.map(function (cat, i) {
      var p = point(i, R + 26).split(',');
      return '<text x="' + p[0] + '" y="' + p[1] + '" text-anchor="middle" ' +
        'font-size="13" font-weight="600" fill="#6e6e73">' + esc(cat) + '</text>';
    }).join('');
    var shape = '<polygon points="' + values.map(function (v, i) {
      return point(i, Math.max(R * v, 3));
    }).join(' ') + '" fill="rgba(0,113,227,0.14)" stroke="#0071e3" stroke-width="2.5" stroke-linejoin="round"/>';
    var dots = values.map(function (v, i) {
      var p = point(i, Math.max(R * v, 3)).split(',');
      return '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="4" fill="#0071e3"/>';
    }).join('');
    $('#radarChart').innerHTML =
      '<svg class="chart-svg" viewBox="0 0 420 340" role="img" aria-label="Mastery radar chart">' +
      rings + spokes + shape + dots + labels + '</svg>';
  }
  function drawWeek() {
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var key = todayKey(-i);
      days.push({
        label: new Date(key + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' }),
        xp: state.activity[key] || 0,
      });
    }
    var max = Math.max.apply(null, days.map(function (d) { return d.xp; }).concat([50]));
    var W = 420, H = 220, base = H - 34, bw = W / days.length;
    var bars = days.map(function (d, i) {
      var h = d.xp ? Math.max((d.xp / max) * (H - 70), 8) : 5;
      var x = i * bw + bw * 0.24, y = base - h;
      return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw * 0.52).toFixed(1) +
        '" height="' + h.toFixed(1) + '" rx="6" fill="' + (d.xp ? '#0071e3' : '#e8e8ed') + '"/>' +
        (d.xp ? '<text x="' + (i * bw + bw / 2) + '" y="' + (y - 8) + '" text-anchor="middle" font-size="12" font-weight="600" fill="#1d1d1f">' + d.xp + '</text>' : '') +
        '<text x="' + (i * bw + bw / 2) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="12" fill="#6e6e73">' + esc(d.label) + '</text>';
    }).join('');
    $('#weekChart').innerHTML =
      '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="XP earned in the last seven days">' +
      '<line x1="0" y1="' + base + '" x2="' + W + '" y2="' + base + '" stroke="#d2d2d7"/>' + bars + '</svg>';
  }
  $('#resetDemoBtn').addEventListener('click', function () {
    state = freshState();
    save();
    renderXp(); renderDashboard(); renderCatalog();
    toast('Demo progress reset. A clean slate.');
  });

  /* ================= flashcards ================= */
  function allCards() {
    var cards = [];
    COURSES.forEach(function (c) {
      c.lessons.forEach(function (l) {
        l.terms.forEach(function (t, i) {
          cards.push({
            id: l.id + '-term-' + i, term: t[0], def: t[1],
            courseTitle: c.title, lessonTitle: l.title,
          });
        });
      });
    });
    return cards;
  }
  function cardState(id) {
    return state.cards[id] || { ease: 2.5, interval: 0, due: 0, reps: 0, lapses: 0 };
  }
  function dueCards() {
    var now = Date.now();
    return allCards().filter(function (card) { return cardState(card.id).due <= now; });
  }
  var flashQueue = [];
  var flashIndex = 0;
  function renderFlashcards() {
    var dueOnly = $('#flashDueOnly').checked;
    var pool = dueOnly ? dueCards() : allCards();
    flashQueue = pool.slice().sort(function (a, b) { return cardState(a.id).due - cardState(b.id).due; });
    flashIndex = 0;
    var started = allCards().filter(function (c) { return cardState(c.id).reps > 0; }).length;
    $('#flashSummary').textContent =
      dueCards().length + ' cards due now · ' + started + ' of ' + allCards().length +
      ' started. Intervals grow each time you recall a card.';
    showFlashCard();
    renderXp();
  }
  function showFlashCard() {
    var cardEl = $('#flashCard');
    cardEl.classList.remove('flipped');
    if (!flashQueue.length) {
      $('#flashCourse').textContent = 'All caught up';
      $('#flashTerm').textContent = 'No cards due';
      $('#flashDef').textContent =
        'Nothing is due right now. Turn off "Due cards only" to keep practising, ' +
        'or finish a lesson to unlock its terms.';
      return;
    }
    if (flashIndex >= flashQueue.length) flashIndex = 0;
    var card = flashQueue[flashIndex];
    var cs = cardState(card.id);
    $('#flashCourse').textContent = card.courseTitle + ' · ' + card.lessonTitle +
      (cs.reps ? ' · seen ' + cs.reps + (cs.reps === 1 ? ' time' : ' times') : ' · new card');
    $('#flashTerm').textContent = card.term;
    $('#flashDef').textContent = card.def;
  }
  function gradeFlash(known) {
    if (!flashQueue.length) return;
    var card = flashQueue[flashIndex];
    var cs = cardState(card.id);
    var now = Date.now();
    if (known) {
      cs.reps += 1;
      cs.interval = cs.interval === 0 ? 1 : Math.round(cs.interval * cs.ease);
      cs.ease = Math.min(2.8, cs.ease + 0.05);
      cs.due = now + cs.interval * 24 * 60 * 60 * 1000;
      state.cards[card.id] = cs;
      save();
      addXp(10, 'Flashcard recalled: ' + card.term);
      toast('Next review in ' + cs.interval + ' day' + (cs.interval === 1 ? '' : 's') + '.');
    } else {
      cs.lapses += 1;
      cs.interval = 0;
      cs.ease = Math.max(1.3, cs.ease - 0.2);
      cs.due = now + 10 * 60 * 1000;
      state.cards[card.id] = cs;
      save();
      toast('No problem — this card returns in 10 minutes.');
    }
    flashIndex += 1;
    if ($('#flashDueOnly').checked) {
      flashQueue = dueCards();
      if (flashIndex >= flashQueue.length) flashIndex = 0;
    }
    showFlashCard();
    renderXp();
    checkAchievements();
  }
  $('#flashCard').addEventListener('click', function () { this.classList.toggle('flipped'); });
  $('#flashCard').addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      this.classList.toggle('flipped');
    }
  });
  $('#flashKnowBtn').addEventListener('click', function () { gradeFlash(true); });
  $('#flashAgainBtn').addEventListener('click', function () { gradeFlash(false); });
  $('#flashSkipBtn').addEventListener('click', function () { flashIndex += 1; showFlashCard(); });
  $('#flashDueOnly').addEventListener('change', renderFlashcards);

  /* ================= quiz ================= */
  var quiz = null;
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function buildQuiz(courseId) {
    var pool = courseId === 'all' ? COURSES : COURSES.filter(function (c) { return c.id === courseId; });
    var questions = [];
    pool.forEach(function (c) {
      c.lessons.forEach(function (l) {
        Tutor.sentences(Tutor.stripHtml(l.content)).forEach(function (sentence) {
          var terms = Tutor.keywords(sentence).filter(function (w) { return w.length > 4; });
          if (!terms.length) return;
          var answer = terms[0];
          var distractors = shuffle(
            l.terms.map(function (t) { return t[0].toLowerCase(); })
              .concat(Tutor.keywords(Tutor.stripHtml(l.content)))
              .filter(function (w) { return w !== answer && w.length > 3; })
          ).slice(0, 3);
          if (distractors.length < 3) return;
          questions.push({
            prompt: sentence.replace(new RegExp('\\b' + answer + '\\b', 'i'), '______'),
            answer: answer,
            options: shuffle([answer].concat(distractors)),
            source: c.title + ' · ' + l.title,
          });
        });
      });
    });
    return shuffle(questions).slice(0, 10);
  }
  function renderQuizSetup() {
    var sel = $('#quizCourseSelect');
    var previous = sel.value;
    sel.innerHTML = '<option value="all">All courses (mixed)</option>' +
      COURSES.map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.title) + '</option>';
      }).join('');
    if (previous) sel.value = previous;
    $('#quizBest').textContent = state.quiz.played
      ? 'Best score: ' + state.quiz.best + ' of 10 · ' + state.quiz.played +
        (state.quiz.played === 1 ? ' quiz' : ' quizzes') + ' played · ' +
        Math.round((state.quiz.correct / Math.max(1, state.quiz.total)) * 100) + '% lifetime accuracy.'
      : 'No quizzes yet — your best score will live here.';
  }
  function startQuiz() {
    var questions = buildQuiz($('#quizCourseSelect').value);
    if (!questions.length) { toast('No questions available for that course yet.'); return; }
    quiz = { questions: questions, index: 0, score: 0, streak: 0 };
    $('#quizSetup').hidden = true;
    $('#quizResult').hidden = true;
    $('#quizPlay').hidden = false;
    showQuizQuestion();
  }
  function showQuizQuestion() {
    var q = quiz.questions[quiz.index];
    $('#quizProgressText').textContent = 'Question ' + (quiz.index + 1) + ' of ' + quiz.questions.length;
    $('#quizScoreText').textContent = 'Score ' + quiz.score;
    $('#quizStreakText').textContent = quiz.streak >= 2 ? 'Streak ' + quiz.streak : '';
    $('#quizProgressFill').style.width = (quiz.index / quiz.questions.length) * 100 + '%';
    $('#quizSource').textContent = q.source;
    $('#quizQuestion').textContent = q.prompt;
    $('#quizFeedback').textContent = '';
    $('#quizNextBtn').hidden = true;
    $('#quizOptions').innerHTML = q.options.map(function (opt) {
      return '<button class="quiz-option" data-opt="' + esc(opt) + '">' + esc(opt) + '</button>';
    }).join('');
    $$('#quizOptions .quiz-option').forEach(function (btn) {
      btn.addEventListener('click', function () { answerQuiz(btn); });
    });
  }
  function answerQuiz(btn) {
    var q = quiz.questions[quiz.index];
    var correct = btn.dataset.opt === q.answer;
    $$('#quizOptions .quiz-option').forEach(function (b) {
      b.disabled = true;
      if (b.dataset.opt === q.answer) b.classList.add('correct');
      else if (b === btn) b.classList.add('wrong');
    });
    if (correct) {
      quiz.score += 1;
      quiz.streak += 1;
      $('#quizFeedback').innerHTML = 'Correct — <strong>' + esc(q.answer) + '</strong> it is.';
      addXp(15, 'Quiz answer');
    } else {
      quiz.streak = 0;
      $('#quizFeedback').innerHTML = 'Not quite — the lesson says <strong>' + esc(q.answer) + '</strong>.';
    }
    $('#quizScoreText').textContent = 'Score ' + quiz.score;
    $('#quizStreakText').textContent = quiz.streak >= 2 ? 'Streak ' + quiz.streak : '';
    $('#quizNextBtn').hidden = false;
    $('#quizNextBtn').textContent =
      quiz.index === quiz.questions.length - 1 ? 'See results' : 'Next question';
  }
  function finishQuiz() {
    state.quiz.played += 1;
    state.quiz.correct += quiz.score;
    state.quiz.total += quiz.questions.length;
    state.quiz.best = Math.max(state.quiz.best, quiz.score);
    save();
    $('#quizPlay').hidden = true;
    var pct = Math.round((quiz.score / quiz.questions.length) * 100);
    var verdict = pct === 100 ? 'Flawless. The tutor is impressed.'
      : pct >= 80 ? 'Excellent — near mastery.'
      : pct >= 50 ? 'Solid. Flashcards will patch the gaps.'
      : 'Every expert started here. Revisit the lessons and retry.';
    $('#quizResult').hidden = false;
    $('#quizResult').innerHTML =
      '<div class="quiz-result">' +
        '<div class="score">' + quiz.score + ' / ' + quiz.questions.length + '</div>' +
        '<p>' + verdict + '</p>' +
        '<div class="quiz-result-actions">' +
          '<button class="btn btn-primary btn-large" id="quizAgainBtn">Play again</button>' +
          '<button class="btn btn-large" id="quizCardsBtn">Review flashcards</button>' +
          '<button class="btn btn-large" id="quizSetupBtn">Change course</button>' +
        '</div></div>';
    $('#quizAgainBtn').addEventListener('click', startQuiz);
    $('#quizCardsBtn').addEventListener('click', function () { show('flashcards'); });
    $('#quizSetupBtn').addEventListener('click', function () {
      $('#quizResult').hidden = true;
      $('#quizSetup').hidden = false;
      renderQuizSetup();
    });
    renderQuizSetup();
    checkAchievements();
  }
  $('#startQuizBtn').addEventListener('click', startQuiz);
  $('#quizNextBtn').addEventListener('click', function () {
    quiz.index += 1;
    if (quiz.index >= quiz.questions.length) finishQuiz();
    else showQuizQuestion();
  });

  /* ================= achievements ================= */
  var ACHIEVEMENTS = [
    { id: 'first-enroll', name: 'First Steps', desc: 'Enroll in your first course.',
      test: function () { return enrolledCount() >= 1; } },
    { id: 'first-lesson', name: 'Opening Scene', desc: 'Complete your first lesson.',
      test: function () { return completedCount() >= 1; } },
    { id: 'course-complete', name: 'Course Crusher', desc: 'Complete every lesson in a course.',
      test: function () { return COURSES.some(function (c) { return courseProgress(c).pct === 100; }); } },
    { id: 'half-catalog', name: 'Halfway There', desc: 'Complete half of all demo lessons.',
      test: function () { return completedCount() >= Math.ceil(totalLessons() / 2); } },
    { id: 'tutor-friend', name: 'Good Questions', desc: 'Ask the tutor 5 questions.',
      test: function () { return state.tutorAsks >= 5; } },
    { id: 'quiz-perfect', name: 'Flawless', desc: 'Score 10 of 10 in the quiz.',
      test: function () { return state.quiz.best >= 10; } },
    { id: 'quiz-regular', name: 'Quiz Regular', desc: 'Play 3 quizzes.',
      test: function () { return state.quiz.played >= 3; } },
    { id: 'card-collector', name: 'Card Collector', desc: 'Recall 10 flashcards.',
      test: function () {
        return Object.values(state.cards).reduce(function (n, c) { return n + (c.reps || 0); }, 0) >= 10;
      } },
    { id: 'xp-500', name: 'High Voltage', desc: 'Earn 500 XP.',
      test: function () { return state.xp >= 500; } },
    { id: 'level-5', name: 'Level Five', desc: 'Reach level 5.',
      test: function () { return levelFor(state.xp).level >= 5; } },
    { id: 'streak-3', name: 'Consistent', desc: 'Learn on 3 different days.',
      test: function () { return Object.keys(state.activity).length >= 3; } },
    { id: 'polymath', name: 'Polymath', desc: 'Complete a lesson in every subject.',
      test: function () {
        var cats = new Set();
        COURSES.forEach(function (c) {
          if (c.lessons.some(function (l) { return state.completed[l.id]; })) cats.add(c.category);
        });
        return cats.size >= new Set(COURSES.map(function (c) { return c.category; })).size;
      } },
  ];
  var achFilter = 'all';
  function checkAchievements() {
    var newly = [];
    ACHIEVEMENTS.forEach(function (a) {
      if (!state.unlocked[a.id] && a.test()) {
        state.unlocked[a.id] = todayKey(0);
        newly.push(a);
      }
    });
    if (newly.length) {
      save();
      newly.forEach(function (a) { toast('Achievement unlocked: ' + a.name); });
    }
    if (currentView === 'achievements') renderAchievements();
  }
  function renderAchievements() {
    var unlocked = ACHIEVEMENTS.filter(function (a) { return state.unlocked[a.id]; }).length;
    $('#achSummary').textContent = unlocked + ' of ' + ACHIEVEMENTS.length +
      ' unlocked. Achievements mark real milestones — lessons finished, cards recalled, quizzes mastered.';
    var list = ACHIEVEMENTS.filter(function (a) {
      if (achFilter === 'unlocked') return !!state.unlocked[a.id];
      if (achFilter === 'locked') return !state.unlocked[a.id];
      return true;
    });
    $('#achEmpty').hidden = list.length > 0;
    var checkSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 12.5 5 5L19.5 7"/></svg>';
    var lockSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
    $('#achGrid').innerHTML = list.map(function (a) {
      var isUnlocked = !!state.unlocked[a.id];
      return '<div class="ach-card ' + (isUnlocked ? 'unlocked' : 'locked') + '">' +
        '<span class="ach-mark">' + (isUnlocked ? checkSvg : lockSvg) + '</span>' +
        '<h3>' + esc(a.name) + '</h3><p>' + esc(a.desc) + '</p>' +
        '<small>' + (isUnlocked ? 'Unlocked ' + esc(state.unlocked[a.id]) : 'Locked') + '</small></div>';
    }).join('');
  }
  $$('[data-ach-filter]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      achFilter = btn.dataset.achFilter;
      $$('[data-ach-filter]').forEach(function (b) {
        b.classList.toggle('is-active', b === btn);
        b.setAttribute('aria-pressed', String(b === btn));
      });
      renderAchievements();
    });
  });

  /* ================= optional backend connection ================= */
  function apiBase() { return (localStorage.getItem(API_KEY) || '').replace(/\/$/, ''); }
  function setApiStatus(text, warn) {
    var el = $('#apiStatus');
    el.hidden = !text;
    el.textContent = text || '';
    el.classList.toggle('warn', !!warn);
  }
  async function loadRemoteCatalog() {
    var base = apiBase();
    if (!base) { setApiStatus(''); return; }
    try {
      var res = await fetch(base + '/api/courses', { headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var data = await res.json();
      var remote = (data.courses || []).filter(function (c) { return c && c.title; });
      if (!remote.length) throw new Error('empty catalog');
      var matched = 0;
      remote.forEach(function (rc) {
        var local = COURSES.find(function (c) {
          return c.title.toLowerCase() === String(rc.title).toLowerCase();
        });
        if (local) {
          matched++;
          if (rc.description) local.description = rc.description;
          if (rc.category) local.category = rc.category;
          if (rc.level) local.level = rc.level.charAt(0).toUpperCase() + rc.level.slice(1);
          if (rc.duration) local.duration = rc.duration;
          if (rc.instructor && rc.instructor.name) local.instructor = rc.instructor.name;
        }
      });
      setApiStatus('Connected to ' + base + ' — live catalog loaded (' + remote.length +
        (remote.length === 1 ? ' course' : ' courses') + ', ' + matched + ' matched to demo lessons).');
      renderCategoryChips();
      renderCatalog();
    } catch (err) {
      setApiStatus('Could not reach ' + base + '/api/courses (' + err.message +
        ') — running on local demo data instead.', true);
    }
  }
  function openApiModal() {
    $('#apiBaseInput').value = apiBase();
    $('#apiTestResult').textContent = '';
    $('#apiModal').hidden = false;
    $('#apiBaseInput').focus();
  }
  function closeApiModal() { var m = $('#apiModal'); if (m) m.hidden = true; }
  $('#apiSettingsBtn').addEventListener('click', openApiModal);
  $('#apiCloseBtn').addEventListener('click', closeApiModal);
  $('#apiModal').addEventListener('click', function (e) { if (e.target === this) closeApiModal(); });
  $('#apiClearBtn').addEventListener('click', function () {
    localStorage.removeItem(API_KEY);
    $('#apiBaseInput').value = '';
    setApiStatus('');
    toast('Using local demo data.');
    closeApiModal();
  });
  $('#apiSaveBtn').addEventListener('click', function () {
    var value = $('#apiBaseInput').value.trim().replace(/\/$/, '');
    if (value) localStorage.setItem(API_KEY, value);
    else localStorage.removeItem(API_KEY);
    closeApiModal();
    loadRemoteCatalog();
  });
  $('#apiTestBtn').addEventListener('click', async function () {
    var base = $('#apiBaseInput').value.trim().replace(/\/$/, '');
    var out = $('#apiTestResult');
    if (!base) { out.textContent = 'Enter a base URL first.'; return; }
    out.textContent = 'Testing ' + base + '/api/health …';
    try {
      var res = await fetch(base + '/api/health', { headers: { accept: 'application/json' } });
      var data = await res.json().catch(function () { return {}; });
      out.textContent = res.ok
        ? 'Backend reachable — status ' + (data.status || 'ok') +
          ', database ' + (data.database || 'unknown') +
          ', tutor mode ' + (data.tutorMode || 'unknown') + '.'
        : 'Backend answered HTTP ' + res.status + ' — check the deployment.';
    } catch (err) {
      out.textContent = 'Could not reach that URL (' + err.message +
        '). The demo will fall back to local data.';
    }
  });

  /* ================= init ================= */
  loadState();
  renderAccountArea();
  renderCategoryChips();
  renderQuizSetup();
  renderXp();
  renderCatalog();
  checkAchievements();
  loadRemoteCatalog();
})();
