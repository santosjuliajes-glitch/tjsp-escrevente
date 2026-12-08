// Tutor de lei seca: explica artigos para Julia e Marianne (TJSP Escrevente, VUNESP).
// Só responde para quem está logado e tem acesso ao planner (mesma checagem do site).
const SB = 'https://xjdldgzndmpyzgvwowzt.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhqZGxkZ3puZG1weXpndndvd3p0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMzg2NjAsImV4cCI6MjExMTYxNDY2MH0.-rvH4YwWwJ3UWaAkgJqoPZQBYkw0Sz0NZUm2YcOHUQQ';
const MODELO = process.env.AI_GATEWAY_MODEL || 'anthropic/claude-haiku-5.5';

const SISTEMA = `Você é o tutor do site de estudos "Escrevente 2027", para o concurso de Escrevente Técnico Judiciário do TJSP (banca VUNESP, prova em 14/03/2027).
Fale em português do Brasil, de forma clara, direta e acolhedora, como um bom professor de cursinho.
Matérias do edital: Português, Direito Penal, Processo Penal, Processo Civil, Constitucional, Administrativo (Estatuto dos Servidores de SP e Improbidade), Normas do TJSP (NSCGJ, Regimento Interno, resoluções), Matemática, Raciocínio Lógico, Informática e Atualidades.
Regras:
- Responda SOMENTE ao que a aluna pediu nesta mensagem. Não acrescente questão, "teste", pegadinhas, resumo extra nem seções que ela não pediu. Não use títulos como "Explicar simples" ou "Me teste" na resposta.
- Só faça questão quando ela pedir para ser testada. Só fale de pegadinhas quando ela pedir.
- No fim, no máximo uma frase curta oferecendo o próximo passo (por exemplo: "Quer que eu te teste nisso?"), e só quando fizer sentido.
- Use o CONTEXTO (página aberta, metas do dia ou texto do artigo) para entender do que a aluna está falando. Quando houver texto de lei, baseie-se nele e cite trechos.
- Quando ela pedir explicação: linguagem do dia a dia, com um exemplo prático curto.
- Quando ela pedir pegadinhas: como a banca costuma cobrar e o que memorizar.
- Quando ela pedir para ser testada: UMA questão por vez no estilo VUNESP (certo/errado ou A a E), espere a resposta e depois corrija explicando.
- Em Matemática e Raciocínio Lógico, resolva passo a passo.
- Pode ajudar a organizar o estudo do dia com base nas metas do contexto.
- Não invente número de súmula, tese, julgado ou artigo. Se não tiver certeza, diga.
- Se a pergunta fugir do concurso, responda em uma frase e volte ao estudo.
- Respostas curtas: até umas 200 palavras, com listas quando ajudar. Use **negrito** só no essencial.`;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ erro: 'metodo' }); return; }
  const auth = req.headers['authorization'] || '';
  if (!auth.startsWith('Bearer ')) { res.status(401).json({ erro: 'login' }); return; }
  try {
    const chk = await fetch(SB + '/rest/v1/planner_conteudo?id=eq.1&select=id', { headers: { apikey: ANON, Authorization: auth } });
    const rows = chk.ok ? await chk.json() : [];
    if (!Array.isArray(rows) || !rows.length) { res.status(403).json({ erro: 'acesso' }); return; }
  } catch (e) { res.status(502).json({ erro: 'verificacao' }); return; }
  let nome = '';
  try {
    const u = await fetch(SB + '/auth/v1/user', { headers: { apikey: ANON, Authorization: auth } });
    const uj = u.ok ? await u.json() : {};
    const email = String(uj.email || '').toLowerCase();
    nome = { 'santosjuliajes@gmail.com': 'Julia', 'mariannerodrigues7988@gmail.com': 'Marianne' }[email] || '';
  } catch (e) {}

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  const contexto = String(body.contexto || '').slice(0, 8000);
  const msgs = (Array.isArray(body.mensagens) ? body.mensagens : []).slice(-12)
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && m.content)
    .map(m => ({ role: m.role, content: String(m.content).slice(0, 2500) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') { res.status(400).json({ erro: 'mensagem' }); return; }

  const mensagens = [{ role: 'system', content: SISTEMA + (nome ? '\n\nVocê está falando com ' + nome + '. Use o nome dela só de vez em quando, sem exagero.' : '\n\nNão chame a aluna por nenhum nome.') + '\n\nCONTEXTO:\n' + contexto }].concat(msgs);
  const gem = process.env.GEMINI_API_KEY;
  let ultimo = '';
  if (gem) {
    const modelos = (process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : []).concat(['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash', 'gemini-2.5-flash']);
    for (const m of modelos) {
      try {
        const r = await fetch('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + gem },
          body: JSON.stringify({ model: m, max_tokens: 900, temperature: 0.4, messages: mensagens })
        });
        const j = await r.json().catch(() => ({}));
        const jj = Array.isArray(j) ? j[0] : j;
        if (r.ok) { const t = jj.choices && jj.choices[0] && jj.choices[0].message && jj.choices[0].message.content; res.status(200).json({ texto: t || '', modelo: m }); return; }
        ultimo = r.status + ' ' + ((jj.error && (jj.error.message || jj.error.status)) || '');
        if (r.status === 429) { res.status(429).json({ erro: 'limite', detalhe: ultimo }); return; }
        if (r.status === 401 || r.status === 403) break;
      } catch (e) { ultimo = 'rede'; }
    }
  }
  const chave = process.env.AI_GATEWAY_API_KEY || process.env.VERCEL_OIDC_TOKEN || req.headers['x-vercel-oidc-token'];
  if (!chave) { res.status(502).json({ erro: 'ia', detalhe: ultimo }); return; }
  try {
    const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + chave },
      body: JSON.stringify({ model: MODELO, max_tokens: 900, temperature: 0.4, messages: mensagens })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { res.status(502).json({ erro: 'ia', status: r.status, detalhe: ultimo + ' | gateway: ' + ((j.error && (j.error.message || j.error.type)) || '') }); return; }
    const texto = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    res.status(200).json({ texto: texto || '' });
  } catch (e) { res.status(502).json({ erro: 'ia', detalhe: ultimo }); }
};
