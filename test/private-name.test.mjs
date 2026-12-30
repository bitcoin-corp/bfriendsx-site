import test from 'node:test'; import assert from 'node:assert/strict'; import { privateName, holdsContact } from '../lib/flick/private-name.js';
test('numbers and emails used as names are never sent', () => {
  for (const n of ['+44 7700 900123', '07700900123', '(020) 7946-0958', 'Plumber 07700 900 123', '+1.202.555.0143', 'sam@example.com', 'Sam <sam@example.co.uk>', '٠٧٧٠٠٩٠٠١٢٣', '０７７００９００１２３', '07700\u200b900123', '9460958', '020–7946–0958', '020\u20107946\u20100958', '020\u20117946\u20110958', '020\u20127946\u20120958', '020\u22127946\u22120958', '0770\u00ad0900123', '020,7946,0958', '020|7946|0958', '0 7 7 0 0 9 0 0 1 2 3', '📞07700★900123', 'sam@exa\u00admple.com', 'sam＠example.com'])
    for (const w of ['telegram', 'phone', 'facebook', 'linkedin']) { const p = privateName(n, w); assert.match(p, /^A \w+ contact$/, n); assert.ok(!holdsContact(p)); }
});
test('real names stay', () => { for (const n of ['Ana Holt', 'José Núñez', 'June 2', 'Class of 2011', 'Kai 1984', '@ana_holt', 'Agent 007', '李小龙', 'Born 1984 2011']) assert.equal(privateName(n, 'facebook'), n === 'Born 1984 2011' ? 'A Facebook contact' : n); });
test('an X follow known only by its account number is still named', () => assert.equal(privateName('X user 123456789012', 'x'), 'X user 123456789012'));
