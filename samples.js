/*
 * Synthetic sample files. Every name, ID and number here is made up.
 * The 837P and the 835 describe the same five claims across two practices,
 * so the claim as billed can be compared with the claim as paid.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.EDI_SAMPLES = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function pad(v, n) { return (v + '               ').slice(0, n); }

  function tx(type, ctrl, body) {
    var st = 'ST*' + type + '*' + ctrl + (type === '837' ? '*005010X222A1' : '');
    var segs = [st].concat(body);
    segs.push('SE*' + (segs.length + 1) + '*' + ctrl);
    return segs;
  }

  function envelope(func, version, sender, receiver, icn, txs) {
    var segs = [
      'ISA*00*          *00*          *ZZ*' + pad(sender, 15) + '*ZZ*' + pad(receiver, 15) + '*261210*0930*^*00501*' + icn + '*0*P*:',
      'GS*' + func + '*' + sender + '*' + receiver + '*20261210*0930*1*X*' + version
    ];
    txs.forEach(function (t) { segs = segs.concat(t); });
    segs.push('GE*' + txs.length + '*1');
    segs.push('IEA*1*' + icn);
    return segs.join('~\n') + '~\n';
  }

  // ---------------- 835 ----------------

  var remit1 = tx('835', '0001', [
    'BPR*I*408*C*ACH*CCP*01*021000021*DA*123456789*1311234567**01*044000037*DA*987654321*20261210',
    'TRN*1*EFT20261210001*1311234567',
    'DTM*405*20261208',
    'N1*PR*BUCKEYE HEALTH PLAN',
    'N3*PO BOX 1000',
    'N4*CLEVELAND*OH*44101',
    'REF*2U*60054',
    'PER*BL*PROVIDER SERVICES*TE*8005550199',
    'N1*PE*RIVERBEND FAMILY MEDICINE*XX*1234567893',
    'N3*400 RIVERBEND PKWY*SUITE 210',
    'N4*COLUMBUS*OH*432150000',
    'REF*TJ*311234567',
    'LX*1',
    'CLP*RFM-10021*1*250*168*20*12*2026330001234*11*1',
    'NM1*QC*1*DOE*JANE*A***MI*W123456789',
    'NM1*82*1*HARTWELL*ELENA****XX*1456789012',
    'REF*1L*GRP88421',
    'DTM*232*20261102',
    'DTM*050*20261115',
    'SVC*HC:99214*200*130**1',
    'DTM*472*20261102',
    'CAS*CO*45*50',
    'CAS*PR*3*20',
    'REF*6R*L1',
    'AMT*B6*150',
    'SVC*HC:85025*50*38**1',
    'DTM*472*20261102',
    'CAS*CO*45*12',
    'AMT*B6*38',
    'CLP*RFM-10022*4*180*0*0*12*2026330001235*11*1',
    'NM1*QC*1*SAMPLE*ROBERT',
    'NM1*IL*1*SAMPLE*MARIA****MI*W987654321',
    'NM1*82*1*HARTWELL*ELENA****XX*1456789012',
    'DTM*232*20261103',
    'DTM*050*20261116',
    'SVC*HC:99213*180*0**1',
    'DTM*472*20261103',
    'CAS*CO*29*180',
    'CLP*RFM-10023*1*400*240*60*12*2026330001236*11*1',
    'NM1*QC*1*TESTER*ALAN*J***MI*W555000111',
    'NM1*82*1*OKAFOR*DANIEL****XX*1567890123',
    'REF*1L*GRP30077',
    'DTM*232*20261104',
    'DTM*050*20261116',
    'SVC*HC:99215:25*300*180**1',
    'DTM*472*20261104',
    'CAS*CO*45*75',
    'CAS*PR*2*45',
    'AMT*B6*225',
    'SVC*HC:93000*100*60**1',
    'DTM*472*20261104',
    'CAS*CO*45*25',
    'CAS*PR*2*15',
    'AMT*B6*75'
  ]);

  var remit2 = tx('835', '0002', [
    'BPR*I*1025*C*CHK************20261211',
    'TRN*1*0004417852*1840001111',
    'DTM*405*20261209',
    'N1*PR*ROCKY MOUNTAIN CARE',
    'N3*1700 SUMMIT BLVD',
    'N4*DENVER*CO*80202',
    'REF*2U*84120',
    'N1*PE*SUMMIT ORTHOPEDIC ASSOCIATES*XX*1987654321',
    'N3*2500 ALPINE WAY',
    'N4*DENVER*CO*80210',
    'REF*TJ*479876543',
    'LX*1',
    'CLP*SOA-5501*1*1200*760*190*12*88120045501*24*1',
    'NM1*QC*1*EXAMPLE*LINDA****MI*R445566778',
    'NM1*82*1*VANCE*THEODORE****XX*1789012345',
    'DTM*232*20261105',
    'DTM*233*20261110',
    'DTM*050*20261118',
    'SVC*HC:29881:RT*1000*640**1',
    'DTM*472*20261110',
    'CAS*CO*45*200',
    'CAS*PR*1*100**2*60',
    'AMT*B6*800',
    'SVC*HC:99203:57*200*120**1',
    'DTM*472*20261105',
    'CAS*CO*45*50',
    'CAS*PR*2*30',
    'AMT*B6*150',
    'CLP*SOA-5502*1*350*262.5*0*12*88120045502*11*1',
    'NM1*QC*1*PLACEHOLDER*MARCUS****MI*R998877665',
    'NM1*82*1*VANCE*THEODORE****XX*1789012345',
    'DTM*232*20261112',
    'DTM*050*20261119',
    'SVC*HC:73721:LT*350*262.5**1',
    'DTM*472*20261112',
    'CAS*CO*45*87.5',
    'AMT*B6*262.5',
    'PLB*1987654321*20261231*L6:INT-88120045501*-2.5'
  ]);

  // ---------------- 837P ----------------

  var claims1 = tx('837', '0001', [
    'BHT*0019*00*BATCH20261106*20261106*0930*CH',
    'NM1*41*2*RIVERBEND FAMILY MEDICINE*****46*RFM001',
    'PER*IC*BILLING OFFICE*TE*6145550100',
    'NM1*40*2*CLEARINGHOUSE ONE*****46*CH0001',

    'HL*1**20*1',
    'PRV*BI*PXC*207Q00000X',
    'NM1*85*2*RIVERBEND FAMILY MEDICINE*****XX*1234567893',
    'N3*400 RIVERBEND PKWY*SUITE 210',
    'N4*COLUMBUS*OH*432150000',
    'REF*EI*311234567',
    'PER*IC*BILLING OFFICE*TE*6145550100',

    'HL*2*1*22*0',
    'SBR*P*18*GRP88421*ACME MANUFACTURING*****CI',
    'NM1*IL*1*DOE*JANE*A***MI*W123456789',
    'N3*12 MAPLE ST',
    'N4*COLUMBUS*OH*43201',
    'DMG*D8*19850412*F',
    'NM1*PR*2*BUCKEYE HEALTH PLAN*****PI*60054',
    'N3*PO BOX 1000',
    'N4*CLEVELAND*OH*44101',
    'CLM*RFM-10021*250***11:B:1*Y*A*Y*Y',
    'DTP*431*D8*20261028',
    'REF*G1*AUTH778812',
    'HI*ABK:E119*ABF:I10',
    'NM1*DN*1*REFERRER*PAT****XX*1112223334',
    'NM1*82*1*HARTWELL*ELENA****XX*1456789012',
    'PRV*PE*PXC*207Q00000X',
    'LX*1',
    'SV1*HC:99214*200*UN*1***1:2',
    'DTP*472*D8*20261102',
    'REF*6R*L1',
    'LX*2',
    'SV1*HC:85025*50*UN*1***1',
    'DTP*472*D8*20261102',

    'HL*3*1*22*1',
    'SBR*P**GRP55110*NORTHSIDE SCHOOLS*****CI',
    'NM1*IL*1*SAMPLE*MARIA****MI*W987654321',
    'N3*88 OAK AVE',
    'N4*DUBLIN*OH*43017',
    'DMG*D8*19880730*F',
    'NM1*PR*2*BUCKEYE HEALTH PLAN*****PI*60054',
    'N3*PO BOX 1000',
    'N4*CLEVELAND*OH*44101',
    'HL*4*3*23*0',
    'PAT*19',
    'NM1*QC*1*SAMPLE*ROBERT',
    'N3*88 OAK AVE',
    'N4*DUBLIN*OH*43017',
    'DMG*D8*20150609*M',
    'CLM*RFM-10022*180***11:B:1*Y*A*Y*Y',
    'HI*ABK:J029',
    'NM1*82*1*HARTWELL*ELENA****XX*1456789012',
    'LX*1',
    'SV1*HC:99213*180*UN*1***1',
    'DTP*472*D8*20261103',

    'HL*5*1*22*0',
    'SBR*P*18*GRP30077*LAKESHORE LOGISTICS*****CI',
    'NM1*IL*1*TESTER*ALAN*J***MI*W555000111',
    'N3*501 BIRCH LN*APT 4',
    'N4*WESTERVILLE*OH*43081',
    'DMG*D8*19610221*M',
    'NM1*PR*2*BUCKEYE HEALTH PLAN*****PI*60054',
    'N3*PO BOX 1000',
    'N4*CLEVELAND*OH*44101',
    'CLM*RFM-10023*400***11:B:1*Y*A*Y*Y',
    'HI*ABK:I10*ABF:R079',
    'NM1*82*1*OKAFOR*DANIEL****XX*1567890123',
    'LX*1',
    'SV1*HC:99215:25*300*UN*1***1:2',
    'DTP*472*D8*20261104',
    'LX*2',
    'SV1*HC:93000*100*UN*1***2',
    'DTP*472*D8*20261104',

    'HL*6**20*1',
    'PRV*BI*PXC*207X00000X',
    'NM1*85*2*SUMMIT ORTHOPEDIC ASSOCIATES*****XX*1987654321',
    'N3*2500 ALPINE WAY',
    'N4*DENVER*CO*80210',
    'REF*EI*479876543',
    'PER*IC*PATIENT ACCOUNTS*TE*3035550142',

    'HL*7*6*22*0',
    'SBR*P*18*GRP71200*FRONT RANGE CREDIT UNION*****CI',
    'NM1*IL*1*EXAMPLE*LINDA****MI*R445566778',
    'N3*77 ASPEN CT',
    'N4*LAKEWOOD*CO*80226',
    'DMG*D8*19740915*F',
    'NM1*PR*2*ROCKY MOUNTAIN CARE*****PI*84120',
    'N3*1700 SUMMIT BLVD',
    'N4*DENVER*CO*80202',
    'CLM*SOA-5501*1200***24:B:1*Y*A*Y*Y**AA:::CO',
    'DTP*439*D8*20261020',
    'DTP*431*D8*20261020',
    'REF*G1*PA0099812',
    'HI*ABK:S83241A*ABF:M23221',
    'NM1*82*1*VANCE*THEODORE****XX*1789012345',
    'NM1*77*2*SUMMIT SURGERY CENTER*****XX*1678901234',
    'N3*2510 ALPINE WAY',
    'N4*DENVER*CO*80210',
    'LX*1',
    'SV1*HC:29881:RT*1000*UN*1***1:2',
    'DTP*472*D8*20261110',
    'LX*2',
    'SV1*HC:99203:57*200*UN*1*11**1',
    'DTP*472*D8*20261105',

    'HL*8*6*22*0',
    'SBR*P*18*GRP64410*HIGH PLAINS FREIGHT*****CI',
    'NM1*IL*1*PLACEHOLDER*MARCUS****MI*R998877665',
    'N3*9 COLUMBINE RD',
    'N4*AURORA*CO*80012',
    'DMG*D8*19900303*M',
    'NM1*PR*2*ROCKY MOUNTAIN CARE*****PI*84120',
    'N3*1700 SUMMIT BLVD',
    'N4*DENVER*CO*80202',
    'CLM*SOA-5502*350***11:B:1*Y*A*Y*Y',
    'HI*ABK:M25562',
    'NM1*82*1*VANCE*THEODORE****XX*1789012345',
    'SBR*S*01*GRP2200*MOUNTAIN MUTUAL PPO*****CI',
    'OI***Y***Y',
    'NM1*IL*1*PLACEHOLDER*DENISE****MI*S55512345',
    'NM1*PR*2*MOUNTAIN MUTUAL*****PI*77001',
    'LX*1',
    'SV1*HC:73721:LT*350*UN*1***1',
    'DTP*472*D8*20261112'
  ]);

  return {
    s835: envelope('HP', '005010X221A1', 'PAYERGATEWAY', 'CLEARHOUSE01', '000000101', [remit1, remit2]),
    s837: envelope('HC', '005010X222A1', 'CLEARHOUSE01', 'PAYERGATEWAY', '000000201', [claims1])
  };
});
