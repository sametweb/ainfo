export const APP_JS = `(function () {
  'use strict';

  var stack = new Set();
  var activeKind = '';
  var debounceTimer = null;
  var toastTimer = null;
  var searchController = null;
  var lastFocusedEl = null;

  function escHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeHref(url) {
    var s = String(url == null ? '' : url).trim();
    if (
      s.indexOf('https://') === 0 ||
      s.indexOf('http://') === 0 ||
      (s.indexOf('/') === 0 && s.indexOf('//') !== 0)
    ) {
      return escHtml(s);
    }
    return '#';
  }

  function isDarkNow() {
    var attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark') return true;
    if (attr === 'light') return false;
    return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }

  function syncThemeBtn() {
    var btn = document.getElementById('themeToggle');
    if (!btn) return;
    var dark = isDarkNow();
    btn.textContent = dark ? 'Light mode' : 'Dark mode';
    btn.setAttribute('aria-pressed', String(dark));
  }

  function showToast(msg) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = String(msg || '');
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('show');
    }, 2400);
  }

  async function copyText(text, targetEl, successMsg) {
    try {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        throw new Error('clipboard_unavailable');
      }
      await navigator.clipboard.writeText(text);
      showToast(successMsg || 'Copied');
    } catch (_err) {
      if (targetEl) {
        try {
          var range = document.createRange();
          range.selectNodeContents(targetEl);
          var sel = window.getSelection();
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(range);
          }
          showToast('Clipboard blocked. Text selected; press Ctrl+C or Cmd+C.');
          return;
        } catch (_selErr) {}
      }
      showToast('Copy manually: ' + text);
    }
  }

  function gradeCls(grade, isReview) {
    if (isReview) return 'g-rev';
    if (grade === 'A+' || grade === 'A') return 'g-a';
    if (grade === 'B') return 'g-b';
    if (grade === 'C') return 'g-c';
    if (grade === 'D') return 'g-d';
    return 'g-f';
  }

  function isItemEstimated(item) {
    return Boolean(item && (item.estimated || item.measurementMethod === 'registry-metadata'));
  }

  function isItemUnderReview(item) {
    return Boolean(item && item.reviewStatus && item.reviewStatus.status === 'under-review');
  }

  function renderRows(items, total) {
    var list = document.getElementById('list');
    var meta = document.getElementById('resultMeta');
    if (!list) return;

    if (meta) {
      meta.innerHTML =
        '<span>Showing ' +
        Number(items.length).toLocaleString('en-US') +
        ' of ' +
        Number(total).toLocaleString('en-US') +
        ' indexed extensions</span><span>Select any row for quick preview</span>';
    }

    if (!items.length) {
      list.innerHTML =
        '<li class="empty-row">' +
        '<p>No matching extensions found.</p>' +
        '<button type="button" class="btn-add" id="resetBtn">Reset filters</button>' +
        '</li>';
      return;
    }

    list.innerHTML = items
      .map(function (item) {
        var added = stack.has(item.slug);
        var est = isItemEstimated(item);
        var review = isItemUnderReview(item);
        var tokLabel =
          (est ? '~' : '') + Number(item.startupTokens || 0).toLocaleString('en-US') + ' tok';
        var noteHtml = review
          ? '<span class="tok-note review">Under review</span>'
          : est
            ? '<span class="tok-note">Estimated</span>'
            : item.measurementMethod === 'self-measured'
              ? '<span class="tok-note">Self-measured</span>'
              : '<span class="tok-note">Measured</span>';

        return (
          '<li class="row">' +
          '<div class="row-main">' +
          '<a href="/item/' +
          encodeURIComponent(item.slug) +
          '" class="row-title-link" data-open="' +
          escHtml(item.slug) +
          '">' +
          escHtml(item.name) +
          '</a>' +
          '<p class="row-desc">' +
          escHtml(item.description) +
          '</p>' +
          '<div class="row-meta">' +
          '<span>' +
          escHtml(item.kind) +
          '</span>' +
          '<span>' +
          escHtml(item.provider) +
          '</span>' +
          '<span>Security ' +
          Number(item.securityScore || 0) +
          '/100</span>' +
          '</div>' +
          '</div>' +
          '<div class="row-right">' +
          '<div class="tok' +
          (est ? ' est' : '') +
          '">' +
          tokLabel +
          noteHtml +
          '</div>' +
          '<span class="grade ' +
          gradeCls(item.grade, review) +
          '">' +
          escHtml(item.grade) +
          '</span>' +
          '<button type="button" class="btn-add' +
          (added ? ' added' : '') +
          '" data-slug="' +
          escHtml(item.slug) +
          '" aria-pressed="' +
          String(added) +
          '">' +
          (added ? 'Added' : 'Add') +
          '</button>' +
          '</div>' +
          '</li>'
        );
      })
      .join('');
  }

  function renderSearchError(message) {
    var list = document.getElementById('list');
    var meta = document.getElementById('resultMeta');
    if (meta) meta.textContent = 'Search unavailable';
    if (!list) return;
    list.style.opacity = '1';
    list.innerHTML =
      '<li class="empty-row">' +
      '<p>' +
      escHtml(message) +
      '</p>' +
      '<button type="button" class="btn-add" data-retry-search="1">Retry search</button>' +
      '</li>';
  }

  async function loadResults() {
    var qEl = document.getElementById('q');
    var sortEl = document.getElementById('sort');
    var list = document.getElementById('list');
    var meta = document.getElementById('resultMeta');
    if (!qEl || !sortEl || !list) return;

    if (searchController) {
      searchController.abort();
    }
    searchController = typeof AbortController !== 'undefined' ? new AbortController() : null;

    list.style.opacity = '0.55';
    if (meta) meta.textContent = 'Updating results';

    var params = new URLSearchParams({ limit: '48', sort: sortEl.value || 'notable' });
    var q = qEl.value.trim();
    if (q) params.set('q', q);
    if (activeKind) params.set('kind', activeKind);

    try {
      var res = await fetch('/api/v1/search?' + params.toString(), {
        signal: searchController ? searchController.signal : undefined,
      });
      if (res.status === 429) {
        var retryHeader = res.headers.get('Retry-After');
        var retryMsg = retryHeader
          ? 'Rate limit reached. Try again in ' + retryHeader + ' seconds.'
          : 'Rate limit reached. Wait briefly and try again.';
        renderSearchError(retryMsg);
        return;
      }
      if (!res.ok) {
        renderSearchError('Unable to load search results right now (HTTP ' + res.status + ').');
        return;
      }
      var data = await res.json();
      list.style.opacity = '1';
      renderRows(Array.isArray(data.items) ? data.items : [], Number(data.total || 0));
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      renderSearchError('Network error while loading search results.');
    }
  }

  function closeDrawer() {
    var backdrop = document.getElementById('backdrop');
    if (!backdrop || !backdrop.classList.contains('open')) return;
    backdrop.classList.remove('open');
    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function' && document.contains(lastFocusedEl)) {
      lastFocusedEl.focus();
    }
    lastFocusedEl = null;
  }

  function renderDrawerHtml(item) {
    var est = isItemEstimated(item);
    var review = isItemUnderReview(item);
    var startupNum = Number(item.startupTokens || 0);
    var tokText = (est ? '~' : '') + startupNum.toLocaleString('en-US') + ' tok' + (est ? ' (est.)' : '');
    var sonnet = ((startupNum * 1000) / 1000000 * 3).toFixed(2);
    var methodLabel = review
      ? 'Under review'
      : est
        ? 'Estimated (2.4x metadata)'
        : item.measurementMethod === 'self-measured'
          ? 'Self-measured'
          : 'Measured';
    var licHtml = item.license
      ? escHtml(item.license)
      : 'Not declared in frontmatter (<a class="link-plain" href="' +
        safeHref(item.sourceUrl) +
        '" target="_blank" rel="noopener noreferrer">see upstream repo</a>)';
    var reviewBox = review
      ? '<div class="d-box-info">Finding under maintainer review (since ' +
        escHtml((item.reviewStatus && item.reviewStatus.since) || '') +
        '). High/critical penalty styling is muted while factual metadata stays visible.</div>'
      : '';
    var md =
      '[![ainfo.dev](https://ainfo.dev/badge/' +
      item.slug +
      '.svg)](https://ainfo.dev/item/' +
      item.slug +
      ')';
    var disputeHref =
      '/dispute?slug=' +
      encodeURIComponent(item.slug || '') +
      '&version=' +
      encodeURIComponent(item.version || '') +
      '&source=' +
      encodeURIComponent(item.sourceUrl || '');

    return (
      '<div class="drawer-top">' +
      '<div>' +
      '<div class="d-meta">' +
      escHtml(item.kind) +
      '  ' +
      escHtml(item.provider) +
      '  ' +
      escHtml(methodLabel) +
      '</div>' +
      '<h2 id="dTitle">' +
      escHtml(item.name) +
      '</h2>' +
      '</div>' +
      '<button type="button" class="btn-close" id="closeDrawer">Close</button>' +
      '</div>' +
      '<p class="d-desc">' +
      escHtml(item.description) +
      '</p>' +
      '<div class="d-stats">' +
      '<div><div class="d-lbl">Startup tax</div><div class="d-val">' +
      tokText +
      '</div><div class="d-help">' +
      (item.kind === 'mcp' ? 'Sent on every turn' : 'Idle frontmatter') +
      '</div></div>' +
      '<div><div class="d-lbl">Grade</div><div class="d-val">' +
      escHtml(item.grade) +
      ' (' +
      Number(item.overallScore || 0) +
      ')</div><div class="d-help">' +
      (est ? 'Capped at B (est.)' : '40/35/25 weighted') +
      '</div></div>' +
      '<div><div class="d-lbl">Cost / 1k turns</div><div class="d-val">' +
      (est ? '~' : '') +
      '$' +
      sonnet +
      '</div><div class="d-help">Sonnet input, no cache</div></div>' +
      '</div>' +
      '<div class="d-bars">' +
      '<div>Context efficiency ' +
      Number(item.efficiencyScore || 0) +
      '/100<progress value="' +
      Number(item.efficiencyScore || 0) +
      '" max="100"></progress></div>' +
      '<div>Security heuristic ' +
      Number(item.securityScore || 0) +
      '/100<progress value="' +
      Number(item.securityScore || 0) +
      '" max="100"></progress></div>' +
      '<div>Agent ergonomics ' +
      Number(item.ergonomicsScore || 0) +
      '/100<progress value="' +
      Number(item.ergonomicsScore || 0) +
      '" max="100"></progress></div>' +
      '</div>' +
      reviewBox +
      '<div class="d-box">Automated static heuristic snapshot generated via deterministic pattern matching on public metadata (last audited <span class="mono">' +
      escHtml(item.auditedAt || '') +
      '</span>). Pattern matches are not confirmed vulnerabilities or malice. Not a security audit or warranty.</div>' +
      '<div class="d-lic"><strong>License:</strong> ' +
      licHtml +
      '</div>' +
      '<div>' +
      '<div class="d-lbl d-badge-lbl">README badge markdown</div>' +
      '<div class="code-box" id="drawerBadgeMd">' +
      escHtml(md) +
      '</div>' +
      '<button type="button" class="btn-add d-badge-btn" data-copy-target="drawerBadgeMd" data-toast="Badge markdown copied">Copy badge markdown</button>' +
      '</div>' +
      '<div class="drawer-actions">' +
      '<a href="/item/' +
      encodeURIComponent(item.slug) +
      '" class="btn-primary">Open full detail page</a>' +
      '<a href="' +
      escHtml(disputeHref) +
      '" class="link-plain d-dispute">Flag inaccuracy or request removal</a>' +
      '</div>'
    );
  }

  async function openDrawer(slug, triggerEl) {
    var backdrop = document.getElementById('backdrop');
    var drawer = document.getElementById('drawer');
    if (!backdrop || !drawer) return;

    lastFocusedEl = triggerEl || document.activeElement;
    drawer.innerHTML =
      '<div class="drawer-top">' +
      '<div><h2 id="dTitle">Loading extension</h2></div>' +
      '<button type="button" class="btn-close" id="closeDrawer">Close</button>' +
      '</div>' +
      '<p class="d-desc">Fetching latest snapshot details.</p>';
    backdrop.classList.add('open');
    var closeBtn = document.getElementById('closeDrawer');
    if (closeBtn) closeBtn.focus();

    try {
      var res = await fetch('/api/v1/items/' + encodeURIComponent(slug));
      if (!res.ok) {
        var msg =
          res.status === 410
            ? 'This extension was removed at the maintainer request.'
            : res.status === 429
              ? 'Rate limit reached. Wait briefly and try again.'
              : 'Unable to load extension details (HTTP ' + res.status + ').';
        drawer.innerHTML =
          '<div class="drawer-top">' +
          '<div><h2 id="dTitle">Details unavailable</h2></div>' +
          '<button type="button" class="btn-close" id="closeDrawer">Close</button>' +
          '</div>' +
          '<p class="d-desc">' +
          escHtml(msg) +
          '</p>' +
          '<div class="drawer-actions"><a href="/item/' +
          encodeURIComponent(slug) +
          '" class="btn-primary">Open full detail page</a></div>';
        var errClose = document.getElementById('closeDrawer');
        if (errClose) errClose.focus();
        return;
      }
      var item = await res.json();
      if (!backdrop.classList.contains('open')) return;
      drawer.innerHTML = renderDrawerHtml(item);
      var newClose = document.getElementById('closeDrawer');
      if (newClose) newClose.focus();
    } catch (_err) {
      if (!backdrop.classList.contains('open')) return;
      drawer.innerHTML =
        '<div class="drawer-top">' +
        '<div><h2 id="dTitle">Network error</h2></div>' +
        '<button type="button" class="btn-close" id="closeDrawer">Close</button>' +
        '</div>' +
        '<p class="d-desc">Could not load extension details. Open the full page or try again.</p>' +
        '<div class="drawer-actions"><a href="/item/' +
        encodeURIComponent(slug) +
        '" class="btn-primary">Open full detail page</a></div>';
      var netClose = document.getElementById('closeDrawer');
      if (netClose) netClose.focus();
    }
  }

  function syncStackButtons() {
    document.querySelectorAll('[data-slug]').forEach(function (btn) {
      var slug = btn.getAttribute('data-slug') || '';
      var added = stack.has(slug);
      btn.classList.toggle('added', added);
      btn.setAttribute('aria-pressed', String(added));
      btn.textContent = added ? 'Added' : 'Add';
    });
  }

  async function refreshStackDock() {
    var dock = document.getElementById('dock');
    var sum = document.getElementById('dockSum');
    var sub = document.getElementById('dockSub');
    if (!dock || !sum || !sub) return;

    if (stack.size === 0) {
      dock.classList.remove('open');
      document.body.classList.remove('has-dock');
      return;
    }

    dock.classList.add('open');
    document.body.classList.add('has-dock');
    sum.textContent = stack.size + ' selected  Calculating';
    sub.textContent = '';

    try {
      var res = await fetch('/api/v1/check-stack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slugs: Array.from(stack) }),
      });
      if (res.status === 429) {
        sum.textContent = stack.size + ' selected';
        sub.textContent = 'Rate limit reached while checking stack. Wait briefly and try again.';
        return;
      }
      if (!res.ok) {
        sum.textContent = stack.size + ' selected';
        sub.textContent = 'Could not compute stack summary right now.';
        return;
      }
      var r = await res.json();
      var hasEst = Boolean(
        r.hasEstimated ||
          (Array.isArray(r.matched) &&
            r.matched.some(function (m) {
              return isItemEstimated(m);
            })),
      );
      var tokLabel =
        (hasEst ? '~' : '') +
        Number(r.totalStartupTokens || 0).toLocaleString('en-US') +
        ' tok/turn' +
        (hasEst ? ' (est.)' : '');
      sum.textContent =
        stack.size +
        ' selected  ' +
        tokLabel +
        (r.stackGrade ? '  Grade ' + r.stackGrade : '');
      var sonnetCost = Number(r.estCostPer1kTurnsSonnetUsd || 0).toFixed(2);
      var collisionCount = Array.isArray(r.collisions) ? r.collisions.length : 0;
      sub.textContent =
        'Illustrative cost: about ' +
        (hasEst ? '~' : '') +
        '$' +
        sonnetCost +
        ' per 1,000 Sonnet input turns' +
        (collisionCount > 0
          ? ' (' + collisionCount + ' tool collision' + (collisionCount === 1 ? '' : 's') + ')'
          : '');
    } catch (_err) {
      sum.textContent = stack.size + ' selected';
      sub.textContent = 'Network error while checking stack.';
    }
  }

  function handleTabTrap(e) {
    if (e.key !== 'Tab') return;
    var backdrop = document.getElementById('backdrop');
    var drawer = document.getElementById('drawer');
    if (!backdrop || !drawer || !backdrop.classList.contains('open')) return;
    var focusables = drawer.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function initTheme() {
    syncThemeBtn();
    var toggle = document.getElementById('themeToggle');
    if (toggle) {
      toggle.addEventListener('click', function () {
        var next = isDarkNow() ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        try {
          localStorage.setItem('ainfo-theme', next);
        } catch (_e) {}
        syncThemeBtn();
      });
    }
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', syncThemeBtn);
      }
    }
  }

  function initWaitlist() {
    var form = document.getElementById('waitlistForm');
    if (!form) return;

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var msgEl = document.getElementById('wlMsg');
      var emailEl = document.getElementById('wl-email');
      var useEl = document.getElementById('wl-use');
      var consentEl = document.getElementById('wl-consent');
      var hpEl = document.getElementById('wl-website');
      var submitBtn = form.querySelector('button[type="submit"]');

      if (!msgEl || !emailEl || !consentEl) return;
      msgEl.classList.remove('err');
      msgEl.textContent = '';

      var email = emailEl.value.trim();
      if (!email || email.indexOf('@') < 1 || email.indexOf('.', email.indexOf('@')) === -1) {
        msgEl.classList.add('err');
        msgEl.textContent = 'Enter a valid email address.';
        emailEl.focus();
        return;
      }

      if (!consentEl.checked) {
        msgEl.classList.add('err');
        msgEl.textContent = 'Check the consent box to continue.';
        consentEl.focus();
        return;
      }

      if (submitBtn) submitBtn.disabled = true;

      try {
        var payload = {
          email: email,
          consent: true,
          website: hpEl ? hpEl.value : '',
        };
        if (useEl && useEl.value) {
          payload.useCase = useEl.value;
        }

        var res = await fetch('/api/v1/waitlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        var data = null;
        try {
          data = await res.json();
        } catch (_jsonErr) {}

        if (res.status === 200) {
          msgEl.textContent =
            (data && data.message) ||
            'Check your inbox to confirm your email. We will not add you until you confirm.';
          form.reset();
        } else if (res.status === 400) {
          msgEl.classList.add('err');
          msgEl.textContent =
            (data && data.error) || 'Check your email address and consent box and try again.';
        } else if (res.status === 403) {
          msgEl.classList.add('err');
          msgEl.textContent =
            'Waitlist requests must be sent from this site. Reload the page and try again.';
        } else if (res.status === 413) {
          msgEl.classList.add('err');
          msgEl.textContent = 'Request was too large. Shorten your input and try again.';
        } else if (res.status === 429) {
          var retryAfter = res.headers.get('Retry-After') || (data && data.retryAfterSeconds);
          msgEl.classList.add('err');
          msgEl.textContent = retryAfter
            ? 'Too many signup attempts. Try again in ' + retryAfter + ' seconds.'
            : 'Too many signup attempts. Try again later.';
        } else if (res.status === 503) {
          msgEl.classList.add('err');
          msgEl.textContent =
            (data && data.error) || 'Waitlist signup is not open yet. No email address was saved.';
        } else {
          msgEl.classList.add('err');
          msgEl.textContent = 'Unable to submit waitlist request (HTTP ' + res.status + ').';
        }
      } catch (_err) {
        msgEl.classList.add('err');
        msgEl.textContent = 'Network error while submitting. Check your connection and try again.';
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  function initHomeInteractions() {
    var qEl = document.getElementById('q');
    var sortEl = document.getElementById('sort');
    var tabs = document.querySelectorAll('#tabs .tab');

    if (qEl) {
      qEl.addEventListener('input', function () {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(loadResults, 180);
      });
    }
    if (sortEl) {
      sortEl.addEventListener('change', loadResults);
    }
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        activeKind = tab.getAttribute('data-kind') || '';
        tabs.forEach(function (other) {
          var active = other === tab;
          other.classList.toggle('active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        loadResults();
      });
    });
  }

  document.addEventListener('click', function (e) {
    var target = e.target;
    if (!(target instanceof Element)) return;

    var openEl = target.closest('[data-open]');
    if (openEl) {
      if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        openDrawer(openEl.getAttribute('data-open') || '', openEl);
      }
      return;
    }

    if (target.id === 'closeDrawer' || target.id === 'backdrop') {
      closeDrawer();
      return;
    }

    var copyTargetBtn = target.closest('[data-copy-target]');
    if (copyTargetBtn) {
      e.preventDefault();
      var targetId = copyTargetBtn.getAttribute('data-copy-target') || '';
      var el = document.getElementById(targetId);
      if (el) {
        copyText(el.textContent || '', el, copyTargetBtn.getAttribute('data-toast') || 'Copied');
      }
      return;
    }

    var copyBtn = target.closest('[data-copy]');
    if (copyBtn) {
      e.preventDefault();
      copyText(
        copyBtn.getAttribute('data-copy') || '',
        null,
        copyBtn.getAttribute('data-toast') || 'Copied',
      );
      return;
    }

    var stackBtn = target.closest('[data-slug]');
    if (stackBtn) {
      var slug = stackBtn.getAttribute('data-slug') || '';
      if (!slug) return;
      if (stack.has(slug)) stack.delete(slug);
      else stack.add(slug);
      syncStackButtons();
      refreshStackDock();
      return;
    }

    if (target.id === 'clearStack') {
      stack.clear();
      syncStackButtons();
      refreshStackDock();
      showToast('Stack cleared');
      return;
    }

    if (target.id === 'resetBtn') {
      var qEl = document.getElementById('q');
      var sortEl = document.getElementById('sort');
      if (qEl) qEl.value = '';
      if (sortEl) sortEl.value = 'score';
      activeKind = '';
      document.querySelectorAll('#tabs .tab').forEach(function (t) {
        var active = (t.getAttribute('data-kind') || '') === '';
        t.classList.toggle('active', active);
        t.setAttribute('aria-pressed', String(active));
      });
      loadResults();
      return;
    }

    if (target.closest('[data-retry-search]')) {
      loadResults();
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      closeDrawer();
      return;
    }
    handleTabTrap(e);
  });

  initTheme();
  initHomeInteractions();
  initWaitlist();
})();
`;
