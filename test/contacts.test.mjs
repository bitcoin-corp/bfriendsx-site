// Phone contacts, with made-up people only. Numbers are from Ofcom's and the US's ranges for made-up use.
import test from 'node:test'; import assert from 'node:assert/strict';
import { contacts, dial, person, vcards } from '../lib/flick/contacts.js'; import { privateName } from '../lib/flick/private-name.js';
const card = (...l) => vcards(['BEGIN:VCARD', 'VERSION:3.0', ...l, 'END:VCARD'].join('\r\n'))[0];
const isSent = (p) => p.private ? 'A phone contact' : privateName(p.name, 'phone'); // as friends.js does it
test('the shapes iPhones, Androids and older phones write', () => {
  const v = vcards('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Holt;Ana;;;\r\nFN:Ana Holt\r\nORG:Tidewater Films;Crew\r\nitem1.TEL;type=CELL:+44 7700 900\r\n 123\r\nEMAIL;type=HOME:ana@example.com\r\nPHOTO;ENCODING=b:AAAA\r\n BBBB\r\nEND:VCARD\r\nBEGIN:VCARD\nVERSION:2.1\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller;Zo=\n=C3=AB;;;\nTEL;CELL:07700900456\nEND:VCARD\nBEGIN:VCARD\nFN:No Way To Reach\nEND:VCARD\nBEGIN:VCARD\nVERSION:4.0\nFN:Smith\\, Jo\nTEL;VALUE=uri:tel:+1-555-0100\nEND:VCARD\nBEGIN:VCARD\nORG:Corner\\; Garage;Till\nTEL:020 7946 0000\nEND:VCARD\n');
  assert.deepEqual(v.map((p) => [p.name, p.phone, p.email, p.company, p.person]), [['Ana Holt', '+44 7700 900123', 'ana@example.com', 'Tidewater Films', true], ['Zoë Müller', '07700900456', null, null, true], ['Smith, Jo', '+1-555-0100', null, null, true], ['Corner; Garage', '020 7946 0000', null, null, false]]);
  assert.ok(v.every((p) => isSent(p) === p.name));
});
test('a number or email never goes, whichever field it was saved in', () => {
  const tel = 'TEL:07700 900123', mail = 'EMAIL:ana@example.com';
  for (const l of [['FN:07700 900123', tel], ['N:07700 900123;;;;', tel], ['N:900123;07700;;;', tel], ['NICKNAME:07700 900123', tel], ['ORG:07700 900123', tel], ['ORG:Shop 07700 900123', tel], ['FN:+44 7700 900123', tel], ['FN:ana@example.com', mail], ['NICKNAME:ana@example.com', mail], ['ORG:ana@example.com', mail], ['FN:Ana (ana@example.com)', mail],
    [tel], [mail], ['FN:', 'N:;;;;', tel], ['FN:80012', 'TEL:80012'], ['FN:Taxi 80012', 'TEL:80012'], ['FN:900123', tel], ['FN:020 7946 0958', tel], ['FN:ana@localhost', 'EMAIL:ana@localhost'], ['FN:０７７００９００１２３', tel]]) {
    const p = card(...l);
    assert.equal(isSent(p), 'A phone contact', JSON.stringify(l)); assert.ok(p.phone || p.email);
  }
  // a second number saved as the name counts too
  assert.equal(isSent(card('FN:61234', 'TEL:07700 900123', 'TEL:61234')), 'A phone contact');
  // a good name keeps going, whatever else is on the card, and nothing else on the card is the name
  const p = card('FN:Ana Holt', 'NICKNAME:07700 900123', 'ORG:ana@example.com', tel, mail); assert.equal(isSent(p), 'Ana Holt');
  assert.equal(isSent(card('FN:Agent 007', tel)), 'Agent 007'); assert.equal(isSent(card('FN:Unit 4', 'TEL:020 7946 0004')), 'Unit 4');
});
test('the phone picker goes the same way', () => {
  const o = { nick: '', company: '' };
  assert.equal(isSent(person({ ...o, name: '', phones: ['07700 900123'], emails: [] })), 'A phone contact');
  assert.equal(isSent(person({ ...o, name: 'ana@example.com', phones: [], emails: ['ana@example.com'] })), 'A phone contact');
  assert.equal(person({ ...o, name: 'Ana Holt', phones: [], emails: [] }), null);
});
test('a family sharing a number stays two people', () => { const v = vcards('BEGIN:VCARD\nFN:Ana Holt\nTEL:020 7946 0000\nEND:VCARD\nBEGIN:VCARD\nFN:Ben Holt\nTEL:020 7946 0000\nEND:VCARD\n'); assert.notEqual(v[0].key, v[1].key); });
test('texts only go to a number read for certain', () => assert.deepEqual(['+44 (0)7700 900123', '020 7946 0000 ext. 12', '020 7946 0000x12', '+1-555-0100;ext=5', '1-800-FLOWERS', null].map(dial), ['+447700900123', '02079460000', '02079460000', '+15550100', null, null]));
test('cards sent in chats are not the person’s contacts', async () => {
  const f = (path) => ({ path, text: async () => 'BEGIN:VCARD\nFN:Ana Holt\nTEL:07700900123\nEND:VCARD' });
  assert.equal((await contacts([f('export/chats/chat_001/contact.vcf'), f('messages/inbox/a.vcf')])).length, 0); assert.equal((await contacts([f('Contacts.vcf'), f('x.csv')])).length, 1);
});
test('names written in a code are read first, or refused', () => {
  const b = (x, e = 'utf8') => Buffer.from(x, e).toString('base64'), tel = 'TEL:07700 900123';
  let p = card(`FN;ENCODING=b:${b('Zoë Müller')}`, tel); assert.deepEqual([p.name, isSent(p)], ['Zoë Müller', 'Zoë Müller']);
  p = card(`FN;CHARSET=ISO-8859-1;ENCODING=BASE64:${b('Zoë', 'latin1')}`, tel); assert.deepEqual([p.name, isSent(p)], ['Zoë', 'Zoë']);
  for (const l of [`FN;ENCODING=b:${b('sam@example.com')}`, `FN;ENCODING=BASE64:${b('07700 900123')}`, `N;ENCODING=b:${b('07700 900123')};;;;`, `NICKNAME;ENCODING=b:${b('sam@example')}`, 'FN;ENCODING=QUOTED-PRINTABLE:sam=40example=2Ecom', 'FN;ENCODING=b:!!not base64!!', 'FN;ENCODING=b://///w==', 'FN;CHARSET=made-up;ENCODING=QUOTED-PRINTABLE:Sam=E9', 'FN;ENCODING=8BIT-ODD:Sam']) assert.equal(isSent(card(l, tel)), 'A phone contact', l);
});
test('the front half of their own email counts, unless it’s only a first name', () => { assert.equal(isSent(card('FN:sam.jones82', 'EMAIL:sam.jones82@example.com')), 'A phone contact'); assert.equal(isSent(card('FN:Sam', 'EMAIL:sam@example.com')), 'Sam'); });
