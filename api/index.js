// Vercel sends every /api and /media request here.
export default async function (req, res) {
  if (!process.env.CTRL_SHEET_URL || (process.env.CTRL_SECRET || '').length < 20) {
    res.writeHead(503, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ error: 'Add CTRL_SHEET_URL and CTRL_SECRET in Vercel, then redeploy' }));
  }
  const { default: handle } = await import('../server.js');
  return handle(req, res);
}
