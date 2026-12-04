/* ==========================================================================
   타자 위젯 — app.js
   세 가지 모드 · 한글 IME 조합 처리 · 실시간 타수/정확도 · 기록 저장
   ========================================================================== */
(function () {
  'use strict';

  const D = window.TW_DATA;
  const Sfx = window.TW_SFX;
  const DESKTOP = window.typingWidget || null;
  const APP_VERSION = '2.0.0';

  const $ = function (id) { return document.getElementById(id); };
  const CH = function (t) { return Array.from(String(t)); };
  const clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  const now = function () { return Date.now(); };

  /* ── 저장 ────────────────────────────────────────────
     공용 버전은 자기 열쇠만 씁니다. 같은 사이트 주소에서 다른 타자 위젯을 함께 열어도
     저장된 과목·문장·기록이 절대 섞이지 않도록, 이 앱에만 있는 이름을 씁니다.
     서버로 보내지 않고 이 브라우저에만 저장해요. */
  const KEY = 'studytype_open_v2_k91f';

  const DEFAULTS = {
    v: 2,
    settings: { theme: 'cream', sound: true, opacity: 100, font: 'm' },
    stats: {
      seconds: 0, chars: 0, judged: 0, correct: 0, sentences: 0,
      days: {}, bestCpm: 0, bestAcc: 0, modeBest: {},
      rain: { slow: 0, normal: 0, fast: 0 }
    },
    rainSet: 'daily',
    subjects: [],   /* { id, name, sample } */
    items: [],      /* { id, subject, chapter, tag, text, sample } */
    words: [],      /* ['용어', ...] */
    myQuotes: []    /* { id, text, source } */
  };

  const uid = function (p) { return p + now().toString(36) + Math.random().toString(36).slice(2, 5); };
  const clone = function (o) { return JSON.parse(JSON.stringify(o)); };

  /* 처음 연 사람에게는 사용법을 보여 주는 예시 과목 3문장을 담아 둡니다.
     목록 관리에서 '예시 지우기' 한 번이면 사라져요. */
  function seedSample() {
    const s = clone(DEFAULTS);
    const sub = D.SAMPLE_SUBJECT;
    s.subjects = [{ id: sub.id, name: sub.name, sample: true }];
    s.items = D.SAMPLE_ITEMS.map(function (it) {
      return { id: it.id, subject: sub.id, chapter: it.chapter, tag: it.tag, text: it.text, sample: true };
    });
    s.words = D.SAMPLE_WORDS.slice();
    return s;
  }

  /* 저장된 값 → 지금 구조로 맞추기 (없는 항목은 기본값, 이상한 값은 버리기) */
  function normalize(raw) {
    const s = clone(DEFAULTS);
    if (!raw || typeof raw !== 'object') return s;
    if (raw.settings) Object.assign(s.settings, raw.settings);
    if (raw.stats) {
      Object.assign(s.stats, raw.stats);
      s.stats.rain = Object.assign({ slow: 0, normal: 0, fast: 0 }, raw.stats.rain || {});
      s.stats.days = raw.stats.days || {};
      s.stats.modeBest = raw.stats.modeBest || {};
    }
    s.rainSet = raw.rainSet === 'mine' ? 'mine' : 'daily';
    s.subjects = Array.isArray(raw.subjects) ? raw.subjects.filter(function (x) { return x && x.id && x.name; }) : [];
    s.items = Array.isArray(raw.items) ? raw.items.filter(function (x) {
      return x && x.text && x.subject && s.subjects.some(function (sub) { return sub.id === x.subject; });
    }) : [];
    s.words = Array.isArray(raw.words) ? raw.words.filter(function (w) { return typeof w === 'string' && w.trim(); }) : [];
    s.myQuotes = Array.isArray(raw.myQuotes) ? raw.myQuotes.filter(function (q) { return q && q.text; }) : [];
    return s;
  }

  let firstRun = false;

  function loadState() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') { firstRun = true; return seedSample(); }
    return normalize(raw);
  }

  const state = loadState();
  let saveTimer = 0;
  function save(immediate) {
    if (immediate) {
      clearTimeout(saveTimer); saveTimer = 0;
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
      return;
    }
    if (saveTimer) return;
    saveTimer = setTimeout(function () {
      saveTimer = 0;
      try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
    }, 400);
  }

  function dayKey(d) {
    const t = d || new Date();
    const y = t.getFullYear();
    const m = String(t.getMonth() + 1).padStart(2, '0');
    const dd = String(t.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + dd;
  }
  function todayStat() {
    const k = dayKey();
    if (!state.stats.days[k]) state.stats.days[k] = { seconds: 0, chars: 0 };
    return state.stats.days[k];
  }

  /* 글자 수는 누적과 오늘 기록에 함께 쌓아요 */
  function bumpChars(n) {
    state.stats.chars += n;
    todayStat().chars += n;
    save();
  }

  /* ── 테마 · 설정 ─────────────────────────────────── */
  const THEMES = ['cream', 'midnight', 'sage'];
  const THEME_NAME = { cream: '포근 크림', midnight: '미드나잇 다크', sage: '세이지 그린' };

  function applyTheme(t) {
    if (THEMES.indexOf(t) < 0) t = 'cream';
    document.body.dataset.theme = t;
    state.settings.theme = t;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'midnight' ? '#1a181d' : (t === 'sage' ? '#eef1e8' : '#f8f1e7'));
    if (DESKTOP && DESKTOP.setBackground) {
      DESKTOP.setBackground(t === 'midnight' ? '#1a181d' : (t === 'sage' ? '#eef1e8' : '#f8f1e7'));
    }
    document.querySelectorAll('[data-theme-pick]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.themePick === t);
    });
    save();
  }

  function applyFont(f) {
    state.settings.font = f;
    $('app').dataset.font = f;
    document.querySelectorAll('#fontSeg button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.font === f);
    });
    save();
  }

  function applySound(on) {
    state.settings.sound = !!on;
    Sfx.setEnabled(!!on);
    $('btnSound').classList.toggle('off', !on);
    $('soundToggle').checked = !!on;
    save();
  }

  function applyOpacity(v) {
    v = clamp(Number(v) || 100, 45, 100);
    state.settings.opacity = v;
    $('opVal').textContent = v + '%';
    $('opacity').value = String(v);
    if (DESKTOP && DESKTOP.setOpacity) {
      DESKTOP.setOpacity(v / 100);
    } else {
      $('app').style.opacity = String(v / 100);
    }
    save();
  }

  /* ── 포커스 ──────────────────────────────────────── */
  let imeFocused = false;
  let composing = false;
  let composingText = '';

  function currentInput() {
    const v = currentView();
    if (v === 'rain') return $('rainInput');
    if (v === 'quote') return $('qInput');
    if (v === 'major') return $('mInput');
    return null;
  }

  function focusTyping() {
    if (anyDialog()) return;
    const inp = currentInput();
    if (!inp || document.activeElement === inp) return;
    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
  }

  /* 버튼·탭·셀렉트를 누르면 브라우저가 그 요소에 포커스를 준다. 같은 클릭 처리 안에서 입력칸으로
     옮겨도 클릭이 끝나면서 버튼으로 되돌아가고, 모드 화면은 0.18초 동안 visibility가 hidden이라
     그 사이에는 focus()가 조용히 무시된다. 그래서 화면이 나타날 때까지 잠깐씩 다시 집어 준다. (v1.0.5) */
  function focusTypingSoon() {
    if (anyDialog()) return;
    let tries = 0;
    const tick = function () {
      if (anyDialog()) return;
      const inp = currentInput();
      if (inp && document.activeElement === inp) return;
      if (inp) {
        const vis = getComputedStyle(inp).visibility;
        if (vis !== 'hidden') {
          try { inp.focus({ preventScroll: true }); } catch (e) { try { inp.focus(); } catch (e2) {} }
        }
      }
      if (document.activeElement === inp) return;
      if (++tries > 14) return;
      setTimeout(tick, 34);
    };
    tick();
  }

  function updateHint() {
    const view = currentView();
    const hint = $('sbHint');
    if (view === 'rain') {
      hint.textContent = imeFocused ? 'Enter 또는 Space로 제거' : '입력칸을 클릭해 바로 쳐 보세요';
    } else if (view === 'quote' || view === 'major') {
      hint.textContent = imeFocused ? '틀린 글자는 빨갛게 표시돼요 (백스페이스 수정 가능)' : '입력칸을 클릭해 바로 쳐 보세요';
    } else {
      hint.textContent = '기록은 이 PC에만 저장돼요';
    }
  }

  /* ── 문장 타자 엔진 ──────────────────────────────── */
  function makeSession(kind) {
    return {
      kind: kind,
      items: [],
      index: 0,
      target: '',
      spans: [],
      pos: 0,
      judged: 0,
      correct: 0,
      errors: 0,
      startAt: 0,
      elapsed: 0,
      done: false,
      nextTimer: 0,
      ghost: null
    };
  }

  const sess = { quote: makeSession('quote'), major: makeSession('major') };

  const VIEW_CFG = {
    quote: {
      sentence: 'qSentence', cpm: 'qCpm', acc: 'qAcc', time: 'qTime',
      progress: 'qProgress', done: 'qDone', doneText: 'qDoneText',
      meta: 'qMeta', tag: null, count: 'qCount', typed: 'qTyped', next: 'qNext',
      container: 'qPad'
    },
    major: {
      sentence: 'mSentence', cpm: 'mCpm', acc: 'mAcc', time: 'mTime',
      progress: 'mProgress', done: 'mDone', doneText: 'mDoneText',
      meta: 'mMeta', tag: 'mTag', count: 'mCount', typed: 'mTyped', next: 'mNext',
      container: 'mPad'
    }
  };

  function quotePool(filter) {
    const all = D.QUOTES.map(function (q, i) {
      return { text: q.text, source: q.source, mine: false, id: 'bq' + i };
    });
    const mine = (state.myQuotes || []).map(function (q) {
      return { text: q.text, source: q.source || '내 문장', mine: true, id: q.id };
    });
    if (filter === 'mine') return mine;
    if (filter === 'warm') return all.filter(function (q) { return q.source === '포근 문장'; });
    if (filter === 'quote') return all.filter(function (q) { return q.source !== '포근 문장'; });
    return all.concat(mine);
  }

  function subjectName(id) {
    const sub = state.subjects.find(function (x) { return x.id === id; });
    return sub ? sub.name : '내 전공';
  }

  function majorPool(subject, chapter) {
    let list = (state.items || []).map(function (it) {
      return {
        id: it.id, text: it.text, subject: it.subject,
        chapter: it.chapter || '', tag: it.tag || '',
        mine: true, sample: !!it.sample
      };
    });
    if (subject && subject !== 'all') list = list.filter(function (m) { return m.subject === subject; });
    if (chapter && chapter !== 'all') list = list.filter(function (m) { return m.chapter === chapter; });
    return list;
  }

  /* 전공 연습에 문장이 하나도 없을 때의 안내 화면 */
  function showMajorEmpty(on) {
    $('mEmpty').hidden = !on;
    if (on) {
      $('mSentence').innerHTML = '';
      $('mMeta').textContent = '내 전공';
      $('mTag').textContent = state.subjects.length ? '문장을 넣어 주세요' : '과목을 만들어 주세요';
      $('mCount').textContent = '0 / 0';
      $('mEditChip').hidden = true;
      $('mDone').hidden = true;
      $('mProgress').style.width = '0%';
      $('mCpm').textContent = '0';
      $('mAcc').textContent = '100';
      $('mTime').textContent = '0.0';
      $('mInput').value = '';
    }
  }

  /* 지금 보고 있는 목록에 예시 문장이 섞여 있으면 위에 안내 띠를 띄운다 */
  function updateMajorBanner() {
    const sid = $('mSubject').value;
    const hasSample = state.subjects.some(function (x) { return x.sample; });
    const cur = state.subjects.find(function (x) { return x.id === sid; });
    const on = hasSample && (sid === 'all' || (cur && cur.sample));
    $('mBanner').hidden = !on;
    if (on) {
      $('mBannerText').textContent = '예시 문장이에요. 내 과목을 만들어 보세요.';
    }
  }

  function buildQueue(kind, reset) {
    const s = sess[kind];
    if (kind === 'quote') {
      s.items = quotePool(ui.quoteFilter);
      if (!s.items.length) {
        s.items = [{ text: '아직 담은 문장이 없어요. 위의 ＋ 내 문장으로 하나 추가해 볼까요?', source: 'StudyType', mine: false, empty: true }];
      }
    } else {
      s.items = majorPool($('mSubject').value, $('mChapter').value);
      updateMajorBanner();
      if (!s.items.length) {
        s.items = [];
        s.index = 0;
        s.target = '';
        s.spans = [];
        s.pos = 0;
        s.done = false;
        showMajorEmpty(true);
        updateHint();
        return;
      }
      showMajorEmpty(false);
    }
    if (reset) s.index = 0;
    if (s.index >= s.items.length) s.index = 0;
    loadSentence(kind);
  }

  function renderSentence(container, text) {
    container.innerHTML = '';
    const spans = [];
    let group = null;
    CH(text).forEach(function (ch) {
      const sp = document.createElement('span');
      sp.className = 'char';
      sp.textContent = ch;
      if (ch === ' ') {
        sp.classList.add('space');
        container.appendChild(sp);
        group = null;
      } else {
        if (!group) {
          group = document.createElement('span');
          group.className = 'wordgrp';
          container.appendChild(group);
        }
        group.appendChild(sp);
      }
      spans.push(sp);
    });
    return spans;
  }

  function loadSentence(kind) {
    const s = sess[kind];
    const c = VIEW_CFG[kind];
    const item = s.items[s.index];
    if (!item) return;

    clearTimeout(s.nextTimer);
    s.nextTimer = 0;
    s.target = item.text;
    s.pos = 0; s.judged = 0; s.correct = 0; s.errors = 0;
    s.wrongEver = {};   /* 한 번이라도 틀린 칸 — 지우고 고쳐도 정확도에 남긴다 */
    s.maxLen = 0;
    s.startAt = 0; s.elapsed = 0; s.done = false; s.ghost = null;

    s.spans = renderSentence($(c.sentence), s.target);
    s.spans.forEach(function (sp, i) {
      if (i === 0) sp.classList.add('cur');
    });

    $(c.done).hidden = true;
    $(c.progress).style.width = '0%';
    setMetric(c.cpm, 0);
    setMetric(c.acc, 100);
    $(c.time).textContent = '0.0';

    const inp = kind === 'quote' ? $('qInput') : $('mInput');
    if (inp) inp.value = '';
    const box = $(c.typed);
    if (box) box.textContent = '';

    if (kind === 'quote') {
      $(c.meta).textContent = item.source || '포근 문장';
      $(c.count).textContent = (s.index + 1) + ' / ' + s.items.length;
    } else {
      $(c.meta).textContent = subjectName(item.subject);
      $(c.tag).textContent = [item.chapter, item.tag].filter(Boolean).join(' · ') || '내 문장';
      $(c.count).textContent = (s.index + 1) + ' / ' + s.items.length;
    }
    renderOwnEditBtn(kind, item);
    renderTyped(kind);
    updateHint();
  }

  function renderOwnEditBtn(kind, item) {
    if (kind === 'quote') {
      const anchor = $('qMeta').parentElement;
      let btn = anchor.querySelector('.chip-edit');
      if (!btn) {
        btn = document.createElement('button');
        btn.className = 'chip chip-edit';
        btn.textContent = '편집';
        anchor.appendChild(btn);
      }
      if (item && item.mine) {
        btn.hidden = false;
        btn.onclick = function (e) { e.stopPropagation(); openQuoteModal(item); };
      } else {
        btn.hidden = true;
      }
      return;
    }
    const mb = $('mEditChip');
    if (item && item.mine && !item.empty) {
      mb.hidden = false;
      mb.onclick = function (e) { e.stopPropagation(); openItemModal(item); };
    } else {
      mb.hidden = true;
    }
  }

  function setMetric(id, v) {
    const el = $(id);
    if (!el) return;
    el.textContent = String(v);
    const item = el.parentElement;
    if (item) {
      item.classList.remove('flash');
      void item.offsetWidth;
      item.classList.add('flash');
    }
  }

  function renderTyped(kind) {
    const c = VIEW_CFG[kind];
    const s = sess[kind];
    const box = $(c.typed);
    box.innerHTML = '';
    const okText = s.target ? CH(s.target).slice(0, s.pos).join('') : '';
    if (!okText && !composingText) {
      const ph = document.createElement('span');
      ph.className = 'ph';
      ph.textContent = '클릭하고 문장을 따라 쳐 보세요';
      box.appendChild(ph);
      return;
    }
    if (okText) {
      const ok = document.createElement('span');
      ok.className = 'ok';
      ok.textContent = okText;
      box.appendChild(ok);
    }
    if (composingText) {
      const g = document.createElement('span');
      g.className = 'ghost';
      g.textContent = composingText;
      box.appendChild(g);
    }
  }

  function updateCursor(prev, next) {
    if (prev && prev.classList) prev.classList.remove('cur');
    if (next && next.classList) next.classList.add('cur');
  }

  /* showGhost 는 지웠다 (v1.0.3) — 조합 중 글자를 본문 문장(#qSentence·#mSentence) 안에 끼워 넣어
     '우리는' 이 '우리는는' 처럼 두 번 보이고 뒤 문장이 밀렸다. 조합 중 글자는 아래 입력창에만 보인다. */
  function removeGhost(kind) {
    const s = sess[kind];
    if (s.ghost) {
      if (s.ghost.parentNode) s.ghost.parentNode.removeChild(s.ghost);
      s.ghost = null;
    }
  }

  function markWrong(kind, ch) {
    const s = sess[kind];
    const sp = s.spans[s.pos];
    if (!sp) return;
    sp.classList.remove('wrong');
    void sp.offsetWidth;
    sp.classList.add('wrong');
    setTimeout(function () { sp.classList.remove('wrong'); }, 320);
    const mark = document.createElement('span');
    mark.className = 'miss-mark';
    mark.textContent = ch;
    sp.appendChild(mark);
    setTimeout(function () { if (mark.parentNode) mark.parentNode.removeChild(mark); }, 520);
  }

  function sessionMetrics(kind) {
    const s = sess[kind];
    const el = s.elapsed || (s.startAt ? (now() - s.startAt) / 1000 : 0);
    /* 사람이 칠 수 있는 최소 시간(0.4초)을 바닥으로 두어, 순간적으로 입력된 경우에도
       터무니없는 타수가 찍히지 않게 한다 */
    const min = Math.max(el, 0.4) / 60;
    const cpm = s.startAt ? Math.round(s.correct / min) : 0;
    const acc = s.judged ? Math.round((s.correct / s.judged) * 100) : 100;
    return { elapsed: el, cpm: cpm, acc: acc };
  }

  function refreshLive(kind) {
    const c = VIEW_CFG[kind];
    const s = sess[kind];
    const m = sessionMetrics(kind);
    if (s.done) return;
    $(c.cpm).textContent = String(m.cpm);
    $(c.acc).textContent = String(m.acc);
    $(c.time).textContent = m.elapsed.toFixed(1);
    $(c.progress).style.width = (s.target ? Math.min(100, (s.pos / CH(s.target).length) * 100) : 0) + '%';
  }

  function judgeOne(kind, ch) {
    const s = sess[kind];
    const chars = CH(s.target);
    if (s.done || s.pos >= chars.length) return;

    if (!s.startAt) s.startAt = now();
    s.judged++;

    if (ch === chars[s.pos]) {
      const prev = s.spans[s.pos];
      prev.classList.remove('cur');
      prev.classList.add('ok');
      s.pos++;
      s.correct++;
      Sfx.key();
      const next = s.spans[s.pos];
      if (next) next.classList.add('cur');
      removeGhost(kind);
      if (s.pos >= chars.length) {
        finishSentence(kind);
      }
    } else {
      s.errors++;
      Sfx.bad();
      markWrong(kind, ch);
    }
    bumpChars(1);
    refreshLive(kind);
    renderTyped(kind);
  }

  function finishSentence(kind) {
    const s = sess[kind];
    const c = VIEW_CFG[kind];
    if (s.done) return;
    s.done = true;
    s.elapsed = s.startAt ? (now() - s.startAt) / 1000 : 0;
    removeGhost(kind);
    const m = sessionMetrics(kind);
    $(c.cpm).textContent = String(m.cpm);
    $(c.acc).textContent = String(m.acc);
    $(c.time).textContent = m.elapsed.toFixed(1);
    $(c.progress).style.width = '100%';
    Sfx.finish();

    /* 기록 */
    const st = state.stats;
    st.sentences++;
    st.correct += s.correct;
    st.judged += s.judged;
    if (m.cpm > st.bestCpm) st.bestCpm = m.cpm;
    if (s.judged >= 10 && m.acc > st.bestAcc) st.bestAcc = m.acc;
    const mb = st.modeBest[kind] || { cpm: 0, acc: 0 };
    if (m.cpm > mb.cpm) mb.cpm = m.cpm;
    if (m.acc > mb.acc && s.judged >= 10) mb.acc = m.acc;
    st.modeBest[kind] = mb;
    save();

    const emoji = m.acc >= 97 ? '🌷' : (m.acc >= 90 ? '🍀' : '🌱');
    $(c.done).hidden = false;
    $(c.done).querySelector('.done-emoji').textContent = emoji;
    $(c.doneText).innerHTML = '문장 완성! <span>· ' + m.elapsed.toFixed(1) + '초 · ' + m.cpm + '타/분 · 정확도 ' + m.acc + '%</span>';
    updateChrome();

    s.nextTimer = setTimeout(function () { nextSentence(kind); }, 2600);
  }

  function nextSentence(kind) {
    const s = sess[kind];
    clearTimeout(s.nextTimer);
    s.nextTimer = 0;
    if (!s.items.length) return;
    s.index = (s.index + 1) % s.items.length;
    loadSentence(kind);
    focusTyping();
  }

    /* 문장 입력창 */
    function handleSentenceInput(kind, inp, e, composingNow) {
      const s = sess[kind];
      if (!s || s.done) return;
      if (!s.target) return;          /* 목록이 비어 있을 때는 판정하지 않는다 */
      const typedVal = inp.value || '';
      const target = s.target || '';
      const targetChars = CH(target);
      const typedChars = CH(typedVal);

      if (!s.startAt && typedVal.length > 0) s.startAt = now();

      let errorCount = 0;
      /* 조합 중인 마지막 글자가 아직 목표와 다르면 그 칸만 '치는 중' (커서가 두 칸에 생기지 않게) */
      const lastI = typedChars.length - 1;
      const composingMiss = !!composingNow && lastI >= 0 && typedChars[lastI] !== targetChars[lastI];

      for (let i = 0; i < targetChars.length; i++) {
        const sp = s.spans[i];
        if (!sp) continue;
        sp.classList.remove('ok', 'wrong', 'cur');
        if (composingNow && i === typedChars.length - 1 && typedChars[i] !== targetChars[i]) {
          sp.classList.add('cur');                 // 아직 조합 중 — 완성되면 판정
        } else if (i < typedChars.length) {
          if (typedChars[i] === targetChars[i]) {
            sp.classList.add('ok');
          } else {
            sp.classList.add('wrong');
            errorCount++;
          }
        } else if (i === typedChars.length && !composingMiss) {
          sp.classList.add('cur');
        }
      }

      s.pos = Math.min(typedChars.length, targetChars.length);
      s.errors = errorCount;

      /* 정확도는 '지금 남아 있는 글자'가 아니라 '한 번이라도 틀린 칸'으로 센다.
         틀렸다가 지우고 고쳐도 정확도에 흔적이 남아야 연습이 된다. (v1.0.5) */
      if (!s.wrongEver) s.wrongEver = {};
      if (!composingNow) {
        const cmpLen = Math.min(typedChars.length, targetChars.length);
        for (let i = 0; i < cmpLen; i++) {
          if (typedChars[i] !== targetChars[i]) s.wrongEver[i] = 1;
        }
      }
      if (typedChars.length > (s.maxLen || 0)) s.maxLen = typedChars.length;
      const judgedLen = Math.min(targetChars.length, Math.max(s.maxLen || 0, typedChars.length));
      let wrongEver = 0;
      for (const k in s.wrongEver) { if (Number(k) < judgedLen) wrongEver++; }
      s.judged = judgedLen;
      s.correct = Math.max(0, judgedLen - wrongEver);

      if (composingNow) {
        /* 조합 중에는 소리·오타 판정을 미룬다 */
      } else if (e && e.inputType && e.inputType.indexOf('delete') === 0) {
        Sfx.key();
      } else if (typedChars.length > 0) {
        const lastIdx = typedChars.length - 1;
        if (lastIdx < targetChars.length && typedChars[lastIdx] === targetChars[lastIdx]) {
          Sfx.key();
        } else {
          Sfx.bad();
        }
      }
      if (!composingNow) bumpChars(1);       // 조합 중 자모마다 세지 않는다
      refreshLive(kind);
      if (typedVal === target && !s.done) {
        finishSentence(kind);
      }
    }

    /* 한글 조합 중 누른 엔터/스페이스 (v1.0.4) — 입력기가 '글자 완성'에 먼저 써서 예전엔 그냥 버렸다.
       기억해 두었다가 조합이 끝나는(compositionend) 순간 처리한다. 그래서 엔터를 두 번 누를 필요가 없다. */
    const isEnterKey = function (e) { return e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter'; };
    const isSpaceKey = function (e) { return e.key === ' ' || e.code === 'Space'; };
    const imeBusy = function (e) { return e.isComposing || e.keyCode === 229 || composing; };

    function bindSentenceInput(kind, id) {
      const inp = $(id);
      if (!inp) return;
      inp.addEventListener('focus', function () { imeFocused = true; updateHint(); });
      inp.addEventListener('blur', function () { imeFocused = false; updateHint(); });
      /* 한글 조합 중에도 치는 순간마다 바로 판정한다 (v1.0.2)
         — 예전엔 조합 중인 글자를 문장 줄 안에 끼워 넣어(ghost) 뒤 문장이 옆으로 밀렸고,
           조합이 끝나야(다음 글자를 시작해야) 판정해 표시가 한 박자씩 늦게 따라왔다 */
      inp.addEventListener('compositionstart', function () {
        composing = true;
        composingText = '';
      });
      inp.addEventListener('compositionupdate', function (e) {
        composingText = e.data || '';
      });
      let pendingEnter = false;
      const doEnter = function () {
        if (sess[kind].done || inp.value === sess[kind].target) nextSentence(kind);
      };
      inp.addEventListener('compositionend', function (e) {
        composing = false;
        composingText = '';
        handleSentenceInput(kind, inp, e, false);
        if (pendingEnter) { pendingEnter = false; doEnter(); }
      });
      inp.addEventListener('input', function (e) {
        handleSentenceInput(kind, inp, e, composing || !!e.isComposing);
      });
      inp.addEventListener('keydown', function (e) {
        if (!isEnterKey(e)) return;
        if (imeBusy(e)) { pendingEnter = true; return; }   // 조합이 끝나면 처리
        e.preventDefault();
        pendingEnter = false;
        doEnter();
      });
    }

    bindSentenceInput('quote', 'qInput');
    bindSentenceInput('major', 'mInput');

    const rainInp = $('rainInput');
    if (rainInp) {
      rainInp.addEventListener('focus', function () { imeFocused = true; updateHint(); });
      rainInp.addEventListener('blur', function () { imeFocused = false; updateHint(); });
      rainInp.addEventListener('input', function () {
        /* 조합 중 스페이스로 단어를 낸 뒤 들어온 빈칸은 지운다 */
        if (/^\s/.test(rainInp.value || '')) rainInp.value = (rainInp.value || '').replace(/^\s+/, '');
        const v = rainInp.value || '';
        rain.buffer = v.trim();
        const rt = $('rainTyped');
        if (rt) rt.textContent = v;
        updateWordHighlights();
        bumpChars(1);
      });
      rainInp.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') {
          if (rain.running && !rain.over) { pauseRain(true); e.preventDefault(); }
          return;
        }
        if (isEnterKey(e) || isSpaceKey(e)) {
          if (imeBusy(e)) { rainPending = true; return; }   // 조합이 끝나면 처리
          e.preventDefault();
          rainPending = false;
          rainEnter();
        }
      });
      let rainPending = false;
      const rainEnter = function () {
        if (!rain.running || rain.over) { startRain(); return; }
        if (rain.paused) { resumeRain(); return; }
        rain.buffer = (rainInp.value || '').trim();
        submitRain();
        rainInp.value = '';
        const rt = $('rainTyped');
        if (rt) rt.textContent = '';
      };
      rainInp.addEventListener('compositionstart', function () { composing = true; });
      rainInp.addEventListener('compositionend', function () {
        composing = false;
        if (rainPending) { rainPending = false; rainEnter(); }
      });
    }

  /* ── 산성비 ──────────────────────────────────────── */
  const DIFF = {
    slow: { interval: 1250, speed: 30, max: 8, name: '느림' },
    normal: { interval: 900, speed: 44, max: 11, name: '보통' },
    fast: { interval: 620, speed: 60, max: 14, name: '빠름' }
  };

  const rain = {
    running: false, paused: false, over: false,
    words: [], score: 0, combo: 0, maxCombo: 0, lives: 5,
    buffer: '', spawnAt: 0, last: 0, raf: 0, autoPaused: false
  };

  function rainCfg() {
    return DIFF[$('rainDiff').querySelector('.on').dataset.diff] || DIFF.normal;
  }

  function rainSetNow() {
    return $('rainSet').querySelector('.on').dataset.set;
  }

  function rainPool() {
    return rainSetNow() === 'mine' ? state.words.slice() : D.DAILY_WORDS;
  }

  function drawLives() {
    const box = $('lives');
    box.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      const s = document.createElement('span');
      s.textContent = '♥';
      if (i >= rain.lives) s.classList.add('lost');
      box.appendChild(s);
    }
  }

  function fieldSize() {
    const f = $('field');
    return { w: f.clientWidth, h: f.clientHeight };
  }

  function startRain() {
    clearTimeout(rain.overTimer);
    $('rainLayer').innerHTML = '';
    rain.words = [];
    rain.score = 0; rain.combo = 0; rain.maxCombo = 0; rain.lives = 5;
    rain.buffer = ''; rain.running = true; rain.paused = false; rain.over = false;
    rain.last = performance.now();
    rain.spawnAt = rain.last + 260;
    $('score').textContent = '0';
    $('combo').hidden = true;
    drawLives();
    showOverlay(false);
    $('rainPause').disabled = false;
    $('rainPause').textContent = '일시정지';
    renderRainTyped();
    Sfx.start();
    focusTyping();
    cancelAnimationFrame(rain.raf);
    rain.raf = requestAnimationFrame(rainLoop);
  }

  function rainLoop(t) {
    if (!rain.running) return;
    const dt = Math.min(60, t - rain.last);
    rain.last = t;

    if (!rain.paused) {
      const cfg = rainCfg();
      const size = fieldSize();

      /* 떨어뜨리기 */
      for (let i = rain.words.length - 1; i >= 0; i--) {
        const w = rain.words[i];
        w.y += (w.speed * dt) / 1000;
        if (w.el) w.el.style.transform = 'translate3d(-50%, ' + w.y.toFixed(1) + 'px, 0)';
        if (w.y > size.h - 26) {
          missWord(i, true);
        }
      }

      /* 새 단어 */
      if (t >= rain.spawnAt) {
        if (rain.words.length < cfg.max) spawnWord();
        const ramp = Math.max(0.62, 1 - rain.score / 900);
        rain.spawnAt = t + cfg.interval * ramp * (0.78 + Math.random() * 0.5);
      }
    }
    rain.raf = requestAnimationFrame(rainLoop);
  }

  function spawnWord() {
    const pool = rainPool();
    const used = {};
    rain.words.forEach(function (w) { if (w.y < 70) used[w.text] = 1; });
    let text = '';
    for (let i = 0; i < 20; i++) {
      const cand = pool[Math.floor(Math.random() * pool.length)];
      if (!used[cand]) { text = cand; break; }
    }
    if (!text) return;

    const size = fieldSize();
    const lanes = 6;
    const lane = Math.floor(Math.random() * lanes);
    const x = 13 + lane * (74 / (lanes - 1)) + (Math.random() * 5 - 2.5);
    const base = rainCfg().speed + Math.min(26, rain.score / 90);
    const lenFactor = 1 - Math.min(0.34, Math.max(0, text.length - 2) * 0.045);
    const el = document.createElement('div');
    el.className = 'word';
    el.style.left = clamp(x, 8, 92) + '%';
    el.style.opacity = '0';
    el.textContent = text;
    $('rainLayer').appendChild(el);

    const w = {
      text: text,
      x: clamp(x, 8, 92),
      y: -58 - Math.random() * 14,
      speed: base * lenFactor,
      el: el
    };
    rain.words.push(w);
    el.style.transform = 'translate3d(-50%, ' + w.y.toFixed(1) + 'px, 0)';
    setTimeout(function () { el.style.opacity = '1'; }, 60);
    updateWordHighlights();
  }

  function updateWordHighlights() {
    const b = rain.buffer;
    rain.words.forEach(function (w) {
      const el = w.el;
      if (!el) return;
      if (!b) {
        el.innerHTML = w.text;
        el.classList.remove('focus', 'ready');
        return;
      }
      if (w.text.indexOf(b) === 0) {
        el.innerHTML = '<span class="hit">' + escapeHtml(w.text.slice(0, b.length)) + '</span>' + escapeHtml(w.text.slice(b.length));
        el.classList.add('focus');
        el.classList.toggle('ready', w.text === b);
      } else {
        el.innerHTML = escapeHtml(w.text);
        el.classList.remove('focus', 'ready');
      }
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function commitRainChar(ch) {
    if (!rain.running || rain.paused || rain.over) return;
    if (rain.buffer.length >= 12) return;
    const next = rain.buffer + ch;
    const hit = rain.words.some(function (w) { return w.text.indexOf(next) === 0; });
    if (hit) {
      rain.buffer = next;
      Sfx.key();
      updateWordHighlights();
    } else {
      Sfx.bad();
      const el = rain.words.length ? rain.words[rain.words.length - 1].el : null;
      if (el) {
        el.classList.remove('wrong');
        void el.offsetWidth;
        el.classList.add('wrong');
      }
    }
    bumpChars(1);
  }

  function submitRain() {
    if (!rain.running || rain.paused || rain.over) return;
    const b = rain.buffer;
    if (!b) return;
    const idx = rain.words.findIndex(function (w) { return w.text === b; });
    if (idx >= 0) {
      clearWord(idx, false);
    } else {
      rain.combo = 0;
      updateCombo();
      Sfx.bad();
      rain.buffer = '';
      updateWordHighlights();
      renderRainTyped();
    }
  }

  function clearWord(idx, missed) {
    const w = rain.words[idx];
    if (!w) return;
    const el = w.el;
    if (!missed) {
      rain.combo++;
      if (rain.combo > rain.maxCombo) rain.maxCombo = rain.combo;
      const gain = 10 + w.text.length * 5 + Math.min(60, rain.combo * 2);
      rain.score += gain;
      $('score').textContent = String(rain.score);
      updateCombo();
      Sfx.clear(rain.combo);
      if (el) {
        el.style.setProperty('--y', w.y.toFixed(1) + 'px');
        el.classList.add('pop');
        setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 330);
        floatScore(w.x, w.y, '+' + gain);
      }
      rain.words.splice(idx, 1);
    } else {
      rain.words.splice(idx, 1);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    if (!missed) {
      rain.buffer = '';
      updateWordHighlights();
    }
    renderRainTyped();
  }

  function missWord(idx, bottom) {
    const w = rain.words[idx];
    if (!w) return;
    if (w.el && w.el.parentNode) w.el.parentNode.removeChild(w.el);
    rain.words.splice(idx, 1);
    rain.combo = 0;
    updateCombo();
    if (bottom) {
      rain.lives--;
      drawLives();
      Sfx.hurt();
      const f = $('field');
      f.classList.remove('shake');
      void f.offsetWidth;
      f.classList.add('shake');
      if (rain.lives <= 0) gameOver();
    }
  }

  function floatScore(x, y, text) {
    const f = $('field');
    const d = document.createElement('div');
    d.className = 'float';
    d.textContent = text;
    d.style.left = x + '%';
    d.style.top = Math.max(16, y) + 'px';
    f.appendChild(d);
    setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 780);
  }

  function updateCombo() {
    const c = $('combo');
    if (rain.combo >= 2) {
      c.hidden = false;
      c.textContent = rain.combo + ' COMBO';
      c.classList.toggle('big', rain.combo >= 10);
    } else {
      c.hidden = true;
    }
  }

  function renderRainTyped() {
    const box = $('rainTyped');
    box.innerHTML = '';
    if (!rain.buffer && !composingText) {
      const ph = document.createElement('span');
      ph.className = 'ph';
      ph.textContent = rain.running ? '단어를 입력해 보세요' : '시작하기를 눌러 주세요';
      box.appendChild(ph);
      return;
    }
    const ok = document.createElement('span');
    ok.className = 'ok';
    ok.textContent = rain.buffer;
    box.appendChild(ok);
    if (composingText) {
      const g = document.createElement('span');
      g.className = 'ghost';
      g.textContent = composingText;
      box.appendChild(g);
    }
  }

  function showOverlay(on) {
    $('rainOverlay').classList.toggle('on', !!on);
  }

  function pauseRain(auto) {
    if (!rain.running || rain.over) return;
    rain.paused = true;
    rain.autoPaused = !!auto;
    $('rainPause').textContent = '계속하기';
    const why = auto === 'tab'
      ? '다른 모드로 넘어가면서 멈췄어요.<br>돌아오면 이어서 할 수 있어요.'
      : (auto ? '창이 다른 곳을 보고 있어서 멈췄어요.<br>돌아오면 이어서 할 수 있어요.' : '숨 한 번 고르고 이어서 해요.');
    const card = $('rainOverlay').querySelector('.ov-card');
    card.innerHTML =
      '<div class="ov-emoji">⏸️</div>' +
      '<h2 class="ov-title">잠깐 쉬는 중</h2>' +
      '<p class="ov-desc">' + why + '</p>' +
      '<button class="btn primary big" data-act="resume">계속하기</button>' +
      '<div class="ov-best">지금 점수 <b>' + rain.score + '</b></div>';
    showOverlay(true);
    updateHint();
  }

  function resumeRain() {
    if (!rain.running) return;
    rain.paused = false;
    rain.last = performance.now();
    showOverlay(false);
    $('rainPause').textContent = '일시정지';
    focusTyping();
    updateHint();
  }

  function gameOver() {
    rain.running = false;
    rain.over = true;
    cancelAnimationFrame(rain.raf);
    Sfx.over();
    const diff = $('rainDiff').querySelector('.on').dataset.diff;
    const prevBest = state.stats.rain[diff] || 0;
    const isBest = rain.score > prevBest;
    if (isBest) state.stats.rain[diff] = rain.score;
    save();
    $('rainBest').textContent = String(state.stats.rain[diff] || 0);
    $('rainPause').disabled = true;
    const card = $('rainOverlay').querySelector('.ov-card');
    card.innerHTML =
      '<div class="ov-emoji">' + (isBest ? '🏆' : '🌧️') + '</div>' +
      '<h2 class="ov-title">' + (isBest ? '최고 점수 갱신!' : '오늘은 여기까지') + '</h2>' +
      '<p class="ov-desc">점수 <b>' + rain.score + '</b> · 최대 콤보 <b>' + rain.maxCombo + '</b><br>' +
      (isBest ? '이전 최고 ' + prevBest + '점을 넘었어요.' : '최고 점수는 ' + (state.stats.rain[diff] || 0) + '점이에요.') + '</p>' +
      '<button class="btn primary big" data-act="again">다시 하기</button>' +
      '<div class="ov-best">난이도 ' + DIFF[diff].name + ' · ' + (rainSetNow() === 'mine' ? '내 용어' : '일상 단어') + '</div>';
    showOverlay(true);
    updateChrome();
  }

  function bestLine() {
    const diff = $('rainDiff').querySelector('.on').dataset.diff;
    const best = state.stats.rain[diff] || 0;
    const setLabel = rainSetNow() === 'mine' ? '내 용어' : '일상 단어';
    return (best ? '이 난이도 최고 <b>' + best + '</b>점' : '아직 기록이 없어요') +
      ' · ' + setLabel + ' ' + rainPool().length + '개';
  }

  /* 시작 화면 카드 — '내 용어'가 비어 있으면 먼저 넣도록 안내합니다 */
  function rainIntroHTML() {
    if (rainSetNow() === 'mine' && !state.words.length) {
      return '<div class="ov-emoji">✏️</div>' +
        '<h2 class="ov-title">내 용어가 아직 없어요</h2>' +
        '<p class="ov-desc">전공 핵심 용어를 붙여넣으면<br>내 과목 단어로 산성비를 할 수 있어요.</p>' +
        '<button class="btn primary big" data-act="addwords">내 용어 넣기</button>' +
        '<button class="btn ghost" data-act="dailyset" style="margin-top:6px;">일상 단어로 하기</button>' +
        '<div class="ov-best">줄바꿈이나 쉼표로 한 번에 넣을 수 있어요</div>';
    }
    return '<div class="ov-emoji">🌧️</div>' +
      '<h2 class="ov-title">산성비 타자</h2>' +
      '<p class="ov-desc">위에서 내려오는 단어를 입력하고<br><b>Enter</b> 또는 <b>Space</b>로 터뜨려요. 바닥에 닿으면 하트가 하나 사라져요.</p>' +
      '<div class="ov-keys"><span><kbd>Enter</kbd> 제거</span><span><kbd>Space</kbd> 제거</span><span><kbd>Esc</kbd> 일시정지</span></div>' +
      '<button class="btn primary big" data-act="start">시작하기</button>' +
      '<button class="btn ghost" data-act="addwords" style="margin-top:6px;">내 전공 용어 넣기</button>' +
      '<div class="ov-best">' + bestLine() + '</div>' +
      '<div class="ov-guide">내 과목 문장은 <b>전공 연습</b> 탭에서 넣어요</div>';
  }

  function refreshRainIntro() {
    if (rain.running) { updateOvBest(); return; }
    const card = $('rainOverlay').querySelector('.ov-card');
    card.innerHTML = rainIntroHTML();
    showOverlay(true);
    renderRainTyped();
    $('rainBest').textContent = String(state.stats.rain[$('rainDiff').querySelector('.on').dataset.diff] || 0);
  }

  function stopRainToMenu() {
    rain.running = false;
    rain.paused = false;
    rain.over = false;
    cancelAnimationFrame(rain.raf);
    $('rainLayer').innerHTML = '';
    rain.words = [];
    rain.buffer = '';
    $('rainPause').disabled = true;
    $('rainPause').textContent = '일시정지';
    refreshRainIntro();
  }

  function updateOvBest() {
    const el = $('rainOvBest');
    if (!el) return;
    const diff = $('rainDiff').querySelector('.on').dataset.diff;
    const best = state.stats.rain[diff] || 0;
    el.innerHTML = best ? '이 난이도 최고 <b>' + best + '</b>점' : '아직 기록이 없어요';
  }

  /* ── 뷰 전환 ─────────────────────────────────────── */
  let activeView = 'rain';
  function currentView() { return activeView; }

  const VIEW_SUB = {
    rain: '오늘도 한 단어',
    quote: '한 문장씩, 천천히',
    major: '내 전공, 한 문장씩',
    stats: '쌓여 가는 기록'
  };

  function switchView(view) {
    if (view === activeView) {
      if (view === 'quote' || view === 'major') focusTypingSoon();
      return;
    }
    if (activeView === 'rain' && rain.running && !rain.paused && !rain.over) {
      pauseRain('tab');
    }
    activeView = view;
    document.querySelectorAll('.view').forEach(function (v) {
      v.classList.toggle('on', v.dataset.view === view);
    });
    document.querySelectorAll('.tab').forEach(function (t) {
      t.classList.toggle('on', t.dataset.view === view);
    });
    $('brandSub').textContent = VIEW_SUB[view] || '';
    if (view === 'quote' || view === 'major') {
      if (!sess[view].target) buildQueue(view, true);
      focusTypingSoon();
    }
    if (view === 'stats') renderStats();
    updateHint();
  }

  /* ── 기록 화면 ───────────────────────────────────── */
  function fmtMin(sec) {
    sec = Math.round(sec || 0);
    if (sec < 60) return sec + '초';
    const m = Math.floor(sec / 60);
    if (m < 60) return m + '분';
    return Math.floor(m / 60) + '시간 ' + (m % 60) + '분';
  }

  function renderStats() {
    const st = state.stats;
    const t = todayStat();
    const todaySec = Math.round(t.seconds || 0);
    $('stToday').textContent = todaySec < 60 ? String(todaySec) : String(Math.floor(todaySec / 60));
    $('stTodayUnit').textContent = todaySec < 60 ? '초' : '분';
    const chars = t.chars || 0;
    $('stTodayChars').textContent = chars
      ? '오늘 ' + chars.toLocaleString() + '글자 · ' + (todaySec < 60
        ? Math.max(1, todaySec) + '초'
        : Math.floor(todaySec / 60) + '분 ' + (todaySec % 60) + '초')
      : '아직 시작 전이에요';
    $('stTotal').textContent = fmtMin(st.seconds || 0);
    $('stBestCpm').innerHTML = (st.bestCpm || 0) + '<span>타/분</span>';
    const acc = st.judged >= 10 ? Math.round((st.correct / st.judged) * 100) + '%' : '—';
    $('stAcc').textContent = acc;
    $('stSentences').textContent = String(st.sentences || 0);
    $('stRainSlow').textContent = String(st.rain.slow || 0);
    $('stRainNormal').textContent = String(st.rain.normal || 0);
    $('stRainFast').textContent = String(st.rain.fast || 0);

    const week = $('stWeek');
    week.innerHTML = '';
    const labels = ['일', '월', '화', '수', '목', '금', '토'];
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      days.push(d);
    }
    const max = Math.max(60, ...days.map(function (d) {
      const k = dayKey(d);
      return (state.stats.days[k] && state.stats.days[k].seconds) || 0;
    }));
    days.forEach(function (d) {
      const k = dayKey(d);
      const sec = (state.stats.days[k] && state.stats.days[k].seconds) || 0;
      const bar = document.createElement('div');
      bar.className = 'bar' + (k === dayKey() ? ' today' : '');
      const i = document.createElement('i');
      i.style.height = Math.max(3, Math.round((sec / max) * 40)) + 'px';
      const b = document.createElement('b');
      b.textContent = sec ? (sec >= 60 ? Math.round(sec / 60) + 'm' : Math.round(sec) + 's') : '';
      const s = document.createElement('span');
      s.textContent = labels[d.getDay()];
      bar.appendChild(b); bar.appendChild(i); bar.appendChild(s);
      week.appendChild(bar);
    });
  }

  function updateChrome() {
    const t = todayStat();
    $('sbToday').textContent = '오늘 ' + Math.floor(t.seconds / 60) + '분';
    $('sbBest').textContent = '최고 ' + (state.stats.bestCpm || 0) + '타/분';
  }

  /* ── 시간 기록 ───────────────────────────────────── */
  let lastKeyAt = 0;
  document.addEventListener('keydown', function () { lastKeyAt = now(); }, true);
  setInterval(function () {
    if (!lastKeyAt) return;
    const active = activeView === 'rain' || activeView === 'quote' || activeView === 'major';
    if (!active || !document.hasFocus() || now() - lastKeyAt > 15000) return;
    const t = todayStat();
    t.seconds += 2;
    state.stats.seconds += 2;
    updateChrome();
    save();
  }, 2000);

  /* ── 대화상자 (문장·과목·붙여넣기·확인) ────────────────
     하나의 흐림막(#modalScrim)을 함께 쓰고, 한 번에 하나만 띄웁니다. */
  const modal = {
    open: false,
    quoteId: null,
    itemId: null,
    subjectId: null,
    pasteMode: 'sentences',
    pasteDraft: null,
    confirmOk: null,
    returnTo: null
  };

  const DIALOGS = ['qModal', 'subjectModal', 'pasteModal', 'itemModal', 'confirmModal'];

  function sheetOpen() { return !$('sheet').hidden || !$('manage').hidden; }
  function anyDialog() { return modal.open || sheetOpen(); }

  function openDialog(id) {
    modal.open = true;
    DIALOGS.forEach(function (d) { $(d).hidden = (d !== id); });
    $('modalScrim').hidden = false;
    $('toast').classList.add('top');
    setTimeout(function () {
      const box = $(id);
      const f = box.querySelector('textarea, input[type="text"]');
      if (f) { try { f.focus(); } catch (e) {} }
    }, 40);
  }

  function closeModal() {
    modal.open = false;
    DIALOGS.forEach(function (d) { $(d).hidden = true; });
    $('modalScrim').hidden = true;
    $('toast').classList.remove('top');
    modal.quoteId = null;
    modal.itemId = null;
    modal.subjectId = null;
    modal.confirmOk = null;
    modal.returnTo = null;
    modal.pasteDraft = null;
    focusTypingSoon();
  }

  /* 지우기·가져오기처럼 되돌리기 어려운 일은 한 번 물어봅니다.
     returnTo 를 주면 '취소' 때 그 대화상자로 돌아옵니다. */
  function confirmDialog(title, text, okLabel, fn, returnTo) {
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    $('confirmOk').textContent = okLabel || '지우기';
    modal.confirmOk = fn;
    modal.returnTo = returnTo || null;
    openDialog('confirmModal');
  }

  function showWarn(id, msg) {
    const el = $(id);
    if (msg) el.textContent = msg;
    el.hidden = false;
  }

  /* ── 내 문장(힐링) 추가·편집 ─────────────────────── */
  function openQuoteModal(item) {
    const id = item && item.mine && !item.empty ? item.id : null;
    modal.quoteId = id;
    const rec = id ? (state.myQuotes || []).find(function (q) { return q.id === id; }) : null;
    $('qModalTitle').textContent = rec ? '내 문장 고치기' : '내 문장 추가';
    $('qModalDesc').textContent = rec
      ? '문장을 다듬거나 출처를 바꿀 수 있어요.'
      : '따라 치고 싶은 문장을 적어 주세요. 이 브라우저에만 저장돼요.';
    $('qModalText').value = rec ? rec.text : '';
    $('qModalSource').value = rec ? (rec.source || '') : '';
    $('qModalDelete').hidden = !rec;
    $('qModalWarn').hidden = true;
    openDialog('qModal');
  }

  function saveQuoteModal() {
    const text = ($('qModalText').value || '').trim();
    if (text.length < 2) { showWarn('qModalWarn', '두 글자 이상 적어 주세요.'); return; }
    const source = ($('qModalSource').value || '').trim() || '내 문장';
    if (modal.quoteId) {
      const rec = (state.myQuotes || []).find(function (q) { return q.id === modal.quoteId; });
      if (rec) { rec.text = text; rec.source = source; }
    } else {
      state.myQuotes.push({ id: uid('q'), text: text, source: source });
    }
    save(true);
    ui.quoteFilter = 'mine';
    syncSeg($('qFilter'), 'filter', 'mine');
    buildQueue('quote', true);
    toast(modal.quoteId ? '문장을 고쳤어요' : '내 문장에 담았어요');
    closeModal();
  }

  function deleteQuoteItem() {
    const id = modal.quoteId;
    if (!id) return;
    confirmDialog('이 문장을 지울까요?', '내 문장 목록에서 지워요.', '지우기', function () {
      state.myQuotes = (state.myQuotes || []).filter(function (q) { return q.id !== id; });
      save(true);
      buildQueue('quote', true);
      toast('내 문장에서 지웠어요');
      closeModal();
    }, 'qModal');
  }

  /* ── 과목 추가·이름 변경 ─────────────────────────── */
  function openSubjectModal(subject) {
    modal.subjectId = subject ? subject.id : null;
    $('subjectTitle').textContent = subject ? '과목 이름 바꾸기' : '과목 추가';
    $('subjectName').value = subject ? subject.name : '';
    $('subjectWarn').hidden = true;
    openDialog('subjectModal');
  }

  function saveSubjectModal() {
    const name = ($('subjectName').value || '').trim().slice(0, 40);
    if (!name) { showWarn('subjectWarn', '한 글자 이상 적어 주세요.'); return; }
    if (modal.subjectId) {
      const sub = state.subjects.find(function (x) { return x.id === modal.subjectId; });
      if (sub) { sub.name = name; sub.sample = false; }
      save(true);
      fillSubjectSelect();
      refreshManage();
      buildQueue('major', true);
      toast('과목 이름을 바꿨어요');
      closeModal();
      return;
    }
    const sub = { id: uid('s'), name: name };
    state.subjects.push(sub);
    save(true);
    fillSubjectSelect();
    $('mSubject').value = sub.id;
    fillChapters();
    buildQueue('major', true);
    refreshManage();
    toast('과목을 만들었어요');
    /* 붙여넣던 글이 있으면 그대로 살려서 돌아갑니다 */
    const draft = modal.pasteDraft;
    closeModal();
    setTimeout(function () { openPasteModal('sentences', sub.id, draft); }, 60);
  }

  /* ── 문장·용어 일괄 붙여넣기 ─────────────────────── */
  const BULLET = /^([-•·*]|\d+[.)])\s*/;

  function parsePaste(mode, text) {
    if (mode === 'words') {
      return String(text || '').split(/[\n,、]/).map(function (w) {
        return w.replace(BULLET, '').trim();
      }).filter(function (w) { return w.length >= 1 && w.length <= 14 && w.indexOf(' ') < 0; });
    }
    const out = [];
    let chapter = '';
    String(text || '').split(/\r?\n/).forEach(function (raw) {
      const line = raw.trim();
      if (!line) return;
      const hash = line.match(/^#\s*(.+)$/);
      if (hash) { chapter = hash[1].trim().slice(0, 12); return; }
      let ch = chapter;
      let body = line;
      /* "3장 | 문장" 처럼 단원과 문장을 한 줄에 같이 적은 경우 */
      const bar = line.indexOf('|');
      if (bar > 0 && bar <= 14) {
        ch = line.slice(0, bar).trim();
        body = line.slice(bar + 1).trim();
      }
      body = body.replace(BULLET, '').trim();
      if (body.length >= 2) out.push({ text: body.slice(0, 220), chapter: ch });
    });
    return out;
  }

  function openPasteModal(mode, subjectId, draft) {
    const words = (mode || 'sentences') === 'words';
    modal.pasteMode = words ? 'words' : 'sentences';
    $('pasteTitle').textContent = words ? '내 용어 붙여넣기' : '문장 붙여넣기';
    $('pasteDesc').innerHTML = words
      ? '줄바꿈이나 쉼표로 구분해 한 번에 넣을 수 있어요. 산성비의 <b>내 용어</b>로 쓰여요.'
      : '한 줄에 한 문장씩 붙여넣으세요. <b>#1장</b>처럼 단원 줄을 넣으면 그 아래 문장에 단원이 붙어요.';
    $('pasteSubjRow').hidden = words;
    $('pasteChapterRow').hidden = words;
    $('pasteText').rows = words ? 7 : 9;
    $('pasteText').placeholder = words
      ? '예)\n조력자\n중개자, 옹호자\n# 또는 쉼표로: 개념, 정의, 사례'
      : '한 줄에 한 문장씩 붙여넣으세요.\n\n예)\n#3장\n사회복지 실천의 목적은 클라이언트의 문제 해결 능력을 높이는 것이다.\n관계 형성은 원조 관계의 출발점이다.';
    $('pasteText').value = draft ? draft.text : '';
    $('pasteChapter').value = draft ? draft.chapter : '';
    $('pasteWarn').hidden = true;
    if (!words) {
      fillSubjectSelect($('pasteSubject'), false);
      const first = state.subjects[0] && state.subjects[0].id;
      const want = subjectId || ($('mSubject').value !== 'all' ? $('mSubject').value : first);
      if (want) $('pasteSubject').value = want;
    }
    /* 과목이 하나도 없으면 과목부터 만들도록 안내합니다 */
    if (!words && !state.subjects.length) {
      modal.pasteDraft = { text: '', chapter: '' };
      openSubjectModal(null);
      return;
    }
    updatePasteCount();
    openDialog('pasteModal');
  }

  function updatePasteCount() {
    const mode = modal.pasteMode;
    const n = parsePaste(mode, $('pasteText').value).length;
    $('pasteCount').textContent = n + (mode === 'words' ? '개' : '문장');
    $('pasteSave').textContent = n ? (mode === 'words' ? n + '개 추가' : n + '문장 추가') : '추가';
  }

  function savePasteModal() {
    const mode = modal.pasteMode;
    const text = $('pasteText').value || '';
    if (mode === 'words') {
      const list = parsePaste('words', text);
      if (!list.length) { showWarn('pasteWarn', '넣을 용어가 없어요. 줄바꿈이나 쉼표로 구분해 주세요.'); return; }
      const have = {};
      state.words.forEach(function (w) { have[w] = 1; });
      let added = 0;
      list.forEach(function (w) { if (!have[w]) { have[w] = 1; state.words.push(w); added++; } });
      save(true);
      refreshManage();
      refreshRainIntro();
      toast(added ? added + '개 용어를 담았어요' : '이미 있는 용어예요');
      closeModal();
      return;
    }
    const subjId = $('pasteSubject').value;
    if (!subjId) { showWarn('pasteWarn', '과목을 먼저 골라 주세요.'); return; }
    const chapterDefault = ($('pasteChapter').value || '').trim().slice(0, 12);
    const rows = parsePaste('sentences', text);
    if (!rows.length) { showWarn('pasteWarn', '붙여넣은 문장이 없어요. 한 줄에 한 문장씩 넣어 주세요.'); return; }
    const have = {};
    state.items.forEach(function (it) { if (it.subject === subjId) have[it.text] = 1; });
    let added = 0;
    let skipped = 0;
    rows.forEach(function (r) {
      if (have[r.text]) { skipped++; return; }
      have[r.text] = 1;
      state.items.push({
        id: uid('i'), subject: subjId,
        chapter: r.chapter || chapterDefault,
        tag: '', text: r.text
      });
      added++;
    });
    save(true);
    fillSubjectSelect();
    $('mSubject').value = subjId;
    fillChapters();
    $('mChapter').value = 'all';
    buildQueue('major', true);
    refreshManage();
    toast(added
      ? added + '문장을 담았어요' + (skipped ? ' · ' + skipped + '개는 이미 있어요' : '')
      : '이미 있는 문장이에요');
    closeModal();
  }

  /* ── 문장 한 개 고치기 ───────────────────────────── */
  function openItemModal(item) {
    if (!item || !item.mine) return;
    const rec = state.items.find(function (it) { return it.id === item.id; });
    if (!rec) return;
    modal.itemId = rec.id;
    $('itemText').value = rec.text;
    $('itemChapter').value = rec.chapter || '';
    $('itemTag').value = rec.tag || '';
    fillSubjectSelect($('itemSubject'), false);
    $('itemSubject').value = rec.subject;
    $('itemWarn').hidden = true;
    openDialog('itemModal');
  }

  function saveItemModal() {
    const rec = state.items.find(function (it) { return it.id === modal.itemId; });
    if (!rec) { closeModal(); return; }
    const text = ($('itemText').value || '').trim();
    if (text.length < 2) { showWarn('itemWarn', '두 글자 이상 적어 주세요.'); return; }
    rec.text = text.slice(0, 220);
    rec.subject = $('itemSubject').value || rec.subject;
    rec.chapter = ($('itemChapter').value || '').trim().slice(0, 12);
    rec.tag = ($('itemTag').value || '').trim().slice(0, 20);
    rec.sample = false;
    save(true);
    fillSubjectSelect();
    $('mSubject').value = rec.subject;
    fillChapters();
    $('mChapter').value = 'all';
    buildQueue('major', true);
    const idx = sess.major.items.findIndex(function (m) { return m.id === rec.id; });
    if (idx >= 0) { sess.major.index = idx; loadSentence('major'); }
    refreshManage();
    toast('문장을 고쳤어요');
    closeModal();
  }

  function deleteItemModal() {
    const id = modal.itemId;
    if (!id) return;
    const rec = state.items.find(function (it) { return it.id === id; });
    confirmDialog('이 문장을 지울까요?', rec ? '“' + rec.text.slice(0, 30) + (rec.text.length > 30 ? '…' : '') + '”' : '목록에서 지워요.', '지우기', function () {
      state.items = state.items.filter(function (it) { return it.id !== id; });
      save(true);
      buildQueue('major', true);
      refreshManage();
      toast('문장을 지웠어요');
      closeModal();
    }, 'itemModal');
  }

  /* ── 목록 관리 시트 ──────────────────────────────── */
  function openManage() {
    refreshManage();
    $('manage').hidden = false;
    $('sheetScrim').hidden = false;
  }

  function smallBtn(label, cls, fn) {
    const b = document.createElement('button');
    b.className = 'btn tiny ' + (cls || 'ghost');
    b.textContent = label;
    b.onclick = fn;
    return b;
  }

  function refreshManage() {
    /* 과목 */
    const subs = $('subjList');
    subs.innerHTML = '';
    if (!state.subjects.length) {
      const p = document.createElement('p');
      p.className = 'row-empty';
      p.textContent = '아직 과목이 없어요. 아래 ＋ 과목 추가로 만들어 보세요.';
      subs.appendChild(p);
    }
    state.subjects.forEach(function (sub) {
      const n = state.items.filter(function (it) { return it.subject === sub.id; }).length;
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'row-main';
      const b = document.createElement('b');
      b.textContent = sub.name;
      const sp = document.createElement('span');
      sp.textContent = n + '문장' + (sub.sample ? ' · 예시' : '');
      main.appendChild(b); main.appendChild(sp);
      row.appendChild(main);
      row.appendChild(smallBtn('이름', 'ghost', function () { openSubjectModal(sub); }));
      row.appendChild(smallBtn('삭제', 'ghost danger', function () { askDeleteSubject(sub, n); }));
      subs.appendChild(row);
    });

    /* 문장 */
    const items = $('itemList');
    items.innerHTML = '';
    $('itemTotal').textContent = state.items.length + '문장';
    if (!state.items.length) {
      const p = document.createElement('p');
      p.className = 'row-empty';
      p.textContent = '아직 문장이 없어요. 강의록 문장을 한 번에 붙여넣어 보세요.';
      items.appendChild(p);
    }
    state.subjects.forEach(function (sub) {
      const mine = state.items.filter(function (it) { return it.subject === sub.id; });
      if (!mine.length) return;
      const head = document.createElement('div');
      head.className = 'row-head';
      head.textContent = sub.name + ' · ' + mine.length;
      items.appendChild(head);
      mine.forEach(function (it) {
        const row = document.createElement('div');
        row.className = 'row item-row';
        const main = document.createElement('div');
        main.className = 'row-main';
        const b = document.createElement('b');
        b.textContent = it.text;
        const sp = document.createElement('span');
        sp.textContent = [it.chapter, it.tag].filter(Boolean).join(' · ') || '내 문장';
        main.appendChild(b); main.appendChild(sp);
        row.appendChild(main);
        row.appendChild(smallBtn('편집', 'ghost', function () { openItemModal({ id: it.id, mine: true }); }));
        row.appendChild(smallBtn('삭제', 'ghost danger', function () { askDeleteItem(it); }));
        items.appendChild(row);
      });
    });

    /* 내 용어 */
    const words = $('wordList');
    words.innerHTML = '';
    $('wordTotal').textContent = state.words.length + '개';
    if (!state.words.length) {
      const p = document.createElement('p');
      p.className = 'row-empty';
      p.textContent = '아직 용어가 없어요. 전공 핵심 용어를 붙여넣어 보세요.';
      words.appendChild(p);
    }
    state.words.forEach(function (w, i) {
      const chip = document.createElement('span');
      chip.className = 'wchip';
      const t = document.createElement('span');
      t.textContent = w;
      const x = document.createElement('button');
      x.className = 'wchip-x';
      x.setAttribute('aria-label', w + ' 지우기');
      x.textContent = '×';
      x.onclick = function () {
        state.words.splice(i, 1);
        save(true);
        refreshManage();
        refreshRainIntro();
      };
      chip.appendChild(t); chip.appendChild(x);
      words.appendChild(chip);
    });
  }

  function askDeleteSubject(sub, n) {
    confirmDialog('“' + sub.name + '” 과목을 지울까요?',
      n ? '이 과목의 문장 ' + n + '개도 함께 지워져요.' : '이 과목에는 문장이 없어요.',
      '지우기', function () {
        state.subjects = state.subjects.filter(function (x) { return x.id !== sub.id; });
        state.items = state.items.filter(function (x) { return x.subject !== sub.id; });
        save(true);
        fillSubjectSelect();
        $('mSubject').value = 'all';
        fillChapters();
        buildQueue('major', true);
        refreshManage();
        toast('과목을 지웠어요');
        closeModal();
      });
  }

  function askDeleteItem(it) {
    confirmDialog('이 문장을 지울까요?',
      '“' + it.text.slice(0, 30) + (it.text.length > 30 ? '…' : '') + '”',
      '지우기', function () {
        state.items = state.items.filter(function (x) { return x.id !== it.id; });
        save(true);
        buildQueue('major', true);
        refreshManage();
        toast('문장을 지웠어요');
        closeModal();
      });
  }

  function clearSample() {
    state.subjects = state.subjects.filter(function (x) { return !x.sample; });
    state.items = state.items.filter(function (x) { return !x.sample; });
    state.words = state.words.filter(function (w) { return D.SAMPLE_WORDS.indexOf(w) < 0; });
    save(true);
    fillSubjectSelect();
    $('mSubject').value = 'all';
    fillChapters();
    buildQueue('major', true);
    refreshManage();
    refreshRainIntro();
    toast('예시를 지웠어요');
  }

  function restoreSample() {
    const sub = D.SAMPLE_SUBJECT;
    if (!state.subjects.some(function (x) { return x.id === sub.id; })) {
      state.subjects.unshift({ id: sub.id, name: sub.name, sample: true });
    }
    D.SAMPLE_ITEMS.forEach(function (it) {
      if (!state.items.some(function (x) { return x.text === it.text; })) {
        state.items.push({ id: uid('i'), subject: sub.id, chapter: it.chapter, tag: it.tag, text: it.text, sample: true });
      }
    });
    save(true);
    fillSubjectSelect();
    $('mSubject').value = sub.id;
    fillChapters();
    buildQueue('major', true);
    refreshManage();
    toast('예시 과목을 다시 담았어요');
  }

  /* ── 데이터 내보내기·가져오기 ────────────────────── */
  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'studytype-' + dayKey() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); if (a.parentNode) a.parentNode.removeChild(a); }, 600);
    toast('파일로 내보냈어요');
  }

  function importData(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      let raw = null;
      try { raw = JSON.parse(String(reader.result)); } catch (e) { raw = null; }
      if (!raw || !Array.isArray(raw.subjects) || !Array.isArray(raw.items)) {
        toast('이 파일은 StudyType 백업 파일이 아니에요');
        return;
      }
      confirmDialog('가져온 데이터로 바꿀까요?',
        '지금 과목·문장·용어·기록이 파일 내용으로 바뀌어요.', '가져오기', function () {
          const next = normalize(raw);
          Object.keys(state).forEach(function (k) { delete state[k]; });
          Object.assign(state, next);
          save(true);
          applyTheme(state.settings.theme);
          applyFont(state.settings.font || 'm');
          applySound(state.settings.sound !== false);
          applyOpacity(state.settings.opacity || 100);
          $('rainSet').querySelectorAll('button').forEach(function (b) {
            b.classList.toggle('on', b.dataset.set === state.rainSet);
          });
          fillSubjectSelect();
          $('mSubject').value = 'all';
          fillChapters();
          buildQueue('quote', true);
          buildQueue('major', true);
          refreshManage();
          refreshRainIntro();
          renderStats();
          updateChrome();
          toast('데이터를 가져왔어요');
          closeModal();
        });
    };
    reader.readAsText(file);
  }

  /* ── 토스트 ──────────────────────────────────────── */
  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    requestAnimationFrame(function () { t.classList.add('on'); });
    toastTimer = setTimeout(function () {
      t.classList.remove('on');
      setTimeout(function () { t.hidden = true; }, 220);
    }, 1900);
  }

  /* ── 필터 · 선택 UI ──────────────────────────────── */
  const ui = { quoteFilter: 'all' };

  function syncSeg(box, attr, value) {
    box.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', b.dataset[attr] === value);
    });
  }

  /* 과목 고르는 칸 — withAll 이 false 면 '전체 과목' 없이 과목만 넣습니다 */
  function fillSubjectSelect(el, withAll) {
    const target = el || $('mSubject');
    const keep = target.value;
    target.innerHTML = '';
    if (withAll !== false) {
      const all = document.createElement('option');
      all.value = 'all';
      all.textContent = '전체 과목';
      target.appendChild(all);
    }
    state.subjects.forEach(function (sub) {
      const o = document.createElement('option');
      o.value = sub.id;
      o.textContent = sub.name;
      target.appendChild(o);
    });
    if (keep && Array.from(target.options).some(function (o) { return o.value === keep; })) target.value = keep;
  }

  /* 단원 칸 — 지금 고른 과목의 문장에 실제로 적힌 단원만 보여 줍니다 */
  function fillChapters() {
    const subj = $('mSubject').value;
    const sel = $('mChapter');
    const keep = sel.value;
    sel.innerHTML = '<option value="all">전체 단원</option>';
    const set = [];
    state.items.forEach(function (it) {
      if (subj !== 'all' && it.subject !== subj) return;
      const c = it.chapter || '';
      if (c && set.indexOf(c) < 0) set.push(c);
    });
    set.sort(function (a, b) { return a.localeCompare(b, 'ko', { numeric: true }); });
    set.forEach(function (c) {
      const o = document.createElement('option');
      o.value = c; o.textContent = c;
      sel.appendChild(o);
    });
    if (keep && Array.from(sel.options).some(function (o) { return o.value === keep; })) sel.value = keep;
  }

  /* ── 이벤트 연결 ─────────────────────────────────── */
  function bind() {
    /* 탭 */
    $('tabs').addEventListener('click', function (e) {
      const t = e.target.closest('.tab');
      if (!t) return;
      switchView(t.dataset.view);
    });

    /* 상단 도구 */
    $('btnTheme').addEventListener('click', function () {
      const cur = THEMES.indexOf(state.settings.theme);
      const next = THEMES[(cur + 1) % THEMES.length];
      applyTheme(next);
      toast(THEME_NAME[next]);
    });
    $('btnSound').addEventListener('click', function () {
      applySound(!state.settings.sound);
      if (state.settings.sound) Sfx.good();
    });
    $('btnSettings').addEventListener('click', function () { openSheet(); });
    $('sheetClose').addEventListener('click', preventDefaultAnd(closeSheet));
    $('sheetScrim').addEventListener('click', closeSheet);
    if (DESKTOP) {
      $('btnMin').hidden = false;
      $('btnClose').hidden = false;
      $('winSep').hidden = false;
      $('btnMin').addEventListener('click', function () { DESKTOP.minimize(); });
      $('btnClose').addEventListener('click', function () { DESKTOP.close(); });
      if (DESKTOP.togglePin) {
        $('btnPin').hidden = false;
        $('btnPin').addEventListener('click', function () {
          DESKTOP.togglePin().then(function (p) { setPinned(p); });
        });
        if (DESKTOP.isPinned) DESKTOP.isPinned().then(function (p) { setPinned(p); });
        if (DESKTOP.onPinChanged) DESKTOP.onPinChanged(setPinned);
        $('pinToggle').disabled = false;
        $('pinNote').textContent = '다른 창 위에 떠 있게 해요.';
        $('pinToggle').addEventListener('change', function () {
          DESKTOP.setPin($('pinToggle').checked).then(function (p) { setPinned(p); });
        });
      }
    }

    /* 설정 */
    document.querySelectorAll('[data-theme-pick]').forEach(function (b) {
      b.addEventListener('click', function () { applyTheme(b.dataset.themePick); });
    });
    $('opacity').addEventListener('input', function (e) { applyOpacity(e.target.value); });
    document.querySelectorAll('#fontSeg button').forEach(function (b) {
      b.addEventListener('click', function () { applyFont(b.dataset.font); });
    });
    $('soundToggle').addEventListener('change', function (e) { applySound(e.target.checked); });
    $('resetStats').addEventListener('click', function () {
      state.stats = JSON.parse(JSON.stringify(DEFAULTS.stats));
      save(true);
      renderStats();
      $('rainBest').textContent = '0';
      toast('타자 기록을 지웠어요');
    });

    /* 산성비 */
    $('rainSet').addEventListener('click', function (e) {
      const b = e.target.closest('button');
      if (!b) return;
      syncSeg($('rainSet'), 'set', b.dataset.set);
      state.rainSet = b.dataset.set;
      save();
      if (rain.running) { stopRainToMenu(); }
      refreshRainIntro();
      focusTypingSoon();
    });
    $('rainDiff').addEventListener('click', function (e) {
      const b = e.target.closest('button');
      if (!b) return;
      syncSeg($('rainDiff'), 'diff', b.dataset.diff);
      $('rainBest').textContent = String(state.stats.rain[b.dataset.diff] || 0);
      if (rain.running) stopRainToMenu();
      refreshRainIntro();
      focusTypingSoon();
    });
    $('rainOverlay').addEventListener('click', function (e) {
      const b = e.target.closest('button');
      if (!b) return;
      const act = b.dataset.act || 'start';
      if (act === 'start' || act === 'again') startRain();
      else if (act === 'resume') resumeRain();
      else if (act === 'addwords') openPasteModal('words');
      else if (act === 'dailyset') {
        syncSeg($('rainSet'), 'set', 'daily');
        state.rainSet = 'daily';
        save();
        refreshRainIntro();
      }
    });
    $('rainPause').addEventListener('click', function () {
      if (!rain.running) return;
      if (rain.paused) resumeRain(); else pauseRain(false);
    });
    $('field').addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) return;
      focusTyping();
    });

    /* 힐링 문장 */
    $('qFilter').addEventListener('click', function (e) {
      const b = e.target.closest('button');
      if (!b) return;
      ui.quoteFilter = b.dataset.filter;
      syncSeg($('qFilter'), 'filter', ui.quoteFilter);
      buildQueue('quote', true);
      focusTypingSoon();
    });
    $('qAdd').addEventListener('click', function () { openQuoteModal(null); });
    $('qSkip').addEventListener('click', function () { nextSentence('quote'); });
    $('qNext').addEventListener('click', function () { nextSentence('quote'); });
    $('qPad').addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) return;
      focusTyping();
    });

    /* 전공 연습 */
    $('mSubject').addEventListener('change', function () {
      fillChapters();
      buildQueue('major', true);
      focusTypingSoon();
    });
    $('mChapter').addEventListener('change', function () {
      buildQueue('major', true);
      focusTypingSoon();
    });
    $('mPaste').addEventListener('click', function () { openPasteModal('sentences'); });
    $('mManage').addEventListener('click', function (e) { e.preventDefault(); openManage(); });
    $('mNext').addEventListener('click', function () { nextSentence('major'); });
    $('mEmptyAdd').addEventListener('click', function () { openSubjectModal(null); });
    $('mEmptySample').addEventListener('click', function () { restoreSample(); });
    $('mBannerNew').addEventListener('click', function () { openSubjectModal(null); });
    $('mBannerClear').addEventListener('click', function (e) {
      e.stopPropagation();
      confirmDialog('예시 문장을 지울까요?', '예시 과목과 예시 용어가 목록에서 사라져요. 내가 넣은 문장은 그대로예요.', '지우기', function () {
        clearSample();
        closeModal();
      });
    });
    $('mPad').addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) return;
      focusTyping();
    });

    /* 대화상자 */
    $('modalScrim').addEventListener('click', closeModal);
    $('qModalCancel').addEventListener('click', closeModal);
    $('qModalSave').addEventListener('click', saveQuoteModal);
    $('qModalDelete').addEventListener('click', deleteQuoteItem);
    $('subjectCancel').addEventListener('click', function () {
      const draft = modal.pasteDraft;
      modal.pasteDraft = null;
      if (draft && (draft.text || modal.pasteMode)) {
        openPasteModal('sentences', null, draft);
      } else {
        closeModal();
      }
    });
    $('subjectSave').addEventListener('click', saveSubjectModal);
    $('subjectName').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); saveSubjectModal(); }
    });
    $('pasteCancel').addEventListener('click', closeModal);
    $('pasteSave').addEventListener('click', savePasteModal);
    $('pasteNewSubject').addEventListener('click', function () {
      modal.pasteDraft = { text: $('pasteText').value || '', chapter: $('pasteChapter').value || '' };
      openSubjectModal(null);
    });
    $('pasteText').addEventListener('input', updatePasteCount);
    $('itemCancel').addEventListener('click', closeModal);
    $('itemSave').addEventListener('click', saveItemModal);
    $('itemDelete').addEventListener('click', deleteItemModal);
    $('confirmCancel').addEventListener('click', function () {
      const back = modal.returnTo;
      modal.returnTo = null;
      modal.confirmOk = null;
      if (back) openDialog(back); else closeModal();
    });
    $('confirmOk').addEventListener('click', function () {
      const fn = modal.confirmOk;
      modal.confirmOk = null;
      modal.returnTo = null;
      if (fn) fn(); else closeModal();
    });
    ['qModalText', 'itemText'].forEach(function (id) {
      $(id).addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          if (id === 'qModalText') saveQuoteModal(); else saveItemModal();
        }
      });
    });

    /* 목록 관리 시트 */
    $('manageClose').addEventListener('click', preventDefaultAnd(closeSheet));
    $('subjAdd').addEventListener('click', function () { openSubjectModal(null); });
    $('itemAdd').addEventListener('click', function () { openPasteModal('sentences'); });
    $('wordAdd').addEventListener('click', function () { openPasteModal('words'); });

    /* 데이터 백업 */
    $('dataExport').addEventListener('click', exportData);
    $('dataImport').addEventListener('click', function () { $('importFile').click(); });
    $('importFile').addEventListener('change', function (e) {
      const f = e.target.files && e.target.files[0];
      importData(f);
      e.target.value = '';
    });

    /* 바깥을 클릭하면 입력칸으로 돌아오기 (타자 게임이 계속 받도록) */
    document.addEventListener('mouseup', function (e) {
      if (anyDialog()) return;
      if (e.target.closest('input, textarea, select, .modal, .sheet, .topbar')) return;
      if (activeView === 'quote' || activeView === 'major' || (activeView === 'rain' && rain.running)) {
        if (e.target.closest('.pad, .field, .typebar, .toolrow')) focusTyping();
      }
    });

    /* 창이 다른 곳을 보면 산성비는 잠시 멈춤 */
    window.addEventListener('blur', function () {
      if (activeView === 'rain' && rain.running && !rain.paused && !rain.over) pauseRain(true);
    });
    window.addEventListener('focus', function () {
      if (activeView === 'quote' || activeView === 'major' || (activeView === 'rain' && rain.running && !rain.paused)) focusTyping();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (modal.open) { closeModal(); return; }
        if (sheetOpen()) { closeSheet(); return; }
      }
    }, true);

    /* 어딘가를 눌러 입력칸 포커스가 풀린 채로 타자를 시작하면, 첫 글자를 놓치더라도
       바로 입력칸으로 돌아와 다음 글자부터는 들어가게 한다 (v1.0.5) */
    document.addEventListener('keydown', function (e) {
      if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (anyDialog()) return;
      if (!e.key || e.key.length !== 1) return;
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
      if (activeView === 'stats') return;
      focusTyping();
    }, true);

    /* PC 앱: 창이 앞으로 오면 바로 칠 수 있게 */
    if (DESKTOP && DESKTOP.onFocused) {
      DESKTOP.onFocused(function () {
        if (anyDialog()) return;
        if (activeView === 'quote' || activeView === 'major' || (activeView === 'rain' && rain.running && !rain.paused)) {
          focusTyping();
        }
      });
    }
  }

  function preventDefaultAnd(fn) {
    return function (e) { if (e) e.preventDefault(); fn(); };
  }

  function setPinned(p) {
    $('btnPin').classList.toggle('on', !!p);
    $('pinToggle').checked = !!p;
  }

  function openSheet() {
    $('sheet').hidden = false;
    $('sheetScrim').hidden = false;
    $('opacity').value = String(state.settings.opacity);
    $('opVal').textContent = state.settings.opacity + '%';
  }
  function closeSheet() {
    $('sheet').hidden = true;
    $('manage').hidden = true;
    $('sheetScrim').hidden = true;
    if (modal.open) return;
    focusTypingSoon();
  }

  /* ── 시작 ────────────────────────────────────────── */
  function init() {
    document.body.classList.toggle('desktop', !!DESKTOP);

    applyTheme(state.settings.theme);
    applyFont(state.settings.font || 'm');
    applySound(state.settings.sound !== false);
    applyOpacity(state.settings.opacity || 100);
    $('verNum').textContent = APP_VERSION;
    if (!DESKTOP) $('pinBlock').hidden = true;   /* PC 앱에서만 쓰는 기능 */

    $('rainBest').textContent = String(state.stats.rain.normal || 0);
    syncSeg($('rainSet'), 'set', state.rainSet === 'mine' ? 'mine' : 'daily');
    drawLives();
    renderRainTyped();
    updateChrome();
    fillSubjectSelect();
    fillChapters();
    buildQueue('quote', true);
    buildQueue('major', true);
    refreshManage();
    updateHint();
    bind();

    /* 첫 화면: 산성비 시작 카드 */
    stopRainToMenu();
    if (DESKTOP && DESKTOP.ready) DESKTOP.ready();
    setTimeout(updateChrome, 500);

    /* 웹(PWA)에서만 서비스 워커 등록 — PC 앱은 내장 파일을 그대로 씁니다 */
    if (!DESKTOP && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () {});
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
