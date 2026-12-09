// Cria uma questão nova, no estilo VUNESP, a partir de um registro do caderno de erros.
const { conferirAcesso, gemini, corpo } = require('./_comum');

const SISTEMA = `Você cria questões de revisão para o concurso de Escrevente Técnico Judiciário do TJSP (banca VUNESP).
Recebe um registro do caderno de erros da aluna (tema, dispositivo, letra da lei, o que saber, pegadinha) e cria UMA questão inédita de múltipla escolha, alternativas A a E, cobrando exatamente o ponto em que ela errou, com a mesma pegadinha.
Regras: apenas uma alternativa correta; distratores plausíveis no estilo VUNESP (troca de prazo, de "poderá"/"deverá", de sujeito, exceção); baseie-se só no conteúdo do registro, sem inventar artigo ou redação; enunciado curto.
Responda APENAS com JSON: {"enunciado": "...", "alternativas": {"A": "...", "B": "...", "C": "...", "D": "...", "E": "..."}, "correta": "letra", "explicacao": "por que a correta está certa e onde está a pegadinha, em até 3 frases, com **negrito** no essencial"}`;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ erro: 'metodo' }); return; }
  const acesso = await conferirAcesso(req.headers['authorization'] || '');
  if (acesso.erro) { res.status(acesso.erro).json({ erro: 'acesso' }); return; }
  const r0 = corpo(req).registro || {};
  const campos = ['materia', 'tema', 'dispositivo', 'letra_da_lei', 'o_que_saber', 'pegadinha', 'como_cobra'];
  const txt = campos.filter(k => r0[k]).map(k => k + ': ' + String(r0[k]).slice(0, 1200)).join('\n');
  if (!txt) { res.status(400).json({ erro: 'vazio' }); return; }
  const r = await gemini([{ role: 'system', content: SISTEMA }, { role: 'user', content: 'REGISTRO:\n' + txt }], { response_format: { type: 'json_object' }, max_tokens: 1200, temperature: 0.7 });
  if (r.erro) { res.status(r.erro === 'limite' ? 429 : 502).json({ erro: r.erro }); return; }
  let q;
  try { q = JSON.parse(String(r.texto).replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { res.status(502).json({ erro: 'formato' }); return; }
  if (!q.enunciado || !q.alternativas || !q.correta || !q.alternativas[q.correta]) { res.status(502).json({ erro: 'formato' }); return; }
  res.status(200).json({ questao: q });
};
