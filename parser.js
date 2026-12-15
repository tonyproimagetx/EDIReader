/*
 * X12 EDI parser for 835 (remittance) and 837P (professional claim) files.
 * Produces one normalized Claim per claim so both file types can be rendered
 * in the same CMS-1500 (HCFA) layout.
 *
 * Structure:
 *   Segment              one EDI segment, with element / composite accessors
 *   Tokenizer            detects the delimiters and splits a file into Segments
 *   Entity               a person or organization (patient, payer, provider...)
 *   ServiceLine          one line of box 24
 *   Claim                one claim, in the shape the UI renders
 *   TransactionParser    base class: walks segments, dispatching to on<ID>() methods
 *     Remittance835Parser
 *     Claim837Parser
 *   X12Document          reads the ISA/GS/ST envelope and runs the right parser
 *
 * Works in the browser (window.EDI) and in Node (module.exports).
 * Usage: EDI.parse(text) -> { claims, transactions, interchanges, warnings, ... }
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EDI = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function toNumber(value) {
    if (value === undefined || value === null || value === '') return null;
    const n = parseFloat(value);
    return isNaN(n) ? null : n;
  }

  // ---------------------------------------------------------------- Segment

  class Segment {
    constructor(raw, elementSeparator) {
      this.raw = raw;
      this.elements = raw.split(elementSeparator);
    }

    get id() { return this.elements[0]; }
    get length() { return this.elements.length; }

    /** Element at position i (1-based, as in the X12 guides), or '' when absent. */
    el(i) { return this.elements[i] || ''; }

    /** Element i as a number, or null when absent / not numeric. */
    num(i) { return toNumber(this.elements[i]); }

    /** Element i split into its composite parts. */
    parts(i, componentSeparator) { return this.el(i).split(componentSeparator); }

    /** Telephone number from a PER segment's qualifier / value pairs. */
    phone() {
      for (let k = 3; k + 1 < this.length; k += 2) {
        if (this.elements[k] === 'TE') return this.elements[k + 1];
      }
      return '';
    }

    /** Date or date range from a DTP segment. */
    dateRange() {
      const value = this.el(3);
      if (this.el(2) === 'RD8') {
        const p = value.split('-');
        return { from: p[0] || '', to: p[1] || p[0] || '' };
      }
      return { from: value, to: value };
    }

    /** Adjustments from a CAS segment: up to six reason / amount / quantity triples. */
    adjustments() {
      const list = [];
      for (let k = 2; k < this.length; k += 3) {
        if (!this.elements[k]) continue;
        list.push({ group: this.el(1), reason: this.elements[k], amount: this.num(k + 1) || 0, qty: this.el(k + 2) });
      }
      return list;
    }
  }

  // -------------------------------------------------------------- Tokenizer

  class Tokenizer {
    /**
     * Reads the delimiters from the ISA header and splits the text into Segments.
     * The element separator is the 4th character; ISA16 is the component separator
     * and the character after it is the segment terminator.
     */
    static tokenize(text) {
      text = String(text || '').replace(/^﻿/, '');
      const start = text.indexOf('ISA');
      if (start < 0) throw new Error('No ISA header found. This does not look like an X12 EDI file.');

      const element = text.charAt(start + 3);
      let idx = start + 3;
      for (let n = 1; n < 16; n++) {
        idx = text.indexOf(element, idx + 1);
        if (idx < 0) throw new Error('The ISA header is incomplete, so the delimiters could not be detected.');
      }
      const component = text.charAt(idx + 1);
      let segment = text.charAt(idx + 2);
      if (segment === '\r' || segment === '\n' || segment === '') segment = '\n';

      const segments = [];
      text.slice(start).split(segment).forEach((raw) => {
        raw = raw.replace(/[\r\n]+/g, '').replace(/^\s+/, '');
        if (raw) segments.push(new Segment(raw, element));
      });
      return { segments, delimiters: { element, component, segment } };
    }
  }

  // ------------------------------------------------------------ Data model

  class Entity {
    constructor() {
      this.name = ''; this.last = ''; this.first = ''; this.middle = ''; this.suffix = '';
      this.isPerson = false;
      this.npi = ''; this.id = ''; this.idQual = ''; this.memberId = '';
      this.taxId = ''; this.taxIdType = ''; this.otherId = ''; this.otherIdQual = ''; this.taxonomy = '';
      this.addr1 = ''; this.addr2 = ''; this.city = ''; this.state = ''; this.zip = ''; this.phone = '';
      this.dob = ''; this.sex = '';
    }

    static fromNM1(seg) { return new Entity().readNM1(seg); }

    /** NM1: name and primary identifier. */
    readNM1(seg) {
      this.isPerson = seg.el(2) === '1';
      this.last = seg.el(3);
      this.first = seg.el(4);
      this.middle = seg.el(5);
      this.suffix = seg.el(7);
      this.name = this.isPerson
        ? [this.last, [this.first, this.middle].filter(Boolean).join(' ')].filter(Boolean).join(', ')
        : this.last;
      this.idQual = seg.el(8);
      this.id = seg.el(9);
      if (this.idQual === 'XX') this.npi = this.id;
      return this;
    }

    /** NM1 for a patient or insured: the identifier is the member ID. */
    readMemberNM1(seg) {
      this.readNM1(seg);
      this.memberId = this.id;
      return this;
    }

    /** N3: street address. */
    readN3(seg) { this.addr1 = seg.el(1); this.addr2 = seg.el(2); }

    /** N4: city, state, ZIP. */
    readN4(seg) { this.city = seg.el(1); this.state = seg.el(2); this.zip = seg.el(3); }

    /** DMG: date of birth and sex. */
    readDMG(seg) { this.dob = seg.el(2); this.sex = seg.el(3); }

    /** Secondary provider identifier from a REF segment. */
    setOtherId(seg) { this.otherId = seg.el(2); this.otherIdQual = seg.el(1); }
  }

  class ServiceLine {
    constructor() {
      this.from = ''; this.to = ''; this.pos = ''; this.emg = '';
      this.qual = ''; this.code = ''; this.mods = []; this.desc = '';
      this.dxPtr = []; this.charge = null; this.units = null; this.unitType = ''; this.epsdt = '';
      this.renderingNpi = ''; this.controlNo = ''; this.note = '';
      this.paid = null; this.allowed = null; this.adjustments = []; this.remarks = [];   // 835 only
    }

    /** Procedure composite, e.g. HC:99213:25 -> qualifier, code, up to four modifiers. */
    setProcedure(parts) {
      this.qual = parts[0] || '';
      this.code = parts[1] || '';
      this.mods = parts.slice(2, 6).filter(Boolean);
    }
  }

  class Claim {
    constructor(source) {
      this.source = source;               // '835' or '837P'
      this.practice = new Entity();
      this.payer = new Entity();
      this.patient = new Entity();
      this.insured = new Entity();
      this.relationship = '';             // self | spouse | child | other | ''
      this.filingIndicator = '';
      this.group = ''; this.planName = ''; this.payerSeq = '';
      this.pcn = ''; this.totalCharge = null; this.amountPaid = null;
      this.pos = ''; this.frequency = '';
      this.dx = []; this.icdInd = '';
      this.priorAuth = ''; this.origRef = ''; this.note = '';
      this.acceptAssign = ''; this.benefitsAssigned = ''; this.releaseInfo = ''; this.providerSig = '';
      this.related = null;                // {employment, auto, other, state}, 837 only
      this.dates = {};
      this.referring = null; this.rendering = null; this.facility = null; this.otherInsured = null;
      this.lines = [];
      this.remit = null;                  // 835 only
      this.raw = [];                      // the claim's own segments
      this.wrapBefore = [];               // enclosing segments ahead of the claim, from ST down to its loop
      this.wrapAfter = [];                // enclosing segments after it, up to SE
    }
  }

  // ------------------------------------------------------ TransactionParser

  /**
   * Walks the segments of one ST...SE transaction set. For each segment it calls the
   * subclass method named on<SegmentID> (onNM1, onCLP, ...) if one exists; segments
   * without a handler are ignored.
   */
  class TransactionParser {
    constructor(segments, componentSeparator, envelope) {
      this.segments = segments;
      this.componentSeparator = componentSeparator;
      this.envelope = envelope;
      this.claim = null;    // claim currently being read
      this.line = null;     // service line currently being read
    }

    parse() {
      for (const seg of this.segments) {
        this.track(seg);
        if (this.claim && this.belongsToClaim(seg.id)) this.claim.raw.push(seg.raw);
        const handler = this['on' + seg.id];
        if (typeof handler === 'function') handler.call(this, seg);
      }
      this.finish();
      return this.tx;
    }

    /** Whether a segment is kept in the current claim's raw-segment list. */
    belongsToClaim(/* id */) { return true; }

    /** Called for every segment before its handler: subclasses use it to record the segments that enclose each claim. */
    track(/* seg */) {}

    /** Hook for work that needs the whole transaction to have been read. */
    finish() {}

    parts(seg, i) { return seg.parts(i, this.componentSeparator); }
  }

  // ---------------------------------------------------- Remittance835Parser

  const CLP_STATUS = {
    '1': 'Processed as primary', '2': 'Processed as secondary', '3': 'Processed as tertiary',
    '4': 'Denied', '19': 'Processed as primary, forwarded', '20': 'Processed as secondary, forwarded',
    '21': 'Processed as tertiary, forwarded', '22': 'Reversal of previous payment',
    '23': 'Not our claim, forwarded', '25': 'Predetermination pricing only'
  };

  class Remittance835Parser extends TransactionParser {
    constructor(segments, componentSeparator, envelope) {
      super(segments, componentSeparator, envelope);
      this.tx = {
        type: '835', control: segments[0].el(2), envelope,
        payment: { amount: null, method: '', date: '', trace: '', handling: '', productionDate: '' },
        payer: new Entity(), payee: new Entity(), claims: [], plb: []
      };
      this.party = null;                  // payer or payee currently being read (header N1 loop)
      this.hasInsuredLoop = new Set();    // claims that carried a separate NM1*IL
      this.header = [];                   // raw ST ... payer / payee segments, ahead of the first LX
      this.lxGroup = null;                // raw LX (and TS3 / TS2) segments the current claims sit under
      this.plbRaw = [];
      this.trailer = '';
    }

    belongsToClaim(id) { return id !== 'CLP' && id !== 'PLB' && id !== 'SE' && id !== 'LX'; }

    get inHeader() { return !this.claim; }

    track(seg) {
      if (seg.id === 'SE') this.trailer = seg.raw;
      else if (seg.id === 'PLB') this.plbRaw.push(seg.raw);
      else if (seg.id === 'LX') this.lxGroup = [seg.raw];
      else if (seg.id !== 'CLP' && !this.claim) (this.lxGroup || this.header).push(seg.raw);
    }

    /** LX starts a new header-number group, which ends the previous claim. */
    onLX() { this.claim = null; this.line = null; }

    // --- payment header

    onBPR(seg) {
      const p = this.tx.payment;
      p.handling = seg.el(1);
      p.amount = seg.num(2);
      p.method = seg.el(4);
      p.date = seg.el(16);
    }

    onTRN(seg) { this.tx.payment.trace = seg.el(2); }

    onN1(seg) {
      this.party = seg.el(1) === 'PR' ? this.tx.payer : seg.el(1) === 'PE' ? this.tx.payee : null;
      if (!this.party) return;
      this.party.name = seg.el(2);
      if (seg.el(3) === 'XX') this.party.npi = seg.el(4);
      else if (seg.el(3) === 'FI') this.party.taxId = seg.el(4);
      else if (seg.el(4)) this.party.id = seg.el(4);
    }

    onN3(seg) { if (this.inHeader && this.party) this.party.readN3(seg); }
    onN4(seg) { if (this.inHeader && this.party) this.party.readN4(seg); }
    onPER(seg) { if (this.inHeader && this.party && !this.party.phone) this.party.phone = seg.phone(); }

    // --- segments that mean different things at header, claim and line level

    onREF(seg) {
      const qualifier = seg.el(1);
      if (this.inHeader) {
        if (!this.party) return;
        if (qualifier === 'TJ') this.party.taxId = seg.el(2);
        else if (qualifier === '2U') this.party.id = seg.el(2);
        else if (!this.party.otherId) this.party.setOtherId(seg);
      } else if (this.line) {
        if (qualifier === '6R') this.line.controlNo = seg.el(2);
      } else {
        if (qualifier === '1L' || qualifier === '6P' || qualifier === 'IG') this.claim.group = seg.el(2);
        else if (qualifier === 'F8') this.claim.origRef = seg.el(2);
        else if (qualifier === 'G1') this.claim.priorAuth = seg.el(2);
      }
    }

    onDTM(seg) {
      const qualifier = seg.el(1), date = seg.el(2);
      if (this.inHeader) {
        if (qualifier === '405') this.tx.payment.productionDate = date;
      } else if (this.line) {
        if (qualifier === '472') { this.line.from = date; this.line.to = date; }
        else if (qualifier === '150') this.line.from = date;
        else if (qualifier === '151') this.line.to = date;
      } else {
        if (qualifier === '232') this.claim.dates.stmtFrom = date;
        else if (qualifier === '233') this.claim.dates.stmtTo = date;
        else if (qualifier === '050') this.claim.remit.received = date;
      }
    }

    // --- claim loop

    onCLP(seg) {
      const claim = new Claim('835');
      claim.raw.push(seg.raw);
      claim.wrapBefore = this.header.concat(this.lxGroup || []);
      claim.practice = this.tx.payee;
      claim.payer = this.tx.payer;
      claim.pcn = seg.el(1);
      claim.totalCharge = seg.num(3);
      claim.amountPaid = seg.num(4);
      claim.filingIndicator = seg.el(6);
      claim.pos = seg.el(8);
      claim.frequency = seg.el(9);
      claim.remit = {
        status: seg.el(2), statusText: CLP_STATUS[seg.el(2)] || ('Status ' + (seg.el(2) || '?')),
        patientResp: seg.num(5) || 0, icn: seg.el(7),
        adjustments: [], remarks: [], received: '',
        payment: this.tx.payment
      };
      this.claim = claim;
      this.line = null;
      this.tx.claims.push(claim);
    }

    onCAS(seg) {
      if (this.line) this.line.adjustments.push(...seg.adjustments());
      else if (this.claim) this.claim.remit.adjustments.push(...seg.adjustments());
    }

    onNM1(seg) {
      if (!this.claim) return;
      const role = seg.el(1);
      if (role === 'QC') this.claim.patient.readMemberNM1(seg);
      else if (role === 'IL') { this.claim.insured.readMemberNM1(seg); this.hasInsuredLoop.add(this.claim); }
      else if (role === '82') this.claim.rendering = Entity.fromNM1(seg);
    }

    onMOA(seg) {
      if (!this.claim) return;
      for (let i = 3; i <= 7; i++) if (seg.el(i)) this.claim.remit.remarks.push(seg.el(i));
    }

    // --- service line loop

    onSVC(seg) {
      if (!this.claim) return;
      const line = new ServiceLine();
      line.setProcedure(this.parts(seg, 1));
      line.charge = seg.num(2);
      line.paid = seg.num(3);
      line.units = seg.num(5);
      if (line.units === null) line.units = 1;
      line.pos = this.claim.pos;
      this.line = line;
      this.claim.lines.push(line);
    }

    onAMT(seg) { if (this.line && seg.el(1) === 'B6') this.line.allowed = seg.num(2); }
    onLQ(seg) { if (this.line && seg.el(2)) this.line.remarks.push(seg.el(2)); }

    // --- provider-level adjustments (after the last claim)

    onPLB(seg) {
      this.claim = null;
      this.line = null;
      for (let k = 3; k < seg.length; k += 2) {
        if (!seg.el(k)) continue;
        const reason = this.parts(seg, k);
        this.tx.plb.push({ provider: seg.el(1), fiscal: seg.el(2), reason: reason[0] || '', ref: reason[1] || '', amount: seg.num(k + 1) || 0 });
      }
    }

    finish() {
      for (const claim of this.tx.claims) {
        claim.wrapAfter = this.plbRaw.concat(this.trailer ? [this.trailer] : []);
        // No separate insured loop means the patient is the subscriber.
        if (!this.hasInsuredLoop.has(claim)) { claim.insured = claim.patient; claim.relationship = 'self'; }
        // Lines without their own date fall back to the claim statement dates.
        for (const line of claim.lines) {
          if (!line.from) { line.from = claim.dates.stmtFrom || ''; line.to = claim.dates.stmtTo || line.from; }
          if (!line.to) line.to = line.from;
        }
      }
    }
  }

  // -------------------------------------------------------- Claim837Parser

  const RELATIONSHIP = { '18': 'self', '01': 'spouse', '19': 'child' };
  const DIAGNOSIS_QUALIFIERS = { ABK: '0', ABF: '0', BK: '9', BF: '9' };   // value = ICD indicator
  const PROVIDER_ID_QUALIFIERS = new Set(['0B', '1G', 'G2', 'LU']);
  const ONSET_DATES = new Set(['431', '484']);
  const OTHER_DATES = new Set(['454', '304', '453', '439', '455', '471', '444']);

  /** Subscriber loop (2000B): the insured person, their payer, and the SBR details. */
  class Subscriber {
    constructor() {
      this.person = new Entity();
      this.payer = new Entity();
      this.sbr = {};
    }
  }

  class Claim837Parser extends TransactionParser {
    constructor(segments, componentSeparator, envelope) {
      super(segments, componentSeparator, envelope);
      this.tx = { type: '837', control: segments[0].el(2), envelope, created: '', submitter: new Entity(), receiver: new Entity(), claims: [] };
      this.billing = new Entity();   // billing provider for the current HL*20 loop
      this.subscriber = null;        // current HL*22 loop
      this.patient = null;           // current HL*23 loop ({person, rel}); null when the subscriber is the patient
      this.current = null;           // entity that following N3 / N4 / DMG / REF / PRV segments describe
      this.inOtherPayer = false;     // inside loop 2320 (other subscriber / other payer)
      this.header = [];              // raw ST, BHT, submitter and receiver segments
      this.loops = { billing: [], subscriber: [], patient: [] };   // raw segments of the HL loops enclosing the claim
      this.loopTarget = null;        // which of those lists the next non-claim segment belongs to
      this.trailer = '';
    }

    track(seg) {
      if (seg.id === 'SE') { this.trailer = seg.raw; return; }
      if (seg.id === 'HL') {
        const level = seg.el(3);
        if (level === '20') this.loops = { billing: [seg.raw], subscriber: [], patient: [] };
        else if (level === '22') { this.loops.subscriber = [seg.raw]; this.loops.patient = []; }
        else if (level === '23') this.loops.patient = [seg.raw];
        this.loopTarget = level === '20' ? this.loops.billing : level === '22' ? this.loops.subscriber : level === '23' ? this.loops.patient : [];
        return;
      }
      if (seg.id === 'CLM' || this.claim) return;
      (this.loopTarget || this.header).push(seg.raw);
    }

    belongsToClaim(id) { return id !== 'HL' && id !== 'CLM' && id !== 'SE'; }

    ensureSubscriber() {
      if (!this.subscriber) this.subscriber = new Subscriber();
      return this.subscriber;
    }

    /** BHT: the date the claim batch was created, shown as the billed date. */
    onBHT(seg) { this.tx.created = seg.el(4); }

    // --- hierarchy

    onHL(seg) {
      this.claim = null; this.line = null; this.current = null; this.inOtherPayer = false;
      const level = seg.el(3);
      if (level === '20') { this.billing = new Entity(); this.subscriber = null; this.patient = null; }
      else if (level === '22') { this.subscriber = new Subscriber(); this.patient = null; }
      else if (level === '23') { this.patient = { person: new Entity(), rel: '' }; }
    }

    onPRV(seg) {
      if (!this.claim && seg.el(1) === 'BI') this.billing.taxonomy = seg.el(3);
      else if (this.claim && this.current) this.current.taxonomy = seg.el(3);
    }

    onSBR(seg) {
      if (this.claim) {
        // An SBR after the CLM starts loop 2320: another insurance on the claim.
        this.inOtherPayer = true;
        this.current = null;
        this.claim.otherInsured = { person: new Entity(), payer: new Entity(), seq: seg.el(1), group: seg.el(3), planName: seg.el(4) };
      } else {
        this.ensureSubscriber().sbr = { seq: seg.el(1), rel: seg.el(2), group: seg.el(3), planName: seg.el(4), filing: seg.el(9) };
      }
    }

    onPAT(seg) { if (this.patient && !this.claim) this.patient.rel = seg.el(1); }

    // --- names

    onNM1(seg) {
      if (!this.claim) this.readHeaderName(seg);
      else if (this.line) this.readLineName(seg);
      else if (this.inOtherPayer) this.readOtherPayerName(seg);
      else this.readClaimName(seg);
    }

    readHeaderName(seg) {
      const role = seg.el(1);
      this.current = null;
      if (role === '85') this.current = this.billing.readNM1(seg);
      else if (role === 'IL') this.current = this.ensureSubscriber().person.readMemberNM1(seg);
      else if (role === 'PR') this.current = this.ensureSubscriber().payer.readNM1(seg);
      else if (role === 'QC' && this.patient) this.current = this.patient.person.readNM1(seg);
      else if (role === '41') this.tx.submitter.readNM1(seg);
      else if (role === '40') this.tx.receiver.readNM1(seg);
    }

    readLineName(seg) {
      if (seg.el(1) === '82') this.line.renderingNpi = seg.el(8) === 'XX' ? seg.el(9) : '';
      this.current = null;
    }

    readOtherPayerName(seg) {
      const role = seg.el(1), other = this.claim.otherInsured;
      this.current = null;
      if (role === 'IL') this.current = other.person.readMemberNM1(seg);
      else if (role === 'PR') this.current = other.payer.readNM1(seg);
    }

    readClaimName(seg) {
      const role = seg.el(1);
      this.current = null;
      if (role === 'DN' || role === 'P3') {
        this.claim.referring = Entity.fromNM1(seg);
        this.claim.referring.role = role;
        this.current = this.claim.referring;
      } else if (role === '82') {
        this.current = this.claim.rendering = Entity.fromNM1(seg);
      } else if (role === '77') {
        this.current = this.claim.facility = Entity.fromNM1(seg);
      }
    }

    // --- details of whichever entity was named last

    onN3(seg) { if (this.current) this.current.readN3(seg); }
    onN4(seg) { if (this.current) this.current.readN4(seg); }
    onDMG(seg) { if (this.current) this.current.readDMG(seg); }
    onPER(seg) { if (this.current === this.billing && !this.billing.phone) this.billing.phone = seg.phone(); }

    onREF(seg) {
      const qualifier = seg.el(1);
      if (!this.claim) {
        if (this.current !== this.billing) return;
        if (qualifier === 'EI') { this.billing.taxId = seg.el(2); this.billing.taxIdType = 'EIN'; }
        else if (qualifier === 'SY') { this.billing.taxId = seg.el(2); this.billing.taxIdType = 'SSN'; }
        else if (PROVIDER_ID_QUALIFIERS.has(qualifier)) this.billing.setOtherId(seg);
      } else if (this.line) {
        if (qualifier === '6R') this.line.controlNo = seg.el(2);
      } else if (!this.inOtherPayer) {
        if (this.current && PROVIDER_ID_QUALIFIERS.has(qualifier)) this.current.setOtherId(seg);
        else if (qualifier === 'G1') this.claim.priorAuth = seg.el(2);
        else if (qualifier === 'F8') this.claim.origRef = seg.el(2);
        else if (qualifier === '9F' && !this.claim.priorAuth) this.claim.priorAuth = seg.el(2);
      }
    }

    // --- claim loop

    onCLM(seg) {
      const place = this.parts(seg, 5);          // place of service : qualifier : frequency
      const related = this.parts(seg, 11);       // related causes ... : state
      const causes = related.slice(0, 3);
      const subscriber = this.ensureSubscriber();
      const claim = new Claim('837P');
      claim.raw.push(seg.raw);
      claim.wrapBefore = this.header.concat(this.loops.billing, this.loops.subscriber, this.loops.patient);
      claim.practice = this.billing;
      claim.payer = subscriber.payer;
      claim.insured = subscriber.person;
      claim.patient = this.patient ? this.patient.person : subscriber.person;
      claim.relationship = this.patient ? (RELATIONSHIP[this.patient.rel] || (this.patient.rel ? 'other' : '')) : 'self';
      claim.filingIndicator = subscriber.sbr.filing || '';
      claim.group = subscriber.sbr.group || '';
      claim.planName = subscriber.sbr.planName || '';
      claim.payerSeq = subscriber.sbr.seq || '';
      claim.pcn = seg.el(1);
      claim.totalCharge = seg.num(2);
      claim.pos = place[0] || '';
      claim.frequency = place[2] || '';
      claim.providerSig = seg.el(6);
      claim.acceptAssign = seg.el(7);
      claim.benefitsAssigned = seg.el(8);
      claim.releaseInfo = seg.el(9);
      claim.related = {
        employment: causes.includes('EM'),
        auto: causes.includes('AA'),
        other: causes.includes('OA'),
        state: related[3] || ''
      };
      this.claim = claim;
      this.line = null; this.current = null; this.inOtherPayer = false;
      this.tx.claims.push(claim);
    }

    onDTP(seg) {
      if (!this.claim || this.inOtherPayer) return;
      const qualifier = seg.el(1), range = seg.dateRange();
      if (this.line) {
        if (qualifier === '472') { this.line.from = range.from; this.line.to = range.to; }
        return;
      }
      const dates = this.claim.dates;
      if (ONSET_DATES.has(qualifier)) { dates.onset = range.from; dates.onsetQual = qualifier; }
      else if (OTHER_DATES.has(qualifier)) { if (!dates.other) { dates.other = range.from; dates.otherQual = qualifier; } }
      else if (qualifier === '297' || qualifier === '360') dates.workFrom = range.from;
      else if (qualifier === '296' || qualifier === '361') dates.workTo = range.from;
      else if (qualifier === '435') dates.admit = range.from;
      else if (qualifier === '096') dates.discharge = range.from;
    }

    onHI(seg) {
      if (!this.claim) return;
      for (let i = 1; i < seg.length; i++) {
        const dx = this.parts(seg, i);
        if (DIAGNOSIS_QUALIFIERS[dx[0]] && dx[1]) {
          this.claim.dx.push(dx[1]);
          this.claim.icdInd = DIAGNOSIS_QUALIFIERS[dx[0]];
        }
      }
    }

    onNTE(seg) {
      if (!this.claim) return;
      if (this.line) this.line.note = seg.el(2);
      else this.claim.note = seg.el(2);
    }

    onAMT(seg) {
      if (this.claim && !this.line && !this.inOtherPayer && seg.el(1) === 'F5') this.claim.amountPaid = seg.num(2);
    }

    finish() {
      for (const claim of this.tx.claims) claim.wrapAfter = this.trailer ? [this.trailer] : [];
    }

    // --- service line loop

    onLX() { this.inOtherPayer = false; this.current = null; this.line = null; }

    onSV1(seg) {
      if (!this.claim) return;
      const line = new ServiceLine();
      const procedure = this.parts(seg, 1);
      line.setProcedure(procedure);
      line.desc = procedure[6] || '';
      line.charge = seg.num(2);
      line.unitType = seg.el(3);
      line.units = seg.num(4);
      line.pos = seg.el(5) || this.claim.pos;
      line.dxPtr = this.parts(seg, 7).filter(Boolean);
      line.emg = seg.el(9) === 'Y' ? 'Y' : '';
      line.epsdt = seg.el(11) === 'Y' ? 'Y' : '';
      this.line = line;
      this.claim.lines.push(line);
    }
  }

  // ------------------------------------------------------------ X12Document

  const ENVELOPE_END = new Set(['SE', 'ST', 'GE', 'IEA']);

  class X12Document {
    constructor(text) {
      const tokens = Tokenizer.tokenize(text);
      this.segments = tokens.segments;
      this.delimiters = tokens.delimiters;
    }

    /** Reads every transaction set in the file and returns the combined result. */
    parse() {
      const segs = this.segments;
      const result = {
        delimiters: this.delimiters,
        segmentCount: segs.length,
        interchanges: [], transactions: [], claims: [], warnings: []
      };
      let isa = null, gs = null;

      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        if (seg.id === 'ISA') {
          isa = { raw: seg.raw, trailer: '', sender: seg.el(6).trim(), receiver: seg.el(8).trim(), date: seg.el(9), control: seg.el(13), usage: seg.el(15) };
          result.interchanges.push(isa);
        } else if (seg.id === 'GS') {
          gs = { raw: seg.raw, trailer: '', func: seg.el(1), sender: seg.el(2), receiver: seg.el(3), date: seg.el(4), version: seg.el(8) };
        } else if (seg.id === 'GE') {
          if (gs) gs.trailer = seg.raw;
        } else if (seg.id === 'IEA') {
          if (isa) isa.trailer = seg.raw;
        } else if (seg.id === 'ST') {
          let end = i + 1;
          while (end < segs.length && !ENVELOPE_END.has(segs[end].id)) end++;
          const closed = end < segs.length && segs[end].id === 'SE';
          const body = segs.slice(i, closed ? end + 1 : end);

          const tx = this.parseTransaction(body, { isa, gs }, result.warnings);
          if (!closed) result.warnings.push('Transaction ' + seg.el(2) + ' has no SE trailer. The file may be truncated.');
          if (tx) {
            result.transactions.push(tx);
            for (const claim of tx.claims) {
              claim.id = result.claims.length;
              claim.tx = tx;
              result.claims.push(claim);
            }
          }
          i = closed ? end : end - 1;
        }
      }
      if (!result.transactions.length) result.warnings.push('No 835 or 837 transaction sets were found in this file.');
      return result;
    }

    /** Picks the parser for one ST...SE body. Returns null for unsupported transaction sets. */
    parseTransaction(body, envelope, warnings) {
      const st = body[0], type = st.el(1), control = st.el(2);
      const component = this.delimiters.component;
      if (type === '835') return new Remittance835Parser(body, component, envelope).parse();
      if (type === '837') {
        const version = st.el(3) || (envelope.gs && envelope.gs.version) || '';
        if (version && version.indexOf('X222') < 0) {
          warnings.push('Transaction ' + control + ' is an 837 but not the professional (837P) version (' + version + '). Service lines may be incomplete.');
        }
        return new Claim837Parser(body, component, envelope).parse();
      }
      warnings.push('Skipped transaction set ' + type + ' (control ' + control + '). Only 835 and 837P are supported.');
      return null;
    }
  }

  return {
    parse: (text) => new X12Document(text).parse(),
    tokenize: (text) => Tokenizer.tokenize(text),
    X12Document, Tokenizer, Segment, Entity, ServiceLine, Claim,
    TransactionParser, Remittance835Parser, Claim837Parser
  };
});
