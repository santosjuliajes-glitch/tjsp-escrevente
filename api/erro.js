// Corrige uma questão errada e devolve o registro pronto para o Caderno de erros.
const { conferirAcesso, gemini, corpo } = require('./_comum');

const MATERIAS = ['Língua Portuguesa', 'Direito Penal', 'Direito Processual Penal', 'Direito Processual Civil', 'Direito Constitucional', 'Direito Administrativo', 'Normas da Corregedoria e Legislação Interna', 'Atualidades', 'Matemática e Raciocínio Lógico', 'Informática', 'Redação'];

const SISTEMA = `Você corrige questões erradas do concurso de Escrevente Técnico Judiciário do TJSP (banca VUNESP) e monta um registro curto para um caderno de erros.
Analise a questão (texto e/ou imagem), a alternativa que a aluna marcou e o gabarito, se informado. Se o gabarito não vier, determine a alternativa correta.
Regras:
- Extraia só o essencial para memorizar. Nada de aula, nada de transcrever comentário de professor.
- Compare a alternativa errada com a redação da lei e aponte a palavra trocada (prazos, quantidades, quóruns, "poderá" x "deverá", legitimados, competências, exceções, penas, "sempre", "somente", "vedado", "independentemente de").
- Em Português, Matemática, Raciocínio Lógico e Informática: a regra aplicada e onde o raciocínio falhou.
- Jurisprudência ou súmula só se for realmente pertinente.
- Compare institutos parecidos quando isso evitar o erro.
- NÃO invente artigo, redação, súmula ou tendência de banca. Se não tiver certeza da redação exata, use conferir=true e escreva "CONFERIR NA LEI" no campo.
- Use **negrito** nas palavras-chave. Frases curtas.
Responda APENAS com um JSON com estas chaves:
{"materia": uma de [${MATERIAS.join('; ')}],
 "tema": título curto do assunto,
 "tipo": "pegadinha" | "letra_da_lei" | "erro_recorrente",
 "gabarito": letra ou "Certo"/"Errado" da resposta correta,
 "dispositivo": lei e artigo (ou null),
 "letra_da_lei": trecho essencial da lei (ou null),
 "o_que_saber": o que memorizar (1 a 3 frases),
 "pegadinha": onde a banca pegou a aluna (ou null),
 "jurisprudencia": só se pertinente (ou null),
 "como_cobra": como a banca pode cobrar de novo (ou null),
 "tabela": {"colunas":[...],"linhas":[[...]]} só se um quadro comparativo ajudar (ou null),
 "fonte": banca/ano/cargo se aparecer na questão (ou null),
 "conferir": true/false,
 "questao": a própria questão transcrita fielmente, para a aluna refazer depois: {"enunciado": texto do enunciado, "alternativas": {"A": "...", "B": "...", ...} (ou {"C": "Certo", "E": "Errado"}), "correta": letra} — ou null se não der para transcrever}`;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ erro: 'metodo' }); return; }
  const acesso = await conferirAcesso(req.headers['authorization'] || '');
  if (acesso.erro) { res.status(acesso.erro).json({ erro: 'acesso' }); return; }
  const b = corpo(req);
  const texto = String(b.texto || '').slice(0, 6000);
  const imagem = typeof b.imagem === 'string' && /^data:image\/(png|jpe?g|webp);base64,/.test(b.imagem) && b.imagem.length < 4000000 ? b.imagem : null;
  if (!texto && !imagem) { res.status(400).json({ erro: 'vazio' }); return; }
  const pedido = 'QUESTÃO:\n' + (texto || '(ver imagem)') + '\n\nAlternativa que a aluna marcou: ' + (String(b.marcada || '').slice(0, 200) || 'não informada')
    + '\nGabarito informado: ' + (String(b.correta || '').slice(0, 200) || 'não informado')
    + (b.obs ? '\nObservação da aluna: ' + String(b.obs).slice(0, 1500) : '');
  const conteudo = imagem ? [{ type: 'text', text: pedido }, { type: 'image_url', image_url: { url: imagem } }] : pedido;
  const r = await gemini([{ role: 'system', content: SISTEMA }, { role: 'user', content: conteudo }], { response_format: { type: 'json_object' }, max_tokens: 2500 });
  if (r.erro) { res.status(r.erro === 'limite' ? 429 : 502).json({ erro: r.erro, detalhe: r.detalhe }); return; }
  let reg;
  try { reg = JSON.parse(String(r.texto).replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { res.status(502).json({ erro: 'formato' }); return; }
  if (MATERIAS.indexOf(reg.materia) < 0) reg.materia = 'Atualidades';
  if (['pegadinha', 'letra_da_lei', 'erro_recorrente'].indexOf(reg.tipo) < 0) reg.tipo = 'pegadinha';
  if (!reg.tema) reg.tema = 'Questão sem tema';
  res.status(200).json({ registro: reg, pessoa: acesso.nome, modelo: r.modelo });
};
