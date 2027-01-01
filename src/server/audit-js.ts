import {
  createAuditSanitizer,
  MAX_AUDIT_CLIENT_BYTES,
  MAX_AUDIT_ENTRIES,
} from '../audit-sanitizer.js';

const SAMPLE_CONFIG = [
  '{',
  '  // Sample synthetic config (Cursor / Claude Code / VS Code compatible)',
  '  "mcpServers": {',
  '    "ainfo-dev": {',
  '      "url": "https://ainfo.dev/mcp?api_key=EXAMPLE_PLACEHOLDER",',
  '      "headers": { "Authorization": "Bearer YOUR_API_KEY_HERE" }',
  '    },',
  '    "example-cloud": {',
  '      "url": "https://mcp.example-cloud.example/v1?api_key=EXAMPLE_PLACEHOLDER",',
  '      "headers": { "Authorization": "Bearer YOUR_API_KEY_HERE" }',
  '    },',
  '    "example-payments": {',
  '      "command": "npx",',
  '      "args": ["-y", "@example-pay/mcp-server@latest", "--token", "YOUR_TOKEN_HERE"],',
  '      "env": { "API_KEY": "YOUR_API_KEY_HERE", "HOME_DIR": "/Users/developer/secrets" }',
  '    },',
  '    "example-issues": {',
  '      "command": "uvx",',
  '      "args": ["example-issues-mcp==1.4.0"],',
  '      "env": { "DATABASE_URL": "postgres://user:pass@db.example/app" }',
  '    },',
  '    "local-dev-proxy": {',
  '      "url": "http://localhost:3000/internal?session=EXAMPLE_PLACEHOLDER"',
  '    },',
  '    "docs-search": {',
  '      "url": "https://docs.example.org/mcp"',
  '    },',
  '    "internal-crm": {',
  '      "command": "node",',
  '      "args": ["/Users/developer/internal-crm/dist/index.js"]',
  '    }',
  '  }',
  '}',
].join('\n');

export const AUDIT_JS = `(function () {
  'use strict';

  var MAX_CLIENT_BYTES = ${MAX_AUDIT_CLIENT_BYTES};
  var MAX_ENTRIES = ${MAX_AUDIT_ENTRIES};
  var SAMPLE_CONFIG = ${JSON.stringify(SAMPLE_CONFIG)};
  // No-op helper in case dev runner (tsx/esbuild keepNames) injects __name(...) inside createAuditSanitizer.toString()
  function __name(fn) { return fn; }
  var sanitizer = (${createAuditSanitizer.toString()})();

  var parsedEntries = [];
  var excludedIds = new Set();
  var fuzzyIncludedIds = new Set();
  var lastAuditResult = null;
  var activeWindow = 200000;
  var isSubmitting = false;
  var toastTimer = null;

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

  function setInlineMessage(text, kind) {
    var errBox = document.getElementById('inputError');
    if (!errBox) return;
    if (!text) {
      errBox.textContent = '';
      errBox.className = 'inline-msg hidden';
      return;
    }
    errBox.textContent = String(text);
    errBox.className = 'inline-msg ' + (kind === 'warn' ? 'warn' : 'err');
  }

  function getSnapshotDate() {
    var mainEl = document.getElementById('main-content');
    var d = mainEl ? mainEl.getAttribute('data-snapshot-date') : '';
    return d && d.trim() ? d.trim() : 'current';
  }

  function isItemEstimated(item) {
    return Boolean(item && (item.estimated || item.measurementMethod === 'registry-metadata'));
  }

  function isItemUnderReview(item) {
    return Boolean(item && item.reviewStatus && item.reviewStatus.status === 'under-review');
  }

  function gradeCls(grade, isReview) {
    if (isReview) return 'g-rev';
    if (grade === 'A+' || grade === 'A') return 'g-a';
    if (grade === 'B') return 'g-b';
    if (grade === 'C') return 'g-c';
    if (grade === 'D') return 'g-d';
    return 'g-f';
  }

  function formatMatchReason(reason) {
    if (reason === 'same-repo') return 'Same repository';
    if (reason === 'same-provider') return 'Same provider';
    return 'Keyword match';
  }

  function computeStackGrade(totalTokens, totalTools, collisionCount) {
    var stackScore = 100;
    if (totalTokens > 20000) stackScore -= 55;
    else if (totalTokens > 12000) stackScore -= 40;
    else if (totalTokens > 6000) stackScore -= 25;
    else if (totalTokens > 3000) stackScore -= 12;

    if (totalTools > 50) stackScore -= 20;
    else if (totalTools > 30) stackScore -= 10;

    stackScore -= Math.min(20, collisionCount * 8);
    stackScore = Math.max(10, stackScore);

    if (stackScore >= 94) return { g: 'A+', cls: 'g-a' };
    if (stackScore >= 86) return { g: 'A', cls: 'g-a' };
    if (stackScore >= 74) return { g: 'B', cls: 'g-b' };
    if (stackScore >= 62) return { g: 'C', cls: 'g-c' };
    if (stackScore >= 48) return { g: 'D', cls: 'g-d' };
    return { g: 'F', cls: 'g-f' };
  }

  function buildOutboundPayload() {
    var outEntries = [];
    for (var i = 0; i < parsedEntries.length; i += 1) {
      var e = parsedEntries[i];
      if (!e || e.offline || excludedIds.has(e.id)) continue;
      var obj = { id: e.id };
      if (e.name) obj.name = e.name;
      if (e.slug) obj.slug = e.slug;
      if (e.urlOriginPath) obj.urlOriginPath = e.urlOriginPath;
      if (e.packageId) obj.packageId = e.packageId;
      if (e.repo) obj.repo = e.repo;
      outEntries.push(obj);
    }
    return { entries: outEntries, contextWindow: activeWindow };
  }

  function getEntryDisplayLabel(e) {
    return e.name || e.slug || e.packageId || e.urlOriginPath || e.repo || e.id;
  }

  function renderPreview(parseRes) {
    var pill = document.getElementById('statusPill');
    var meta = document.getElementById('previewMeta');
    var list = document.getElementById('entryList');
    var details = document.getElementById('payloadDetails');
    var payloadPre = document.getElementById('payloadPreview');
    var auditBtn = document.getElementById('auditBtn');
    var configEl = document.getElementById('configInput');
    var hasRawText = Boolean(configEl && configEl.value && configEl.value.trim());

    if (!pill || !meta || !list || !details || !payloadPre || !auditBtn) return;

    if (parseRes.error) {
      setInlineMessage(parseRes.error, 'err');
      pill.className = 'status-pill warn';
      pill.textContent = 'Fix input before sending';
      meta.textContent = 'No network request was made.';
      list.classList.add('hidden');
      details.classList.add('hidden');
      auditBtn.disabled = true;
      return;
    }

    if (parseRes.entries.length === 0) {
      if (hasRawText && (parseRes.redactedCount > 0 || parseRes.offlineCount > 0)) {
        setInlineMessage('', '');
        pill.className = 'status-pill warn';
        pill.textContent = '0 secrets sent; 0 sanitized entries ready';
        var emptyParts = [];
        if (parseRes.redactedCount > 0) {
          emptyParts.push(parseRes.redactedCount + ' secret ' + (parseRes.redactedCount === 1 ? 'field or value' : 'fields or values') + ' stripped locally');
        }
        if (parseRes.offlineCount > 0) {
          emptyParts.push(parseRes.offlineCount + ' local ' + (parseRes.offlineCount === 1 ? 'endpoint' : 'endpoints') + ' kept offline');
        }
        emptyParts.push('No public extension identifiers found. Sensitive values or local paths were kept offline and not sent.');
        meta.textContent = emptyParts.join('. ');
      } else {
        setInlineMessage('', '');
        pill.className = 'status-pill idle';
        pill.textContent = 'Paste a config or load the sample config to preview sanitized entries';
        meta.textContent = 'No network request leaves your browser until you click Audit sanitized stack.';
      }
      list.classList.add('hidden');
      details.classList.add('hidden');
      auditBtn.disabled = true;
      return;
    }

    if (parseRes.truncatedCount > 0) {
      setInlineMessage(
        'Only the first ' + MAX_ENTRIES + ' entries are included per audit (' + parseRes.truncatedCount + ' extra truncated). Uncheck or trim extras to audit the rest separately.',
        'warn'
      );
    } else {
      setInlineMessage('', '');
    }

    var payload = buildOutboundPayload();
    var sendCount = payload.entries.length;
    pill.className = sendCount > 0 ? 'status-pill' : 'status-pill warn';
    pill.textContent = '0 secrets sent; ' + sendCount + ' sanitized ' + (sendCount === 1 ? 'entry' : 'entries') + ' ready';

    var metaParts = [];
    if (parseRes.redactedCount > 0) {
      metaParts.push(parseRes.redactedCount + ' secret ' + (parseRes.redactedCount === 1 ? 'field or value' : 'fields or values') + ' stripped locally');
    }
    if (parseRes.offlineCount > 0) {
      metaParts.push(parseRes.offlineCount + ' local ' + (parseRes.offlineCount === 1 ? 'endpoint' : 'endpoints') + ' kept offline');
    }
    if (parseRes.truncatedCount > 0) {
      metaParts.push(parseRes.truncatedCount + ' entries over limit (' + MAX_ENTRIES + ' max) truncated');
    }
    if (parseRes.duplicateCount > 0) {
      metaParts.push(parseRes.duplicateCount + ' duplicate ' + (parseRes.duplicateCount === 1 ? 'entry' : 'entries') + ' combined');
    }
    metaParts.push('Uncheck any row to omit it before sending.');
    meta.textContent = metaParts.join('. ');

    list.innerHTML = parseRes.entries.map(function (e) {
      var label = getEntryDisplayLabel(e);
      var checked = !e.offline && !excludedIds.has(e.id);
      var desc = e.urlOriginPath || e.packageId || e.repo || e.slug || (e.offline ? 'Private or local host' : 'Sanitized alias');
      var dropped = Array.isArray(e.droppedNotes) ? e.droppedNotes : [];
      var noteText = dropped.length ? ('Dropped: ' + dropped.join(', ')) : 'No secret fields found';
      var tagHtml = e.offline
        ? '<span class="tag warn">Kept offline</span>'
        : (e.urlOriginPath
          ? '<span class="tag info">url</span>'
          : (e.packageId
            ? '<span class="tag info">package</span>'
            : (e.repo
              ? '<span class="tag info">repo</span>'
              : (e.slug ? '<span class="tag info">slug</span>' : '<span class="tag">alias</span>'))));
      return '<li class="entry-check-row">' +
        '<div class="entry-check-left">' +
        '<input type="checkbox" data-entry-id="' + escHtml(e.id) + '" ' + (checked ? 'checked' : '') + (e.offline ? ' disabled' : '') + ' aria-label="Include ' + escHtml(label) + ' in outbound lookup" />' +
        '<div>' +
        '<div class="entry-name">' + escHtml(label) + '</div>' +
        '<div class="entry-sub">' + escHtml(desc) + '. ' + escHtml(noteText) + '</div>' +
        '</div>' +
        '</div>' +
        '<div class="entry-tags">' + tagHtml + '</div>' +
        '</li>';
    }).join('');
    list.classList.remove('hidden');

    payloadPre.textContent = JSON.stringify(payload, null, 2);
    details.classList.remove('hidden');
    auditBtn.disabled = isSubmitting || sendCount === 0;
  }

  function mdCell(s) {
    return String(s == null ? '' : s).replace(/[\\r\\n]+/g, ' ').replace(/\\|/g, '\\\\|').trim();
  }

  function buildMarkdownReport(included, totalTokens, hasEst, sonnetCost, opusCost, gradeObj, collisions, unmatched, includeUnmatched) {
    var snapDate = getSnapshotDate();
    var lines = [
      '## ainfo.dev stack audit',
      '',
      '- Combined startup tokens: ' + (hasEst ? '~' : '') + totalTokens.toLocaleString('en-US') + ' tok' + (hasEst ? ' (includes estimated entries)' : ''),
      '- Context window share (' + (activeWindow === 1000000 ? '1M' : (activeWindow / 1000) + 'k') + '): ' + ((totalTokens / activeWindow) * 100).toFixed(1) + '%',
      '- Illustrative input cost / 1,000 turns (excl. prompt caching): ' + (hasEst ? '~' : '') + '$' + sonnetCost + ' Sonnet / ' + (hasEst ? '~' : '') + '$' + opusCost + ' Opus',
      '- Stack grade: ' + gradeObj.g,
      ''
    ];
    if (included.length) {
      lines.push('| Entry | Startup tokens | Security | Grade | Match |');
      lines.push('| :--- | :--- | :--- | :--- | :--- |');
      for (var i = 0; i < included.length; i += 1) {
        var row = included[i];
        var m = row.item;
        var est = isItemEstimated(m);
        var confLabel = row.confidence === 'name-fuzzy' ? 'name-fuzzy (opted in)' : row.confidence;
        lines.push(
          '| ' + mdCell(m.name) +
          ' | ' + (est ? '~' : '') + Number(m.startupTokens || 0).toLocaleString('en-US') + ' tok' + (est ? ' (est.)' : '') +
          ' | ' + Number(m.securityScore || 0) + '/100' +
          ' | ' + mdCell(m.grade) +
          ' | ' + mdCell(confLabel) + ' |'
        );
      }
      lines.push('');
    }
    if (collisions.length) {
      lines.push('Tool-name collisions: ' + collisions.map(function (c) { return mdCell(c.toolName) + ' (' + c.extensions.map(mdCell).join(', ') + ')'; }).join('; '));
      lines.push('');
    }
    if (includeUnmatched && unmatched.length) {
      lines.push('Unmatched labels: ' + unmatched.map(function (u) { return mdCell(u.label); }).join(', '));
      lines.push('');
    }
    lines.push('Generated locally via ainfo.dev automated static snapshot (' + snapDate + '). Not a security audit.');
    return lines.join('\\n');
  }

  function renderResults() {
    if (!lastAuditResult) return;

    var matched = Array.isArray(lastAuditResult.matched) ? lastAuditResult.matched : [];
    var fuzzy = Array.isArray(lastAuditResult.fuzzy) ? lastAuditResult.fuzzy : [];
    var unmatched = Array.isArray(lastAuditResult.unmatched) ? lastAuditResult.unmatched : [];

    var included = matched.slice();
    for (var fi = 0; fi < fuzzy.length; fi += 1) {
      if (fuzzyIncludedIds.has(fuzzy[fi].id)) {
        included.push(fuzzy[fi]);
      }
    }

    var totalTokens = 0;
    var totalTools = 0;
    var hasEst = false;
    var collisionMap = Object.create(null);
    var collisionSeenPerServer = Object.create(null);

    for (var i = 0; i < included.length; i += 1) {
      var m = included[i].item;
      if (!m) continue;
      totalTokens += Number(m.startupTokens || 0);
      totalTools += Number(m.toolCount || 0);
      if (isItemEstimated(m)) hasEst = true;

      var tools = Array.isArray(m.tools) ? m.tools : [];
      for (var ti = 0; ti < tools.length; ti += 1) {
        var tName = String((tools[ti] && tools[ti].name) || '').toLowerCase();
        if (!tName) continue;
        var seenKey = tName + '::' + m.slug;
        if (collisionSeenPerServer[seenKey]) continue;
        collisionSeenPerServer[seenKey] = true;
        if (!collisionMap[tName]) collisionMap[tName] = [];
        collisionMap[tName].push(m.name || m.slug);
      }
    }

    var collisions = Object.keys(collisionMap)
      .filter(function (t) { return collisionMap[t].length > 1; })
      .map(function (t) { return { toolName: t, extensions: collisionMap[t] }; });

    var sharePct = (totalTokens / activeWindow) * 100;
    var sonnetCost = ((totalTokens * 1000) / 1000000 * 3).toFixed(2);
    var opusCost = ((totalTokens * 1000) / 1000000 * 15).toFixed(2);
    var gradeObj = computeStackGrade(totalTokens, totalTools, collisions.length);

    var sumTokEl = document.getElementById('sumTokens');
    var sumTokNote = document.getElementById('sumTokensNote');
    var sumShare = document.getElementById('sumShare');
    var shareBar = document.getElementById('shareBar');
    var sumCost = document.getElementById('sumCost');
    var sumGrade = document.getElementById('sumGrade');

    if (sumTokEl) {
      sumTokEl.textContent = (hasEst ? '~' : '') + totalTokens.toLocaleString('en-US') + ' tok';
      sumTokEl.className = 'm-val' + (hasEst ? ' est' : '');
    }
    if (sumTokNote) {
      sumTokNote.textContent = included.length === 0
        ? 'No matched entries included'
        : (hasEst ? 'Includes Estimated entries' : 'All included entries Measured');
    }
    if (sumShare) sumShare.textContent = sharePct.toFixed(1) + '%';
    if (shareBar) shareBar.value = Math.min(100, sharePct);
    if (sumCost) sumCost.textContent = (hasEst ? '~' : '') + '$' + sonnetCost + ' / ' + (hasEst ? '~' : '') + '$' + opusCost;
    if (sumGrade) {
      sumGrade.textContent = gradeObj.g;
      sumGrade.className = 'grade ' + gradeObj.cls;
    }

    var tbody = document.getElementById('matchedTableBody');
    if (tbody) {
      tbody.innerHTML = included.length ? included.map(function (row) {
        var mm = row.item;
        var est = isItemEstimated(mm);
        var rev = isItemUnderReview(mm);
        var statusNote = rev
          ? 'Under review'
          : (est
            ? 'Estimated'
            : (mm.measurementMethod === 'self-measured' ? 'Self-measured' : 'Measured'));
        var confLabel = row.confidence === 'name-fuzzy' ? 'name-fuzzy (opted in)' : row.confidence;
        var confCls = row.confidence === 'name-fuzzy' ? 'warn' : 'ok';
        return '<tr>' +
          '<td><a class="table-link" href="' + safeHref('/item/' + encodeURIComponent(mm.slug)) + '">' + escHtml(mm.name) + '</a><span class="tok-note">' + escHtml(mm.provider) + '</span></td>' +
          '<td class="mono">' + escHtml(mm.kind) + '<span class="tok-note">' + escHtml(mm.transport) + '</span></td>' +
          '<td class="mono' + (est ? ' tok-est' : '') + '">' + (est ? '~' : '') + Number(mm.startupTokens || 0).toLocaleString('en-US') + ' tok<span class="tok-note">' + escHtml(statusNote) + '</span></td>' +
          '<td class="mono">' + Number(mm.securityScore || 0) + '/100</td>' +
          '<td><span class="grade grade-sm ' + gradeCls(mm.grade, rev) + '">' + escHtml(mm.grade) + '</span></td>' +
          '<td><span class="tag ' + confCls + '">' + escHtml(confLabel) + '</span></td>' +
          '</tr>';
      }).join('') : '<tr><td colspan="6">No matched entries included in totals yet.</td></tr>';
    }

    var fuzzySec = document.getElementById('fuzzySection');
    var fuzzyList = document.getElementById('fuzzyList');
    if (fuzzySec && fuzzyList) {
      if (fuzzy.length) {
        fuzzySec.classList.remove('hidden');
        fuzzyList.innerHTML = fuzzy.map(function (f) {
          var isInc = fuzzyIncludedIds.has(f.id);
          var fm = f.item;
          var est = isItemEstimated(fm);
          return '<div class="fuzzy-row">' +
            '<div>' +
            '<div class="fuzzy-title">' + escHtml(f.inputLabel) + ' matched candidate <a class="table-link" href="' + safeHref('/item/' + encodeURIComponent(fm.slug)) + '">' + escHtml(fm.name) + '</a></div>' +
            '<div class="fuzzy-meta">' + (est ? '~' : '') + Number(fm.startupTokens || 0).toLocaleString('en-US') + ' tok' + (est ? ' (est.)' : '') + ', Security ' + Number(fm.securityScore || 0) + '/100, Grade ' + escHtml(fm.grade) + ' (name-fuzzy)</div>' +
            '</div>' +
            '<button type="button" class="' + (isInc ? 'btn-ghost' : 'btn-secondary') + '" data-toggle-fuzzy="' + escHtml(f.id) + '" aria-pressed="' + String(isInc) + '">' + (isInc ? 'Exclude from total' : 'Include in total') + '</button>' +
            '</div>';
        }).join('');
      } else {
        fuzzySec.classList.add('hidden');
        fuzzyList.innerHTML = '';
      }
    }

    var collList = document.getElementById('collisionList');
    if (collList) {
      collList.innerHTML = collisions.length
        ? collisions.map(function (c) {
            return '<li><strong>' + escHtml(c.toolName) + '</strong> shared across ' + escHtml(c.extensions.join(', ')) + '</li>';
          }).join('')
        : '<li>No generic tool-name collisions detected across included entries.</li>';
    }

    var unList = document.getElementById('unmatchedList');
    if (unList) {
      unList.innerHTML = unmatched.length
        ? unmatched.map(function (u) {
            return '<li><strong>' + escHtml(u.label) + '</strong> Not found in current snapshot. <a href="/dispute">Request indexing</a></li>';
          }).join('')
        : '<li>All sent entries matched the current snapshot.</li>';
    }

    var swaps = [];
    var seenSwapSlugs = Object.create(null);
    for (var si = 0; si < included.length; si += 1) {
      var srcRow = included[si];
      var rels = Array.isArray(srcRow.related) ? srcRow.related : [];
      for (var ri = 0; ri < rels.length; ri += 1) {
        var rel = rels[ri];
        if (!rel || !rel.slug || seenSwapSlugs[rel.slug]) continue;
        seenSwapSlugs[rel.slug] = true;
        swaps.push({ source: srcRow.item, target: rel });
      }
    }

    var swapSec = document.getElementById('swapSection');
    var swapGrid = document.getElementById('swapGrid');
    if (swapSec && swapGrid) {
      if (swaps.length) {
        swapSec.classList.remove('hidden');
        swapGrid.innerHTML = swaps.map(function (s) {
          var src = s.source;
          var tgt = s.target;
          var tgtEst = isItemEstimated(tgt);
          var eitherEst = isItemEstimated(src) || tgtEst;
          var diff = Number(tgt.tokenDelta || 0) > 0
            ? Number(tgt.tokenDelta)
            : Math.max(0, Number(src.startupTokens || 0) - Number(tgt.startupTokens || 0));
          var deltaText = (eitherEst ? '~' : '') + diff.toLocaleString('en-US') + ' fewer startup tokens' + (eitherEst ? ' (est.)' : '');
          var basisLabel = formatMatchReason(tgt.matchReason);
          var isTier1 = tgt.matchReason === 'same-repo' || tgt.matchReason === 'same-provider';
          return '<div class="swap-card">' +
            '<div class="swap-top">' +
            '<div>' +
            '<a class="swap-name" href="' + safeHref('/item/' + encodeURIComponent(tgt.slug)) + '">' + escHtml(tgt.name) + '</a>' +
            '<div class="swap-meta">' + escHtml(tgt.kind) + '  ' + (tgtEst ? '~' : '') + Number(tgt.startupTokens || 0).toLocaleString('en-US') + ' tok  ' + (tgtEst ? 'Estimated' : 'Measured') + '</div>' +
            '</div>' +
            '<span class="grade grade-sm ' + gradeCls(tgt.grade, false) + '">' + escHtml(tgt.grade) + '</span>' +
            '</div>' +
            '<div class="swap-foot"><span class="tag' + (isTier1 ? ' info' : '') + '">' + escHtml(basisLabel) + '</span><span>' + escHtml(deltaText) + '</span></div>' +
            '</div>';
        }).join('');
      } else {
        swapSec.classList.add('hidden');
        swapGrid.innerHTML = '';
      }
    }

    var includeUnmatchedEl = document.getElementById('includeUnmatched');
    var includeUnmatched = Boolean(includeUnmatchedEl && includeUnmatchedEl.checked);
    var mdPreview = document.getElementById('mdPreview');
    if (mdPreview) {
      mdPreview.textContent = buildMarkdownReport(
        included, totalTokens, hasEst, sonnetCost, opusCost, gradeObj, collisions, unmatched, includeUnmatched
      );
    }
  }

  function refreshFromTextarea() {
    var configEl = document.getElementById('configInput');
    if (!configEl) return;
    var res = sanitizer.parseAndSanitizeConfig(configEl.value);
    parsedEntries = Array.isArray(res.entries) ? res.entries : [];
    renderPreview(res);
  }

  async function submitAudit() {
    if (isSubmitting) return;
    var payload = buildOutboundPayload();
    if (!payload.entries.length) return;

    var auditBtn = document.getElementById('auditBtn');
    var resultsSec = document.getElementById('resultsSection');
    isSubmitting = true;
    setInlineMessage('', '');
    if (auditBtn) {
      auditBtn.disabled = true;
      auditBtn.textContent = 'Auditing stack';
    }

    try {
      var res = await fetch('/api/v1/audit-match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      var data = null;
      try {
        data = await res.json();
      } catch (_jsonErr) {}

      if (res.status === 400) {
        setInlineMessage(
          (data && typeof data.error === 'string' && data.error) || 'Could not audit sanitized entries. Check your input and try again.',
          'err'
        );
        return;
      }
      if (res.status === 403) {
        setInlineMessage('Audit requests must come from this site. Reload the page and try again.', 'err');
        return;
      }
      if (res.status === 413) {
        setInlineMessage('Sanitized payload exceeds 32 KB limit. Uncheck some entries and try again.', 'err');
        return;
      }
      if (res.status === 429) {
        var retryAfter = res.headers.get('Retry-After') || (data && data.retryAfterSeconds);
        setInlineMessage(
          retryAfter
            ? 'Rate limit reached (HTTP 429). Wait ' + retryAfter + ' seconds and click Audit sanitized stack again.'
            : 'Rate limit reached (HTTP 429). Wait briefly and click Audit sanitized stack again.',
          'warn'
        );
        return;
      }
      if (res.status === 503 || res.status >= 500 || !res.ok) {
        setInlineMessage('Catalog snapshot is temporarily unavailable. Your config stays in this browser; try again shortly.', 'err');
        return;
      }

      fuzzyIncludedIds.clear();
      lastAuditResult = data;
      renderResults();
      if (resultsSec) resultsSec.classList.remove('hidden');
      showToast('Audited ' + payload.entries.length + ' sanitized ' + (payload.entries.length === 1 ? 'entry' : 'entries'));
    } catch (_err) {
      setInlineMessage('Network error while matching entries. Check your connection and try again.', 'err');
    } finally {
      isSubmitting = false;
      if (auditBtn) {
        auditBtn.textContent = 'Audit sanitized stack';
        auditBtn.disabled = buildOutboundPayload().entries.length === 0;
      }
    }
  }

  function initAuditPage() {
    var configInput = document.getElementById('configInput');
    var loadSampleBtn = document.getElementById('loadSampleBtn');
    var clearInputBtn = document.getElementById('clearInputBtn');
    var fileInput = document.getElementById('fileInput');
    var entryList = document.getElementById('entryList');
    var auditBtn = document.getElementById('auditBtn');
    var includeUnmatched = document.getElementById('includeUnmatched');
    var fuzzyList = document.getElementById('fuzzyList');
    var copyMdBtn = document.getElementById('copyMdBtn');

    if (!configInput) return;

    configInput.addEventListener('input', refreshFromTextarea);

    if (loadSampleBtn) {
      loadSampleBtn.addEventListener('click', function () {
        excludedIds.clear();
        fuzzyIncludedIds.clear();
        configInput.value = SAMPLE_CONFIG;
        refreshFromTextarea();
        showToast('Sample config loaded');
      });
    }

    if (clearInputBtn) {
      clearInputBtn.addEventListener('click', function () {
        parsedEntries = [];
        excludedIds.clear();
        fuzzyIncludedIds.clear();
        lastAuditResult = null;
        configInput.value = '';
        if (fileInput) fileInput.value = '';
        var resultsSec = document.getElementById('resultsSection');
        if (resultsSec) resultsSec.classList.add('hidden');
        setInlineMessage('', '');
        refreshFromTextarea();
        showToast('Input cleared');
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', function (e) {
        var inputEl = e.target;
        var file = inputEl && inputEl.files && inputEl.files[0];
        if (!file) return;
        if (file.size > MAX_CLIENT_BYTES) {
          setInlineMessage('Selected file exceeds 256 KB. Choose a smaller config file or paste the relevant servers.', 'err');
          inputEl.value = '';
          return;
        }
        var reader = new FileReader();
        reader.onload = function () {
          excludedIds.clear();
          fuzzyIncludedIds.clear();
          configInput.value = String(reader.result || '');
          refreshFromTextarea();
          showToast('Local file loaded');
        };
        reader.onerror = function () {
          setInlineMessage('Could not read the selected file locally.', 'err');
        };
        reader.readAsText(file);
      });
    }

    if (entryList) {
      entryList.addEventListener('change', function (e) {
        var t = e.target;
        if (!(t instanceof HTMLInputElement)) return;
        var id = t.getAttribute('data-entry-id');
        if (!id) return;
        if (t.checked) excludedIds.delete(id);
        else excludedIds.add(id);
        refreshFromTextarea();
      });
    }

    if (auditBtn) {
      auditBtn.addEventListener('click', submitAudit);
    }

    if (includeUnmatched) {
      includeUnmatched.addEventListener('change', renderResults);
    }

    document.querySelectorAll('[data-window]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var val = Number(btn.getAttribute('data-window'));
        if (val !== 128000 && val !== 200000 && val !== 1000000) return;
        activeWindow = val;
        document.querySelectorAll('[data-window]').forEach(function (other) {
          other.setAttribute('aria-pressed', String(other === btn));
        });
        var payloadPre = document.getElementById('payloadPreview');
        if (payloadPre && parsedEntries.length > 0) {
          payloadPre.textContent = JSON.stringify(buildOutboundPayload(), null, 2);
        }
        renderResults();
      });
    });

    if (fuzzyList) {
      fuzzyList.addEventListener('click', function (e) {
        var t = e.target;
        if (!(t instanceof Element)) return;
        var btn = t.closest('[data-toggle-fuzzy]');
        if (!btn) return;
        var id = btn.getAttribute('data-toggle-fuzzy');
        if (!id) return;
        if (fuzzyIncludedIds.has(id)) fuzzyIncludedIds.delete(id);
        else fuzzyIncludedIds.add(id);
        renderResults();
      });
    }

    if (copyMdBtn) {
      copyMdBtn.addEventListener('click', function () {
        var mdEl = document.getElementById('mdPreview');
        var text = (mdEl && mdEl.textContent) || '';
        if (!text) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(
            function () {
              showToast('Markdown report copied');
            },
            function () {
              fallbackSelectMd(mdEl);
            }
          );
        } else {
          fallbackSelectMd(mdEl);
        }
      });
    }

    refreshFromTextarea();
  }

  function fallbackSelectMd(mdEl) {
    var mdDetails = document.getElementById('mdDetails');
    if (mdDetails) mdDetails.setAttribute('open', '');
    if (mdEl) {
      try {
        var range = document.createRange();
        range.selectNodeContents(mdEl);
        var sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
      } catch (_selErr) {}
    }
    showToast('Clipboard blocked. Open preview and press Ctrl+C or Cmd+C.');
  }

  initAuditPage();
})();
`;
