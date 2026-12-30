// The Bluesky tile on /friends: its button, its box and its words. friends.js puts it there in two lines; without them the page has no Bluesky.
import { bluesky, handle } from '/lib/flick/bluesky.js';
import { icon } from '/networks.js';
const $ = (id) => document.getElementById(id);
export function blueskyTile({ add, say, people, bringing, found, first }) {
  $('tiles').insertAdjacentHTML('afterbegin', `<button type="button" class="tile" data-tile="bluesky" aria-expanded="false" aria-controls="t-bluesky">${icon('bluesky', 34)}Bluesky</button>
    <div class="open" id="t-bluesky" hidden><form id="sky"><label for="skyN">Type a Bluesky name to see who it follows. No file needed.</label><div><input id="skyN" placeholder="name.bsky.social" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off" aria-describedby="skyWhat skyS"><button class="btn btn-blue" id="skyGo">Ask Bluesky</button><button class="btn btn-ghost hidden" type="button" id="skyStop">Stop</button></div><p class="small" id="skyWhat">This asks Bluesky for that name’s public follows. Bluesky sees the name and this device’s network address. Your browser asks directly, not through us, and we don’t check whose name it is.</p><p id="skyS" role="status"></p></form></div>`);
  // asked only when the button is pressed
  let asking = null;
  $('skyStop').onclick = () => asking?.abort();
  $('sky').onsubmit = (e) => { e.preventDefault(); if (asking) return; if (handle($('skyN').value)) first(look); else look(); };
  const look = async () => {
    const who = handle($('skyN').value), s = $('skyS');
    if (!who) { s.textContent = 'That doesn’t look like a Bluesky name. They’re usually like name.bsky.social.'; $('skyN').focus(); return; }
    asking = new AbortController(); $('skyGo').disabled = true; $('skyStop').classList.remove('hidden'); s.textContent = 'Asking Bluesky…';
    try {
      const r = await bluesky(who, { stop: asking.signal, step: (n) => { s.textContent = `Found ${n.toLocaleString()} so far…`; } }), n = add(r.people);
      const how = { all: '', cap: ' That’s as many as we read in one go.', stopped: ' You stopped it there.', busy: ' Bluesky got busy, so there may be more.', down: ' The connection dropped, so there may be more.' }[r.end];
      const left = r.hidden ? ` ${people(r.hidden)} left out, because they ask not to be shown to visitors who aren’t signed in to Bluesky.` : '';
      s.textContent = '';
      if (r.people.length) { found(); say((n ? `${people(n)} added from ${who}’s follows.` : 'They’re all in your list already.') + how + left); }
      else s.textContent = r.end === 'stopped' ? 'Stopped. Nobody was added.' : `${who} follows nobody we can show.${left}`;
    } catch (x) { s.textContent = { none: `Bluesky has nothing for ${who}. Check the spelling.`, busy: 'Bluesky is getting too many asks just now. Try again in a few minutes.' }[x.message] ?? 'Couldn’t reach Bluesky. Check your connection and try again.'; }
    if (s.textContent && !bringing()) say(s.textContent); // they've gone to look at their list meanwhile
    asking = null; $('skyGo').disabled = false; $('skyStop').classList.add('hidden');
  };
}
