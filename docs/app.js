/* ScholarBot live demo — interactive learning universe.
 * Static, no build step. State persists in localStorage; an optional
 * deployed ScholarBot backend can supply the live catalog (GET
 * /api/courses) and health check, with graceful local fallback. */
(function () {
  'use strict';

  var COURSES = window.SCHOLARBOT_COURSES || [];
  var Tutor = window.ScholarBotTutor;
  var LS_KEY = 'scholarbot-demo-v1';
  var API_KEY = 'scholarbot-demo-api-base';

  /* ---------------- state ---------------- */
  function freshState() {
    return {
      enrolled: {},          // courseId -> true
      completed: {},         // lessonId -> true
      xp: 0,
      activity: {},          // 'YYYY-MM-DD' -> xp earned
      cards: {},             // cardId -> {ease, interval, due, reps, lapses}
      quiz: { played: 0, correct: 0, total: 0, best: 0 },
      tutorAsks: 0,
      lastLesson: null,      // {courseId, lessonId}
      unlocked: {},          // achievementId -> date
    };
  }
  var state = freshState();
  try {
    var saved = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      state = Object.assign(freshState(), saved);
    }
  } catch (e) { /* corrupted storage -> fresh demo */ }

  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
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
    save();
    renderXp();
    if (label) toast('+' + amount + ' XP · ' + label);
    checkAchievements();
  }
  function levelFor(xp) {
    // Level n needs 100 * n * (n-1) / 2 cumulative XP (0,100,300,600,...)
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

  /* ---------------- helpers ---------------- */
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
  function totalLessons() {
    return COURSES.reduce(function (n, c) { return n + c.lessons.length; }, 0);
  }
  function completedCount() {
    return Object.keys(state.completed).filter(function (k) { return state.completed[k]; }).length;
  }
  var toastTimer = null;
  function toast(text) {
    var el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 3200);
  }
  function confetti() {
    var canvas = $('#confetti');
    var ctx = canvas.getContext('2d');
    canvas.width = innerWidth; canvas.height = innerHeight;
    var colors = ['#f59e0b', '#a78bfa', '#34d399', '#f472b6', '#38bdf8'];
    var parts = Array.from({ length: 130 }, function () {
      return {
        x: Math.random() * canvas.width, y: -20 - Math.random() * canvas.height * 0.35,
        w: 6 + Math.random() * 7, h: 8 + Math.random() * 9,
        vy: 2.4 + Math.random() * 3.4, vx: -1.6 + Math.random() * 3.2,
        rot: Math.random() * Math.PI, vr: -0.12 + Math.random() * 0.24,
        color: colors[Math.floor(Math.random() * colors.length)],
      };
    });
    var start = performance.now();
    (function frame(now) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      parts.forEach(function (p) {
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      if (now - start < 2400) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    })(start);
  }

  /* ---------------- navigation ---------------- */
  var currentView = 'universe';
  var currentCourseId = null;
  var currentLessonId = null;
  function show(view) {
    currentView = view;
    $$('.view').forEach(function (v) { v.classList.remove('is-active'); });
    var el = $('#view-' + view);
    if (el) el.classList.add('is-active');
    $$('.nav-btn').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.nav === view);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (view === 'dashboard') renderDashboard();
    if (view === 'flashcards') renderFlashcards();
    if (view === 'achievements') renderAchievements();
    if (view === 'universe') renderCatalog();
  }
  document.addEventListener('click', function (e) {
    var nav = e.target.closest('[data-nav]');
    if (nav) { e.preventDefault(); show(nav.dataset.nav); }
  });

  /* ---------------- XP chip / hero ---------------- */
  function renderXp() {
    var info = levelFor(state.xp);
    $('#xpLevel').textContent = 'Lv ' + info.level;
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
      [COURSES.length, 'courses in the universe'],
      [totalLessons(), 'interactive lessons'],
      [learners.toLocaleString(), 'learners (demo data)'],
      [streak() + ' 🔥', 'your day streak'],
      [completedCount() + '/' + totalLessons(), 'lessons you finished'],
    ];
    $('#heroStats').innerHTML = stats.map(function (s) {
      return '<div class="stat-card"><strong>' + esc(s[0]) + '</strong><span>' + esc(s[1]) + '</span></div>';
    }).join('');
    $('#continueBtn').textContent = state.lastLesson
      ? '▶ Continue where you left off'
      : '▶ Start learning';
  }
  $('#continueBtn').addEventListener('click', function () {
    if (state.lastLesson && courseById(state.lastLesson.courseId)) {
      openLesson(state.lastLesson.courseId, state.lastLesson.lessonId);
    } else {
      openCourse(COURSES[0].id);
    }
  });

  /* ---------------- catalog ---------------- */
  var activeCategory = '';
  function renderCategoryChips() {
    var cats = [''].concat(Array.from(new Set(COURSES.map(function (c) { return c.category; }))));
    $('#categoryChips').innerHTML = cats.map(function (cat) {
      return '<button class="chip' + (cat === activeCategory ? ' is-active' : '') +
        '" data-cat="' + esc(cat) + '">' + esc(cat || 'All') + '</button>';
    }).join('');
    $$('#categoryChips .chip').forEach(function (chip) {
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
    list.sort(function (a, b) {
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
    $('#courseGrid').innerHTML = list.map(function (c, i) {
      var p = courseProgress(c);
      var enrolled = !!state.enrolled[c.id];
      return (
        '<article class="course-card" style="--hue:' + c.hue + ';animation-delay:' + (i * 60) + 'ms">' +
          '<div class="course-banner"><span class="course-icon">' + c.icon + '</span>' +
            '<span class="course-level">' + esc(c.level) + '</span></div>' +
          '<div class="course-body">' +
            '<span class="course-cat">' + esc(c.category) + '</span>' +
            '<h3>' + esc(c.title) + '</h3>' +
            '<p class="course-desc">' + esc(c.description) + '</p>' +
            '<div class="course-meta"><span>⭐ ' + c.rating + '</span>' +
              '<span>👥 ' + c.learners.toLocaleString() + '</span>' +
              '<span>🕐 ' + c.duration + 'h</span>' +
              '<span>🎬 ' + c.lessons.length + ' lessons</span></div>' +
            '<div class="progress-track"><span style="width:' + p.pct + '%"></span></div>' +
            '<div class="course-meta"><span>' + p.done + '/' + p.total + ' lessons · ' + p.pct + '%</span>' +
              (enrolled ? '<span class="enrolled-tag">✓ Enrolled</span>' : '') + '</div>' +
            '<div class="course-actions">' +
              '<button class="primary-btn" data-open-course="' + c.id + '">' +
                (p.done > 0 ? 'Continue course' : 'View course') + '</button>' +
              (enrolled
                ? '<button class="ghost-btn" data-unenroll="' + c.id + '">Unenroll</button>'
                : '<button class="ghost-btn" data-enroll="' + c.id + '">Enroll free</button>') +
            '</div>' +
          '</div>' +
        '</article>'
      );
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
  function enroll(courseId, celebrate) {
    if (state.enrolled[courseId]) return;
    state.enrolled[courseId] = true;
    save();
    if (celebrate) {
      addXp(25, 'Enrolled in ' + courseById(courseId).title);
      confetti();
    }
    checkAchievements();
    if (currentView === 'universe') renderCatalog();
    if (currentView === 'course') openCourse(courseId, true);
  }

  /* ---------------- course detail ---------------- */
  function openCourse(courseId, keepScroll) {
    var c = courseById(courseId);
    if (!c) return;
    currentCourseId = courseId;
    var p = courseProgress(c);
    var enrolled = !!state.enrolled[c.id];
    $('#courseDetail').innerHTML =
      '<div class="course-hero" style="--hue:' + c.hue + '">' +
        '<span class="course-cat" style="color:#fff">' + c.icon + ' ' + esc(c.category) + ' · ' + esc(c.level) + '</span>' +
        '<h2>' + esc(c.title) + '</h2>' +
        '<p style="max-width:760px;line-height:1.65">' + esc(c.description) + '</p>' +
        '<div class="course-meta" style="color:#fff"><span>⭐ ' + c.rating + '</span>' +
          '<span>👥 ' + c.learners.toLocaleString() + ' learners</span>' +
          '<span>🕐 ' + c.duration + ' hours</span>' +
          '<span>🎓 ' + esc(c.instructor) + '</span></div>' +
        '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:20px;align-items:center">' +
          (enrolled
            ? '<span class="enrolled-tag" style="color:#a7f3d0">✓ You are enrolled</span>'
            : '<button class="primary-btn big" id="detailEnrollBtn">Enroll free (+25 XP)</button>') +
          '<span>' + p.done + '/' + p.total + ' lessons complete · ' + p.pct + '%</span>' +
        '</div>' +
        '<div class="progress-track" style="margin-top:14px;background:rgba(0,0,0,.3)"><span style="width:' + p.pct + '%"></span></div>' +
      '</div>' +
      '<div class="lesson-list">' +
        c.lessons.map(function (l, i) {
          var done = !!state.completed[l.id];
          return '<button class="lesson-row' + (done ? ' done' : '') + '" data-lesson="' + l.id + '">' +
            '<span class="lesson-num">' + (done ? '✓' : i + 1) + '</span>' +
            '<span class="grow"><strong>' + esc(l.title) + '</strong>' +
              '<small>' + esc(l.description) + ' · ' + l.duration + ' min</small></span>' +
            (l.isFree ? '<span class="free-tag">FREE PREVIEW</span>' : '') +
            '<span aria-hidden="true">→</span></button>';
        }).join('') +
      '</div>';
    var enrollBtn = $('#detailEnrollBtn');
    if (enrollBtn) enrollBtn.addEventListener('click', function () { enroll(c.id, true); });
    $$('#courseDetail [data-lesson]').forEach(function (b) {
      b.addEventListener('click', function () { openLesson(c.id, b.dataset.lesson); });
    });
    show('course');
    if (keepScroll) window.scrollTo(0, 0);
  }
  $('#backToCourseBtn').addEventListener('click', function () {
    if (currentCourseId) openCourse(currentCourseId);
    else show('universe');
  });

  /* ---------------- lesson player + tutor ---------------- */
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
      '<span class="course-cat">' + c.icon + ' ' + esc(c.title) + ' · Lesson ' + (idx + 1) + ' of ' + c.lessons.length + '</span>' +
      '<h2>' + esc(l.title) + '</h2>' +
      '<p class="muted">' + esc(l.description) + ' · ' + l.duration + ' min' +
        (l.isFree ? ' · <span class="free-tag">FREE PREVIEW</span>' : '') + '</p>';
    $('#lessonProgressFill').style.width = p.pct + '%';
    $('#lessonBody').innerHTML = l.content;
    $('#lessonTerms').innerHTML =
      '<h3>Key terms</h3><div class="term-grid">' +
      l.terms.map(function (t) {
        return '<div class="term-card"><strong>' + esc(t[0]) + '</strong><p>' + esc(t[1]) + '</p></div>';
      }).join('') + '</div>';
    var done = !!state.completed[l.id];
    var completeBtn = $('#completeLessonBtn');
    completeBtn.disabled = done;
    completeBtn.textContent = done ? '✓ Completed' : '✓ Mark complete (+50 XP)';
    $('#prevLessonBtn').disabled = idx === 0;
    $('#nextLessonBtn').disabled = idx === c.lessons.length - 1;
    $('#prevLessonBtn').onclick = function () {
      if (idx > 0) openLesson(courseId, c.lessons[idx - 1].id);
    };
    $('#nextLessonBtn').onclick = function () {
      if (idx < c.lessons.length - 1) openLesson(courseId, c.lessons[idx + 1].id);
    };
    completeBtn.onclick = function () {
      if (state.completed[l.id]) return;
      state.completed[l.id] = true;
      if (!state.enrolled[courseId]) state.enrolled[courseId] = true;
      save();
      addXp(50, 'Lesson complete: ' + l.title);
      confetti();
      openLesson(courseId, lessonId);
    };
    chatHistory = [];
    $('#chatLog').innerHTML = '';
    pushChat('bot',
      'Hey! I am your ScholarBot tutor for **' + l.title + '**. ' +
      'Ask me to explain a concept, summarize the lesson, give an example, or quiz you — ' +
      'in demo mode I answer from the lesson content itself.');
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
    div.className = 'msg ' + (role === 'user' ? 'user' : 'bot');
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
      lessonTitle: l.title, lessonDescription: l.description,
      lessonContent: l.content,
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
  $$('.quick-prompts button').forEach(function (b) {
    b.addEventListener('click', function () { askTutor(b.dataset.prompt); });
  });

  /* ---------------- dashboard / analytics ---------------- */
  function renderDashboard() {
    var info = levelFor(state.xp);
    var enrolledCount = Object.keys(state.enrolled).filter(function (k) { return state.enrolled[k]; }).length;
    var cards = [
      ['⚡ Level ' + info.level, state.xp + ' XP total'],
      ['🔥 ' + streak() + ' day' + (streak() === 1 ? '' : 's'), 'current streak'],
      ['🎬 ' + completedCount() + '/' + totalLessons(), 'lessons completed'],
      ['🎓 ' + enrolledCount, 'courses enrolled'],
      ['🎯 ' + (state.quiz.total ? Math.round((state.quiz.correct / state.quiz.total) * 100) + '%' : '—'), 'quiz accuracy'],
      ['🤖 ' + state.tutorAsks, 'tutor questions asked'],
    ];
    $('#dashCards').innerHTML = cards.map(function (c) {
      return '<div class="panel dash-card"><span>' + esc(c[1]) + '</span><strong>' + esc(c[0]) + '</strong></div>';
    }).join('');

    $('#courseBars').innerHTML = COURSES.map(function (c) {
      var p = courseProgress(c);
      return '<div class="bar-row"><div class="bar-label"><span>' + c.icon + ' ' + esc(c.title) +
        '</span><span>' + p.pct + '%</span></div>' +
        '<div class="progress-track"><span style="width:' + p.pct + '%"></span></div></div>';
    }).join('');

    var next = [];
    COURSES.forEach(function (c) {
      var l = c.lessons.find(function (x) { return !state.completed[x.id]; });
      if (l && (state.enrolled[c.id] || next.length < 2)) {
        next.push({ course: c, lesson: l });
      }
    });
    $('#nextUp').innerHTML = next.length
      ? next.slice(0, 4).map(function (n) {
          return '<div class="next-item"><span>' + n.course.icon + ' <strong>' + esc(n.lesson.title) +
            '</strong><br /><small class="muted">' + esc(n.course.title) + '</small></span>' +
            '<button class="ghost-btn" data-next-lesson="' + n.course.id + ':' + n.lesson.id + '">Open →</button></div>';
        }).join('')
      : '<p class="muted">Everything is complete. Legend. 🏆</p>';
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
    var canvas = $('#radarChart');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var cats = Array.from(new Set(COURSES.map(function (c) { return c.category; })));
    var values = cats.map(function (cat) {
      var lessons = COURSES.filter(function (c) { return c.category === cat; })
        .reduce(function (acc, c) { return acc.concat(c.lessons); }, []);
      var done = lessons.filter(function (l) { return state.completed[l.id]; }).length;
      return lessons.length ? done / lessons.length : 0;
    });
    var cx = canvas.width / 2, cy = canvas.height / 2 + 6;
    var R = Math.min(cx, cy) - 52;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = '600 12px system-ui';
    [0.25, 0.5, 0.75, 1].forEach(function (ring) {
      ctx.beginPath();
      cats.forEach(function (_, i) {
        var a = (Math.PI * 2 * i) / cats.length - Math.PI / 2;
        var x = cx + Math.cos(a) * R * ring, y = cy + Math.sin(a) * R * ring;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.strokeStyle = 'rgba(167,139,250,0.25)';
      ctx.stroke();
    });
    cats.forEach(function (cat, i) {
      var a = (Math.PI * 2 * i) / cats.length - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      ctx.strokeStyle = 'rgba(167,139,250,0.18)';
      ctx.stroke();
      ctx.fillStyle = '#b8aede';
      ctx.textAlign = 'center';
      ctx.fillText(cat, cx + Math.cos(a) * (R + 30), cy + Math.sin(a) * (R + 22) + 4);
    });
    ctx.beginPath();
    values.forEach(function (v, i) {
      var a = (Math.PI * 2 * i) / cats.length - Math.PI / 2;
      var r = Math.max(R * v, 3);
      var x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(245,158,11,0.35)';
    ctx.fill();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.lineWidth = 1;
  }
  function drawWeek() {
    var canvas = $('#weekChart');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var days = [];
    for (var i = 6; i >= 0; i--) {
      var key = todayKey(-i);
      days.push({
        label: new Date(key + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short' }),
        xp: state.activity[key] || 0,
      });
    }
    var max = Math.max.apply(null, days.map(function (d) { return d.xp; }).concat([50]));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var bw = canvas.width / days.length;
    days.forEach(function (d, i) {
      var h = (d.xp / max) * (canvas.height - 56);
      var x = i * bw + bw * 0.22, y = canvas.height - 34 - h;
      var grad = ctx.createLinearGradient(0, y, 0, canvas.height - 34);
      grad.addColorStop(0, '#fbbf24');
      grad.addColorStop(1, '#8b5cf6');
      ctx.fillStyle = d.xp ? grad : 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.roundRect(x, d.xp ? y : canvas.height - 40, bw * 0.56, d.xp ? h : 6, 7);
      ctx.fill();
      ctx.fillStyle = '#b8aede';
      ctx.font = '600 12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(d.label, i * bw + bw / 2, canvas.height - 14);
      if (d.xp) ctx.fillText(String(d.xp), i * bw + bw / 2, y - 7);
    });
  }
  $('#resetDemoBtn').addEventListener('click', function () {
    state = freshState();
    save();
    renderXp(); renderDashboard(); renderCatalog();
    toast('Demo progress reset. Fresh universe.');
  });

  /* ---------------- flashcards (spaced repetition) ---------------- */
  function allCards() {
    var cards = [];
    COURSES.forEach(function (c) {
      c.lessons.forEach(function (l) {
        l.terms.forEach(function (t, i) {
          cards.push({
            id: l.id + '-term-' + i,
            term: t[0], def: t[1],
            courseTitle: c.title, lessonTitle: l.title, icon: c.icon,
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
    return allCards().filter(function (card) {
      return cardState(card.id).due <= now;
    });
  }
  var flashQueue = [];
  var flashIndex = 0;
  function renderFlashcards() {
    var dueOnly = $('#flashDueOnly').checked;
    var pool = dueOnly ? dueCards() : allCards();
    // Deterministic-ish shuffle that keeps due order stable per session.
    flashQueue = pool.slice().sort(function (a, b) {
      return cardState(a.id).due - cardState(b.id).due;
    });
    flashIndex = 0;
    var known = allCards().filter(function (c) { return cardState(c.id).reps > 0; }).length;
    $('#flashSummary').textContent =
      dueCards().length + ' cards due now · ' + known + '/' + allCards().length +
      ' cards started · intervals grow each time you recall a card (SM-2 lite).';
    showFlashCard();
    renderXp();
  }
  function showFlashCard() {
    var cardEl = $('#flashCard');
    cardEl.classList.remove('flipped');
    if (!flashQueue.length) {
      $('#flashCourse').textContent = '🎉 All caught up';
      $('#flashTerm').textContent = 'No cards due';
      $('#flashDef').textContent =
        'Nothing is due right now. Uncheck "Due cards only" to keep practising, or finish a lesson to unlock its terms.';
      return;
    }
    if (flashIndex >= flashQueue.length) flashIndex = 0;
    var card = flashQueue[flashIndex];
    var cs = cardState(card.id);
    $('#flashCourse').textContent =
      card.icon + ' ' + card.courseTitle + ' · ' + card.lessonTitle +
      (cs.reps ? ' · seen ' + cs.reps + '×' : ' · new');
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
      cs.due = now + 10 * 60 * 1000; // back in 10 minutes
      state.cards[card.id] = cs;
      save();
      toast('No worries — this card returns in 10 minutes.');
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
  $('#flashCard').addEventListener('click', function () {
    this.classList.toggle('flipped');
  });
  $('#flashCard').addEventListener('keydown', function (e) {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      this.classList.toggle('flipped');
    }
  });
  $('#flashKnowBtn').addEventListener('click', function () { gradeFlash(true); });
  $('#flashAgainBtn').addEventListener('click', function () { gradeFlash(false); });
  $('#flashSkipBtn').addEventListener('click', function () {
    flashIndex += 1;
    showFlashCard();
  });
  $('#flashDueOnly').addEventListener('change', renderFlashcards);

  /* ---------------- quiz arena ---------------- */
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
    var pool = courseId === 'all'
      ? COURSES
      : COURSES.filter(function (c) { return c.id === courseId; });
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
            source: c.icon + ' ' + c.title + ' · ' + l.title,
          });
        });
      });
    });
    return shuffle(questions).slice(0, 10);
  }
  function renderQuizSetup() {
    var sel = $('#quizCourseSelect');
    sel.innerHTML = '<option value="all">All courses (mixed)</option>' +
      COURSES.map(function (c) {
        return '<option value="' + c.id + '">' + c.icon + ' ' + esc(c.title) + '</option>';
      }).join('');
    $('#quizBest').textContent = state.quiz.played
      ? 'Best score: ' + state.quiz.best + '/10 · ' + state.quiz.played + ' quiz' +
        (state.quiz.played === 1 ? '' : 'zes') + ' played · ' +
        Math.round((state.quiz.correct / Math.max(1, state.quiz.total)) * 100) + '% lifetime accuracy'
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
    $('#quizProgressText').textContent = 'Question ' + (quiz.index + 1) + ' / ' + quiz.questions.length;
    $('#quizScoreText').textContent = 'Score ' + quiz.score;
    $('#quizStreakText').textContent = quiz.streak >= 2 ? '🔥 streak ' + quiz.streak : '';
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
      $('#quizFeedback').innerHTML = '✅ Correct — <strong>' + esc(q.answer) + '</strong> it is.';
      addXp(15, 'Quiz answer');
    } else {
      quiz.streak = 0;
      $('#quizFeedback').innerHTML =
        '❌ Not quite — the lesson says <strong>' + esc(q.answer) + '</strong>.';
    }
    $('#quizScoreText').textContent = 'Score ' + quiz.score;
    $('#quizStreakText').textContent = quiz.streak >= 2 ? '🔥 streak ' + quiz.streak : '';
    $('#quizNextBtn').hidden = false;
    $('#quizNextBtn').textContent =
      quiz.index === quiz.questions.length - 1 ? 'See results 🏁' : 'Next question →';
  }
  function finishQuiz() {
    state.quiz.played += 1;
    state.quiz.correct += quiz.score;
    state.quiz.total += quiz.questions.length;
    state.quiz.best = Math.max(state.quiz.best, quiz.score);
    save();
    $('#quizPlay').hidden = true;
    var pct = Math.round((quiz.score / quiz.questions.length) * 100);
    var verdict = pct === 100 ? 'Flawless. The tutor is impressed. 🏆'
      : pct >= 80 ? 'Excellent — near mastery.'
      : pct >= 50 ? 'Solid. Flashcards will patch the gaps.'
      : 'Every expert started here. Revisit the lessons and retry.';
    $('#quizResult').hidden = false;
    $('#quizResult').innerHTML =
      '<div style="text-align:center;padding:18px 0">' +
        '<div style="font-size:3.4rem">' + (pct >= 80 ? '🏆' : pct >= 50 ? '🎯' : '🌱') + '</div>' +
        '<h3 style="font-size:2rem;margin:8px 0">' + quiz.score + ' / ' + quiz.questions.length + '</h3>' +
        '<p class="muted">' + verdict + '</p>' +
        '<div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px">' +
          '<button class="primary-btn" id="quizAgainBtn">Play again</button>' +
          '<button class="ghost-btn" id="quizCardsBtn">Review flashcards</button>' +
        '</div></div>';
    if (pct >= 80) confetti();
    $('#quizAgainBtn').addEventListener('click', startQuiz);
    $('#quizCardsBtn').addEventListener('click', function () { show('flashcards'); });
    renderQuizSetup();
    checkAchievements();
  }
  $('#startQuizBtn').addEventListener('click', startQuiz);
  $('#quizNextBtn').addEventListener('click', function () {
    quiz.index += 1;
    if (quiz.index >= quiz.questions.length) finishQuiz();
    else showQuizQuestion();
  });

  /* ---------------- achievements ---------------- */
  var ACHIEVEMENTS = [
    { id: 'first-enroll', icon: '🎓', name: 'First Steps', desc: 'Enroll in your first course.',
      test: function () { return Object.keys(state.enrolled).length >= 1; } },
    { id: 'first-lesson', icon: '🎬', name: 'Opening Scene', desc: 'Complete your first lesson.',
      test: function () { return completedCount() >= 1; } },
    { id: 'course-complete', icon: '🏁', name: 'Course Crusher', desc: 'Complete every lesson in a course.',
      test: function () { return COURSES.some(function (c) { return courseProgress(c).pct === 100; }); } },
    { id: 'half-universe', icon: '🌌', name: 'Half the Universe', desc: 'Complete half of all demo lessons.',
      test: function () { return completedCount() >= Math.ceil(totalLessons() / 2); } },
    { id: 'tutor-friend', icon: '🤖', name: 'Tutor’s Favourite', desc: 'Ask the tutor 5 questions.',
      test: function () { return state.tutorAsks >= 5; } },
    { id: 'quiz-perfect', icon: '🎯', name: 'Flawless', desc: 'Score 10/10 in Quiz Arena.',
      test: function () { return state.quiz.best >= 10; } },
    { id: 'quiz-regular', icon: '🧠', name: 'Arena Regular', desc: 'Play 3 quizzes.',
      test: function () { return state.quiz.played >= 3; } },
    { id: 'card-collector', icon: '🃏', name: 'Card Collector', desc: 'Recall 10 flashcards.',
      test: function () {
        return Object.values(state.cards).reduce(function (n, c) { return n + (c.reps || 0); }, 0) >= 10;
      } },
    { id: 'xp-500', icon: '⚡', name: 'High Voltage', desc: 'Earn 500 XP.',
      test: function () { return state.xp >= 500; } },
    { id: 'level-5', icon: '🚀', name: 'Level Five', desc: 'Reach level 5.',
      test: function () { return levelFor(state.xp).level >= 5; } },
    { id: 'streak-3', icon: '🔥', name: 'On Fire', desc: 'Learn on 3 different days.',
      test: function () { return Object.keys(state.activity).length >= 3; } },
    { id: 'polymath', icon: '🦉', name: 'Polymath', desc: 'Complete a lesson in every category.',
      test: function () {
        var cats = new Set();
        COURSES.forEach(function (c) {
          if (c.lessons.some(function (l) { return state.completed[l.id]; })) cats.add(c.category);
        });
        return cats.size >= new Set(COURSES.map(function (c) { return c.category; })).size;
      } },
  ];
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
      newly.forEach(function (a) {
        toast('🏆 Achievement unlocked: ' + a.name);
      });
      confetti();
    }
    if (currentView === 'achievements') renderAchievements();
  }
  function renderAchievements() {
    var unlocked = ACHIEVEMENTS.filter(function (a) { return state.unlocked[a.id]; }).length;
    $('#achSummary').textContent = unlocked + ' of ' + ACHIEVEMENTS.length + ' unlocked.';
    $('#achGrid').innerHTML = ACHIEVEMENTS.map(function (a) {
      var isUnlocked = !!state.unlocked[a.id];
      return '<div class="panel ach-card' + (isUnlocked ? ' unlocked' : '') + '">' +
        '<span class="ach-icon">' + a.icon + '</span>' +
        '<h3>' + esc(a.name) + '</h3><p>' + esc(a.desc) + '</p>' +
        '<small class="muted">' + (isUnlocked ? 'Unlocked ' + esc(state.unlocked[a.id]) : 'Locked') + '</small></div>';
    }).join('');
  }

  /* ---------------- optional backend connection ---------------- */
  function apiBase() {
    return (localStorage.getItem(API_KEY) || '').replace(/\/$/, '');
  }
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
      // Merge live catalog metadata over demo courses with matching titles;
      // demo lessons/tutor remain local so the experience never breaks.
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
      setApiStatus(
        '🟢 Connected to ' + base + ' — live catalog loaded (' + remote.length +
        ' course' + (remote.length === 1 ? '' : 's') + ', ' + matched + ' matched to demo lessons).'
      );
      renderCategoryChips();
      renderCatalog();
    } catch (err) {
      setApiStatus(
        '🟡 Could not reach ' + base + '/api/courses (' + err.message +
        ') — running on local demo data instead.',
        true
      );
    }
  }
  function openApiModal() {
    $('#apiBaseInput').value = apiBase();
    $('#apiTestResult').textContent = '';
    $('#apiModal').hidden = false;
    $('#apiBaseInput').focus();
  }
  function closeApiModal() { $('#apiModal').hidden = true; }
  $('#apiSettingsBtn').addEventListener('click', openApiModal);
  $('#apiCloseBtn').addEventListener('click', closeApiModal);
  $('#apiModal').addEventListener('click', function (e) {
    if (e.target === this) closeApiModal();
  });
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
        ? '✅ Backend reachable — status ' + (data.status || 'ok') +
          ', database ' + (data.database || 'unknown') +
          ', tutor mode ' + (data.tutorMode || 'unknown') + '.'
        : '⚠️ Backend answered HTTP ' + res.status + ' — check the deployment.';
    } catch (err) {
      out.textContent = '❌ Could not reach that URL (' + err.message +
        '). The demo will fall back to local data.';
    }
  });

  /* ---------------- starfield ---------------- */
  (function starfield() {
    var canvas = $('#starfield');
    var ctx = canvas.getContext('2d');
    var stars = [];
    function resize() {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
      stars = Array.from({ length: Math.min(170, Math.floor(innerWidth / 8)) }, function () {
        return {
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: Math.random() * 1.6 + 0.3,
          phase: Math.random() * Math.PI * 2,
          speed: 0.008 + Math.random() * 0.02,
        };
      });
    }
    resize();
    addEventListener('resize', resize);
    (function frame(t) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      stars.forEach(function (s) {
        var alpha = 0.35 + 0.65 * Math.abs(Math.sin(s.phase + t * s.speed * 0.06));
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(220,210,255,' + alpha.toFixed(3) + ')';
        ctx.fill();
      });
      requestAnimationFrame(frame);
    })(0);
  })();

  /* ---------------- init ---------------- */
  renderCategoryChips();
  renderQuizSetup();
  renderXp();
  renderCatalog();
  checkAchievements();
  loadRemoteCatalog();
})();
