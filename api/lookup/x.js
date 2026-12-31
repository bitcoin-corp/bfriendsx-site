// This address isn't used any more. The friends page checks numbers at /api/onb, signed in.
export default function handler(_req, res) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(410).json({ error: 'This isn’t used any more.' });
}
