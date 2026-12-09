// Peças comuns do tutor e da correção de erros.
const SB = 'https://xjdldgzndmpyzgvwowzt.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhqZGxkZ3puZG1weXpndndvd3p0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMzg2NjAsImV4cCI6MjExMTYxNDY2MH0.-rvH4YwWwJ3UWaAkgJqoPZQBYkw0Sz0NZUm2YcOHUQQ';
const MODELOS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash'];

// Confere o login e o acesso; devolve o nome (Julia/Marianne) ou null.
async function conferirAcesso(auth) {
  if (!auth || !auth.startsWith('Bearer ')) return { erro: 401 };
  try {
    const chk = await fetch(SB + '/rest/v1/planner_conteudo?id=eq.1&select=id', { headers: { apikey: ANON, Authorization: auth } });
    const rows = chk.ok ? await chk.json() : [];
    if (!Array.isArray(rows) || !rows.length) return { erro: 403 };
  } catch (e) { return { erro: 502 }; }
  let nome = '';
  try {
    const u = await fetch(SB + '/auth/v1/user', { headers: { apikey: ANON, Authorization: auth } });
    const uj = u.ok ? await u.json() : {};
    nome = { 'santosjuliajes@gmail.com': 'Julia', 'mariannerodrigues7988@gmail.com': 'Marianne' }[String(uj.email || '').toLowerCase()] || '';
  } catch (e) {}
  return { nome };
}

// Chama o Gemini (plano grátis), passando ao próximo modelo se um estiver fora ou no limite.
async function gemini(mensagens, extra) {
  const chave = process.env.GEMINI_API_KEY;
  if (!chave) return { erro: 'ia', detalhe: 'sem chave' };
  const lista = (process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []).concat(MODELOS);
  let ultimo = '', limite = false;
  for (const m of lista) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + chave },
        body: JSON.stringify(Object.assign({ model: m, max_tokens: 1200, temperature: 0.3, messages: mensagens }, extra || {}))
      });
      const j = await r.json().catch(() => ({}));
      const jj = Array.isArray(j) ? j[0] : j;
      if (r.ok) return { texto: (jj.choices && jj.choices[0] && jj.choices[0].message && jj.choices[0].message.content) || '', modelo: m };
      ultimo = r.status + ' ' + ((jj.error && (jj.error.message || jj.error.status)) || '');
      if (r.status === 429) { limite = true; continue; }
      if (r.status === 401 || r.status === 403) break;
    } catch (e) { ultimo = 'rede'; }
  }
  return { erro: limite ? 'limite' : 'ia', detalhe: ultimo };
}

function corpo(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b || {};
}

module.exports = { conferirAcesso, gemini, corpo };
