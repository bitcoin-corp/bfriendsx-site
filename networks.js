// How the other networks are shown on /friends. This is the one place to change it.
//   true:  each network's own icon beside its name (logos/)
//   false: names in colour, and no company's icon is loaded at all
export const ICONS = true;

export const NAME = { phone: 'Phone', bluesky: 'Bluesky', telegram: 'Telegram', x: 'X', facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', tiktok: 'TikTok', youtube: 'YouTube' };
const FILES = new Set(['phone', 'bluesky', 'telegram', 'x', 'facebook', 'instagram', 'linkedin']); // the rest are named in words
/** The icon to put beside a network's name, or nothing. Always with the name: on its own it says nothing to a screen reader. */
export const icon = (n, size = 26) => ICONS && FILES.has(n) ? `<img class="net" src="/logos/${n}.svg" width="${size}" height="${size}" alt="">` : '';
