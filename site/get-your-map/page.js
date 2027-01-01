// Get Your Map Now: the purchase page (site/get-your-map/index.html).
// Step 1 picks the plan (locations, term and, once it's set up, how to pay) and shows the price live; step 2 takes the buyer's details; step 3 has the buyer
// tick each agreement, then posts the order to POST /api/checkout (worker/stripe.js), which answers a
// Stripe Checkout link (step 4 is Stripe's page); Stripe sends the buyer
// back here with ?checkout=done or ?checkout=canceled. Prices here are for display only: Stripe
// charges the prices stored in Stripe. Talk to us goes through POST /api/contact like the home page form.
(function () {
  'use strict';
  var SETUP = 2500, MONTHLY = 500, MAX = 20, TERMS = ['6', '12'];
  // Paying annually (Kegan, 2027-01-01): 12 monthly fees in one charge a year, for 12-month terms
  // only, at the same price (BILLING in worker/orders.js).
  var YEARLY = MONTHLY * 12, PAYS = ['monthly', 'annual'];
  var KINDS = { valet: 'Valet', dealership: 'Dealership', school: 'School', warehouse: 'Warehouse', office: 'Other' };
  var KEY = 'gymn-order';

  var $ = function (id) { return document.getElementById(id); };
  var all = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var setText = function (sel, text) { all(sel).forEach(function (el) { el.textContent = text; }); };
  var money = function (v) { return '$' + v.toLocaleString('en-US'); };
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var monthlyStarts = new Date(Date.now() + 30 * 864e5).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  var state = { n: 1, term: '12', kind: 'valet', pay: 'monthly' };
  // Only offered once the Worker says the yearly price is set up (GET /api/checkout-options).
  var annualOn = false;
  /** How this order is paid: annually only when it's offered and the term is 12 months. */
  function payOf() { return annualOn && state.term === '12' && state.pay === 'annual' ? 'annual' : 'monthly'; }

  // This page is English only, so the buyer's language is the one of the site pages they came from
  // (/es/, /zh-hant/ and the rest). The emails about the order use it: the quote, the welcome email,
  // and the billing emails after it. Kept for the visit, so it survives a canceled payment.
  var LANG_FOLDER = /^\/(es|zh|zh-hant|tl|vi|fr|ht|pt)\//;
  var siteLanguage = (function () {
    var lang = '';
    try {
      lang = sessionStorage.getItem('bm-lang') || '';
      if (!lang) {
        var from = document.referrer ? new URL(document.referrer) : null;
        var landing = (JSON.parse(sessionStorage.getItem('bm-source') || 'null') || {}).landing || '';
        var m = (from && from.hostname === location.hostname && LANG_FOLDER.exec(from.pathname)) || LANG_FOLDER.exec(landing);
        lang = m ? m[1] : 'en';
        sessionStorage.setItem('bm-lang', lang);
      }
    } catch { /* private browsing: English */ }
    return lang || 'en';
  })();

  // Saved between the details step and Stripe, so a canceled payment comes back with its choices.
  function save(extra) {
    try { sessionStorage.setItem(KEY, JSON.stringify(Object.assign({}, state, extra || {}))); } catch { /* private mode */ }
  }
  function load() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; }
  }
  function apply(o) {
    if (!o) return;
    var n = parseInt(o.n, 10);
    if (n >= 1 && n <= MAX) state.n = n;
    if (TERMS.indexOf(String(o.term)) >= 0) state.term = String(o.term);
    if (KINDS[o.kind]) state.kind = o.kind;
    if (PAYS.indexOf(o.pay) >= 0) state.pay = o.pay;
  }

  function label() { return 'Setup, ' + state.n + (state.n === 1 ? ' location' : ' locations × $2,500'); }
  function render() {
    $('locs').textContent = state.n;
    $('minus').disabled = state.n <= 1;
    $('plus').disabled = state.n >= MAX;
    setText('.o-n', label());
    setText('.o-setup', money(SETUP * state.n));
    setText('.o-today', money(SETUP * state.n));
    var annual = payOf() === 'annual';
    setText('.o-month', annual ? money(YEARLY * state.n) + ' a year' : money(MONTHLY * state.n) + ' a month');
    setText('.o-then', annual ? 'Then annually' : 'Then monthly');
    setText('.o-paid', annual ? 'The fee for each year of the term is paid up front, once a year.' : 'Fees are paid monthly for the whole term.');
    $('pay-q').hidden = !annualOn;
    all('input[name=pay]').forEach(function (r) {
      r.checked = r.value === payOf();
      r.disabled = r.value === 'annual' && state.term !== '12';
    });
    $('pay-hint').textContent = state.term === '12'
      ? 'Paying annually is one charge a year for a 12-month term, at the same price.'
      : 'Paying annually is for 12-month terms.';
    setText('.o-date', monthlyStarts);
    setText('.o-term', state.term);
    all('input[name=term]').forEach(function (r) { r.checked = r.value === state.term; });
    all('#biz .tile').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-kind') === state.kind)); });
    // The hero shows the chosen site type's sample map on each device (data-shot: editor, tablet, phone).
    all('.devices img').forEach(function (img) {
      var src = '/img/industries/' + state.kind + '-' + img.getAttribute('data-shot') + '.webp';
      if (img.getAttribute('src') !== src) img.setAttribute('src', src);
    });
  }

  // Step 4 is Stripe's own page, so it has no section here.
  function show(step) {
    ['s1', 's2', 's3', 's5'].forEach(function (id) { $(id).hidden = id !== 's' + step; });
    for (var i = 1; i <= 5; i++) $('st' + i).className = i === step ? 'on' : i < step ? 'past' : '';
    var bar = document.querySelector('.stepbar');
    if (window.scrollY > bar.offsetTop) window.scrollTo(0, bar.offsetTop);
  }

  function quoteLink() {
    return location.origin + '/get-your-map/?n=' + state.n + '&term=' + state.term + '&site=' + state.kind + (payOf() === 'annual' ? '&pay=annual' : '');
  }

  function fail(el, msg) { el.textContent = msg; el.hidden = false; }

  function start() {
    // Where this visit came from, kept for the visit only (sessionStorage), so an order can say how the
    // buyer found us (readLeadSource in worker/orders.js). The first page of the visit wins. The same
    // few lines are in site/get-your-map/page.js, for visitors who land straight on the purchase page.
    (function () {
      try {
        if (!sessionStorage.getItem('bm-source')) {
          var q = new URLSearchParams(location.search), ref = '';
          try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch { ref = ''; }
          if (ref === location.hostname) ref = '';
          sessionStorage.setItem('bm-source', JSON.stringify({
            source: q.get('utm_source') || '', medium: q.get('utm_medium') || '', campaign: q.get('utm_campaign') || '',
            referrer: ref, landing: location.pathname, direct: !ref && !q.get('utm_source'),
          }));
        }
      } catch { /* private browsing: no record */ }
    })();
    // Choices can come from a quote link (?n=3&term=6&site=valet) or from before a canceled payment.
    var q = new URLSearchParams(location.search);
    var saved = load();
    apply(saved);
    apply({ n: q.get('n'), term: q.get('term'), kind: q.get('site'), pay: q.get('pay') });
    if (saved) { $('co').value = saved.company || ''; $('nm').value = saved.name || ''; $('em').value = saved.email || ''; }
    render();

    $('plus').onclick = function () { if (state.n < MAX) { state.n++; render(); } };
    $('minus').onclick = function () { if (state.n > 1) { state.n--; render(); } };
    all('input[name=term]').forEach(function (r) { r.onchange = function () { if (r.checked) { state.term = r.value; render(); } }; });
    all('input[name=pay]').forEach(function (r) { r.onchange = function () { if (r.checked) { state.pay = r.value; render(); } }; });
    // Paying annually shows only once its Stripe price is set; if the Worker can't say, monthly only.
    fetch('/api/checkout-options').then(function (r) { return r.json(); }).then(function (o) {
      annualOn = Boolean(o && o.annual);
      render();
    }, function () { /* offline or not set up: monthly only */ });
    all('#biz .tile').forEach(function (b) { b.onclick = function () { state.kind = b.getAttribute('data-kind'); render(); }; });

    // Request a quote: we email it to the buyer and copy our team in, or the buyer copies the link.
    function openQuote(open) {
      $('quote-box').hidden = !open; $('quote').hidden = open;
      $('quote').setAttribute('aria-expanded', String(open));
      if (open) { $('quote-form').hidden = false; $('quote-done').hidden = true; $('q-err').hidden = true; $('q-em').focus(); } else $('quote').focus();
    }
    function quoteDone(title, text) {
      $('q-done-title').textContent = title; $('q-done-text').textContent = text;
      $('quote-form').hidden = true; $('quote-done').hidden = false; $('quote-done').focus();
    }
    $('quote').onclick = function () { openQuote(true); };
    if (q.get('quote') === '1') openQuote(true);
    $('q-cancel').onclick = function () { openQuote(false); };
    $('quote-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var to = $('q-em').value.trim(), btn = $('q-send');
      if (!EMAIL.test(to)) { $('q-em').setAttribute('aria-invalid', 'true'); return fail($('q-err'), 'Enter an email address, like name@company.com.'); }
      $('q-em').removeAttribute('aria-invalid');
      $('q-err').hidden = true; btn.disabled = true; btn.textContent = 'Sending…';
      // POST /api/quote (worker/quote.js) emails the quote to this address and a copy to our inbox.
      fetch('/api/quote', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: to, name: $('q-nm').value.trim(), locations: state.n, term: Number(state.term), billing: payOf(), site: state.kind, lang: siteLanguage, _honey: $('q-hp').value }),
      }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (out) {
        btn.disabled = false; btn.textContent = 'Email the quote';
        if (!out.success) return fail($('q-err'), "That didn't send. Please call (802) 635-5329 or email sales@bergeronmaps.com instead.");
        quoteDone('Quote sent', 'We emailed the quote to ' + to + ' and sent a copy to our team. The link inside reopens this order.');
      }, function () { btn.disabled = false; btn.textContent = 'Email the quote'; fail($('q-err'), "That didn't send. Check your connection and try again."); });
    });
    $('q-copy').onclick = function () {
      var link = quoteLink();
      var ok = function () { quoteDone('Link copied', 'Paste it anywhere. It opens this order with the same choices.'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(ok, function () { fail($('q-err'), link); });
      else fail($('q-err'), link);
    };
    $('q-again').onclick = function () { $('q-em').value = ''; $('quote-form').hidden = false; $('quote-done').hidden = true; $('q-em').focus(); };

    // Talk to us: the same lead email as the home page form.
    $('talk').onclick = function (e) {
      e.preventDefault();
      $('talk-box').hidden = false; $('talk-form').hidden = false; $('talk-done').hidden = true;
      if (!$('t-n').value) $('t-n').value = state.n >= MAX ? '' : String(state.n);
      $('t-nm').focus();
    };
    $('t-cancel').onclick = function () { $('talk-box').hidden = true; $('talk').focus(); };
    $('talk-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var name = $('t-nm').value.trim(), email = $('t-em').value.trim();
      if (!name || !EMAIL.test(email)) return fail($('t-err'), 'Add your name and a work email so we can reply.');
      $('t-err').hidden = true; $('t-send').disabled = true;
      fetch('/api/contact', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          Name: name, 'Work email': email, Company: $('t-co').value.trim(), Industry: KINDS[state.kind],
          'Number of sites': $('t-n').value.trim(),
          'Anything else': 'Asked to talk to us from the Get Your Map Now page (' + state.term + '-month term, paid ' + (payOf() === 'annual' ? 'annually' : 'monthly') + ', selected).',
          Page: location.href,
        }),
      }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (out) {
        $('t-send').disabled = false;
        if (!out.success) return fail($('t-err'), "That didn't send. Please call (802) 635-5329 or email sales@bergeronmaps.com instead.");
        $('t-to').textContent = email; $('talk-form').hidden = true; $('talk-done').hidden = false; $('talk-done').focus();
      }, function () { $('t-send').disabled = false; fail($('t-err'), "That didn't send. Check your connection and try again."); });
    });

    $('go2').onclick = function () { show(2); $('co').focus(); };
    $('back1').onclick = function () { show(1); };
    // The details step: checked here, sent with the agreements on the next step.
    var details = null;
    $('f2').addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('f2-err'), company = $('co').value.trim(), name = $('nm').value.trim(), email = $('em').value.trim();
      ['co', 'nm', 'em'].forEach(function (id) { $(id).removeAttribute('aria-invalid'); });
      if (!company) { $('co').setAttribute('aria-invalid', 'true'); $('co').focus(); return fail(err, 'Add your company name.'); }
      if (!name) { $('nm').setAttribute('aria-invalid', 'true'); $('nm').focus(); return fail(err, 'Add your name.'); }
      if (!EMAIL.test(email)) { $('em').setAttribute('aria-invalid', 'true'); $('em').focus(); return fail(err, 'Enter a work email, like name@company.com.'); }
      err.hidden = true;
      details = { company: company, name: name, email: email };
      save(details);
      show(3);
      $('s3-title').focus();
      // Start the buyer on the first document still to read.
      var first = rows.filter(function (li) { return !li.classList.contains('agreed'); })[0];
      if (first && rowParts(first).body.hidden) openRow(first, true);
    });
    $('back2').onclick = function () { show(2); };

    // The agreements step. The attorney's rule: an affirmative tick before payment, with price, term and
    // renewal shown. Kegan asked that the buyer read each document inside the page, scroll to its end and
    // only then tick it, one document at a time (so there is no "agree to all"). The texts come from
    // agreements.json, built from the legal pages by scripts/site-agreements.ts.
    var rows = all('#agreements li');
    var boxes = all('#agreements input[name=agreement]');
    var texts = null;
    function loadTexts() {
      if (!texts) {
        texts = fetch('/get-your-map/agreements.json').then(function (r) {
          if (!r.ok) throw new Error('agreements ' + r.status);
          return r.json();
        });
        texts.catch(function () { texts = null; });
      }
      return texts;
    }
    function rowParts(li) {
      return { open: li.querySelector('.doc-open'), body: li.querySelector('.doc-body'), text: li.querySelector('.doc-text'), box: li.querySelector('input'), left: li.querySelector('.doc-left') };
    }
    // The tick box opens once the buyer reaches the end (a short document is at its end straight away).
    function checkEnd(li) {
      var p = rowParts(li);
      if (!p.text.childElementCount || !p.box.disabled) return;
      if (p.text.scrollTop + p.text.clientHeight >= p.text.scrollHeight - 8) {
        p.box.disabled = false;
        p.left.textContent = 'You reached the end. Tick the box to agree.';
      }
    }
    function openRow(li, open) {
      var p = rowParts(li);
      p.body.hidden = !open;
      p.open.setAttribute('aria-expanded', String(open));
      p.open.textContent = open ? 'Close' : li.classList.contains('agreed') ? 'Read again' : 'Read';
      if (!open || p.text.childElementCount) { if (open) checkEnd(li); return; }
      p.text.textContent = 'Loading…';
      loadTexts().then(function (all) {
        // Our own legal text, from this site (scripts/site-agreements.ts), not anything a visitor typed.
        p.text.innerHTML = all[li.getAttribute('data-key')] || '';
        p.text.scrollTop = 0;
        checkEnd(li);
      }, function () {
        p.text.textContent = 'This document didn’t load. Check your connection, or use Open in a new tab.';
      });
    }
    rows.forEach(function (li) {
      var p = rowParts(li);
      p.open.addEventListener('click', function () { openRow(li, p.body.hidden); });
      p.text.addEventListener('scroll', function () { checkEnd(li); }, { passive: true });
      p.box.addEventListener('change', function () {
        li.classList.toggle('agreed', p.box.checked);
        if (!p.box.checked) return;
        if (boxes.every(function (b) { return b.checked; })) $('f3-err').hidden = true;
        // On to the next document still to read.
        openRow(li, false);
        var next = rows.filter(function (r) { return !r.classList.contains('agreed'); })[0];
        if (next) { openRow(next, true); rowParts(next).open.focus(); } else $('pay').focus();
      });
    });

    $('f3').addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('f3-err');
      if (!details) { show(2); return; }
      var missing = rows.filter(function (li) { return !rowParts(li).box.checked; });
      if (missing.length) {
        rows.forEach(function (li) { if (missing.indexOf(li) < 0) openRow(li, false); });
        openRow(missing[0], true);
        rowParts(missing[0]).open.focus();
        return fail(err, missing.length === 1 ? 'Read the last document and tick it to agree.' : 'Read each document and tick it to agree. ' + missing.length + ' are not ticked yet.');
      }
      err.hidden = true;
      var btn = $('pay');
      btn.disabled = true; btn.textContent = 'Opening secure payment…';
      var body = {
        company: details.company, name: details.name, email: details.email, locations: state.n, term: Number(state.term), billing: payOf(),
        returnPath: '/get-your-map/', agreedToTerms: true, lang: siteLanguage,
        agreedTo: boxes.map(function (b) { return b.value; }),
      };
      body.businessType = state.kind;
      try { body.source = JSON.parse(sessionStorage.getItem('bm-source') || 'null') || undefined; } catch { /* none */ }
      fetch('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (out) {
          if (out.success && out.url) { show(4); location.href = out.url; return; }
          btn.disabled = false; btn.textContent = 'Continue to secure payment';
          // "Not set up: …" names the empty setting for the team; a buyer only needs to know how to order.
          var msg = out.error === 'Not open yet' || /^Not set up/.test(out.error || '')
            ? 'Online payment isn’t open yet. Call (802) 635-5329 or email sales@bergeronmaps.com and we’ll set up your order.'
            : (out.error || 'Something went wrong.') + '.';
          fail(err, msg.replace(/\.\.$/, '.'));
        }, function () {
          btn.disabled = false; btn.textContent = 'Continue to secure payment';
          fail(err, 'We couldn’t reach the payment service. Check your connection and try again.');
        });
    });

    // Back from Stripe.
    var back = q.get('checkout');
    if (back === 'done') {
      // Straight into the app, with the address they paid with already filled in on sign-in.
      if (saved && EMAIL.test(saved.email || '')) {
        $('s4-email').textContent = saved.email;
        $('s4-go').setAttribute('href', '/app/?email=' + encodeURIComponent(saved.email));
      }
      setText('.s4-date', monthlyStarts);
      if (saved && saved.pay === 'annual' && String(saved.term) === '12') setText('.s4-charge', 'first annual charge');
      try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
      show(5);
      $('s5-title').focus();
    } else if (back === 'canceled') {
      $('canceled').hidden = false;
    }
    if (back) history.replaceState(null, '', location.pathname);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
