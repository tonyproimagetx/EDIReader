/*
 * UI for the EDI Claim Reader.
 *
 * Privacy rules for this file (keep them when changing it):
 *  - An opened EDI file lives only in this tab's memory (the `state` object). It is never
 *    written to localStorage, sessionStorage, IndexedDB, cookies or the Cache API.
 *  - File contents are never sent anywhere. The only network call is the NPPES lookup,
 *    which sends a 10-digit provider NPI to the local server and nothing else.
 *  - The only way data reaches disk is a button the user presses: Export CSV or Print.
 */
(function () {
  'use strict';

  var $ = function (sel) { return document.querySelector(sel); };
  var state = { data: null, selected: null, filter: '', fileName: '' };

  // ---------- formatting ----------

  function esc(v) {
    return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function fmtDate(s, short) {
    if (!s) return '';
    if (/^\d{8}$/.test(s)) return s.slice(4, 6) + '/' + s.slice(6, 8) + '/' + (short ? s.slice(2, 4) : s.slice(0, 4));
    if (/^\d{6}$/.test(s)) return s.slice(2, 4) + '/' + s.slice(4, 6) + '/' + s.slice(0, 2);
    return s;
  }
  function money(n) {
    if (n === null || n === undefined || n === '') return '';
    return Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function usd(n) {
    if (n === null || n === undefined) return '';
    return (n < 0 ? '-$' : '$') + money(Math.abs(n));
  }
  function zip(z) { return /^\d{9}$/.test(z || '') ? z.slice(0, 5) + '-' + z.slice(5) : (z || ''); }
  function phone(p) { return /^\d{10}$/.test(p || '') ? '(' + p.slice(0, 3) + ') ' + p.slice(3, 6) + '-' + p.slice(6) : (p || ''); }
  function personName(p) { return p ? [p.last, p.first, p.middle].filter(Boolean).join(', ') : ''; }
  function street(p) { return p ? [p.addr1, p.addr2].filter(Boolean).join(', ') : ''; }
  function cityLine(p) {
    if (!p) return '';
    var cs = [p.city, p.state].filter(Boolean).join(', ');
    return [cs, zip(p.zip)].filter(Boolean).join(' ');
  }
  // Earliest and latest of a list of CCYYMMDD dates, as one date or a range. '' when there are none.
  function dateSpan(dates) {
    var ok = dates.filter(function (x) { return /^\d{8}$/.test(x || ''); }).sort();
    if (!ok.length) return '';
    var first = ok[0], last = ok[ok.length - 1];
    return first === last ? fmtDate(first) : fmtDate(first) + ' to ' + fmtDate(last);
  }
  function sum(list, fn) { return list.reduce(function (a, x) { return a + (fn(x) || 0); }, 0); }

  // ---------- reference data ----------

  var CARC = {
    '1': 'Deductible', '2': 'Coinsurance', '3': 'Copayment', '4': 'Procedure code inconsistent with modifier',
    '16': 'Claim lacks information needed for adjudication', '18': 'Exact duplicate claim or service',
    '22': 'May be covered by another payer (coordination of benefits)', '23': 'Impact of prior payer adjudication',
    '26': 'Expenses incurred before coverage', '27': 'Expenses incurred after coverage terminated',
    '29': 'Time limit for filing has expired', '45': 'Charge exceeds fee schedule or contracted amount',
    '50': 'Not deemed a medical necessity', '59': 'Multiple or concurrent procedure rules',
    '96': 'Non-covered charge', '97': 'Included in payment for another service', '109': 'Not covered by this payer',
    '119': 'Benefit maximum reached', '151': 'Information does not support this many services',
    '197': 'Precertification or authorization absent', '204': 'Not covered under the patient\'s current benefit plan',
    '242': 'Services not provided by network providers', '253': 'Sequestration reduction'
  };
  var GROUP = { CO: 'Contractual obligation', PR: 'Patient responsibility', OA: 'Other adjustment', PI: 'Payer initiated reduction', CR: 'Correction or reversal' };

  var FILING = {
    '11': 'Other non-federal program', '12': 'Preferred provider organization (PPO)', '13': 'Point of service (POS)',
    '14': 'Exclusive provider organization (EPO)', '15': 'Indemnity insurance', '16': 'HMO Medicare risk',
    '17': 'Dental maintenance organization', AM: 'Automobile medical', BL: 'Blue Cross / Blue Shield', CH: 'Champus (Tricare)',
    CI: 'Commercial insurance', DS: 'Disability', FI: 'Federal Employees Program', HM: 'Health maintenance organization (HMO)',
    LM: 'Liability medical', MA: 'Medicare Part A', MB: 'Medicare Part B', MC: 'Medicaid', OF: 'Other federal program',
    TV: 'Title V', VA: 'Veterans Affairs plan', WC: "Workers' compensation", ZZ: 'Mutually defined'
  };
  var POS = {
    '02': 'Telehealth, not in patient home', '10': 'Telehealth in patient home', '11': 'Office', '12': 'Home',
    '19': 'Off-campus outpatient hospital', '20': 'Urgent care facility', '21': 'Inpatient hospital',
    '22': 'On-campus outpatient hospital', '23': 'Emergency room, hospital', '24': 'Ambulatory surgical center',
    '31': 'Skilled nursing facility', '32': 'Nursing facility', '49': 'Independent clinic', '81': 'Independent laboratory'
  };
  var TAXONOMY = {
    '207Q00000X': 'Family Medicine', '207R00000X': 'Internal Medicine', '207X00000X': 'Orthopaedic Surgery',
    '208000000X': 'Pediatrics', '208D00000X': 'General Practice', '207P00000X': 'Emergency Medicine',
    '207N00000X': 'Dermatology', '207V00000X': 'Obstetrics & Gynecology', '207L00000X': 'Anesthesiology',
    '207W00000X': 'Ophthalmology', '207RC0000X': 'Cardiovascular Disease', '208600000X': 'Surgery',
    '2084N0400X': 'Neurology', '2084P0800X': 'Psychiatry', '2085R0202X': 'Diagnostic Radiology',
    '363L00000X': 'Nurse Practitioner', '363A00000X': 'Physician Assistant', '225100000X': 'Physical Therapist',
    '111N00000X': 'Chiropractor', '152W00000X': 'Optometrist', '193200000X': 'Multi-Specialty Group',
    '193400000X': 'Single Specialty Group', '261QA1903X': 'Ambulatory Surgical Center', '291U00000X': 'Clinical Medical Laboratory'
  };
  var DATE_QUAL = {
    '431': 'Onset of current symptoms or illness', '484': 'Last menstrual period', '454': 'Initial treatment',
    '304': 'Latest visit or consultation', '453': 'Acute manifestation of a chronic condition', '439': 'Accident',
    '455': 'Last X-ray', '471': 'Prescription', '444': 'First visit or consultation'
  };
  var SEQ = { P: 'Primary', S: 'Secondary', T: 'Tertiary' };
  var FREQ = { '1': 'Original claim', '6': 'Corrected claim', '7': 'Replacement of prior claim', '8': 'Void / cancel of prior claim' };
  var REF_ROLE = { DN: 'Referring provider', P3: 'Primary care provider' };

  // Interchange sender / receiver IDs shown by name. An ID that contains the key gets the name.
  var TRADING_PARTNERS = [
    ['CLAIMSCH', 'Change Healthcare'],
    ['CLAIMSSCH', 'Change Healthcare']
  ];
  // Returns the partner's name, or '' when the ID is not one we know.
  function partnerName(id) {
    var up = String(id || '').toUpperCase();
    for (var i = 0; i < TRADING_PARTNERS.length; i++) {
      if (up.indexOf(TRADING_PARTNERS[i][0]) >= 0) return TRADING_PARTNERS[i][1];
    }
    return '';
  }
  // When either side is a known partner, show just that name; otherwise show the raw IDs.
  function interchangeLabel(isa) {
    var names = [partnerName(isa.sender), partnerName(isa.receiver)].filter(function (n, i, all) { return n && all.indexOf(n) === i; });
    return names.length ? names.join(' / ') : isa.sender + ' to ' + isa.receiver;
  }

  function coded(code, dict) { return code ? code + (dict[code] ? ' · ' + dict[code] : '') : ''; }

  // Builds the hover attributes for a box. pairs = [[label, value], ...]; empty values are dropped.
  // A valid-looking npi also makes the box an NPPES lookup target.
  function tipAttr(pairs, npi, kind) {
    var lines = (pairs || []).filter(function (p) { return p && p[1] !== '' && p[1] !== null && p[1] !== undefined; })
      .map(function (p) { return p[0] + ': ' + p[1]; });
    var out = '';
    if (lines.length) out += ' data-tip="' + esc(lines.join('\n')) + '"';
    if (/^\d{10}$/.test(npi || '')) out += ' data-npi="' + npi + '"' + (kind ? ' data-' + kind + '="1"' : '');
    return out ? out + ' tabindex="0"' : '';
  }

  function box1(code) {
    if (!code) return '';
    if (code === 'MA' || code === 'MB') return 'medicare';
    if (code === 'MC') return 'medicaid';
    if (code === 'CH') return 'tricare';
    if (code === 'VA') return 'champva';
    if (['BL', 'CI', 'HM', '12', '13', '14', '15', '16', '17'].indexOf(code) >= 0) return 'group';
    return 'other';
  }

  function statusTone(c) {
    var s = c.remit.status;
    if (s === '4') return 'bad';
    if (s === '22') return 'warn';
    if (!c.amountPaid) return 'warn';
    return 'good';
  }
  function statusLabel(c) {
    var s = c.remit.status;
    if (s === '4') return 'Denied';
    if (s === '22') return 'Reversal';
    if (!c.amountPaid) return 'Zero pay';
    return 'Paid';
  }
  function dos(c) {
    var l = c.lines[0];
    return (l && l.from) || c.dates.stmtFrom || '';
  }
  function practiceKey(p) { return p.npi || p.taxId || p.name || 'unknown'; }
  function patientKey(p) { return [p.last, p.first, p.middle, p.dob, p.memberId].join('|').toUpperCase(); }

  // ---------- loading ----------

  function load(text, name) {
    try {
      state.data = window.EDI.parse(text);
    } catch (err) {
      state.data = null;
      renderEmpty(err.message);
      return;
    }
    state.fileName = name;
    state.filter = '';
    $('#q').value = '';
    state.selected = state.data.claims.length ? 0 : null;
    render();
  }

  function readFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { load(String(reader.result), file.name); };
    reader.onerror = function () { renderEmpty('That file could not be read.'); };
    reader.readAsText(file);
  }

  // ---------- rendering: shell ----------

  function renderEmpty(error) {
    $('#side').hidden = true;
    $('#btnCsv').hidden = true;
    $('#btnClose').hidden = true;
    $('#strip').innerHTML = '';
    $('#fileName').textContent = '835 remittance and 837P claims in CMS-1500 layout';
    $('#main').innerHTML =
      '<div class="drop">' +
        '<h1>Drop an EDI file here</h1>' +
        '<p>Reads 835 remittance files and 837P claim files, splits them by practice and patient, and lays each claim out as a CMS-1500 (HCFA) form.</p>' +
        '<div class="row">' +
          '<button class="btn light" data-act="open">Choose a file</button>' +
          '<button class="btn light" data-act="s835">Try the sample 835</button>' +
          '<button class="btn light" data-act="s837">Try the sample 837P</button>' +
        '</div>' +
        '<p class="fine">Files are read into this tab\'s memory only. Nothing is uploaded, cached or saved, and it is gone when you close the file or the tab.</p>' +
      '</div>' +
      (error ? '<div class="error" role="alert">' + esc(error) + '</div>' : '');
  }

  function render() {
    var d = state.data;
    if (!d) { renderEmpty(); return; }
    $('#side').hidden = false;
    $('#btnCsv').hidden = !d.claims.length;
    $('#btnClose').hidden = false;
    $('#fileName').textContent = state.fileName;
    renderStrip();
    renderTree();
    renderMain();
  }

  function renderStrip() {
    var d = state.data, claims = d.claims;
    var types = {};
    d.transactions.forEach(function (t) { types[t.type === '837' ? '837P claims' : '835 remittance'] = 1; });
    var practices = {}, patients = {};
    claims.forEach(function (c) { practices[practiceKey(c.practice)] = 1; patients[patientKey(c.patient)] = 1; });
    var has835 = claims.some(function (c) { return c.source === '835'; });
    var isa = d.interchanges[0];

    var html = Object.keys(types).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join(' ');
    function stat(label, value, title) { return '<div class="stat"' + (title ? ' title="' + esc(title) + '"' : '') + '><span>' + label + '</span><b>' + esc(value) + '</b></div>'; }
    html += stat('Practices', Object.keys(practices).length);
    html += stat('Patients', Object.keys(patients).length);
    html += stat('Claims', claims.length);
    html += stat('Billed', usd(sum(claims, function (c) { return c.totalCharge; })));
    // Billed date: an 837P carries the date the batch was created. An 835 has no billed date,
    // so the nearest thing it does carry is shown instead: the date the payer received each claim.
    var billedDates = d.transactions.filter(function (t) { return t.type === '837'; })
      .map(function (t) { return t.created || (t.envelope.gs && t.envelope.gs.date) || ''; });
    var receivedDates = claims.map(function (c) { return c.remit ? c.remit.received : ''; });
    if (dateSpan(billedDates)) html += stat('Billed date', dateSpan(billedDates), 'Date the claim batch was created (BHT04 in the 837P)');
    if (dateSpan(receivedDates)) html += stat('Received by payer', dateSpan(receivedDates), 'An 835 does not carry the billed date. This is the date the payer received the claims (DTM*050).');
    if (has835) {
      html += stat('Paid on claims', usd(sum(claims, function (c) { return c.source === '835' ? c.amountPaid : 0; })));
      var pay = d.transactions.filter(function (t) { return t.type === '835'; });
      html += stat(pay.length === 1 ? 'Payment' : 'Payments (' + pay.length + ')', usd(sum(pay, function (t) { return t.payment.amount; })));
    }
    if (isa) html += stat('Interchange', interchangeLabel(isa) + (isa.usage === 'T' ? ' (test)' : ''),
      'Sender ID ' + isa.sender + ' · Receiver ID ' + isa.receiver);
    if (d.warnings.length) html += '<div class="warnings" role="status">' + d.warnings.map(esc).join('<br>') + '</div>';
    $('#strip').innerHTML = html;
  }

  function matches(c, q) {
    if (!q) return true;
    var hay = [personName(c.patient), c.patient.first + ' ' + c.patient.last, c.pcn, c.patient.memberId, c.insured.memberId, c.practice.name]
      .concat(c.lines.map(function (l) { return l.code; })).join(' ').toLowerCase();
    return hay.indexOf(q) >= 0;
  }

  function renderTree() {
    var q = state.filter.trim().toLowerCase();
    var groups = [], byKey = {};
    state.data.claims.forEach(function (c) {
      if (!matches(c, q)) return;
      var pk = practiceKey(c.practice);
      var g = byKey[pk];
      if (!g) { g = byKey[pk] = { practice: c.practice, patients: [], pByKey: {}, count: 0, total: 0 }; groups.push(g); }
      var tk = patientKey(c.patient);
      var p = g.pByKey[tk];
      if (!p) { p = g.pByKey[tk] = { patient: c.patient, claims: [] }; g.patients.push(p); }
      p.claims.push(c);
      g.count++; g.total += c.totalCharge || 0;
    });

    if (!groups.length) {
      $('#tree').innerHTML = '<div class="none">' + (q ? 'No claims match that filter.' : 'No claims found in this file.') + '</div>';
      return;
    }

    $('#tree').innerHTML = groups.map(function (g) {
      var pr = g.practice;
      return '<div class="practice"><b>' + esc(pr.name || 'Unknown practice') + '</b>' +
        '<span>' + (pr.npi ? 'NPI ' + esc(pr.npi) + ' · ' : '') + g.count + (g.count === 1 ? ' claim' : ' claims') + ' · ' + usd(g.total) + '</span></div>' +
        g.patients.map(function (p) {
          return '<div class="patient">' + esc(personName(p.patient) || 'Unknown patient') + '</div>' +
            p.claims.map(function (c) {
              var right = c.source === '835'
                ? '<span class="badge ' + statusTone(c) + '">' + statusLabel(c) + '</span>'
                : '<span class="badge plain">' + c.lines.length + (c.lines.length === 1 ? ' line' : ' lines') + '</span>';
              var amounts = c.source === '835' ? usd(c.amountPaid) + ' of ' + usd(c.totalCharge) : usd(c.totalCharge);
              return '<button class="claim' + (c.id === state.selected ? ' sel' : '') + '" data-id="' + c.id + '">' +
                '<span class="pcn">' + esc(c.pcn || '(no account no.)') + '</span>' + right +
                '<span class="sub">' + esc(fmtDate(dos(c))) + '</span><span class="sub amt">' + amounts + '</span></button>';
            }).join('');
        }).join('');
    }).join('');
  }

  function renderMain() {
    var c = state.selected === null ? null : state.data.claims[state.selected];
    if (!c) { $('#main').innerHTML = '<div class="none">Select a claim on the left.</div>'; return; }
    var is835 = c.source === '835';
    $('#main').innerHTML =
      '<div class="chead">' +
        '<div><h2>' + esc(personName(c.patient) || 'Unknown patient') + '</h2>' +
        '<p>Account ' + esc(c.pcn) + ' · ' + esc(c.practice.name) + ' · ' + (is835 ? 'from 835 remittance' : 'from 837P claim') + '</p></div>' +
        '<div class="sp noprint"><button class="btn light" data-act="print">Print form</button></div>' +
      '</div>' +
      (is835 ? '<div class="notice noprint">This form is rebuilt from a remittance. An 835 does not carry diagnoses, patient address, date of birth, or referring provider, so those boxes are shaded <i class="i-na"></i> and left blank. Load the matching 837P to see them filled.</div>' : '') +
      hcfa(c) +
      (is835 ? remitPanel(c) : '') +
      ediInformation(c);
    $('#main').scrollTop = 0;
    fillCmsStatus();
  }

  var SEG_ENVELOPE = { ISA: 1, GS: 1, ST: 1, SE: 1, GE: 1, IEA: 1 };                      // file wrappers
  var SEG_LOOP = { HL: 1, CLM: 1, CLP: 1, LX: 1, SV1: 1, SVC: 1, NM1: 1, N1: 1, SBR: 1 };   // segments that start a loop

  var SEG_NAME = {
    ISA: 'Interchange header', IEA: 'Interchange trailer', GS: 'Functional group header', GE: 'Functional group trailer',
    ST: 'Transaction set header', SE: 'Transaction set trailer', BHT: 'Beginning of transaction',
    NM1: 'Name', N1: 'Name', N3: 'Street address', N4: 'City, state, ZIP', PER: 'Contact', REF: 'Reference ID',
    DMG: 'Date of birth and sex', HL: 'Hierarchical level', PRV: 'Provider taxonomy', SBR: 'Subscriber information',
    PAT: 'Patient information', CLM: 'Claim', DTP: 'Date', DTM: 'Date', HI: 'Diagnosis codes', NTE: 'Note', AMT: 'Amount',
    LX: 'Line number', SV1: 'Professional service', OI: 'Other insurance coverage', BPR: 'Payment', TRN: 'Check / EFT trace number',
    CLP: 'Claim payment', CAS: 'Adjustment', SVC: 'Service payment', LQ: 'Remark code', MOA: 'Adjudication remarks',
    PLB: 'Provider-level adjustment', TS3: 'Provider summary', TS2: 'Provider supplemental summary'
  };
  var ENVELOPE_SECTION = {
    ISA: 'Interchange envelope', IEA: 'Interchange envelope', GS: 'Functional group envelope', GE: 'Functional group envelope',
    ST: 'Transaction set header', SE: 'Transaction set trailer', BHT: 'Transaction set header'
  };

  // Walks an 837P claim's segments in file order and returns, for each one, the loop it
  // sits in and the CMS-1500 boxes it feeds ('' when it is not on the form).
  function crosswalk837(segs) {
    var loop = 'Transaction set header', who = '', inClaim = false, inLine = false, self = false;
    return segs.map(function (s) {
      var id = s[0], q = s[1] || '', hcfa = '';
      if (ENVELOPE_SECTION[id]) return { section: ENVELOPE_SECTION[id], hcfa: '' };
      switch (id) {
        case 'HL':
          inClaim = false; inLine = false; who = '';
          loop = s[3] === '20' ? 'Loop 2000A · Billing provider level' : s[3] === '22' ? 'Loop 2000B · Subscriber level'
            : s[3] === '23' ? 'Loop 2000C · Patient level' : 'Hierarchical level';
          break;
        case 'NM1':
          who = q;
          if (q === '41') loop = 'Loop 1000A · Submitter';
          else if (q === '40') loop = 'Loop 1000B · Receiver';
          else if (q === '85') { loop = 'Loop 2010AA · Billing provider'; hcfa = 'Box 33 name, Box 33a NPI'; }
          else if (q === '87') loop = 'Loop 2010AB · Pay-to address';
          else if (q === 'IL' && inClaim) { who = 'OIL'; loop = 'Loop 2330A · Other subscriber'; hcfa = 'Box 9 name, Box 9a ID'; }
          else if (q === 'IL') { loop = 'Loop 2010BA · Subscriber'; hcfa = 'Box 4 name, Box 1a ID' + (self ? ', Box 2 patient name' : ''); }
          else if (q === 'PR' && inClaim) { who = 'OPR'; loop = 'Loop 2330B · Other payer'; hcfa = 'Box 9d plan name'; }
          else if (q === 'PR') { loop = 'Loop 2010BB · Payer'; hcfa = 'Carrier block (top right)'; }
          else if (q === 'QC') { loop = 'Loop 2010CA · Patient'; hcfa = 'Box 2 name'; }
          else if (q === 'DN' || q === 'P3') { loop = 'Loop 2310A · Referring provider'; hcfa = 'Box 17 name, Box 17b NPI'; }
          else if (q === '82' && inLine) { loop = 'Loop 2420A · Rendering provider (line)'; hcfa = 'Box 24J NPI'; }
          else if (q === '82') { loop = 'Loop 2310B · Rendering provider'; hcfa = 'Box 31 name, Box 24J NPI'; }
          else if (q === '77') { loop = 'Loop 2310C · Service facility'; hcfa = 'Box 32 name, Box 32a NPI'; }
          break;
        case 'N3': case 'N4':
          hcfa = who === '85' ? 'Box 33 address' : who === 'IL' ? 'Box 7 address' + (self ? ', Box 5 patient address' : '')
            : who === 'QC' ? 'Box 5 address' : who === 'PR' ? 'Carrier block (top right)' : who === '77' ? 'Box 32 address' : '';
          break;
        case 'DMG':
          hcfa = who === 'IL' ? 'Box 11a birth date and sex' + (self ? ', Box 3 patient birth date and sex' : '') : who === 'QC' ? 'Box 3 birth date and sex' : '';
          break;
        case 'PER':
          hcfa = who === '85' ? 'Box 33 phone' : '';
          break;
        case 'REF':
          if (!inClaim) hcfa = who === '85' ? (q === 'EI' || q === 'SY' ? 'Box 25 tax ID' : 'Box 33b other ID') : '';
          else if (inLine) hcfa = '';
          else if (who === 'DN' || who === 'P3') hcfa = 'Box 17a other ID';
          else if (who === '82') hcfa = 'Box 24J other ID (shaded line)';
          else if (who === '77') hcfa = 'Box 32b other ID';
          else if (!who) hcfa = q === 'G1' || q === '9F' ? 'Box 23 prior authorization' : q === 'F8' ? 'Box 22 original reference no.' : '';
          break;
        case 'SBR':
          if (inClaim) { who = 'OSBR'; loop = 'Loop 2320 · Other subscriber'; hcfa = 'Box 9a group, Box 9d plan name, Box 11d another plan = Yes'; }
          else { self = q !== '' && s[2] === '18'; hcfa = 'Box 1 coverage type, Box 11 group, Box 11c plan name' + (self ? ', Box 6 Self' : ''); }
          break;
        case 'PAT':
          hcfa = 'Box 6 relationship';
          break;
        case 'CLM':
          inClaim = true; inLine = false; who = ''; loop = 'Loop 2300 · Claim';
          hcfa = 'Box 26 account no., Box 28 total charge, Box 24B place of service, Box 22 frequency code, Box 27 accept assignment, Box 31 provider signature, Box 12 and 13 signatures, Box 10a-c related causes';
          break;
        case 'DTP':
          if (inLine) hcfa = q === '472' ? 'Box 24A dates of service' : '';
          else hcfa = (q === '431' || q === '484') ? 'Box 14' : ['454', '304', '453', '439', '455', '471', '444'].indexOf(q) >= 0 ? 'Box 15'
            : ['297', '296', '360', '361'].indexOf(q) >= 0 ? 'Box 16' : (q === '435' || q === '096') ? 'Box 18' : '';
          break;
        case 'HI': hcfa = 'Box 21 diagnoses'; break;
        case 'NTE': hcfa = inLine ? 'Box 24 shaded line' : 'Box 19'; break;
        case 'AMT': hcfa = !inLine && who === '' && q === 'F5' ? 'Box 29 amount paid' : ''; break;
        case 'LX':
          inLine = true; who = ''; loop = 'Loop 2400 · Service line';
          break;
        case 'SV1':
          hcfa = 'Box 24D procedure and modifiers, Box 24F charges, Box 24G units, Box 24B place of service, Box 24E diagnosis pointer, Box 24C EMG, Box 24H EPSDT';
          break;
      }
      return { section: loop, hcfa: hcfa };
    });
  }

  // The same for an 835. An 835 only feeds the boxes a remittance carries.
  function crosswalk835(segs) {
    var loop = 'Transaction set header', who = '', inClaim = false, inLine = false;
    return segs.map(function (s) {
      var id = s[0], q = s[1] || '', hcfa = '';
      if (ENVELOPE_SECTION[id]) return { section: ENVELOPE_SECTION[id], hcfa: '' };
      switch (id) {
        case 'N1':
          who = q;
          if (q === 'PR') { loop = 'Loop 1000A · Payer'; hcfa = 'Carrier block (top right)'; }
          else if (q === 'PE') { loop = 'Loop 1000B · Payee'; hcfa = 'Box 33 name, Box 33a NPI'; }
          break;
        case 'N3': case 'N4':
          hcfa = who === 'PR' ? 'Carrier block (top right)' : who === 'PE' ? 'Box 33 address' : '';
          break;
        case 'LX':
          inClaim = false; inLine = false; who = ''; loop = 'Loop 2000 · Header number';
          break;
        case 'CLP':
          inClaim = true; inLine = false; who = ''; loop = 'Loop 2100 · Claim payment';
          hcfa = 'Box 26 account no., Box 28 total charge, Box 29 amount paid, Box 1 coverage type, Box 24B place of service, Box 22 frequency code';
          break;
        case 'NM1':
          hcfa = q === 'QC' ? 'Box 2 name, Box 1a ID' : q === 'IL' ? 'Box 4 name, Box 1a ID' : q === '82' ? 'Box 31 name, Box 24J NPI' : '';
          break;
        case 'REF':
          if (!inClaim) hcfa = who === 'PE' && q === 'TJ' ? 'Box 25 tax ID' : '';
          else if (!inLine) hcfa = (q === '1L' || q === '6P' || q === 'IG') ? 'Box 11 group' : q === 'G1' ? 'Box 23 prior authorization' : q === 'F8' ? 'Box 22 original reference no.' : '';
          break;
        case 'DTM':
          if (inLine) hcfa = (q === '472' || q === '150' || q === '151') ? 'Box 24A dates of service' : '';
          else if (inClaim) hcfa = (q === '232' || q === '233') ? 'Box 24A (only when a line has no date of its own)' : '';
          break;
        case 'SVC':
          inLine = true; loop = 'Loop 2110 · Service payment';
          hcfa = 'Box 24D procedure and modifiers, Box 24F charges, Box 24G units';
          break;
        case 'PLB':
          inClaim = false; inLine = false; loop = 'Provider-level adjustments';
          break;
      }
      return { section: loop, hcfa: hcfa };
    });
  }

  // The claim's own segments, shown inside the segments that enclose it in the file:
  // interchange (ISA / GS), transaction header, and the loops above the claim, then the trailers.
  // Hovering a segment shows the loop it belongs to and the CMS-1500 boxes it feeds.
  function ediInformation(c) {
    var env = (c.tx && c.tx.envelope) || {}, isa = env.isa || {}, gs = env.gs || {};
    var sep = (state.data && state.data.delimiters) || {}, elSep = sep.element || '*', compSep = sep.component || ':';
    function dim(ch) { return '<i>' + esc(ch) + '</i>'; }
    // Colors one segment: its ID by kind, the qualifier (first element), values, and dimmed delimiters.
    function highlight(parts) {
      var id = parts[0];
      var kind = SEG_ENVELOPE[id] ? 'k-env' : SEG_LOOP[id] ? 'k-loop' : 'k-seg';
      var html = '<b class="' + kind + '">' + esc(id) + '</b>';
      for (var i = 1; i < parts.length; i++) {
        var value = parts[i].split(compSep).map(esc).join(dim(compSep));
        html += dim(elSep) + (i === 1 ? '<u>' + value + '</u>' : value);
      }
      return html + dim('~');
    }
    function tag(list, cls) { return list.filter(Boolean).map(function (raw) { return { cls: cls, parts: raw.split(elSep) }; }); }

    var before = tag([isa.raw, gs.raw].concat(c.wrapBefore || []), 'env');
    var own = tag(c.raw, 'own');
    var after = tag((c.wrapAfter || []).concat([gs.trailer, isa.trailer]), 'env');
    var rows = before.concat(own, after);   // file order, which the crosswalk needs to follow the loops
    var parts = rows.map(function (r) { return r.parts; });
    var meta = c.source === '835' ? crosswalk835(parts) : crosswalk837(parts);

    var lines = rows.map(function (r, i) {
      var id = r.parts[0];
      var tip = ['Section: ' + meta[i].section, 'Segment: ' + id + (SEG_NAME[id] ? ' · ' + SEG_NAME[id] : '')];
      var boxes = meta[i].hcfa ? meta[i].hcfa.split(', ') : ['Not on the form'];
      boxes.forEach(function (b, n) { tip.push((n ? ' ' : 'HCFA') + ': ' + b); });
      return '<span class="' + r.cls + '" data-tip="' + esc(tip.join('\n')) + '">' + highlight(r.parts) + '</span>';
    });
    // One box in file order: the enclosing segments, with the claim sitting inside them
    // at its real position as a group that can be collapsed.
    var claimStart = before.length, claimEnd = before.length + own.length;
    return '<details class="raw"><summary>EDI Information</summary><div class="edi">' +
      '<pre>' + lines.slice(0, claimStart).join('') + '</pre>' +
      '<details open><summary>Claim segments (' + own.length + ')</summary><pre>' + lines.slice(claimStart, claimEnd).join('') + '</pre></details>' +
      '<pre>' + lines.slice(claimEnd).join('') + '</pre>' +
      '</div></details>';
  }

  // ---------- rendering: CMS-1500 ----------

  function hcfa(c) {
    var is835 = c.source === '835';
    var T = '37fr 26fr 37fr';
    var pt = c.patient, ins = c.insured, oi = c.otherInsured, pr = c.practice, rel = c.related;

    function cell(numLabel, label, body, o) {
      o = o || {};
      var na = is835 && (o.na !== undefined ? o.na : body === '');
      var ta = tipAttr(o.tip, o.npi, o.oref ? 'oref' : o.grp ? 'grp' : '');
      return '<div class="c' + (na ? ' na' : '') + (ta ? ' tipped' : '') + '"' + ta + '><div class="l">' + (numLabel ? '<b>' + numLabel + '</b> ' : '') + label + '</div><div class="v">' + body + '</div></div>';
    }
    function row(cols) { return '<div class="r" style="grid-template-columns:' + cols + '">' + Array.prototype.slice.call(arguments, 1).join('') + '</div>'; }
    function grp(cols) { return '<div class="g' + (cols === '1fr' ? ' st' : '') + '" style="grid-template-columns:' + cols + '">' + Array.prototype.slice.call(arguments, 1).join('') + '</div>'; }
    function cb(on, label) { return '<span class="ck"><span class="cb">' + (on ? 'X' : '') + '</span>' + label + '</span>'; }
    function yn(v) { return cb(v === true, 'Yes') + cb(v === false, 'No'); }
    function sexBoxes(p) { return cb(p.sex === 'M', 'M') + cb(p.sex === 'F', 'F'); }
    var t = esc;
    var RSV = { na: false };

    var type = box1(c.filingIndicator);
    // The group-enrollment check on box 31 reads Medicare's files, so it only applies to claims
    // billed to original Medicare (filing indicator MA or MB). Other payers get no badge.
    var isMedicare = type === 'medicare';
    var sameAsPatient = ins === pt;
    var sof = 'SIGNATURE ON FILE';

    var html = '<div class="hcfa">';

    html += '<div class="carrier"><div><h3>HEALTH INSURANCE CLAIM FORM</h3><small>CMS-1500 (02/12) layout · on-screen rendering, not for submission</small></div>' +
      (function () {
        var ta = tipAttr([['Payer ID', c.payer.id], ['Payer phone', phone(c.payer.phone)], ['Payer responsibility', coded(c.payerSeq, SEQ)]]);
        return '<div class="v' + (ta ? ' tipped' : '') + '"' + ta + '>' + t([c.payer.name, street(c.payer), cityLine(c.payer)].filter(Boolean).join('\n')) + '</div></div>';
      })();

    html += row('63fr 37fr',
      cell('1.', 'Coverage type',
        cb(type === 'medicare', 'Medicare') + cb(type === 'medicaid', 'Medicaid') + cb(type === 'tricare', 'Tricare') +
        cb(type === 'champva', 'Champva') + cb(type === 'group', 'Group health plan') + cb(false, 'FECA Blk Lung') + cb(type === 'other', 'Other'),
        { na: !type, tip: [['Claim filing indicator', coded(c.filingIndicator, FILING)]] }),
      cell('1a.', "Insured's I.D. number", t(ins.memberId || pt.memberId), { tip: [['ID qualifier', ins.idQual || pt.idQual], ['Payer responsibility', coded(c.payerSeq, SEQ)]] }));

    html += row(T,
      cell('2.', "Patient's name (Last, First, Middle)", t(personName(pt))),
      cell('3.', "Patient's birth date / Sex", t(fmtDate(pt.dob)) + ' ' + sexBoxes(pt), { na: !pt.dob && !pt.sex }),
      cell('4.', "Insured's name (Last, First, Middle)", t(personName(ins)), { tip: [['Insured is the patient', sameAsPatient ? 'Yes' : 'No'], ['Member ID', ins.memberId]] }));

    html += row(T,
      cell('5.', "Patient's address (No., Street)", t(street(pt))),
      cell('6.', 'Patient relationship to insured',
        cb(c.relationship === 'self', 'Self') + cb(c.relationship === 'spouse', 'Spouse') + cb(c.relationship === 'child', 'Child') + cb(c.relationship === 'other', 'Other'),
        { na: !c.relationship }),
      cell('7.', "Insured's address (No., Street)", t(street(ins)), { tip: [['Insured is the patient', sameAsPatient && street(ins) ? 'Yes, same address' : '']] }));

    html += row(T,
      grp('3fr 1fr', cell('', 'City', t(pt.city)), cell('', 'State', t(pt.state))),
      cell('8.', 'Reserved for NUCC use', '', RSV),
      grp('3fr 1fr', cell('', 'City', t(ins.city)), cell('', 'State', t(ins.state))));

    html += row(T,
      grp('1fr 1fr', cell('', 'Zip code', t(zip(pt.zip))), cell('', 'Telephone', t(phone(pt.phone)))),
      cell('', '', '', RSV),
      grp('1fr 1fr', cell('', 'Zip code', t(zip(ins.zip))), cell('', 'Telephone', t(phone(ins.phone)))));

    html += row(T,
      cell('9.', "Other insured's name", t(oi ? personName(oi.person) : ''), { tip: oi ? [['Other payer', oi.payer.name], ['Other payer ID', oi.payer.id], ['Payer responsibility', coded(oi.seq, SEQ)], ['Group number', oi.group], ['Member ID', oi.person.memberId]] : null }),
      cell('10.', "Is patient's condition related to:", '', RSV),
      cell('11.', "Insured's policy group or FECA number", t(c.group), { tip: [['Payer responsibility', coded(c.payerSeq, SEQ)], ['Payer', c.payer.name], ['Payer ID', c.payer.id]] }));

    html += row(T,
      cell('a.', "Other insured's policy or group number", t(oi ? (oi.person.memberId || oi.group) : '')),
      cell('a.', 'Employment? (current or previous)', yn(rel ? rel.employment : null), { na: !rel }),
      cell('a.', "Insured's date of birth / Sex", t(fmtDate(ins.dob)) + ' ' + sexBoxes(ins), { na: !ins.dob && !ins.sex }));

    html += row(T,
      cell('b.', 'Reserved for NUCC use', '', RSV),
      cell('b.', 'Auto accident? / Place (State)', yn(rel ? rel.auto : null) + ' ' + t(rel && rel.auto ? rel.state : ''), { na: !rel }),
      cell('b.', 'Other claim ID (designated by NUCC)', ''));

    html += row(T,
      cell('c.', 'Reserved for NUCC use', '', RSV),
      cell('c.', 'Other accident?', yn(rel ? rel.other : null), { na: !rel }),
      cell('c.', 'Insurance plan name or program name', t(c.planName)));

    html += row(T,
      cell('d.', 'Insurance plan name or program name', t(oi ? (oi.planName || oi.payer.name) : '')),
      cell('10d.', 'Claim codes (designated by NUCC)', ''),
      cell('d.', 'Is there another health benefit plan?', yn(is835 ? null : !!oi), { na: true }));

    html += row('63fr 37fr',
      cell('12.', "Patient's or authorized person's signature", c.releaseInfo === 'Y' ? sof : ''),
      cell('13.', "Insured's or authorized person's signature", c.benefitsAssigned === 'Y' ? sof : ''));

    html += row(T,
      cell('14.', 'Date of current illness, injury, or pregnancy (LMP)', t(fmtDate(c.dates.onset)) + (c.dates.onsetQual ? '  QUAL ' + t(c.dates.onsetQual) : ''), { tip: [['Qualifier', coded(c.dates.onsetQual, DATE_QUAL)]] }),
      cell('15.', 'Other date', (c.dates.other ? 'QUAL ' + t(c.dates.otherQual) + '  ' + t(fmtDate(c.dates.other)) : ''), { tip: [['Qualifier', coded(c.dates.otherQual, DATE_QUAL)]] }),
      cell('16.', 'Dates patient unable to work in current occupation',
        c.dates.workFrom || c.dates.workTo ? 'FROM ' + t(fmtDate(c.dates.workFrom)) + '  TO ' + t(fmtDate(c.dates.workTo)) : ''));

    var ref = c.referring;
    html += row(T,
      cell('17.', 'Name of referring provider or other source', ref ? t((ref.role || 'DN') + '  ' + [ref.first, ref.middle, ref.last].filter(Boolean).join(' ')) + (/^\d{10}$/.test(ref.npi) ? '<span class="cms noprint" data-cms="' + ref.npi + '"></span>' : '') : '', { npi: ref ? ref.npi : '', oref: true, tip: ref ? [['Qualifier', coded(ref.role || 'DN', REF_ROLE)], ['NPI', ref.npi], ['Taxonomy', coded(ref.taxonomy, TAXONOMY)], ['Other ID', [ref.otherIdQual, ref.otherId].filter(Boolean).join(' ')]] : null }),
      grp('1fr', cell('17a.', '', t(ref ? [ref.otherIdQual, ref.otherId].filter(Boolean).join(' ') : ''), RSV), cell('17b.', 'NPI', t(ref ? ref.npi : ''), { npi: ref ? ref.npi : '', oref: true })),
      cell('18.', 'Hospitalization dates related to current services',
        c.dates.admit || c.dates.discharge ? 'FROM ' + t(fmtDate(c.dates.admit)) + '  TO ' + t(fmtDate(c.dates.discharge)) : ''));

    html += row('63fr 37fr',
      cell('19.', 'Additional claim information (designated by NUCC)', t(c.note)),
      cell('20.', 'Outside lab? / $ Charges', yn(null), { na: true }));

    var letters = 'ABCDEFGHIJKL'.split('');
    var dxHtml = '<div class="dx">' + letters.map(function (L, i) { return '<span><em>' + L + '.</em>' + t(c.dx[i] || '') + '</span>'; }).join('') + '</div>';
    html += row('63fr 37fr',
      cell('21.', 'Diagnosis or nature of illness or injury' + (c.icdInd ? ' · ICD Ind. ' + t(c.icdInd) : ''), dxHtml, { na: !c.dx.length }),
      grp('1fr',
        cell('22.', 'Resubmission code / Original ref. no.', t([(c.frequency === '7' || c.frequency === '8') ? c.frequency : '', c.origRef].filter(Boolean).join('  ')), { tip: [['Claim frequency code', coded(c.frequency, FREQ)]] }),
        cell('23.', 'Prior authorization number', t(c.priorAuth))));

    // Box 24
    var rows = c.lines.map(function (l) {
      var ptr = l.dxPtr.map(function (p) { var n = parseInt(p, 10); return n >= 1 && n <= 12 ? letters[n - 1] : p; }).join('');
      var npi = l.renderingNpi || (c.rendering && c.rendering.npi) || pr.npi || '';
      function td(body, cls, tip, npiNo) {
        var ta = tipAttr(tip, npiNo);
        var k = [cls, ta ? 'tipped' : ''].filter(Boolean).join(' ');
        return '<td' + (k ? ' class="' + k + '"' : '') + ta + '>' + body + '</td>';
      }
      var npiSource = l.renderingNpi ? 'This service line' : (c.rendering && c.rendering.npi) ? 'Claim rendering provider' : npi ? 'Billing provider (no rendering provider sent)' : '';
      var rendName = !l.renderingNpi && c.rendering ? [c.rendering.first, c.rendering.last].filter(Boolean).join(' ') : '';
      var taxo = l.renderingNpi ? '' : (c.rendering && c.rendering.npi) ? c.rendering.taxonomy : pr.taxonomy;
      return '<tr><td>' + t(fmtDate(l.from, true)) + '</td><td>' + t(fmtDate(l.to || l.from, true)) + '</td>' +
        td(t(l.pos), '', [['Place of service', coded(l.pos, POS)]]) + '<td>' + t(l.emg) + '</td>' +
        td(t(l.code), '', [['Code set', l.qual === 'HC' ? 'HC · HCPCS / CPT' : l.qual], ['Description', l.desc], ['Line control no.', l.controlNo], ['Line note', l.note]]) +
        '<td>' + t(l.mods.join(' ')) + '</td>' +
        td(t(ptr), is835 ? 'na' : '', l.dxPtr.map(function (p) { var n = parseInt(p, 10); return [letters[n - 1] || p, c.dx[n - 1] || '']; })) +
        td(money(l.charge), 'n', l.paid === null ? null : [['Allowed', l.allowed === null ? '' : usd(l.allowed)], ['Paid', usd(l.paid)],
          ['Adjustments', l.adjustments.map(function (a) { return a.group + '-' + a.reason + ' ' + usd(a.amount); }).join(', ')], ['Remark codes', l.remarks.join(', ')]]) +
        td(t(l.units === null ? '' : l.units), 'n', [['Unit type', l.unitType === 'UN' ? 'UN · Units' : l.unitType === 'MJ' ? 'MJ · Minutes' : l.unitType]]) +
        '<td>' + t(l.epsdt) + '</td><td>' + (npi ? 'NPI' : '') + '</td>' +
        td(t(npi), '', [['NPI from', npiSource], ['Provider', rendName], ['Taxonomy', coded(taxo, TAXONOMY)]], npi) + '</tr>';
    });
    while (rows.length < 6) rows.push('<tr>' + new Array(13).join('<td></td>') + '</tr>');
    html += '<div class="svcwrap"><table class="svc"><thead><tr>' +
      '<th colspan="2"><b>24. A.</b> Date(s) of service<br>From &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; To</th><th><b>B.</b> Place of service</th><th><b>C.</b> EMG</th>' +
      '<th colspan="2"><b>D.</b> Procedures, services, or supplies<br>CPT/HCPCS &nbsp;&nbsp; Modifier</th><th><b>E.</b> Diagnosis pointer</th>' +
      '<th><b>F.</b> $ Charges</th><th><b>G.</b> Days or units</th><th><b>H.</b> EPSDT</th><th><b>I.</b> ID qual.</th><th><b>J.</b> Rendering provider ID #</th>' +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';

    html += row('20fr 17fr 16fr 16fr 16fr 15fr',
      cell('25.', 'Federal tax I.D. number', t(pr.taxId) + ' ' + cb(pr.taxIdType === 'SSN', 'SSN') + cb(pr.taxIdType === 'EIN', 'EIN'), { na: !pr.taxId }),
      cell('26.', "Patient's account no.", t(c.pcn), { tip: c.remit ? [['Payer claim control no.', c.remit.icn], ['Claim status', c.remit.status + ' · ' + c.remit.statusText]] : null }),
      cell('27.', 'Accept assignment?', yn(c.acceptAssign === 'A' ? true : c.acceptAssign === 'C' ? false : null), { na: !c.acceptAssign }),
      cell('28.', 'Total charge', '$ ' + money(c.totalCharge), { na: false }),
      cell('29.', is835 ? 'Amount paid (by payer)' : 'Amount paid', c.amountPaid === null ? '' : '$ ' + money(c.amountPaid)),
      cell('30.', 'Rsvd for NUCC use', '', RSV));

    var rend = c.rendering;
    var fac = c.facility;
    html += row('26fr 37fr 37fr',
      cell('31.', 'Signature of physician or supplier',
        t([rend ? [rend.first, rend.middle, rend.last].filter(Boolean).join(' ') : '', c.providerSig === 'Y' ? sof : ''].filter(Boolean).join('\n')) +
          (isMedicare && rend && /^\d{10}$/.test(rend.npi) && /^\d{10}$/.test(pr.npi) ? '<span class="cms noprint" data-cms="' + rend.npi + '" data-kind="group" data-billing="' + pr.npi + '"></span>' : ''),
        { npi: rend ? rend.npi : '', grp: true, tip: rend
          ? [['Rendering provider NPI', rend.npi], ['Taxonomy', coded(rend.taxonomy, TAXONOMY)], ['Other ID', [rend.otherIdQual, rend.otherId].filter(Boolean).join(' ')]]
          : [['Rendering provider', 'Not sent separately, so the billing provider is the rendering provider'], ['Taxonomy', coded(pr.taxonomy, TAXONOMY)]] }),
      grp('1fr',
        cell('32.', 'Service facility location information', t(fac ? [fac.name, street(fac), cityLine(fac)].filter(Boolean).join('\n') : ''), { tip: fac ? [['Facility NPI', fac.npi], ['Other ID', [fac.otherIdQual, fac.otherId].filter(Boolean).join(' ')], ['Place of service', coded(c.pos, POS)]] : null }),
        cell('32a.', 'NPI', t(fac ? fac.npi : ''))),
      grp('1fr',
        cell('33.', 'Billing provider info & ph #', t([pr.name, street(pr), cityLine(pr), phone(pr.phone)].filter(Boolean).join('\n')), { tip: [['Taxonomy', coded(pr.taxonomy, TAXONOMY)], ['NPI', pr.npi], ['Tax ID', [pr.taxId, pr.taxIdType].filter(Boolean).join(' ')], ['Other ID', [pr.otherIdQual, pr.otherId].filter(Boolean).join(' ')]] }),
        grp('1fr 1fr', cell('33a.', 'NPI', t(pr.npi), { npi: pr.npi }), cell('33b.', 'Other ID', t([pr.otherIdQual, pr.otherId].filter(Boolean).join(' ')), RSV))));

    html += '</div>';
    return html;
  }

  // ---------- rendering: remittance ----------

  function adjHtml(list) {
    return list.map(function (a) {
      return '<span class="adj"><b>' + esc(a.group + '-' + a.reason) + '</b> ' + usd(a.amount) +
        ' <span style="color:var(--muted)">' + esc(CARC[a.reason] || GROUP[a.group] || '') + '</span></span>';
    }).join('');
  }

  function remitPanel(c) {
    var r = c.remit, pay = r.payment;
    var all = r.adjustments.concat.apply(r.adjustments, c.lines.map(function (l) { return l.adjustments; }));
    var nonPR = sum(all, function (a) { return a.group === 'PR' ? 0 : a.amount; });
    var hasAllowed = c.lines.some(function (l) { return l.allowed !== null; });
    var allowed = sum(c.lines, function (l) { return l.allowed; });
    function kpi(label, value) { return '<div class="kpi"><span>' + label + '</span><b>' + value + '</b></div>'; }
    var plb = c.tx.plb || [];

    var html = '<div class="section"><h3>Remittance detail <span class="badge ' + statusTone(c) + '">' + esc(r.statusText) + '</span></h3>';
    html += '<div class="kpis">' + kpi('Billed', usd(c.totalCharge)) + (hasAllowed ? kpi('Allowed', usd(allowed)) : '') +
      kpi('Paid', usd(c.amountPaid)) + kpi('Patient responsibility', usd(r.patientResp)) + kpi('Other adjustments', usd(nonPR)) + '</div>';
    html += '<div class="meta">' +
      '<span>Payer <b>' + esc(c.payer.name) + '</b></span>' +
      '<span>Payer claim no. <b>' + esc(r.icn) + '</b></span>' +
      '<span>' + (pay.method === 'CHK' ? 'Check' : 'EFT / trace') + ' <b>' + esc(pay.trace) + '</b></span>' +
      '<span>Payment date <b>' + esc(fmtDate(pay.date)) + '</b></span>' +
      '<span>Payment total <b>' + usd(pay.amount) + '</b></span>' +
      (r.received ? '<span>Claim received <b>' + esc(fmtDate(r.received)) + '</b></span>' : '') +
      '</div>';

    html += '<div class="card"><table class="rem"><thead><tr><th>Service date</th><th>Procedure</th><th class="n">Billed</th><th class="n">Allowed</th><th class="n">Paid</th><th>Adjustments</th></tr></thead><tbody>';
    html += c.lines.map(function (l) {
      return '<tr><td>' + esc(fmtDate(l.from)) + '</td><td class="code">' + esc([l.code].concat(l.mods).join(' ')) + '</td>' +
        '<td class="n">' + usd(l.charge) + '</td><td class="n">' + (l.allowed === null ? '' : usd(l.allowed)) + '</td><td class="n">' + usd(l.paid) + '</td>' +
        '<td>' + (adjHtml(l.adjustments) || '') + (l.remarks.length ? '<span class="adj">Remarks: <b>' + esc(l.remarks.join(', ')) + '</b></span>' : '') + '</td></tr>';
    }).join('');
    if (r.adjustments.length || r.remarks.length) {
      html += '<tr><td colspan="5"><b>Claim-level adjustments</b></td><td>' + adjHtml(r.adjustments) +
        (r.remarks.length ? '<span class="adj">Remarks: <b>' + esc(r.remarks.join(', ')) + '</b></span>' : '') + '</td></tr>';
    }
    html += '</tbody></table></div>';

    if (plb.length) {
      html += '<div class="meta" style="margin-top:12px"><span>Provider-level adjustments on this payment (not tied to one claim): ' +
        plb.map(function (p) { return '<b>' + esc(p.reason) + (p.ref ? ' ' + esc(p.ref) : '') + ' ' + usd(p.amount) + '</b>'; }).join(', ') + '</span></div>';
    }
    return html + '</div>';
  }

  // ---------- CSV ----------

  function exportCsv() {
    var head = ['Source', 'Practice', 'Practice NPI', 'Payer', 'Patient', 'Member ID', 'Account No', 'Service Date', 'POS', 'Procedure', 'Modifiers', 'Units',
      'Charge', 'Allowed', 'Paid', 'Adjustments', 'Claim Status', 'Payer Claim No', 'Check/EFT No'];
    var rows = [head];
    state.data.claims.forEach(function (c) {
      c.lines.forEach(function (l) {
        rows.push([c.source, c.practice.name, c.practice.npi, c.payer.name, personName(c.patient), c.insured.memberId || c.patient.memberId, c.pcn,
          fmtDate(l.from), l.pos, l.code, l.mods.join(' '), l.units, l.charge, l.allowed, l.paid,
          l.adjustments.map(function (a) { return a.group + '-' + a.reason + ' ' + a.amount; }).join('; '),
          c.remit ? c.remit.statusText : '', c.remit ? c.remit.icn : '', c.remit ? c.remit.payment.trace : '']);
      });
    });
    var csv = rows.map(function (r) {
      return r.map(function (v) {
        v = v === null || v === undefined ? '' : String(v);
        if (/^[=+\-@]/.test(v) && isNaN(Number(v))) v = "'" + v;   // keep spreadsheets from treating text as a formula
        return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(',');
    }).join('\r\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = (state.fileName || 'claims').replace(/\.[^.]+$/, '') + '-lines.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ---------- events ----------

  function sample(kind) {
    if (kind === '837') load(window.EDI_SAMPLES.s837, 'sample-837P.edi (synthetic data)');
    else load(window.EDI_SAMPLES.s835, 'sample-835.edi (synthetic data)');
  }

  $('#btnOpen').addEventListener('click', function () { $('#file').click(); });
  $('#btn835').addEventListener('click', function () { sample('835'); });
  $('#btn837').addEventListener('click', function () { sample('837'); });
  $('#btnCsv').addEventListener('click', exportCsv);
  // Close file: drop every reference to the parsed claims so nothing stays in memory.
  $('#btnClose').addEventListener('click', function () {
    state.data = null; state.selected = null; state.filter = ''; state.fileName = '';
    $('#q').value = '';
    $('#tree').innerHTML = '';
    hideTip();
    renderEmpty();
  });
  $('#file').addEventListener('change', function (e) { readFile(e.target.files[0]); e.target.value = ''; });
  $('#q').addEventListener('input', function (e) { state.filter = e.target.value; renderTree(); });

  $('#tree').addEventListener('click', function (e) {
    var b = e.target.closest('.claim');
    if (!b) return;
    state.selected = Number(b.getAttribute('data-id'));
    renderTree();
    renderMain();
  });

  $('#main').addEventListener('click', function (e) {
    var n = e.target.closest('[data-npi]');
    if (n) { window.open(REGISTRY_PAGE + n.getAttribute('data-npi'), '_blank', 'noopener'); return; }
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'open') $('#file').click();
    else if (act === 's835') sample('835');
    else if (act === 's837') sample('837');
    else if (act === 'print') window.print();
  });

  // Hover / keyboard-focus details for boxes that carry more than the form shows.
  var tipEl = document.createElement('div');
  tipEl.id = 'tip';
  tipEl.setAttribute('role', 'tooltip');
  tipEl.hidden = true;
  document.body.appendChild(tipEl);
  var tipFor = null;

  // NPPES registry lookups go through the local server (serve.py), because the
  // registry does not accept calls made straight from a browser page.
  var canLookup = /^https?:$/.test(location.protocol);
  var nppesDone = {}, nppesPending = {};
  var REGISTRY_PAGE = 'https://npiregistry.cms.hhs.gov/provider-view/';

  function summarizeNppes(r) {
    var b = r.basic || {};
    var org = r.enumeration_type === 'NPI-2';
    var name = org ? b.organization_name
      : [b.first_name, b.middle_name, b.last_name].filter(Boolean).join(' ') + (b.credential ? ', ' + b.credential : '');
    var taxes = r.taxonomies || [];
    var tx = taxes.filter(function (x) { return x.primary; })[0] || taxes[0];
    return [
      ['Name', name],
      ['Status', b.status === 'A' ? 'Active' : (b.status ? 'Not active' : '')],
      ['Taxonomy', tx ? tx.code + (tx.desc ? ' · ' + tx.desc : '') : '']
    ].filter(function (p) { return p[1]; });
  }

  function lookupNpi(npi) {
    if (!nppesPending[npi]) {
      nppesPending[npi] = fetch('nppes?number=' + encodeURIComponent(npi))
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (j) { nppesDone[npi] = j.results && j.results[0] ? { rows: summarizeNppes(j.results[0]), active: (j.results[0].basic || {}).status === 'A' } : { none: true }; })
        .catch(function () { nppesDone[npi] = { error: true }; delete nppesPending[npi]; });
    }
    return nppesPending[npi];
  }

  // Medicare "Order and Referring" file: providers enrolled in Medicare (PECOS) who may order or refer.
  var cmsDone = {}, cmsPending = {};
  function lookupCms(npi) {
    if (!cmsPending[npi]) {
      cmsPending[npi] = fetch('cms?number=' + encodeURIComponent(npi))
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (rows) { cmsDone[npi] = rows && rows[0] ? { row: rows[0] } : { none: true }; })
        .catch(function () { cmsDone[npi] = { error: true }; delete cmsPending[npi]; });
    }
    return cmsPending[npi];
  }

  // --- Is the rendering provider enrolled in Medicare under the billing group? ---
  // CMS's reassignment file lists the groups each individual has reassigned Medicare billing to,
  // identified by the group's enrollment ID. The billing NPI's own enrollment IDs come from the
  // PECOS enrollment file, and the two are matched here. Both files are current snapshots:
  // they carry no start or end dates, so this cannot say what was true on the date of service.
  function cmsLookup(path, done, pending, npi) {
    if (!pending[npi]) {
      pending[npi] = fetch(path + '?number=' + encodeURIComponent(npi))
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (rows) { done[npi] = rows && rows.length ? { rows: rows } : { none: true }; })
        .catch(function () { done[npi] = { error: true }; delete pending[npi]; });
    }
    return pending[npi];
  }
  var enrollDone = {}, enrollPending = {}, reassignDone = {}, reassignPending = {};
  function lookupEnroll(npi) { return cmsLookup('pecos', enrollDone, enrollPending, npi); }
  function lookupReassign(npi) { return cmsLookup('reassign', reassignDone, reassignPending, npi); }

  // state: 'match' (reassigned to one of the billing NPI's enrollments), 'org' (same organization,
  // a different enrollment), 'other' (reassigned elsewhere only), 'none' (no reassignments),
  // 'nogroup' (billing NPI has no Medicare enrollment), 'error', or 'pending'.
  function groupMatch(rendNpi, billingNpi) {
    var r = reassignDone[rendNpi], g = enrollDone[billingNpi];
    if (!r || !g) return { state: 'pending', rows: [] };
    if (r.error || g.error) return { state: 'error', rows: [] };
    var rows = r.rows || [], ids = {}, pacs = {};
    (g.rows || []).forEach(function (x) { ids[x.ENRLMT_ID] = 1; pacs[x.PECOS_ASCT_CNTL_ID] = 1; });
    var state = g.none ? 'nogroup' : !rows.length ? 'none'
      : rows.some(function (x) { return ids[x['Group Enrollment ID']]; }) ? 'match'
      : rows.some(function (x) { return pacs[x['Group PAC ID']]; }) ? 'org' : 'other';
    return { state: state, rows: rows, ids: ids, pacs: pacs };
  }

  function fillGroupStatus(slot) {
    var rendNpi = slot.getAttribute('data-cms'), billingNpi = slot.getAttribute('data-billing');
    Promise.all([lookupReassign(rendNpi), lookupEnroll(billingNpi)]).then(function () {
      if (!document.body.contains(slot)) return;
      var label = {
        match: ['good', 'Enrolled under group'],
        org: ['warn', 'Enrolled under group, other enrollment'],
        other: ['bad', 'Not enrolled under group'],
        none: ['bad', 'Not enrolled under group'],
        nogroup: ['warn', 'Group not Medicare enrolled'],
        error: ['plain', 'Medicare reassignment not reachable']
      }[groupMatch(rendNpi, billingNpi).state];
      slot.innerHTML = label ? '<span class="badge ' + label[0] + '">' + label[1] + '</span>' : '';
    });
  }

  // Fills the status badges under the referring provider's name in box 17.
  function fillCmsStatus() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-cms]'), function (slot) {
      var npi = slot.getAttribute('data-cms');
      if (!canLookup) { slot.textContent = 'CMS registration check needs start.bat'; return; }
      slot.textContent = 'Checking CMS…';
      if (slot.getAttribute('data-kind') === 'group') { fillGroupStatus(slot); return; }
      Promise.all([lookupNpi(npi), lookupCms(npi)]).then(function () {
        if (!document.body.contains(slot)) return;
        var n = nppesDone[npi] || {}, m = cmsDone[npi] || {};
        function badge(tone, text) { return '<span class="badge ' + tone + '">' + text + '</span>'; }
        var html = '';
        if (n.error) html += badge('plain', 'NPPES not reachable');
        else if (n.none) html += badge('bad', 'NPI not found');
        else html += n.active ? badge('good', 'NPI active') : badge('warn', 'NPI not active');
        if (m.error) html += badge('plain', 'Medicare list not reachable');
        else if (m.none) html += badge('bad', 'Not Medicare enrolled');
        else html += m.row.PARTB === 'Y' ? badge('good', 'Medicare enrolled') : badge('warn', 'Medicare enrolled, not Part B');
        slot.innerHTML = html;
      });
    });
  }

  function tipRows(pairs) {
    return '<div>' + pairs.map(function (p) { return '<span>' + esc(p[0]) + '</span><b>' + esc(p[1]) + '</b>'; }).join('') + '</div>';
  }

  function showTip(el) {
    if (tipFor === el) return;
    tipFor = el;
    renderTip(el);
    var npi = el.getAttribute('data-npi');
    if (npi && canLookup && (!nppesDone[npi] || nppesDone[npi].error)) {
      lookupNpi(npi).then(function () { if (tipFor === el) renderTip(el); });
    }
    if (npi && canLookup && el.hasAttribute('data-oref') && (!cmsDone[npi] || cmsDone[npi].error)) {
      lookupCms(npi).then(function () { if (tipFor === el) renderTip(el); });
    }
    var grpSlot = el.hasAttribute('data-grp') ? el.querySelector('[data-billing]') : null;
    if (npi && canLookup && grpSlot) {
      Promise.all([lookupReassign(npi), lookupEnroll(grpSlot.getAttribute('data-billing'))]).then(function () { if (tipFor === el) renderTip(el); });
    }
  }

  function renderTip(el) {
    var html = '';
    var base = el.getAttribute('data-tip');
    if (base) {
      html += tipRows(base.split('\n').map(function (line) { var i = line.indexOf(': '); return [line.slice(0, i), line.slice(i + 2)]; }));
    }
    var npi = el.getAttribute('data-npi');
    if (npi) {
      var res = nppesDone[npi];
      html += '<h4>NPPES</h4>';
      if (!canLookup) html += '<p>Lookup needs start.bat.</p>';
      else if (!res) html += '<p>Looking up…</p>';
      else if (res.error) html += '<p>Not reachable.</p>';
      else if (res.none) html += '<p>NPI not found.</p>';
      else html += tipRows(res.rows);
    }
    var billingSlot = el.hasAttribute('data-grp') ? el.querySelector('[data-billing]') : null;
    if (npi && canLookup && billingSlot) {
      var gm = groupMatch(npi, billingSlot.getAttribute('data-billing'));
      html += '<h4>Medicare groups</h4>';
      if (gm.state === 'pending') html += '<p>Looking up…</p>';
      else if (gm.state === 'error') html += '<p>Not reachable.</p>';
      else if (!gm.rows.length) html += '<p>None on file.</p>';
      else {
        html += tipRows(gm.rows.slice(0, 5).map(function (x) {
          var ours = gm.ids[x['Group Enrollment ID']] || gm.pacs[x['Group PAC ID']];
          return [ours ? 'Billing group' : 'Other', x['Group Legal Business Name'] + (x['Group State Code'] ? ' (' + x['Group State Code'] + ')' : '')];
        }));
        if (gm.rows.length > 5) html += '<p>+' + (gm.rows.length - 5) + ' more</p>';
        var made = /^[A-Z](\d{8})/.exec(gm.rows[0]['Individual Enrollment ID'] || '');
        if (made) html += tipRows([['Enrollment created', fmtDate(made[1])]]);
      }
    }
    if (npi && canLookup && el.hasAttribute('data-oref')) {
      var m = cmsDone[npi];
      html += '<h4>Medicare order / refer</h4>';
      if (!m) html += '<p>Looking up…</p>';
      else if (m.error) html += '<p>Not reachable.</p>';
      else if (m.none) html += '<p>Not enrolled.</p>';
      else html += tipRows([['Part B', m.row.PARTB === 'Y' ? 'Yes' : 'No']]);
    }
    tipEl.innerHTML = html;
    tipEl.hidden = false;
    var r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    var x = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    var y = r.bottom + 6;
    if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 6);
    tipEl.style.left = x + 'px';
    tipEl.style.top = y + 'px';
  }
  function hideTip() { tipFor = null; tipEl.hidden = true; }

  $('#main').addEventListener('mouseover', function (e) {
    var el = e.target.closest('[data-tip],[data-npi]');
    if (el) showTip(el); else hideTip();
  });
  $('#main').addEventListener('mouseleave', hideTip);
  $('#main').addEventListener('focusin', function (e) {
    var el = e.target.closest('[data-tip],[data-npi]');
    if (el) showTip(el); else hideTip();
  });
  $('#main').addEventListener('focusout', hideTip);
  $('#main').addEventListener('scroll', hideTip);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideTip(); });

  var dragDepth = 0;
  window.addEventListener('dragenter', function (e) { e.preventDefault(); dragDepth++; document.body.classList.add('dragging'); });
  window.addEventListener('dragover', function (e) { e.preventDefault(); });
  window.addEventListener('dragleave', function () { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) document.body.classList.remove('dragging'); });
  window.addEventListener('drop', function (e) {
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('dragging');
    if (e.dataTransfer && e.dataTransfer.files.length) readFile(e.dataTransfer.files[0]);
  });

  // #sample835 / #sample837 in the URL opens a sample straight away (handy for demos).
  var m = /^#sample(835|837)(?:-(\d+))?$/.exec(location.hash);
  if (m) {
    sample(m[1]);
    if (m[2] && state.data && state.data.claims[Number(m[2])]) { state.selected = Number(m[2]); render(); }
  } else {
    renderEmpty();
  }
})();
