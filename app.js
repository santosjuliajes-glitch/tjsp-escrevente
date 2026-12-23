(function(){
  var SB = 'https://xjdldgzndmpyzgvwowzt.supabase.co';
  var ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhqZGxkZ3puZG1weXpndndvd3p0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMzg2NjAsImV4cCI6MjExMTYxNDY2MH0.-rvH4YwWwJ3UWaAkgJqoPZQBYkw0Sz0NZUm2YcOHUQQ';
  var KEY = 'tjsp-escrevente-diario-v1';
  var SKEY = 'tjsp-sessao-v1';
  var TJ = window.__tj = {};

  function $(id){ return document.getElementById(id); }
  function mostrar(id){ ['carregando','telaLogin','telaPrimeiro'].forEach(function(t){ var e=$(t); if(e) e.classList.toggle('hide', t!==id); }); }
  function msg(id, txt, cls){ var e=$(id); e.textContent = txt||''; e.className = 'msg ' + (cls||''); }

  function lerSessao(){ try { return JSON.parse(localStorage.getItem(SKEY)); } catch(e){ return null; } }
  function guardarSessao(s){
    var sess = { access_token: s.access_token, refresh_token: s.refresh_token,
      expires_at: s.expires_at || (Math.floor(Date.now()/1000) + (s.expires_in||3600)),
      email: (s.user && s.user.email) || (TJ.sessao && TJ.sessao.email) || '',
      uid: (s.user && s.user.id) || (TJ.sessao && TJ.sessao.uid) || '' };
    TJ.sessao = sess;
    try { localStorage.setItem(SKEY, JSON.stringify(sess)); } catch(e){}
    return sess;
  }

  function auth(path, body){
    return fetch(SB + '/auth/v1/' + path, { method:'POST', headers:{ 'apikey':ANON, 'Content-Type':'application/json' }, body: JSON.stringify(body) })
      .then(function(r){ return r.json().then(function(j){ if(!r.ok) throw j; return j; }); });
  }

  var renovando = null;
  function token(){
    var s = TJ.sessao;
    if(!s) return Promise.reject(new Error('sem sessão'));
    if(s.expires_at - 90 > Date.now()/1000) return Promise.resolve(s.access_token);
    if(!renovando){
      renovando = auth('token?grant_type=refresh_token', { refresh_token: s.refresh_token })
        .then(function(j){ renovando = null; return guardarSessao(j).access_token; },
              function(e){ renovando = null; throw e; });
    }
    return renovando;
  }

  function rest(path, opts){
    opts = opts || {};
    return token().then(function(t){
      var h = { 'apikey':ANON, 'Authorization':'Bearer ' + t, 'Content-Type':'application/json' };
      if(opts.prefer) h['Prefer'] = opts.prefer;
      return fetch(SB + '/rest/v1/' + path, { method: opts.method||'GET', headers:h, body: opts.body, keepalive: !!opts.keepalive });
    }).then(function(r){ if(!r.ok) return r.text().then(function(t){ throw new Error(r.status + ' ' + t); }); return r.text().then(function(t){ return t ? JSON.parse(t) : null; }); });
  }

  function gunzipB64(b64){
    var bin = atob(b64), u = new Uint8Array(bin.length);
    for(var i=0;i<bin.length;i++) u[i] = bin.charCodeAt(i);
    var ds = new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(ds).text();
  }

  // ---------- sincronização ----------
  var pendente = null, timer = null, ultimoSync = null, enviando = false;
  function status(txt, cor){
    ['tjNuvem','tjNuvemM'].forEach(function(id){ var e = document.getElementById(id); if(e){ e.textContent = txt || ''; e.style.color = cor || ''; } });
  }
  // ---------- mesclagem (nenhum dado de um aparelho apaga o de outro) ----------
  function ehObj(x){ return x && typeof x === 'object' && !Array.isArray(x); }
  function mesclar(a, b){
    if(ehObj(a) && ehObj(b)){
      var o = {}; Object.keys(a).forEach(function(k){ o[k] = a[k]; });
      Object.keys(b).forEach(function(k){ o[k] = (k in a) ? mesclar(a[k], b[k]) : b[k]; });
      return o;
    }
    if(Array.isArray(a) && Array.isArray(b)){
      var vistos = {}, out = [];
      a.concat(b).forEach(function(x){ var c = JSON.stringify(x); if(!vistos[c]){ vistos[c] = 1; out.push(x); } });
      return out;
    }
    if(b === undefined || b === null || b === '') return a;
    return b;
  }
  function mesclarProgresso(nuvem, local){
    var S = mesclar(nuvem || {}, local || {});
    var M = S.m || {}, Mn = (nuvem || {}).m || {}, Ml = (local || {}).m || {};
    Object.keys(M).forEach(function(id){
      var o = M[id], n = Mn[id] || {}, l = Ml[id] || {};
      if(n.done || l.done){ o.done = true; o.at = o.at || n.at || l.at; }
      if(Array.isArray(o.log)){
        var semData = o.log.filter(function(r){ return !r.t; });
        if(semData.length > 1) o.log = [semData.sort(function(x, y){ return (y.a + y.e) - (x.a + x.e); })[0]].concat(o.log.filter(function(r){ return r.t; }));
        o.log.sort(function(x, y){ return (x.t || '') < (y.t || '') ? -1 : 1; });
        var A = 0, E = 0, B = 0; o.log.forEach(function(r){ A += +r.a || 0; E += +r.e || 0; B += +r.b || 0; });
        o.a = String(A); o.e = String(E); o.b = B ? String(B) : undefined;
      } else {
        ['a','e','b'].forEach(function(k){ var x = Math.max(+n[k] || 0, +l[k] || 0); if(x) o[k] = String(x); });
      }
    });
    return S;
  }
  function enviar(keepalive){
    if(!pendente || enviando) return;
    var dados = pendente; pendente = null; enviando = true;
    var agora = new Date().toISOString();
    status('Salvando…');
    var conferir = keepalive ? Promise.resolve(null) : rest('progresso?select=atualizado_em,dados').catch(function(){ return null; });
    conferir.then(function(rows){
      var nv = rows && rows[0];
      if(nv && ultimoSync && new Date(nv.atualizado_em) > new Date(ultimoSync)){
        dados = mesclarProgresso(nv.dados, dados);
        try { localStorage.setItem(KEY, JSON.stringify(dados)); } catch(e){}
        TJ.mesclou = true;
      }
      return rest('progresso?on_conflict=user_id', { method:'POST', prefer:'resolution=merge-duplicates,return=minimal', keepalive: keepalive,
        body: JSON.stringify({ user_id: TJ.sessao.uid, dados: dados, atualizado_em: agora }) });
    })
      .then(function(){ enviando = false; ultimoSync = agora; try { localStorage.setItem('tjsp-dono', TJ.sessao.uid); localStorage.removeItem('tjsp-pendente'); } catch(e){} if(TJ.mesclou){ TJ.mesclou = false; if(typeof render === 'function' && TJ.aberto && !document.querySelector('#view input:focus, #view textarea:focus')) try { render(); } catch(e){} } if(pendente){ status('Salvando…'); enviar(); } else { status('Salvo'); setTimeout(function(){ if(!pendente && !enviando) status(''); }, 2000); } })
      .catch(function(){ enviando = false; if(!pendente) pendente = dados; status('Sem conexão — salvo neste aparelho', '#b91c1c'); clearTimeout(timer); timer = setTimeout(function(){ enviar(); }, 15000); });
  }
  window.__nuvem = function(S){
    try { localStorage.setItem('tjsp-pendente', '1'); localStorage.setItem('tjsp-dono', TJ.sessao && TJ.sessao.uid || ''); } catch(e){}
    try { pendente = JSON.parse(JSON.stringify(S)); } catch(e){ return; }
    status('Salvando…');
    clearTimeout(timer); timer = setTimeout(function(){ enviar(); }, 1200);
  };
  window.addEventListener('pagehide', function(){ if(TJ.aberto){ clearTimeout(timer); enviar(true); } });
  window.addEventListener('visibilitychange', function(){
    if(!TJ.aberto) return;
    if(document.visibilityState === 'hidden'){ clearTimeout(timer); enviar(true); return; }
    // voltou para a aba: se outro aparelho salvou depois, recarrega com os dados novos
    if(pendente || enviando) return;
    rest('progresso?select=atualizado_em,dados').then(function(rows){
      if(rows && rows[0] && ultimoSync && new Date(rows[0].atualizado_em) > new Date(ultimoSync)){
        try { localStorage.setItem(KEY, JSON.stringify(rows[0].dados)); } catch(e){}
        location.reload();
      }
    }).catch(function(){});
  });

  TJ.sair = function(){
    if(pendente){ enviar(true); }
    try { localStorage.removeItem(SKEY); localStorage.removeItem(KEY); } catch(e){}
    var t = TJ.sessao && TJ.sessao.access_token;
    var fim = function(){ location.reload(); };
    if(t){ fetch(SB + '/auth/v1/logout', { method:'POST', headers:{ apikey:ANON, Authorization:'Bearer ' + t } }).then(fim, fim); } else fim();
  };
  TJ.trocarSenha = function(){
    var p = document.getElementById('tjPainel'); p.style.display = p.style.display === 'block' ? 'none' : 'block';
  };
  TJ.salvarSenha = function(){
    var a = document.getElementById('tjS1').value, b = document.getElementById('tjS2').value, m = document.getElementById('tjSM');
    if(a.length < 8){ m.textContent = 'A senha precisa ter pelo menos 8 caracteres.'; return; }
    if(a !== b){ m.textContent = 'As duas senhas não são iguais.'; return; }
    m.textContent = 'Salvando…';
    token().then(function(t){
      return fetch(SB + '/auth/v1/user', { method:'PUT', headers:{ apikey:ANON, Authorization:'Bearer ' + t, 'Content-Type':'application/json' }, body: JSON.stringify({ password: a }) });
    }).then(function(r){ return r.json().then(function(j){ if(!r.ok) throw j; }); })
      .then(function(){ m.textContent = 'Senha alterada.'; document.getElementById('tjS1').value=''; document.getElementById('tjS2').value=''; })
      .catch(function(e){ m.textContent = 'Não deu: ' + ((e && (e.msg || e.message || e.error_description)) || 'tente de novo'); });
  };

  // ---------- ícones (Lucide) ----------
  var IC = {
    hoje:'<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    zero:'<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M12 8v4l3 2"/>',
    pareto:'<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    cronograma:'<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
    desempenho:'<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    revisoes:'<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    redacoes:'<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>',
    simulados:'<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>',
    erros:'<path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><rect width="16" height="20" x="4" y="2" rx="2"/><path d="m10.5 9.5 4 4"/><path d="m14.5 9.5-4 4"/>',
    leis:'<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
    podcasts:'<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    materiais:'<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    conta:'<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    mais:'<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    check:'<path d="M20 6 9 17l-5-5"/>',
    ext:'<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3"/>',
    relogio:'<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>'
  };
  function ic(n){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IC[n] + '</svg>'; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }

  var ROTAS = [
    ['hoje','Hoje','Metas do dia e andamento do plano'],
    ['zero','Do zero','Plano novo a partir de 23/12'],
    ['pareto','Só o que mais cai','Estudo estratégico 80/20'],
    ['cronograma','Cronograma','Plano completo, dia a dia, até a prova'],
    ['desempenho','Desempenho','Acertos por matéria e evolução'],
    ['revisoes','Revisões','Revisões de 24 horas, 7, 15 e 30 dias'],
    ['redacoes','Redações','Temas, entregas e notas'],
    ['simulados','Simulados','Resultados e nota de corte'],
    ['erros','Caderno de erros','O que cada uma errou, por matéria'],
    ['leis','Lei seca','As leis do edital, trecho por trecho'],
    ['podcasts','Podcasts','Lei Corrida e Podcast de cada assunto'],
    ['materiais','Materiais','Cadernos do TEC, resumos e edital'],
    ['conta','Conta','Senha e acesso']
  ];
  var OCULTAS = [['estudo','Material de estudo','Resumo, lei e anotações do dia'],['lei','Lei seca','']];
  function infoRota(r){ return ROTAS.concat(OCULTAS).filter(function(z){ return z[0] === r; })[0]; }
  var NAV_CEL = ['hoje','zero','cronograma','desempenho'];
  var PROVA = new Date(2027, 2, 14);
  var ultimoHash = null, ultimaRota = null, PLANO = null, CAD = null, cronFrame = null;

  function lerS(){ try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch(e){ return {}; } }
  function isoHoje(){ var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
  function dataBR(iso){ var p = iso.split('-'); return p[2] + '/' + p[1]; }
  var DOW = { seg:'Segunda', ter:'Terça', qua:'Quarta', qui:'Quinta', sex:'Sexta', sab:'Sábado', dom:'Domingo' };
  function diaRota(){ return +((location.hash.match(/^#\/estudo\/(\d+)/) || [])[1] || 0); }
  function rotaAtual(){ var r = (location.hash.match(/^#\/([a-z]+)/) || [])[1]; return infoRota(r) ? r : 'hoje'; }

  function navItem(r, cls){ var x = ROTAS.filter(function(z){ return z[0] === r; })[0]; return '<a class="' + cls + '" href="#/' + r + '" data-r="' + r + '">' + ic(r) + '<span>' + x[1] + '</span></a>'; }
  function montarNav(){
    $('navSide').innerHTML = ROTAS.map(function(r){ return navItem(r[0], 'nav-i'); }).join('');
    $('navBottom').innerHTML = NAV_CEL.map(function(r){ return navItem(r, ''); }).join('') + '<a href="#" id="bMais" data-r="mais">' + ic('mais') + '<span>Mais</span></a>';
    $('sheet').innerHTML = '<div class="grip"></div>' + ['pareto','erros','leis','podcasts','materiais','revisoes','redacoes','simulados','conta'].map(function(r){ return navItem(r, 'nav-i'); }).join('');
    $('bMais').onclick = function(ev){ ev.preventDefault(); abrirSheet(true); };
    $('sheetBg').onclick = function(){ abrirSheet(false); };
    $('sheet').onclick = function(ev){ if(ev.target.closest('a')) abrirSheet(false); };
  }
  function abrirSheet(on){ $('sheet').classList.toggle('hide', !on); $('sheetBg').classList.toggle('hide', !on); }

  function cabecalho(r){ var x = infoRota(r); return '<div class="page-h"><h1>' + x[1] + '</h1><p>' + x[2] + '</p></div>'; }

  function render(){
    var r = rotaAtual(), v = $('view');
    var x = infoRota(r);
    document.title = x[1] + ' · Escrevente 2027';
    document.querySelectorAll('[data-r]').forEach(function(a){
      var on = a.getAttribute('data-r') === (r === 'estudo' ? 'cronograma' : r) || (a.id === 'bMais' && NAV_CEL.indexOf(r) < 0);
      a.classList.toggle('on', on);
    });
    if(cronFrame) cronFrame.classList.toggle('hide', r !== 'estudo');
    var antes = Array.prototype.map.call(v.querySelectorAll('details[open][id]'), function(e){ return e.id; });
    Array.prototype.forEach.call(v.children, function(c){ if(c !== cronFrame && c.id !== 'cronH') c.remove(); });
    var ch = $('cronH'); if(ch) ch.classList.toggle('hide', r !== 'estudo');
    if(r === 'estudo') return paginaEstudo(v);
    document.body.classList.remove('lei-escuro');
    document.body.classList.toggle('pg-zero', r === 'zero');
    if(r === 'lei' || (r === 'leis' && (location.hash.split('/')[2] || ''))){
      if(LEIS && RESUMOS){ v.insertAdjacentHTML('beforeend', '<section>' + conteudoLei() + '</section>'); aplicarPrefLei(); if(location.hash !== ultimoHash) window.scrollTo(0, 0); }
      else paginaLei(v);
      ultimaRota = r; ultimoHash = location.hash; return;
    }
    var abertos = r === ultimaRota ? antes : null;
    var html = (PAGINAS[r] || paginaEmBreve)(r);
    v.insertAdjacentHTML('beforeend', '<section>' + html + '</section>');
    if(abertos) abertos.forEach(function(id){ var e = document.getElementById(id); if(e) e.open = true; });
    else window.scrollTo(0, 0);
    ultimaRota = r;
  }

  function diaAtual(){
    var h = isoHoje();
    for(var i = 0; i < PLANO.length; i++){ if(PLANO[i].data >= h) return PLANO[i]; }
    return PLANO[PLANO.length - 1];
  }
  function primeiroLink(m){ var l = m.tec && (m.tec.links || [m.tec])[0]; if(!l) return ''; var map = (TJ.mapa && TJ.mapa.tecLinks) || {}; return map[l.url] || l.url; }

  function revisoesAte(S, limite){
    var ids = {}; PLANO.forEach(function(d){ d.metas.forEach(function(m){ ids[m.id] = m; }); });
    var out = [], V = S.v || {};
    Object.keys(S.m || {}).forEach(function(id){
      var st = S.m[id]; if(!st.done || !st.at || !ids[id]) return;
      [[1,'24 horas'],[7,'7 dias'],[15,'15 dias'],[30,'30 dias']].forEach(function(x){
        var b = new Date(st.at + 'T00:00:00'); b.setDate(b.getDate() + x[0]);
        var key = id + '_' + x[0], w = isoData(b);
        if(!V[key] && w <= limite) out.push({ key:key, quando:w, l:x[1], m:ids[id] });
      });
    });
    return out.sort(function(a, b){ return a.quando < b.quando ? -1 : 1; });
  }
  function isoData(d){ return d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0') + '-' + String(d.getDate()).padStart(2,'0'); }
  function campo(k, id, f, rot, val, attrs){ return '<label class="f"><span>' + rot + '</span><input type="number" inputmode="numeric" min="0" ' + (attrs || '') + ' data-k="' + k + '" data-id="' + esc(id) + '" data-f="' + f + '" value="' + esc(val == null ? '' : val) + '"></label>'; }
  function pctTxt(st){ var a = +st.a || 0, e = +st.e || 0, b = +st.b || 0, t = a + e + b; return t ? Math.round(a * 100 / t) + '% de acertos em ' + t + ' questões' : 'Lance o resultado depois de resolver'; }

  function anel(pct){
    var r = 42, c = 2 * Math.PI * r, o = c * (1 - pct / 100);
    return '<svg class="anel" viewBox="0 0 100 100" role="img" aria-label="' + pct + '% do plano concluído"><circle cx="50" cy="50" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="8"/>'
      + '<circle cx="50" cy="50" r="' + r + '" fill="none" stroke="var(--brand)" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + o.toFixed(1) + '" transform="rotate(-90 50 50)"/>'
      + '<text x="50" y="50" text-anchor="middle" dominant-baseline="central" font-size="22" font-weight="600" fill="var(--text)">' + pct + '%</text></svg>';
  }

  function audiosMeta(id){
    var L = ((TJ.mapa && TJ.mapa.pod) || {})[id]; if(!L || !L.length) return '';
    return '<div class="audios" data-meta="' + id + '">' + L.map(function(x){
      var p = String(x[0]).split(' · '), tipo = p[0], tema = p.slice(1).join(' · ');
      return '<button type="button" class="aud" data-ouvir="' + esc(x[1]) + '"><span class="play"></span><span><b>' + esc(tipo) + '</b><small>' + esc(tema) + '</small></span></button>';
    }).join('') + '<div class="player"></div></div>';
  }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-ouvir]'); if(!b) return;
    var box = b.closest('.audios'), pl = box.querySelector('.player'), id = b.getAttribute('data-ouvir');
    box.querySelectorAll('.aud').forEach(function(x){ x.classList.toggle('on', x === b); });
    if(pl.getAttribute('data-id') === id) return;
    pl.setAttribute('data-id', id);
    pl.innerHTML = '<iframe src="https://drive.google.com/file/d/' + encodeURIComponent(id) + '/preview" allow="autoplay" title="Áudio"></iframe>';
  });
  // registros de questões: vários por dia, nada se perde (S.m[id].log)
  function fmtPct(a, t){ return t ? Math.round(a * 100 / t) + '%' : '–'; }
  function blocoQuestoes(id, st){
    var Hh = id.indexOf('z:') === 0 ? [] : (((lerS().h || {})[id]) || []);
    var log = st.log || (Hh.length ? Hh.map(function(r){ return { t: r.d ? r.d + 'T12:00:00' : null, a: +r.c || 0, e: Math.max(0, (+r.f || 0) - (+r.c || 0)), b: 0, antigo: 1 }; }) : ((st.a || st.e || st.b) ? [{ t:null, a:+st.a || 0, e:+st.e || 0, b:+st.b || 0 }] : []));
    var a = +st.a || 0, e = +st.e || 0, b = +st.b || 0, t = a + e + b;
    var hoje = isoHoje(), ah = 0, th = 0;
    log.forEach(function(r){ if(r.t && isoData(new Date(r.t)) === hoje){ ah += r.a; th += r.a + r.e + r.b; } });
    var resumo = t ? '<div class="qtot"><div><b class="num">' + fmtPct(a, t) + '</b><span>de acertos</span></div><div><b class="num">' + t + '</b><span>questões</span></div><div><b class="num">' + a + ' · ' + e + (b ? ' · ' + b : '') + '</b><span>certas · erradas' + (b ? ' · branco' : '') + '</span></div>' + (th ? '<div><b class="num">' + fmtPct(ah, th) + '</b><span>hoje (' + th + ')</span></div>' : '') + '</div>' : '';
    var hist = log.length ? '<div class="qhist">' + log.slice().reverse().map(function(r, k){
      var i = log.length - 1 - k, tt = r.a + r.e + r.b, quando = r.t ? new Date(r.t).toLocaleDateString('pt-BR', { day:'2-digit', month:'2-digit' }) + (r.antigo ? '' : ' ' + new Date(r.t).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' })) : 'antes';
      return '<div class="qh"><span class="s">' + quando + '</span><span class="num">' + r.a + ' certas · ' + r.e + ' erradas' + (r.b ? ' · ' + r.b + ' branco' : '') + '</span><b class="num">' + fmtPct(r.a, tt) + '</b>' + (r.antigo ? '<span></span>' : '<button class="la" data-qdel="' + id + ':' + i + '" title="Apagar este registro" aria-label="Apagar este registro">×</button>') + '</div>';
    }).join('') + '</div>' : '';
    return '<div class="qreg"><div class="er-l">Registrar questões</div>' + resumo
      + '<div class="qform"><label class="f"><span>Certas</span><input type="number" min="0" inputmode="numeric" data-qf="a"></label><label class="f"><span>Erradas</span><input type="number" min="0" inputmode="numeric" data-qf="e"></label><label class="f"><span>Em branco</span><input type="number" min="0" inputmode="numeric" data-qf="b"></label><button class="btn primary" data-qreg="' + id + '">Registrar</button></div>'
      + hist + '</div>';
  }
  function somarLog(o){ var a = 0, e = 0, b = 0; o.log.forEach(function(r){ a += r.a; e += r.e; b += r.b; }); o.a = a ? String(a) : (o.log.length ? '0' : undefined); o.e = e ? String(e) : (o.log.length ? '0' : undefined); o.b = b ? String(b) : undefined; }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-qreg],[data-qdel]'); if(!b) return;
    ev.preventDefault();
    var S = lerS(); S.m = S.m || {};
    if(b.hasAttribute('data-qreg')){
      var id = b.getAttribute('data-qreg'), box = b.closest('.qreg'), v = {};
      ['a','e','b'].forEach(function(k){ v[k] = Math.max(0, parseInt(box.querySelector('[data-qf="' + k + '"]').value, 10) || 0); });
      if(!(v.a + v.e + v.b)){ mostrarDica('Preencha quantas acertou e errou.'); return; }
      var Mx = S.m; if(id.indexOf('z:') === 0){ Mx = zDados(S).m; id = id.slice(2); }
      var o = Mx[id] = Mx[id] || {};
      if(!o.log && Mx !== S.m) o.log = [];
      if(!o.log){ var Hh2 = ((S.h || {})[id]) || []; o.log = Hh2.length ? Hh2.map(function(r){ return { t: r.d ? r.d + 'T12:00:00' : null, a: +r.c || 0, e: Math.max(0, (+r.f || 0) - (+r.c || 0)), b: 0 }; }) : ((o.a || o.e || o.b) ? [{ t:null, a:+o.a || 0, e:+o.e || 0, b:+o.b || 0 }] : []); }
      o.log.push({ t: new Date().toISOString(), a: v.a, e: v.e, b: v.b });
      somarLog(o); salvar(S); mostrarDica('Registrado: ' + v.a + ' certas, ' + v.e + ' erradas.');
    } else {
      var p = b.getAttribute('data-qdel').split(':'), Mq = S.m; if(p[0] === 'z'){ Mq = zDados(S).m; p = p.slice(1); }
      var o2 = Mq[p[0]];
      if(!o2) return;
      if(!o2.log) o2.log = (o2.a || o2.e || o2.b) ? [{ t:null, a:+o2.a || 0, e:+o2.e || 0, b:+o2.b || 0 }] : [];
      if(b.getAttribute('data-ok') !== '1'){ b.setAttribute('data-ok', '1'); b.textContent = 'apagar?'; b.classList.add('conf'); setTimeout(function(){ if(b.isConnected){ b.removeAttribute('data-ok'); b.textContent = '×'; b.classList.remove('conf'); } }, 3000); return; }
      o2.log.splice(+p[1], 1); somarLog(o2); salvar(S);
    }
    var y = window.scrollY; render(); window.scrollTo(0, y);
  });
  function metaRow(m, d, M, map){
      var st = M[m.id] || {}, links = m.tec ? (m.tec.links || [m.tec]) : [];
      var a = +st.a || 0, e = +st.e || 0, b = +st.b || 0, t = a + e + b;
      var info = esc(m.materia) + (t ? ' · ' + Math.round(a * 100 / t) + '% em ' + t + ' questões' : '') + (m.nivel === 'Alta' ? ' · <span class="alta">cai muito</span>' : '');
      var tec = links.map(function(l, i){ return '<a class="btn sm' + (i ? '' : ' primary') + '" href="' + esc(map[l.url] || l.url) + '" target="_blank" rel="noopener">' + (links.length > 1 ? esc(l.nome.replace(/^\d+ - /, '').replace(/\(VUNESP\) - /, '')) : 'Resolver no TEC') + '</a>'; }).join('');
      return '<details class="mrow' + (st.done ? ' done' : '') + '" id="mr_' + m.id + '"><summary>'
        + '<label class="chk" onclick="event.stopPropagation()"><input type="checkbox" data-k="m" data-id="' + m.id + '" data-f="done"' + (st.done ? ' checked' : '') + ' aria-label="Meta concluída"></label>'
        + '<div class="main"><div class="t">' + esc(m.assunto) + '</div><div class="s">' + info + '</div></div><span class="seta" aria-hidden="true"></span></summary>'
        + '<div class="mbody"><div class="acoes">' + tec + (LEIMETAS[m.id] ? '<a class="btn sm" href="#/lei/' + m.id + '">Ler a lei seca</a>' : '') + '<a class="btn sm" href="#/estudo/' + d.n + '">Resumo e anotações</a></div>'
        + audiosMeta(m.id)
        + blocoQuestoes(m.id, st) + '</div></details>';
  }
  function extrasDia(d, S){
    var extra = '';
    if(d.redacao){ var rs = (S.r || {})[d.redacao.id] || {};
      extra += '<div class="xrow"><label class="chk"><input type="checkbox" data-k="r" data-id="' + d.redacao.id + '" data-f="feito"' + (rs.feito ? ' checked' : '') + ' aria-label="Redação feita"></label><div class="main"><div class="t">Redação: ' + esc(d.redacao.tema) + '</div><div class="s">' + esc(d.redacao.tarefa) + '</div></div><a class="btn sm" href="#/estudo/' + d.n + '">Abrir</a></div>'; }
    if(d.simulado) extra += '<div class="xrow"><div class="main"><div class="t">Simulado</div><div class="s">' + esc(d.simulado.tipo) + '</div></div><a class="btn sm" href="#/estudo/' + d.n + '">Lançar resultado</a></div>';
    return extra;
  }
  // todos os registros de questões, de todas as metas (inclui o "Registrar" do planner antigo)
  function registrosQuestoes(S){
    var M = S.m || {}, H = S.h || {}, info = {}, out = [];
    PLANO.forEach(function(d){ d.metas.forEach(function(m){ info[m.id] = { m:m, d:d }; }); });
    Object.keys(info).forEach(function(id){
      var o = M[id] || {}, x = info[id];
      if(Array.isArray(o.log) && o.log.length){
        o.log.forEach(function(r){ out.push({ id:id, m:x.m, dia:x.d, quando: r.t ? isoData(new Date(r.t)) : (o.at || x.d.data), hora: r.t ? new Date(r.t).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' }) : '', a:+r.a || 0, e:+r.e || 0, b:+r.b || 0 }); });
      } else if(Array.isArray(H[id]) && H[id].length){
        H[id].forEach(function(r){ var c = +r.c || 0, f = +r.f || 0; out.push({ id:id, m:x.m, dia:x.d, quando: r.d || x.d.data, hora:'', a:c, e:Math.max(0, f - c), b:0 }); });
      } else if(+o.a || +o.e || +o.b){
        out.push({ id:id, m:x.m, dia:x.d, quando: o.at || x.d.data, hora:'', a:+o.a || 0, e:+o.e || 0, b:+o.b || 0 });
      }
    });
    return out.sort(function(p, q){ return (p.quando + p.hora) < (q.quando + q.hora) ? 1 : -1; });
  }
  function blocoRegistrosRecentes(S){
    var regs = registrosQuestoes(S); if(!regs.length) return '';
    var dias = {}, ordem = [];
    regs.forEach(function(r){ if(!dias[r.quando]){ dias[r.quando] = []; ordem.push(r.quando); } dias[r.quando].push(r); });
    var html = ordem.slice(0, 5).map(function(q){
      var L = dias[q], A = 0, T = 0; L.forEach(function(r){ A += r.a; T += r.a + r.e + r.b; });
      return '<div class="rq-dia"><div class="rq-h"><b>' + (q === isoHoje() ? 'Hoje' : dataBR(q)) + '</b><span class="num">' + T + ' questões · ' + fmtPct(A, T) + '</span></div>'
        + L.map(function(r){ var t = r.a + r.e + r.b; return '<a class="rq" href="#/cronograma"><span class="s">' + esc(r.m.materia) + (r.hora ? ' · ' + r.hora : '') + '</span><span class="rq-t">' + esc(r.m.assunto) + '</span><span class="num">' + r.a + '/' + t + ' · <b>' + fmtPct(r.a, t) + '</b></span></a>'; }).join('') + '</div>';
    }).join('');
    return '<div class="card sec"><div class="card-h"><h2>Questões registradas</h2><span class="s num">' + regs.length + ' registros</span></div>' + html + '</div>';
  }
  function paginaHoje(r){
    var S = lerS(), M = S.m || {}, h = isoHoje(), d = diaAtual();
    var total = 0, feitas = 0, pend = 0;
    PLANO.forEach(function(dia){ dia.metas.forEach(function(m){ total++; if((M[m.id] || {}).done) feitas++; else if(dia.data < h) pend++; }); });
    var pct = total ? Math.round(feitas * 100 / total) : 0;
    var dias = Math.max(0, Math.ceil((PROVA - new Date(new Date().toDateString())) / 864e5));
    var map = (TJ.mapa && TJ.mapa.tecLinks) || {};
    var feitasHoje = d.metas.filter(function(m){ return (M[m.id] || {}).done; }).length;

    var metas = d.metas.map(function(m){ return metaRow(m, d, M, map); }).join('');

    var extra = extrasDia(d, S);

    var revs = revisoesAte(S, h);
    var revHtml = revs.length ? revs.slice(0, 4).map(function(x){
      return '<div class="xrow"><label class="chk"><input type="checkbox" data-k="v" data-id="' + x.key + '" aria-label="Revisão feita"></label><div class="main"><div class="t">' + esc(x.m.assunto) + '</div><div class="s">' + esc(x.m.materia) + ' · ' + x.l + (x.quando < h ? ' · atrasada' : '') + '</div></div></div>';
    }).join('') + (revs.length > 4 ? '<div class="s more">Mais ' + (revs.length - 4) + ' revisões pendentes</div>' : '')
      : '<div class="s">Nenhuma revisão para hoje.</div>';

    var horas = ((S.d || {})[d.n] || {}).h;
    return '<div class="page-h"><h1>' + (d.data === h ? 'Hoje' : 'Próximo dia de estudo') + '</h1><p>' + (DOW[d.dow] || '') + ', ' + dataBR(d.data) + ' · semana ' + d.semana + ' do plano</p></div>'
      + '<div class="card resumo">' + anel(pct)
      + '<div class="rs-i"><div class="lbl">Plano</div><div class="v num">' + feitas + '<small> / ' + total + ' metas</small></div></div>'
      + '<div class="rs-i"><div class="lbl">Prova</div><div class="v num">' + dias + '<small> dias</small></div></div>'
      + '<a class="rs-i" href="#/cronograma"><div class="lbl">Pendentes</div><div class="v num"' + (pend ? ' style="color:var(--warn)"' : '') + '>' + pend + '<small> metas</small></div></a></div>'
      + '<a class="card sec agora-link" href="#/pareto" data-par="agora"><span><b>O que estudar agora?</b><span class="s"> · só o que mais cai, uma tarefa curta por vez</span></span><span class="seta d"></span></a>'
      + '<div class="card sec"><div class="card-h"><h2>Metas do dia</h2><span class="s num">' + feitasHoje + ' de ' + d.metas.length + ' concluídas</span></div>'
      + '<div class="mlist">' + metas + extra + '</div>'
      + '<div class="horas-l"><span class="s">Horas estudadas</span><input type="number" step="0.25" min="0" inputmode="decimal" data-k="d" data-id="' + d.n + '" data-f="h" value="' + esc(horas == null ? '' : horas) + '" aria-label="Horas estudadas"></div></div>'
      + '<div class="card sec"><div class="card-h"><h2>Revisões</h2>' + (revs.length ? '<span class="s num">' + revs.length + ' para hoje</span>' : '') + '</div>' + revHtml + '</div>' + blocoRegistrosRecentes(S);
  }

  // ---------- Desempenho ----------
  var CURTO = { POR:'Português', DP:'Penal', PP:'Processo Penal', PC:'Processo Civil', CO:'Constitucional', AD:'Administrativo', LI:'Normas do TJSP', MA:'Matemática', IN:'Informática', RL:'Raciocínio Lógico', AT:'Atualidades' };
  function coletar(){
    var S = lerS(), M = S.m || {}, D = S.d || {}, h = isoHoje();
    var mat = {}, sem = {}, estudo = {}, tot = { a:0, e:0, b:0, h:0 };
    PLANO.forEach(function(dia){
      var w = sem[dia.semana] = sem[dia.semana] || { a:0, e:0, b:0, h:0, ini:dia.data };
      var hr = +((D[dia.n] || {}).h) || 0; w.h += hr; tot.h += hr; if(hr > 0) estudo[dia.data] = (estudo[dia.data] || 0) + 1;
      dia.metas.forEach(function(m){
        var st = M[m.id] || {}, a = +st.a || 0, e = +st.e || 0, b = +st.b || 0;
        var x = mat[CURTO[m.mat] || m.materia] = mat[CURTO[m.mat] || m.materia] || { a:0, e:0, b:0 };
        x.a += a; x.e += e; x.b += b; w.a += a; w.e += e; w.b += b; tot.a += a; tot.e += e; tot.b += b;
        if(st.done && st.at) estudo[st.at] = (estudo[st.at] || 0) + 1;
      });
    });
    var seq = 0, c = new Date(); if(!estudo[isoData(c)]) c.setDate(c.getDate() - 1);
    while(estudo[isoData(c)]){ seq++; c.setDate(c.getDate() - 1); }
    var semAtual = diaAtual().semana;
    return { mat:mat, sem:sem, estudo:estudo, tot:tot, seq:seq, semAtual:semAtual, h:h };
  }
  function pc(x){ var t = x.a + x.e + x.b; return t ? x.a * 100 / t : null; }
  function fmt1(n){ return n.toLocaleString('pt-BR', { maximumFractionDigits:1 }); }
  function vazio(){ return '<div class="vazio">Lance resultados para ver seu desempenho</div>'; }

  function paginaDesempenho(r){
    var C = coletar(), T = C.tot, tq = T.a + T.e + T.b, pg = pc(T);
    var tiles = [['Questões', tq.toLocaleString('pt-BR')], ['Acerto geral', pg == null ? '–' : fmt1(pg) + '%'], ['Horas', fmt1(T.h)], ['Sequência', C.seq + (C.seq === 1 ? ' dia' : ' dias')]]
      .map(function(x){ return '<div class="card stat"><div class="lbl">' + x[0] + '</div><div class="val">' + x[1] + '</div></div>'; }).join('');

    // acerto por matéria (barras horizontais, referência em 50%)
    var rows = Object.keys(C.mat).map(function(k){ var x = C.mat[k]; return { k:k, p:pc(x), t:x.a + x.e + x.b }; }).filter(function(x){ return x.t; }).sort(function(a, b){ return a.p - b.p; });
    var hb = rows.length ? '<div class="hb">' + rows.map(function(x){
      return '<div class="hb-r" title="' + esc(x.k) + ': ' + fmt1(x.p) + '% em ' + x.t + ' questões"><div class="hb-l">' + esc(x.k) + '</div><div class="hb-t"><i style="width:' + x.p.toFixed(1) + '%"></i><b class="ref"></b></div><div class="hb-v num">' + Math.round(x.p) + '%' + (x.p < 50 ? '<span class="abaixo">abaixo de 50%</span>' : '') + '</div></div>';
    }).join('') + '<div class="hb-leg s"><span class="ref-k"></span> mínimo de 50% para não ser eliminada</div></div>' : vazio();

    // semanas até a atual
    var ws = []; for(var i = 1; i <= C.semAtual; i++) if(C.sem[i]) ws.push([i, C.sem[i]]);
    function colunas(val, fmtv, unidade){
      var max = Math.max.apply(null, ws.map(function(w){ return val(w[1]); }).concat([0]));
      if(!max) return vazio();
      return '<div class="cols">' + ws.map(function(w){ var v = val(w[1]);
        return '<div class="col" title="Semana ' + w[0] + ' (' + dataBR(w[1].ini) + '): ' + fmtv(v) + ' ' + unidade + '"><div class="col-v num">' + (v ? fmtv(v) : '') + '</div><div class="col-b"><i style="height:' + (v / max * 100).toFixed(1) + '%"></i></div><div class="col-x">S' + w[0] + '</div></div>';
      }).join('') + '</div>';
    }
    var qSem = colunas(function(x){ return x.a + x.e + x.b; }, function(v){ return v.toLocaleString('pt-BR'); }, 'questões');
    var hSem = colunas(function(x){ return x.h; }, fmt1, 'horas');

    // % de acerto por semana (linha, referência em 50%)
    var pts = ws.map(function(w){ return [w[0], pc(w[1])]; }).filter(function(p){ return p[1] != null; });
    var linha = vazio();
    if(pts.length){
      var W = 600, H = 160, n = ws.length, xs = function(i){ return n > 1 ? 20 + (i - 1) * (W - 40) / (n - 1) : W / 2; }, ys = function(p){ return H - 10 - p / 100 * (H - 20); };
      var dpath = pts.map(function(p, j){ return (j ? 'L' : 'M') + xs(p[0]).toFixed(1) + ' ' + ys(p[1]).toFixed(1); }).join(' ');
      linha = '<div class="lin"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">'
        + '<line x1="0" x2="' + W + '" y1="' + ys(50) + '" y2="' + ys(50) + '" stroke="#94a3b8" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>'
        + '<path d="' + dpath + '" fill="none" stroke="var(--brand)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>'
        + pts.map(function(p){ return '<span class="pt" style="left:' + (xs(p[0]) / W * 100).toFixed(2) + '%;top:' + (ys(p[1]) / H * 100).toFixed(2) + '%" title="Semana ' + p[0] + ': ' + fmt1(p[1]) + '%"></span>'; }).join('')
        + '<span class="lin-ref s">50%</span></div><div class="lin-x">' + ws.map(function(w){ return '<span>S' + w[0] + '</span>'; }).join('') + '</div>';
    }

    // dias de estudo (calendário)
    var ini = new Date(PLANO[0].data + 'T00:00:00'), fim = new Date(PLANO[PLANO.length - 1].data + 'T00:00:00');
    var cells = '', dd = new Date(ini); dd.setDate(dd.getDate() - ((dd.getDay() + 6) % 7));
    var maxE = Math.max.apply(null, Object.keys(C.estudo).map(function(k){ return C.estudo[k]; }).concat([1]));
    while(dd <= fim){ var k = isoData(dd), v = C.estudo[k] || 0, nv = v ? Math.min(4, Math.ceil(v / maxE * 4)) : 0;
      cells += '<i class="hm' + nv + (k > C.h ? ' fut' : '') + '" title="' + dataBR(k) + (v ? ': estudou' : '') + '"></i>'; dd.setDate(dd.getDate() + 1); }
    var cal = '<div class="hm-wrap"><div class="hm-d s"><span>seg</span><span></span><span>qua</span><span></span><span>sex</span><span></span><span>dom</span></div><div class="hm">' + cells + '</div></div>'
      + '<div class="hm-leg s">menos <i class="hm0"></i><i class="hm1"></i><i class="hm2"></i><i class="hm3"></i><i class="hm4"></i> mais</div>';

    return cabecalho(r) + '<div class="grid g4">' + tiles + '</div>'
      + '<div class="grid g2 sec"><div class="card"><h2>Acerto por matéria</h2>' + hb + '</div>'
      + '<div class="card"><h2>Acerto por semana</h2>' + linha + '</div>'
      + '<div class="card"><h2>Questões por semana</h2>' + qSem + '</div>'
      + '<div class="card"><h2>Horas por semana</h2>' + hSem + '</div></div>'
      + '<div class="card sec"><h2>Dias de estudo</h2>' + cal + '</div>';
  }

  // ---------- Cronograma ----------
  var filtro = '', verPassadas = false;
  function nomeCurto(m){ return CURTO[m.mat] || m.materia; }
  function paginaCronograma(r){
    var S = lerS(), M = S.m || {}, h = isoHoje(), map = (TJ.mapa && TJ.mapa.tecLinks) || {};
    var semAtual = diaAtual().semana, mats = [], sems = {}, pendAnt = 0;
    PLANO.forEach(function(d){
      (sems[d.semana] = sems[d.semana] || []).push(d);
      d.metas.forEach(function(m){ var c = nomeCurto(m); if(mats.indexOf(c) < 0) mats.push(c); if(d.semana < semAtual && !(M[m.id] || {}).done) pendAnt++; });
    });
    var chips = '<div class="chips">' + [''].concat(mats).map(function(c){ return '<button class="chip' + (filtro === c ? ' on' : '') + '" data-filtro="' + esc(c) + '">' + (c || 'Todas') + '</button>'; }).join('') + '</div>';
    var html = '';
    if(semAtual > 1) html += '<button class="btn sm passadas" data-acao="passadas">' + (verPassadas ? 'Esconder semanas anteriores' : 'Mostrar semanas anteriores') + (pendAnt ? ' · ' + pendAnt + ' pendentes' : '') + '</button>';
    Object.keys(sems).map(Number).sort(function(a, b){ return a - b; }).forEach(function(w){
      if(w < semAtual && !verPassadas) return;
      var dias = sems[w], tot = 0, ok = 0, corpo = '';
      dias.forEach(function(d){
        var ms = d.metas.filter(function(m){ return !filtro || nomeCurto(m) === filtro; });
        if(!ms.length && (filtro || (!d.redacao && !d.simulado))) return;
        var f = ms.filter(function(m){ return (M[m.id] || {}).done; }).length; tot += ms.length; ok += f;
        var hoje = d.data === h, atras = d.data < h && f < ms.length;
        var mats = ms.map(nomeCurto).filter(function(x, i, a){ return a.indexOf(x) === i; }).join(' · ');
        corpo += '<details class="dia' + (hoje ? ' hoje' : '') + (f === ms.length && ms.length ? ' completo' : '') + '"' + (hoje ? ' open' : '') + ' id="d' + d.n + '"><summary>'
          + '<div class="dt"><b class="num">' + d.data.slice(8) + '</b><span>' + (DOW[d.dow] || '').slice(0, 3) + '</span></div>'
          + '<div class="main"><div class="t">' + (mats || 'Redação e simulado') + '</div><div class="s">' + (hoje ? '<span class="tag brand">Hoje</span> ' : '') + (atras ? '<span class="tag warn">Pendente</span> ' : '') + (d.redacao ? 'Redação · ' : '') + (d.simulado ? 'Simulado · ' : '') + '<span class="num">' + f + ' de ' + ms.length + ' metas</span></div></div>'
          + '<span class="seta" aria-hidden="true"></span></summary><div class="dbody">'
          + ms.map(function(m){ return metaRow(m, d, M, map); }).join('') + (filtro ? '' : extrasDia(d, S)) + '</div></details>';
      });
      if(!corpo) return;
      var ini = dias[0].data, fim = dias[dias.length - 1].data;
      html += '<section class="semana"><div class="sem-h"><h2>Semana ' + w + '</h2><span class="s">' + dataBR(ini) + ' a ' + dataBR(fim) + ' · <span class="num">' + ok + ' de ' + tot + '</span></span></div><div class="card dias">' + corpo + '</div></section>';
    });
    return cabecalho(r) + chips + html;
  }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-filtro],[data-acao]'); if(!b) return;
    if(b.hasAttribute('data-filtro')) filtro = b.getAttribute('data-filtro');
    else if(b.getAttribute('data-acao') === 'passadas') verPassadas = !verPassadas;
    var y = window.scrollY; render(); window.scrollTo(0, y);
  });

  // ---------- Revisões ----------
  function paginaRevisoes(r){
    var S = lerS(), h = isoHoje(), lim = new Date(); lim.setDate(lim.getDate() + 14);
    var revs = revisoesAte(S, isoData(lim));
    if(!revs.length) return cabecalho(r) + '<div class="card empty"><div class="t">Nenhuma revisão nos próximos 14 dias</div><div>Quando você conclui uma meta, as revisões de 24 horas, 7, 15 e 30 dias aparecem aqui.</div></div>';
    var grupos = [['Atrasadas', function(x){ return x.quando < h; }], ['Hoje', function(x){ return x.quando === h; }], ['Próximos dias', function(x){ return x.quando > h; }]];
    return cabecalho(r) + grupos.map(function(g){
      var it = revs.filter(g[1]); if(!it.length) return '';
      return '<section class="semana"><div class="sem-h"><h2>' + g[0] + '</h2><span class="s num">' + it.length + '</span></div><div class="card">' + it.map(function(x){
        return '<div class="xrow"><label class="chk"><input type="checkbox" data-k="v" data-id="' + x.key + '" aria-label="Revisão feita"></label><div class="main"><div class="t">' + esc(x.m.assunto) + '</div><div class="s">' + esc(x.m.materia) + ' · revisão de ' + x.l + ' · ' + dataBR(x.quando) + '</div></div></div>';
      }).join('') + '</div></section>';
    }).join('');
  }

  // ---------- gráfico de linha simples (um valor por item) ----------
  function linhaSimples(pts, max, ref, refTxt){
    if(!pts.length) return vazio();
    var W = 600, H = 160, n = pts.length;
    var xs = function(i){ return n > 1 ? 20 + i * (W - 40) / (n - 1) : W / 2; }, ys = function(v){ return H - 10 - v / max * (H - 20); };
    var d = pts.map(function(p, i){ return (i ? 'L' : 'M') + xs(i).toFixed(1) + ' ' + ys(p[1]).toFixed(1); }).join(' ');
    return '<div class="lin"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">'
      + '<line x1="0" x2="' + W + '" y1="' + ys(ref) + '" y2="' + ys(ref) + '" stroke="#94a3b8" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>'
      + '<path d="' + d + '" fill="none" stroke="var(--brand)" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>'
      + pts.map(function(p, i){ return '<span class="pt" style="left:' + (xs(i) / W * 100).toFixed(2) + '%;top:' + (ys(p[1]) / H * 100).toFixed(2) + '%" title="' + p[0] + ': ' + fmt1(p[1]) + '"></span>'; }).join('')
      + '<span class="lin-ref s" style="top:calc(' + (ys(ref) / H * 100).toFixed(1) + '% - 18px)">' + refTxt + '</span></div>'
      + '<div class="lin-x">' + pts.map(function(p){ return '<span>' + p[0] + '</span>'; }).join('') + '</div>';
  }
  function num(v){ var x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isNaN(x) ? 0 : x; }
  function temV(v){ return v !== undefined && v !== null && v !== ''; }

  // ---------- Redações ----------
  function paginaRedacoes(r){
    var S = lerS(), R = S.r || {}, h = isoHoje();
    var lista = PLANO.filter(function(d){ return d.redacao; });
    var feitas = lista.filter(function(d){ return (R[d.redacao.id] || {}).feito; }).length;
    var notas = lista.filter(function(d){ return temV((R[d.redacao.id] || {}).nota); }).map(function(d){ return [dataBR(d.data), num(R[d.redacao.id].nota)]; });
    var media = notas.length ? notas.reduce(function(a, p){ return a + p[1]; }, 0) / notas.length : null;
    var rows = lista.map(function(d){
      var x = d.redacao, st = R[x.id] || {}, nt = temV(st.nota) ? num(st.nota) : null;
      var tag = nt == null ? '' : '<span class="tag' + (nt < 24 ? ' warn' : ' ok') + ' num">' + fmt1(nt) + '/40</span>';
      return '<details class="mrow' + (st.feito ? ' done' : '') + '" id="rd_' + x.id + '"><summary>'
        + '<label class="chk" onclick="event.stopPropagation()"><input type="checkbox" data-k="r" data-id="' + x.id + '" data-f="feito"' + (st.feito ? ' checked' : '') + ' aria-label="Redação feita"></label>'
        + '<div class="main"><div class="t">' + esc(x.tema) + '</div><div class="s">' + dataBR(d.data) + ' · ' + esc(x.tarefa) + (d.data === h ? ' · <span class="alta">hoje</span>' : '') + '</div></div>' + tag + '<span class="seta" aria-hidden="true"></span></summary>'
        + '<div class="mbody"><div class="campos c1">' + campo('r', x.id, 'nota', 'Nota estimada (0 a 40)', st.nota, 'max="40" step="0.5" inputmode="decimal"') + '</div>'
        + '<label class="f obs"><span>Observações</span><textarea data-k="r" data-id="' + x.id + '" data-f="obs" rows="3">' + esc(st.obs || '') + '</textarea></label></div></details>';
    }).join('');
    return cabecalho(r)
      + '<div class="grid g3"><div class="card stat"><div class="lbl">Feitas</div><div class="val num">' + feitas + '<small class="s"> / ' + lista.length + '</small></div></div>'
      + '<div class="card stat"><div class="lbl">Média</div><div class="val num">' + (media == null ? '–' : fmt1(media)) + '</div><div class="sub">de 40 pontos</div></div>'
      + '<div class="card stat"><div class="lbl">Mínimo</div><div class="val num">24</div><div class="sub">para não ser eliminada</div></div></div>'
      + '<div class="card sec"><h2>Notas</h2>' + linhaSimples(notas, 40, 24, 'mínimo 24') + '</div>'
      + '<div class="card sec"><h2>Todas as redações</h2><div class="mlist">' + rows + '</div></div>';
  }

  // ---------- Simulados ----------
  function avaliarSim(st, parcial){
    if(!temV(st.p) && !temV(st.dir) && !temV(st.g)) return null;
    var P = num(st.p), D = num(st.dir), G = num(st.g), alertas = [], nota = null;
    if(temV(st.p) && P < 8) alertas.push('Bloco I abaixo de 8');
    if(temV(st.dir) && D < 15) alertas.push('Bloco II abaixo de 15');
    if(parcial) nota = (P + D) / 46 * 10;
    else if(temV(st.g)){ nota = (P + D + G) / 70 * 10; if(nota < 5) alertas.push('nota abaixo de 5'); }
    if(temV(st.red) && num(st.red) < 24) alertas.push('redação abaixo de 24');
    return { nota:nota, alertas:alertas };
  }
  function paginaSimulados(r){
    var S = lerS(), SS = S.s || {}, h = isoHoje();
    var lista = PLANO.filter(function(d){ return d.simulado; });
    var pts = [], rows = lista.map(function(d, i){
      var x = d.simulado, st = SS[x.id] || {}, parcial = d.semana <= 4, ev = avaliarSim(st, parcial);
      if(ev && ev.nota != null) pts.push([dataBR(d.data), ev.nota]);
      var res = !ev ? '<span class="s">Não lançado</span>' : (ev.nota != null ? '<span class="tag num' + (ev.alertas.length ? ' warn' : ' ok') + '">' + ev.nota.toFixed(2).replace('.', ',') + '</span>' : '');
      return '<details class="mrow" id="sm_' + x.id + '"><summary><div class="dt"><b class="num">' + (i + 1) + '</b><span>' + (parcial ? 'parcial' : 'completo') + '</span></div>'
        + '<div class="main"><div class="t">' + esc(x.tipo) + '</div><div class="s">' + dataBR(d.data) + (d.data === h ? ' · <span class="alta">hoje</span>' : '') + (ev && ev.alertas.length ? ' · <span class="alta">' + ev.alertas.join(' · ') + '</span>' : (ev ? ' · dentro dos cortes' : '')) + '</div></div>' + res + '<span class="seta" aria-hidden="true"></span></summary>'
        + '<div class="mbody"><div class="campos c4">' + campo('s', x.id, 'p', 'Bloco I (de 16)', st.p, 'max="16"') + campo('s', x.id, 'dir', 'Bloco II (de 30)', st.dir, 'max="30"')
        + (parcial ? '' : campo('s', x.id, 'g', 'Bloco III (de 24)', st.g, 'max="24"')) + campo('s', x.id, 'red', 'Redação (de 40)', st.red, 'max="40" step="0.5" inputmode="decimal"') + '</div>'
        + '<div class="s" style="margin-top:10px">Faça um simulado VUNESP do TEC ou uma prova anterior (2018, 2021 ou 2025).</div></div></details>';
    }).join('');
    return cabecalho(r)
      + '<div class="card"><h2>Nota por simulado</h2>' + linhaSimples(pts, 10, 5, 'corte 5') + '<div class="s" style="margin-top:8px">Cortes: Bloco I com pelo menos 8, Bloco II com pelo menos 15, nota final 5 e redação 24. Nos parciais a nota considera só os Blocos I e II.</div></div>'
      + '<div class="card sec"><h2>Todos os simulados</h2><div class="mlist">' + rows + '</div></div>';
  }

  // ---------- Podcasts ----------
  var filtroPod = '';
  function paginaPodcasts(r){
    var pod = (TJ.mapa && TJ.mapa.pod) || {}, metaInfo = {}, ordemMat = ['DP','PP','PC','CO','AD','LI','AT'];
    PLANO.forEach(function(d){ d.metas.forEach(function(m){ metaInfo[m.id] = { m:m, d:d }; }); });
    var temas = {}, lista = [];
    Object.keys(pod).forEach(function(mid){
      var info = metaInfo[mid]; if(!info) return;
      pod[mid].forEach(function(x){
        var p = String(x[0]).split(' · '), tipo = p[0], tema = p.slice(1).join(' · ');
        var t = temas[tema]; if(!t){ t = temas[tema] = { tema:tema, mat:info.m.mat, materia:nomeCurto(info.m), audios:[], metas:[], primeiro:info.d.n }; lista.push(t); }
        if(!t.audios.some(function(a){ return a[1] === x[1]; })) t.audios.push(x);
        if(t.metas.indexOf(mid) < 0) t.metas.push(mid);
        t.primeiro = Math.min(t.primeiro, info.d.n);
      });
    });
    if(!lista.length) return cabecalho(r) + '<div class="card empty"><div class="t">Nenhum áudio cadastrado</div></div>';
    lista.sort(function(a, b){ return (ordemMat.indexOf(a.mat) - ordemMat.indexOf(b.mat)) || (a.primeiro - b.primeiro) || (a.tema < b.tema ? -1 : 1); });
    var mats = []; lista.forEach(function(t){ if(mats.indexOf(t.materia) < 0) mats.push(t.materia); });
    var chips = '<div class="chips">' + [''].concat(mats).map(function(c){ return '<button class="chip' + (filtroPod === c ? ' on' : '') + '" data-filtropod="' + esc(c) + '">' + (c || 'Todas') + '</button>'; }).join('') + '</div>';
    var html = '', atual = null;
    lista.forEach(function(t){
      if(filtroPod && t.materia !== filtroPod) return;
      if(t.materia !== atual){ if(atual !== null) html += '</div></section>'; atual = t.materia; html += '<section class="semana"><div class="sem-h"><h2>' + esc(atual) + '</h2></div><div class="card pods">'; }
      t.audios.sort(function(a, b){ return a[0] < b[0] ? -1 : 1; });
      html += '<div class="pod-i"><div class="t">' + esc(t.tema) + '</div><div class="s">' + t.metas.length + (t.metas.length === 1 ? ' meta' : ' metas') + ' · a partir de ' + dataBR(PLANO[t.primeiro - 1].data) + '</div>'
        + '<div class="audios">' + t.audios.map(function(x){ var tipo = String(x[0]).split(' · ')[0];
          return '<button type="button" class="aud" data-ouvir="' + esc(x[1]) + '"><span class="play"></span><span><b>' + esc(tipo) + '</b></span></button>'; }).join('') + '<div class="player"></div></div></div>';
    });
    if(atual !== null) html += '</div></section>';
    return cabecalho(r) + chips + html;
  }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-filtropod]'); if(!b) return;
    filtroPod = b.getAttribute('data-filtropod'); var y = window.scrollY; render(); window.scrollTo(0, y);
  });

  // ---------- Lei seca ----------
  var LEIS = null, LEIMETAS = {}, RESUMOS = null, leiAba = 'lei', leiRevisao = false;
  var leiPref = (function(){ try { return JSON.parse(localStorage.getItem('tjsp-lei-pref')) || {}; } catch(e){ return {}; } })();
  function salvaPref(){ try { localStorage.setItem('tjsp-lei-pref', JSON.stringify(leiPref)); } catch(e){} }
  function carregarLeis(){
    if(LEIS) return Promise.resolve(LEIS);
    return fetch('/data/leis.json').then(function(r){ return r.json(); }).then(function(j){ LEIS = {}; j.trechos.forEach(function(t, i){ t.ordem = i; LEIS[t.id] = t; }); LEIS._lista = j.trechos; return LEIS; });
  }
  function carregarResumos(){
    if(RESUMOS) return Promise.resolve(RESUMOS);
    var nome = (TJ.mapa && TJ.mapa.res) || 'resumos-v6.json';
    return token().then(function(t){ return fetch(SB + '/storage/v1/object/authenticated/app/' + nome, { headers:{ apikey:ANON, Authorization:'Bearer ' + t } }); })
      .then(function(r){ return r.ok ? r.json() : {}; }).catch(function(){ return {}; }).then(function(j){ RESUMOS = j || {}; return RESUMOS; });
  }
  var ESTILOS = { y:'#fef08a', g:'#bbf7d0', b:'#bfdbfe', p:'#fbcfe8', o:'#fed7aa' };
  // texto com grifos: aplica as marcas por caractere e monta trechos
  function textoMarcado(txt, marcas, artPrefixo){
    var n = txt.length, cor = new Array(n), neg = new Array(n), sub = new Array(n);
    if(artPrefixo){ var m = txt.match(/^Art(?:igo|\.)?\s*[\d.]+\s*[º°o]?\s*(?:-\s*[A-Z]+)?\.?/); if(m) for(var i = 0; i < m[0].length; i++) neg[i] = 1; }
    (marcas || []).forEach(function(k){ for(var i = Math.max(0, k[0]); i < Math.min(n, k[1]); i++){
      if(k[2] === 'x'){ cor[i] = 0; sub[i] = 0; neg[i] = 0; } else if(k[2] === 'B') neg[i] = 1; else if(k[2] === 'U') sub[i] = 1; else cor[i] = k[2]; } });
    var out = '', i = 0;
    while(i < n){ var j = i; while(j < n && cor[j] === cor[i] && neg[j] === neg[i] && sub[j] === sub[i]) j++;
      var s = esc(txt.slice(i, j)), st = '';
      if(cor[i]) st += 'background:' + ESTILOS[cor[i]] + ';';
      if(neg[i]) st += 'font-weight:700;'; if(sub[i]) st += 'text-decoration:underline;';
      out += st ? '<span class="mk' + (cor[i] ? ' mc' : '') + '" style="' + st + '">' + s + '</span>' : s; i = j; }
    return out;
  }
  function chaveTrecho(t){ return 'e' + t.id; }
  function renderTrecho(t, S){
    var k = chaveTrecho(t), L = ((S.l || {})[k]) || {}, I = ((S.i || {})[k]) || [], onde = (S.o || {})[k];
    var html = '';
    t.itens.forEach(function(it){
      var marcado = !!L[it.id] || I.indexOf(it.id) >= 0;
      if(it.tipo === 'cab'){ html += '<h3 class="lcab' + (leiRevisao ? ' rv' : '') + '">' + esc(it.txt) + '</h3>'; return; }
      if(leiRevisao && !marcado) return;
      var imp = I.indexOf(it.id) >= 0;
      html += '<p class="li ' + it.tipo + (imp ? ' imp' : '') + (onde === it.id ? ' onde' : '') + '" data-t="' + t.id + '" data-item="' + esc(it.id) + '">'
        + '<span class="lt">' + textoMarcado(it.txt, L[it.id], it.tipo === 'art') + '</span>'
        + (it.tipo === 'art' ? '<span class="lacoes"><button class="la bot" data-bot="1" title="Tutor: explicar este artigo" aria-label="Tutor: explicar este artigo">?</button><button class="la" data-imp="1" title="Marcar importante" aria-label="Marcar importante">' + (imp ? '★' : '☆') + '</button><button class="la" data-onde="1" title="Marcar onde parei" aria-label="Marcar onde parei">⚑</button></span>' : '') + '</p>';
    });
    if(leiRevisao && html.indexOf('class="li') < 0) html += '<p class="s">Nada grifado ou marcado neste trecho ainda.</p>';
    return html;
  }
  function barraLei(){
    var b = function(a, t, l, x){ return '<button class="tb' + (x || '') + '" data-ferr="' + a + '" title="' + t + '" aria-label="' + t + '">' + l + '</button>'; };
    return '<div class="lbar" id="lbar">'
      + ['y','g','b','p','o'].map(function(c){ return '<button class="tb cor" data-ferr="' + c + '" title="Grifar" aria-label="Grifar" style="--c:' + ESTILOS[c] + '"><i></i></button>'; }).join('')
      + b('B', 'Negrito', '<b>B</b>') + b('U', 'Sublinhado', '<u>S</u>') + b('x', 'Limpar formatação', '⌫')
      + '<span class="sep"></span>' + b('menos', 'Diminuir letra', 'A−') + b('mais', 'Aumentar letra', 'A+')
      + b('escuro', 'Tema escuro', leiPref.escuro ? '☀' : '☾') + b('revisao', 'Modo revisão: só o grifado e o marcado', 'Revisão', leiRevisao ? ' on' : '')
      + '</div>';
  }
  function paginaLei(v){
    v.insertAdjacentHTML('beforeend', '<section><div class="page-h"><h1>Lei seca</h1><p>Carregando…</p></div></section>');
    Promise.all([carregarLeis(), carregarResumos()]).then(function(){ if(rotaAtual() !== 'lei' && rotaAtual() !== 'leis') return; var s = v.querySelector('section'); if(s) s.outerHTML = '<section>' + conteudoLei() + '</section>'; aplicarPrefLei(); rolarOnde(); })
      .catch(function(){ var s = v.querySelector('section'); if(s) s.innerHTML = '<div class="card empty"><div class="t">Não foi possível carregar a lei</div><div>Confira a internet e tente de novo.</div></div>'; });
  }
  function aplicarPrefLei(){ var w = document.querySelector('.leitura'); if(!w) return; w.style.fontSize = (leiPref.fs || 17) + 'px'; document.body.classList.toggle('lei-escuro', !!leiPref.escuro); }
  function conteudoLei(){
    var S = lerS(), r = rotaAtual(), arg = (location.hash.split('/')[2] || '');
    if(r === 'leis' && !arg){
      var grupos = {};
      LEIS._lista.forEach(function(t){ (grupos[t.mat] = grupos[t.mat] || []).push(t); });
      return cabecalho('leis') + Object.keys(grupos).map(function(g){
        return '<section class="semana"><div class="sem-h"><h2>' + esc(g) + '</h2></div><div class="card">' + grupos[g].map(function(t){
          var o = (S.o || {})[chaveTrecho(t)];
          return '<a class="xrow lk" href="#/leis/' + t.id + '"><div class="main"><div class="t">' + esc(t.titulo) + '</div><div class="s">' + t.itens.filter(function(i){ return i.tipo === 'art'; }).length + ' artigos' + (o ? ' · parou aqui' : '') + '</div></div><span class="seta d"></span></a>';
        }).join('') + '</div></section>';
      }).join('');
    }
    var trs, meta = null, dia = null, titulo, sub;
    if(r === 'lei'){
      PLANO.forEach(function(d){ d.metas.forEach(function(m){ if(m.id === arg){ meta = m; dia = d; } }); });
      trs = (LEIMETAS[arg] || []).map(function(id){ return LEIS[id]; }).filter(Boolean);
      if(!meta || !trs.length) return '<div class="card empty"><div class="t">Lei não encontrada para esta meta</div></div>';
      titulo = meta.assunto; sub = esc(meta.materia) + ' · ' + DOW[dia.dow] + ', ' + dataBR(dia.data);
    } else {
      var t0 = LEIS[+arg]; if(!t0) return '<div class="card empty"><div class="t">Trecho não encontrado</div></div>';
      trs = [t0]; titulo = t0.titulo; sub = esc(t0.mat);
    }
    var map = (TJ.mapa && TJ.mapa.tecLinks) || {};
    var tec = meta && meta.tec ? (meta.tec.links || [meta.tec]).map(function(l){ return '<a class="btn sm" href="' + esc(map[l.url] || l.url) + '" target="_blank" rel="noopener">Questões</a>'; })[0] : '';
    var audio = meta ? audiosMeta(meta.id) : (function(){ var m0 = trs[0].metas[0]; return m0 ? audiosMeta(m0) : ''; })();
    var onde = trs.map(function(t){ var o = (S.o || {})[chaveTrecho(t)]; if(!o) return ''; var it = t.itens.filter(function(i){ return i.id === o; })[0]; return it ? '<button class="btn sm continuar" data-irpara="' + t.id + ':' + esc(o) + '">Continuar de onde parei · ' + esc(it.art ? 'Art. ' + it.art : it.txt.slice(0, 30)) + '</button>' : ''; }).join('');
    var resumo = meta && RESUMOS && RESUMOS[meta.id];
    var abas = '<div class="abas"><button class="aba' + (leiAba === 'lei' ? ' on' : '') + '" data-aba="lei">Leitura na íntegra</button>' + (resumo ? '<button class="aba' + (leiAba === 'resumo' ? ' on' : '') + '" data-aba="resumo">Resumo</button>' : '') + '</div>';
    var corpo = (leiAba === 'resumo' && resumo) ? '<div class="leitura resumo-txt">' + resumo + '</div>'
      : '<div class="leitura">' + trs.map(function(t){ return (trs.length > 1 || r === 'lei' ? '<div class="ltrecho">' + esc(t.titulo) + '</div>' : '') + renderTrecho(t, S); }).join('') + '</div>';
    var prox = '';
    if(meta){ var achou = false, nx = null; PLANO.forEach(function(d){ d.metas.forEach(function(m){ if(achou && !nx && m.mat === meta.mat && LEIMETAS[m.id] && m.assunto.indexOf('reforço') < 0) nx = m; if(m.id === meta.id) achou = true; }); }); if(nx) prox = '<a class="btn" href="#/lei/' + nx.id + '">Próximo trecho →</a>'; }
    else { var lst = LEIS._lista, i0 = trs[0].ordem; if(lst[i0 + 1]) prox = '<a class="btn" href="#/leis/' + lst[i0 + 1].id + '">Próximo trecho →</a>'; }
    return '<a class="voltar" href="' + (meta ? 'javascript:history.back()' : '#/leis') + '">← Voltar</a>'
      + '<div class="lhead"><div class="s">' + sub + '</div><h1>' + esc(titulo) + '</h1><div class="acoes">' + tec + onde + '</div>' + audio + '</div>'
      + abas + (leiAba === 'lei' ? barraLei() : '') + corpo
      + '<div class="lfim"><span class="s">Toque em ⚑ ao lado de um artigo para marcar onde parou.</span>' + prox + '</div>';
  }
  function rolarOnde(alvo){
    var el = alvo ? document.querySelector('.li[data-t="' + alvo.split(':')[0] + '"][data-item="' + alvo.split(':').slice(1).join(':') + '"]') : null;
    if(el) el.scrollIntoView({ block:'center' });
  }
  // seleção → grifo
  var ultimaSel = null;
  document.addEventListener('selectionchange', function(){
    var s = window.getSelection(); if(!s || s.isCollapsed || !s.rangeCount) return;
    var r0 = s.getRangeAt(0), c = r0.commonAncestorContainer; c = c.nodeType === 1 ? c : c.parentNode;
    if(c.closest && c.closest('.leitura')) ultimaSel = r0.cloneRange();
  });
  function offsetEm(el, node, off){ var r = document.createRange(); r.setStart(el, 0); r.setEnd(node, off); return r.toString().length; }
  function grifar(estilo){
    var rg = ultimaSel; if(!rg) return false;
    var S = lerS(); S.l = S.l || {}; var mud = false;
    document.querySelectorAll('.leitura .li').forEach(function(p){
      if(!rg.intersectsNode(p)) return;
      var lt = p.querySelector('.lt'), n = lt.textContent.length;
      var ini = lt.contains(rg.startContainer) ? offsetEm(lt, rg.startContainer, rg.startOffset) : 0;
      var fim = lt.contains(rg.endContainer) ? offsetEm(lt, rg.endContainer, rg.endOffset) : n;
      if(fim <= ini) return;
      var k = 'e' + p.getAttribute('data-t'), id = p.getAttribute('data-item');
      S.l[k] = S.l[k] || {}; var L = S.l[k][id] = S.l[k][id] || [];
      if(estilo === 'x' && ini === 0 && fim >= n) delete S.l[k][id]; else L.push([ini, fim, estilo]);
      mud = true;
    });
    if(mud){ salvar(S); ultimaSel = null; window.getSelection().removeAllRanges(); var y = window.scrollY; render(); window.scrollTo(0, y); }
    return mud;
  }
  document.addEventListener('mousedown', function(ev){ if(ev.target.closest && ev.target.closest('.lbar')) ev.preventDefault(); }, true);
  document.addEventListener('click', function(ev){
    var t = ev.target.closest && ev.target.closest('[data-ferr],[data-aba],[data-imp],[data-onde],[data-irpara]'); if(!t) return;
    var y = window.scrollY;
    if(t.hasAttribute('data-aba')){ leiAba = t.getAttribute('data-aba'); render(); return; }
    if(t.hasAttribute('data-irpara')){ rolarOnde(t.getAttribute('data-irpara')); return; }
    if(t.hasAttribute('data-imp') || t.hasAttribute('data-onde')){
      var p = t.closest('.li'), k = 'e' + p.getAttribute('data-t'), id = p.getAttribute('data-item'), S = lerS();
      if(t.hasAttribute('data-imp')){ S.i = S.i || {}; var I = S.i[k] = S.i[k] || []; var j = I.indexOf(id); if(j >= 0) I.splice(j, 1); else I.push(id); }
      else { S.o = S.o || {}; S.o[k] = id; }
      salvar(S); render(); window.scrollTo(0, y); return;
    }
    var f = t.getAttribute('data-ferr');
    if(/^[ygbpoBUx]$/.test(f)){ if(!grifar(f)) mostrarDica('Selecione um trecho do texto e toque na cor.'); return; }
    if(f === 'mais') leiPref.fs = Math.min(24, (leiPref.fs || 17) + 1);
    if(f === 'menos') leiPref.fs = Math.max(13, (leiPref.fs || 17) - 1);
    if(f === 'escuro') leiPref.escuro = !leiPref.escuro;
    if(f === 'revisao') leiRevisao = !leiRevisao;
    salvaPref(); render(); window.scrollTo(0, y);
  });
  function mostrarDica(txt){ var d = document.createElement('div'); d.className = 'dica-t'; d.textContent = txt; document.body.appendChild(d); setTimeout(function(){ d.remove(); }, 2200); }

  // ---------- Tutor (chat sobre o artigo) ----------
  var tutor = { ctx:'', titulo:'', msgs:[], ocupado:false };
  function mdSimples(t){
    return esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/^#{1,4}\s*(.+)$/gm, '<b>$1</b>')
      .replace(/^\s*[-•]\s+(.+)$/gm, '<span class="tli">$1</span>').replace(/\n/g, '<br>').replace(/<\/span><br>/g, '</span>');
  }
  function ctxGeral(){
    var r = rotaAtual(), x = infoRota(r), d = diaAtual(), S = lerS(), M = S.m || {};
    var linhas = ['Página aberta: ' + (x ? x[1] : r), 'Dia do plano: ' + (DOW[d.dow] || '') + ', ' + dataBR(d.data) + ' (semana ' + d.semana + ')', 'Metas do dia:'];
    d.metas.forEach(function(m){ var st = M[m.id] || {}; linhas.push('- ' + m.materia + ': ' + m.assunto + (st.done ? ' (concluída)' : '') + ((st.a || st.e) ? ' — ' + (st.a || 0) + ' acertos, ' + (st.e || 0) + ' erros' : '')); });
    var lt = document.querySelector('.lhead h1'); if(lt) linhas.push('Lendo na lei seca: ' + lt.textContent);
    return linhas.join('\n');
  }
  function abrirTutorGeral(){
    var p = $('tutor');
    if(p && tutor.msgs.length){ p.className = 'tutor on'; document.body.classList.add('tt-aberto'); tutor.ctx = ctxGeral() + (tutor.artigo ? '\n\n' + tutor.artigo : ''); return; }
    abrirTutor(ctxGeral(), 'Tire dúvidas de qualquer matéria', true);
  }
  function abrirTutor(ctx, titulo, geral){
    tutor.ctx = ctx; tutor.titulo = titulo; tutor.msgs = []; tutor.artigo = geral ? '' : ctx;
    var p = $('tutor'); if(!p){ p = document.createElement('div'); p.id = 'tutor'; document.body.appendChild(p); }
    p.className = 'tutor on'; document.body.classList.add('tt-aberto');
    p.innerHTML = '<div class="tt-h"><div><b>Tutor</b><div class="s">' + esc(titulo) + '</div></div><div class="tt-ac">' + (geral ? '' : '<button class="tb" data-tt="novo" title="Conversa geral" aria-label="Conversa geral">＋</button>') + '<button class="tb" data-tt="fechar" aria-label="Fechar">✕</button></div></div>'
      + '<div class="tt-m" id="ttM"><div class="tt-b bot">' + (geral ? 'Oi! Sou o tutor do Escrevente 2027. Pergunte sobre qualquer matéria, peça uma explicação ou uma questão para treinar.' : 'Oi! Escolha uma opção ou pergunte o que quiser sobre este artigo.') + '</div></div>'
      + '<div class="tt-chips">' + (geral
        ? '<button class="chip" data-tt="Me ajude a organizar o estudo de hoje com base nas minhas metas.">Organizar meu dia</button><button class="chip" data-tt="Me teste: faça uma questão estilo VUNESP sobre uma das metas de hoje.">Me teste</button><button class="chip" data-tt="Explique de forma simples o assunto da primeira meta de hoje que ainda não concluí.">Explicar a meta de hoje</button>'
        : '<button class="chip" data-tt="Explique este artigo de forma simples, com um exemplo.">Explicar simples</button><button class="chip" data-tt="Quais são as pegadinhas da VUNESP neste artigo e o que devo memorizar?">Pegadinhas VUNESP</button><button class="chip" data-tt="Me teste: faça uma questão estilo VUNESP sobre este artigo.">Me teste</button>') + '</div>'
      + '<form class="tt-f" id="ttF"><input id="ttI" placeholder="' + (geral ? 'Pergunte o que quiser…' : 'Pergunte sobre o artigo…') + '" autocomplete="off"><button class="btn primary sm" type="submit">Enviar</button></form>';
    $('ttF').onsubmit = function(ev){ ev.preventDefault(); var v = $('ttI').value.trim(); if(v){ $('ttI').value = ''; perguntar(v); } };
  }
  function addMsg(cls, html){ var m = $('ttM'); m.insertAdjacentHTML('beforeend', '<div class="tt-b ' + cls + '">' + html + '</div>'); m.scrollTop = m.scrollHeight; return m.lastElementChild; }
  function perguntar(txt){
    if(tutor.ocupado) return; tutor.ocupado = true;
    tutor.msgs.push({ role:'user', content:txt }); addMsg('eu', esc(txt));
    var esp = addMsg('bot carregando', 'Pensando…');
    token().then(function(t){ return fetch('/api/tutor', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + t }, body: JSON.stringify({ contexto: tutor.ctx, mensagens: tutor.msgs }) }); })
      .then(function(r){ return r.json().then(function(j){ if(!r.ok) throw j; return j; }); })
      .then(function(j){ tutor.msgs.push({ role:'assistant', content:j.texto }); esp.className = 'tt-b bot'; esp.innerHTML = mdSimples(j.texto || 'Sem resposta.'); })
      .catch(function(e){ tutor.msgs.pop(); esp.className = 'tt-b bot erro'; esp.textContent = (e && e.erro === 'limite') ? 'Limite grátis do tutor atingido por agora. Tente de novo daqui a pouco.' : (e && e.erro === 'ia') ? 'O tutor está indisponível agora. Tente de novo em instantes.' : 'Não consegui responder. Confira a internet e tente de novo.'; })
      .then(function(){ tutor.ocupado = false; var m = $('ttM'); if(m) m.scrollTop = m.scrollHeight; });
  }
  function contextoArtigo(p){
    var tid = +p.getAttribute('data-t'), id = p.getAttribute('data-item'), t = LEIS && LEIS[tid]; if(!t) return null;
    var i = t.itens.findIndex(function(x){ return x.id === id; }), linhas = [], cab = [];
    for(var k = i - 1; k >= 0 && cab.length < 3; k--){ if(t.itens[k].tipo === 'cab') cab.unshift(t.itens[k].txt); else if(cab.length) break; }
    for(var j = i; j < t.itens.length; j++){ var x = t.itens[j]; if(j > i && (x.tipo === 'art' || x.tipo === 'cab')) break; linhas.push(x.txt); }
    return { ctx: 'Lei/trecho: ' + t.titulo + (cab.length ? '\nLocalização: ' + cab.join(' > ') : '') + '\n\n' + linhas.join('\n'), titulo: (t.itens[i].art ? 'Art. ' + t.itens[i].art + ' · ' : '') + t.titulo };
  }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-bot],[data-tt]'); if(!b) return;
    if(b.hasAttribute('data-bot')){ var c = contextoArtigo(b.closest('.li')); if(c) abrirTutor(c.ctx, c.titulo); return; }
    var a = b.getAttribute('data-tt');
    if(a === 'fechar'){ $('tutor').className = 'tutor'; document.body.classList.remove('tt-aberto'); return; }
    if(a === 'novo'){ tutor.msgs = []; abrirTutor(ctxGeral(), 'Tire dúvidas de qualquer matéria', true); return; }
    if(a === 'abrir'){ abrirTutorGeral(); return; }
    perguntar(a);
  });

  // ---------- Caderno de erros ----------
  var ERROS = null, errosDe = null, errosMat = '', errosPend = false;
  var TIPOS_ERRO = { erro_recorrente:['Erro recorrente','warn'], pegadinha:['Pegadinha','brand'], letra_da_lei:['Letra da lei','ok'] };
  function minhaPessoa(){ var e = ((TJ.sessao && TJ.sessao.email) || '').toLowerCase(); return e.indexOf('marianne') === 0 ? 'Marianne' : 'Julia'; }
  var CAMPOS_ERRO = [['dispositivo','Dispositivo'],['letra_da_lei','Letra da lei'],['o_que_saber','O que preciso saber'],['pegadinha','Atenção à pegadinha'],['jurisprudencia','Jurisprudência / súmula'],['como_cobra','Como a banca pode cobrar']];
  function cardErro(x, previa){
    var campos = CAMPOS_ERRO;
      var tp = TIPOS_ERRO[x.tipo] || [x.tipo, ''];
      var tab = '';
      if(x.tabela && x.tabela.colunas){ tab = '<div class="er-tab"><table><thead><tr>' + x.tabela.colunas.map(function(c){ return '<th>' + mdSimples(String(c)) + '</th>'; }).join('') + '</tr></thead><tbody>' + (x.tabela.linhas || []).map(function(l){ return '<tr>' + l.map(function(c){ return '<td>' + mdSimples(String(c)) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>'; }
      if(!previa) return '<details class="card er' + (x.revisado ? ' rev' : '') + '" id="er_' + x.id + '"><summary><div class="er-s"><div class="meta-h">' + '<span class="tag ' + tp[1] + '">' + tp[0] + '</span><span class="tag">' + esc(x.materia) + '</span>'
        + (x.vezes_errado > 1 ? '<span class="tag warn num">errou ' + x.vezes_errado + '×</span>' : '') + (x.conferir ? '<span class="tag warn">Conferir na lei</span>' : '') + (x.revisado ? '<span class="tag ok">Revisado</span>' : '') + '</div>'
        + '<h3>' + esc(x.tema) + '</h3>' + (x.dispositivo ? '<div class="s">' + mdSimples(x.dispositivo) + '</div>' : '') + '</div><span class="seta" aria-hidden="true"></span></summary><div class="er-corpo">'
        + campos.filter(function(c){ return x[c[0]] && c[0] !== 'dispositivo'; }).map(function(c){ return '<div class="er-c' + (c[0] === 'pegadinha' ? ' peg' : '') + '"><div class="er-l">' + c[1] + '</div><div>' + mdSimples(x[c[0]]) + '</div></div>'; }).join('')
        + tab + '<div class="meta-f"><span class="s">' + (x.fonte ? esc(x.fonte) + ' · ' : '') + 'atualizado em ' + new Date(x.atualizado_em).toLocaleDateString('pt-BR') + '</span>'
        + '<span class="er-acoes">' + (x.pessoa === minhaPessoa() ? '<button class="btn sm ghost" data-tirar="' + x.id + '">' + (tirarPend === x.id ? 'Confirmar: tirar do caderno' : 'Tirar do caderno') + '</button>' : '') + '<label class="chk"><input type="checkbox" data-revisado="' + x.id + '"' + (x.revisado ? ' checked' : '') + '> Revisado</label></span></div></div></details>';
      return '<article class="card er' + (x.revisado ? ' rev' : '') + '"><div class="meta-h"><span class="tag ' + tp[1] + '">' + tp[0] + '</span><span class="tag">' + esc(x.materia) + '</span>'
        + (x.vezes_errado > 1 ? '<span class="tag warn num">errou ' + x.vezes_errado + '×</span>' : '') + (x.conferir ? '<span class="tag warn">Conferir na lei</span>' : '') + '</div>'
        + '<h3>' + esc(x.tema) + '</h3>'
        + campos.filter(function(c){ return x[c[0]]; }).map(function(c){ return '<div class="er-c' + (c[0] === 'pegadinha' ? ' peg' : '') + '"><div class="er-l">' + c[1] + '</div><div>' + mdSimples(x[c[0]]) + '</div></div>'; }).join('')
        + tab + '<div class="meta-f"><span class="s">' + (x.fonte ? esc(x.fonte) + ' · ' : '') + (x.atualizado_em ? 'atualizado em ' + new Date(x.atualizado_em).toLocaleDateString('pt-BR') : 'prévia') + '</span>'
        + (previa ? '<span class="tag brand">Gabarito: ' + esc(x.gabarito || '?') + '</span></div></article>' : '<label class="chk"><input type="checkbox" data-revisado="' + x.id + '"' + (x.revisado ? ' checked' : '') + '> Revisado</label></div></article>');
  }
  var tirarPend = null, tirarTimer = null, ultimoTirado = null;
  function marcarRemovido(id, v){
    return rest('registros?id=eq.' + encodeURIComponent(id), { method:'PATCH', prefer:'return=minimal', body: JSON.stringify({ removido: v }) });
  }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-tirar],[data-desfazer]'); if(!b) return;
    ev.preventDefault();
    if(b.hasAttribute('data-desfazer')){
      var x0 = ultimoTirado; if(!x0) return; ultimoTirado = null; var dd = $('desfazer'); if(dd) dd.remove();
      marcarRemovido(x0.id, false).then(function(){ ERROS.push(x0); ERROS.sort(function(a, b){ return a.atualizado_em < b.atualizado_em ? 1 : -1; }); reRender(); }).catch(function(){ mostrarDica('Não consegui desfazer.'); });
      return;
    }
    var id = b.getAttribute('data-tirar');
    if(tirarPend !== id){ tirarPend = id; clearTimeout(tirarTimer); tirarTimer = setTimeout(function(){ tirarPend = null; if(rotaAtual() === 'erros') reRender(); }, 4000); reRender(); return; }
    tirarPend = null; clearTimeout(tirarTimer);
    var x = (ERROS || []).filter(function(r){ return r.id === id; })[0];
    marcarRemovido(id, true).then(function(){
      ERROS = ERROS.filter(function(r){ return r.id !== id; }); ultimoTirado = x; reRender();
      var d = $('desfazer'); if(d) d.remove(); d = document.createElement('div'); d.id = 'desfazer'; d.className = 'dica-t';
      d.innerHTML = 'Tirado do caderno. <button class="lnk" data-desfazer="1">Desfazer</button>'; document.body.appendChild(d);
      setTimeout(function(){ if(d.parentNode) d.remove(); }, 6000);
    }).catch(function(){ mostrarDica('Não consegui tirar. Tente de novo.'); });
  });
  var erForm = { aberto:false, img:null, previa:null, dup:null, outra:null, ocupado:false, msg:'' };
  function formErro(){
    var eu = minhaPessoa();
    if(!erForm.aberto) return '<div style="margin-bottom:16px"><button class="btn primary" data-er="abrir">+ Registrar erro</button></div>';
    if(erForm.previa){
      var p = erForm.previa;
      return '<div class="card er-form"><h2>Correção</h2>'
        + (erForm.dup ? '<div class="aviso">Você já tem este assunto no caderno (<b>' + esc(erForm.dup.tema) + '</b>). Ao salvar, eu junto as informações e marco <b>errou ' + ((erForm.dup.vezes_errado || 1) + 1) + '×</b>.</div>' : '')
        + (erForm.outra ? '<div class="aviso">' + (eu === 'Julia' ? 'A Marianne' : 'A Julia') + ' também já errou este assunto.</div>' : '')
        + cardErro(p, true)
        + '<div class="acoes" style="margin-top:12px"><button class="btn primary" data-er="salvar"' + (erForm.ocupado ? ' disabled' : '') + '>Salvar no caderno de ' + eu + '</button><button class="btn" data-er="descartar">Descartar</button></div>'
        + (erForm.msg ? '<div class="msg erro">' + esc(erForm.msg) + '</div>' : '') + '</div>';
    }
    return '<div class="card er-form"><h2>Registrar erro</h2><p class="s" style="margin:0 0 12px">Cole a questão ou mande um print. A correção sai pronta e vai para o caderno de <b>' + eu + '</b>.</p>'
      + '<label class="f"><span>Questão (enunciado e alternativas)</span><textarea id="erTexto" rows="5" placeholder="Cole aqui o texto da questão…"></textarea></label>'
      + '<label class="f" style="margin-top:10px"><span>Ou um print da questão</span><input type="file" id="erImg" accept="image/*"></label>'
      + (erForm.img ? '<img class="er-prev" src="' + erForm.img + '" alt="Print da questão">' : '')
      + '<div class="campos" style="grid-template-columns:1fr 1fr;max-width:420px"><label class="f"><span>Marquei</span><input id="erMarcada" placeholder="ex.: C"></label><label class="f"><span>Gabarito (se souber)</span><input id="erCorreta" placeholder="ex.: B"></label></div>'
      + '<label class="f obs"><span>Observação (opcional)</span><textarea id="erObs" rows="2" placeholder="Comentário do professor, dúvida…"></textarea></label>'
      + '<div class="acoes" style="margin-top:12px"><button class="btn primary" data-er="corrigir"' + (erForm.ocupado ? ' disabled' : '') + '>' + (erForm.ocupado ? 'Corrigindo…' : 'Corrigir') + '</button><button class="btn" data-er="fechar">Cancelar</button></div>'
      + (erForm.msg ? '<div class="msg erro">' + esc(erForm.msg) + '</div>' : '') + '</div>';
  }
  function normaliza(t){ return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function acharDup(p, pessoa){
    return (ERROS || []).filter(function(x){ return x.pessoa === pessoa && x.materia === p.materia && ((p.dispositivo && normaliza(x.dispositivo) === normaliza(p.dispositivo)) || normaliza(x.tema) === normaliza(p.tema)); })[0] || null;
  }
  function reduzirImagem(file){
    return new Promise(function(ok, falha){
      var fr = new FileReader(); fr.onerror = falha;
      fr.onload = function(){ var im = new Image(); im.onerror = falha; im.onload = function(){
        var esc2 = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.round(im.width * esc2); c.height = Math.round(im.height * esc2);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); ok(c.toDataURL('image/jpeg', 0.82)); }; im.src = fr.result; };
      fr.readAsDataURL(file);
    });
  }
  function reRender(){ var y = window.scrollY; render(); window.scrollTo(0, y); }
  document.addEventListener('change', function(ev){
    if(ev.target.id !== 'erImg' || !ev.target.files[0]) return;
    var t = $('erTexto') ? $('erTexto').value : '';
    reduzirImagem(ev.target.files[0]).then(function(d){ erForm.img = d; erForm.texto = t; reRender(); if($('erTexto')) $('erTexto').value = erForm.texto || ''; })
      .catch(function(){ erForm.msg = 'Não consegui ler essa imagem.'; reRender(); });
  });
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-er]'); if(!b) return;
    var a = b.getAttribute('data-er'), eu = minhaPessoa();
    if(a === 'abrir'){ erForm = { aberto:true }; reRender(); return; }
    if(a === 'fechar' || a === 'descartar'){ erForm = { aberto: a === 'descartar' }; reRender(); return; }
    if(a === 'corrigir'){
      var texto = ($('erTexto').value || '').trim();
      if(!texto && !erForm.img){ erForm.msg = 'Cole a questão ou escolha um print.'; reRender(); return; }
      var dados = { texto: texto, imagem: erForm.img, marcada: $('erMarcada').value, correta: $('erCorreta').value, obs: $('erObs').value };
      erForm.ocupado = true; erForm.msg = ''; erForm.texto = texto; reRender();
      token().then(function(t){ return fetch('/api/erro', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + t }, body: JSON.stringify(dados) }); })
        .then(function(r){ return r.json().then(function(j){ if(!r.ok) throw j; return j; }); })
        .then(function(j){
          var p = j.registro; erForm.previa = p; erForm.dup = acharDup(p, eu); erForm.outra = acharDup(p, eu === 'Julia' ? 'Marianne' : 'Julia');
          erForm.ocupado = false; erForm.msg = ''; reRender();
        })
        .catch(function(e){ erForm.ocupado = false; erForm.msg = (e && e.erro === 'limite') ? 'Limite grátis de correções atingido por agora. Tente de novo mais tarde.' : 'Não consegui corrigir agora. Tente de novo.'; reRender(); if($('erTexto')) $('erTexto').value = erForm.texto || ''; });
      return;
    }
    if(a === 'salvar'){
      var p = erForm.previa, d = erForm.dup, req;
      erForm.ocupado = true; reRender();
      var campos = { dispositivo:p.dispositivo || null, letra_da_lei:p.letra_da_lei || null, o_que_saber:p.o_que_saber || null, pegadinha:p.pegadinha || null, jurisprudencia:p.jurisprudencia || null, como_cobra:p.como_cobra || null, tabela:(p.tabela && p.tabela.colunas) ? p.tabela : null, fonte:p.fonte || null, conferir:!!p.conferir, questao: questaoValida(p.questao) ? p.questao : null };
      if(d){
        var junta = function(velho, novo){ if(!novo) return velho || null; if(!velho) return novo; return velho.indexOf(novo) >= 0 ? velho : velho + '\n' + novo; };
        var upd = { o_que_saber: junta(d.o_que_saber, campos.o_que_saber), pegadinha: junta(d.pegadinha, campos.pegadinha), como_cobra: junta(d.como_cobra, campos.como_cobra),
          dispositivo: d.dispositivo || campos.dispositivo, letra_da_lei: d.letra_da_lei || campos.letra_da_lei, jurisprudencia: d.jurisprudencia || campos.jurisprudencia,
          tabela: d.tabela || campos.tabela, questao: questaoValida(d.questao) ? d.questao : campos.questao, fonte: junta(d.fonte, campos.fonte), conferir: !!(d.conferir || campos.conferir),
          vezes_errado: (d.vezes_errado || 1) + 1, tipo: 'erro_recorrente', revisado: false, atualizado_em: new Date().toISOString() };
        req = rest('registros?id=eq.' + encodeURIComponent(d.id), { method:'PATCH', prefer:'return=minimal', body: JSON.stringify(upd) });
      } else {
        req = rest('registros', { method:'POST', prefer:'return=minimal', body: JSON.stringify(Object.assign({ pessoa: eu, materia: p.materia, tema: p.tema, tipo: p.tipo }, campos)) });
      }
      req.then(function(){ ERROS = null; errosDe = eu; errosMat = ''; erForm = { aberto:true }; mostrarDica(d ? 'Registro atualizado no seu caderno.' : 'Erro salvo no seu caderno.'); render(); })
        .catch(function(){ erForm.ocupado = false; erForm.msg = 'Não consegui salvar. Tente de novo.'; reRender(); });
    }
  });
  function paginaErros(r){
    if(!ERROS){ rest('registros?select=*&removido=eq.false&order=atualizado_em.desc').then(function(j){ ERROS = j || []; if(rotaAtual() === 'erros') render(); }).catch(function(){ ERROS = []; if(rotaAtual() === 'erros') render(); }); return cabecalho(r) + '<div class="card empty">Carregando…</div>'; }
    errosDe = errosDe || minhaPessoa();
    var daPessoa = ERROS.filter(function(x){ return x.pessoa === errosDe; });
    var mats = []; daPessoa.forEach(function(x){ if(mats.indexOf(x.materia) < 0) mats.push(x.materia); }); mats.sort();
    var lista = daPessoa.filter(function(x){ return (!errosMat || x.materia === errosMat) && (!errosPend || !x.revisado); });
    var pend = daPessoa.filter(function(x){ return !x.revisado; }).length;
    var abas = '<div class="abas">' + ['Julia','Marianne'].map(function(n){ var c = ERROS.filter(function(x){ return x.pessoa === n; }).length; return '<button class="aba' + (errosDe === n ? ' on' : '') + '" data-errosde="' + n + '">' + n + ' <span class="s num">' + c + '</span></button>'; }).join('') + '</div>';
    var chips = '<div class="chips" style="margin-top:16px">' + [''].concat(mats).map(function(c){ return '<button class="chip' + (errosMat === c ? ' on' : '') + '" data-errosmat="' + esc(c) + '">' + (c || 'Todas') + '</button>'; }).join('')
      + '<button class="chip' + (errosPend ? ' on' : '') + '" data-errospend="1">Só não revisados · ' + pend + '</button></div>';
    var cards = lista.map(function(x){ return cardErro(x); }).join('');
    if(!daPessoa.length) cards = '<div class="card empty"><div class="t">Caderno vazio</div><div>Mande no chat do Claude as questões que ' + (errosDe === minhaPessoa() ? 'você errou' : errosDe + ' errou') + ' e elas aparecem aqui, organizadas por matéria.</div></div>';
    else if(!lista.length) cards = '<div class="card empty"><div class="t">Nada com esse filtro</div></div>';
    var modos = '<div class="seg"><button class="' + (errosModo === 'caderno' ? 'on' : '') + '" data-ermodo="caderno">Caderno</button><button class="' + (errosModo === 'revisar' ? 'on' : '') + '" data-ermodo="revisar">Revisar</button></div>';
    if(errosModo === 'revisar'){
      var meus = ERROS.filter(function(x){ return x.pessoa === minhaPessoa(); }), mm = []; meus.forEach(function(x){ if(mm.indexOf(x.materia) < 0) mm.push(x.materia); }); mm.sort();
      var ch = rev ? '' : '<div class="chips">' + [''].concat(mm).map(function(c){ return '<button class="chip' + (errosMat === c ? ' on' : '') + '" data-errosmat="' + esc(c) + '">' + (c || 'Todas') + '</button>'; }).join('') + '<button class="chip' + (errosPend ? ' on' : '') + '" data-errospend="1">Só não revisados</button></div>';
      return cabecalho(r) + modos + ch + telaRevisar();
    }
    return cabecalho(r) + modos + formErro() + abas + chips + '<div class="er-lista">' + cards + '</div>';
  }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-errosde],[data-errosmat],[data-errospend]'); if(!b) return;
    if(b.hasAttribute('data-errosde')){ errosDe = b.getAttribute('data-errosde'); errosMat = ''; }
    else if(b.hasAttribute('data-errosmat')) errosMat = b.getAttribute('data-errosmat');
    else errosPend = !errosPend;
    var y = window.scrollY; render(); window.scrollTo(0, y);
  });
  document.addEventListener('change', function(ev){
    var el = ev.target; if(!el.hasAttribute || !el.hasAttribute('data-revisado')) return;
    var id = el.getAttribute('data-revisado'), v = el.checked, reg = (ERROS || []).filter(function(x){ return x.id === id; })[0];
    if(reg) reg.revisado = v; reRender();
    rest('registros?id=eq.' + encodeURIComponent(id), { method:'PATCH', prefer:'return=minimal', body: JSON.stringify({ revisado: v }) })
      .catch(function(){ el.checked = !v; if(reg) reg.revisado = !v; mostrarDica('Não consegui salvar. Tente de novo.'); });
  });

  // ---------- Revisar o caderno (refazer as questões) ----------
  var errosModo = 'caderno', rev = null;
  function questaoValida(q){ return q && q.enunciado && q.alternativas && q.correta && q.alternativas[q.correta]; }
  function revPool(){ var eu = minhaPessoa(); return (ERROS || []).filter(function(x){ return x.pessoa === eu && (!errosMat || x.materia === errosMat) && (!errosPend || !x.revisado); }); }
  function iniciarRev(){
    var pool = revPool().slice(); for(var i = pool.length - 1; i > 0; i--){ var j = Math.floor(Math.random() * (i + 1)); var t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    rev = { lista: pool.slice(0, 10), i: 0, acertos: 0, q: null, escolha: null, carregando: false, msg: '' };
    carregarQuestao(false);
  }
  function carregarQuestao(nova){
    var x = rev.lista[rev.i]; rev.escolha = null; rev.msg = '';
    if(!nova && questaoValida(x.questao)){ rev.q = { enunciado: x.questao.enunciado, alternativas: x.questao.alternativas, correta: x.questao.correta, explicacao: null, origem: 'original' }; reRender(); return; }
    rev.q = null; rev.carregando = true; reRender();
    token().then(function(t){ return fetch('/api/quiz', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + t }, body: JSON.stringify({ registro: x }) }); })
      .then(function(r){ return r.json().then(function(j){ if(!r.ok) throw j; return j; }); })
      .then(function(j){ rev.q = j.questao; rev.q.origem = 'nova'; rev.carregando = false; reRender(); })
      .catch(function(e){ rev.carregando = false; rev.msg = (e && e.erro === 'limite') ? 'Limite grátis atingido por agora. Tente mais tarde.' : 'Não consegui montar a questão. Tente de novo.'; reRender(); });
  }
  function responderRev(letra){
    if(rev.escolha) return; var x = rev.lista[rev.i], certo = letra === rev.q.correta; rev.escolha = letra;
    var upd = certo ? { revisado: true } : { revisado: false, vezes_errado: (x.vezes_errado || 1) + 1, tipo: 'erro_recorrente', atualizado_em: new Date().toISOString() };
    if(certo) rev.acertos++;
    Object.assign(x, upd);
    rest('registros?id=eq.' + encodeURIComponent(x.id), { method:'PATCH', prefer:'return=minimal', body: JSON.stringify(upd) }).catch(function(){ mostrarDica('Não consegui salvar o resultado desta questão.'); });
    reRender();
  }
  function telaRevisar(){
    var pool = revPool();
    if(!rev){
      return '<div class="card"><h2>Revisar meu caderno</h2><p class="s" style="margin:0 0 12px">O site refaz as questões que você errou: a própria questão, quando ela foi registrada pelo site, ou uma questão nova sobre o mesmo ponto. Acertou, o erro vira <b>revisado</b>; errou de novo, soma <b>errou mais 1×</b>.</p>'
        + (pool.length ? '<button class="btn primary" data-rv="comecar">Começar · ' + Math.min(10, pool.length) + (Math.min(10, pool.length) === 1 ? ' questão' : ' questões') + '</button>' : '<div class="s">Nenhum erro seu com esse filtro.</div>') + '</div>';
    }
    var n = rev.lista.length;
    if(rev.i >= n){
      return '<div class="card rv-fim"><h2>Revisão concluída</h2><div class="val num">' + rev.acertos + ' de ' + n + '</div><div class="s">acertos</div>'
        + '<div class="acoes" style="margin-top:16px;justify-content:center"><button class="btn primary" data-rv="comecar">Revisar de novo</button><button class="btn" data-rv="sair">Voltar ao caderno</button></div></div>';
    }
    var x = rev.lista[rev.i], q = rev.q;
    var topo = '<div class="rv-top"><span class="s num">Questão ' + (rev.i + 1) + ' de ' + n + '</span><span class="tag">' + esc(x.materia) + '</span></div><div class="bar"><i style="width:' + Math.round(rev.i * 100 / n) + '%"></i></div>';
    if(rev.carregando || !q) return '<div class="card">' + topo + '<div class="empty">' + (rev.msg ? esc(rev.msg) + '<div style="margin-top:12px"><button class="btn" data-rv="tentar">Tentar de novo</button> <button class="btn" data-rv="pular">Pular</button></div>' : 'Montando a questão…') + '</div></div>';
    var alts = Object.keys(q.alternativas).sort().map(function(l){
      var cls = ''; if(rev.escolha){ if(l === q.correta) cls = ' certa'; else if(l === rev.escolha) cls = ' errada'; }
      return '<button class="rv-alt' + cls + '" data-rvalt="' + esc(l) + '"' + (rev.escolha ? ' disabled' : '') + '><b>' + esc(l) + '</b><span>' + mdSimples(String(q.alternativas[l])) + '</span></button>';
    }).join('');
    var fb = '';
    if(rev.escolha){
      var certo = rev.escolha === q.correta;
      fb = '<div class="rv-fb ' + (certo ? 'ok' : 'err') + '"><b>' + (certo ? 'Acertou.' : 'Errou. A correta é ' + esc(q.correta) + '.') + '</b>'
        + (q.explicacao ? '<div>' + mdSimples(q.explicacao) + '</div>' : '')
        + (x.pegadinha ? '<div class="er-l" style="margin-top:8px">Pegadinha</div><div>' + mdSimples(x.pegadinha) + '</div>' : '')
        + (!certo && x.o_que_saber ? '<div class="er-l" style="margin-top:8px">O que saber</div><div>' + mdSimples(x.o_que_saber) + '</div>' : '') + '</div>'
        + '<div class="acoes" style="margin-top:12px"><button class="btn primary" data-rv="proxima">' + (rev.i + 1 < n ? 'Próxima' : 'Ver resultado') + '</button></div>';
    }
    return '<div class="card">' + topo + '<div class="rv-tema s">' + esc(x.tema) + (q.origem === 'original' ? ' · questão original' : ' · questão nova') + '</div>'
      + '<div class="rv-enun">' + mdSimples(String(q.enunciado)) + '</div><div class="rv-alts">' + alts + '</div>' + fb
      + (!rev.escolha ? '<div class="acoes" style="margin-top:12px"><button class="btn sm" data-rv="variar">Outra questão sobre isso</button><button class="btn sm" data-rv="pular">Pular</button><button class="btn sm" data-rv="sair">Encerrar</button></div>' : '') + '</div>';
  }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-rv],[data-rvalt],[data-ermodo]'); if(!b) return;
    if(b.hasAttribute('data-ermodo')){ errosModo = b.getAttribute('data-ermodo'); rev = null; reRender(); return; }
    if(b.hasAttribute('data-rvalt')){ responderRev(b.getAttribute('data-rvalt')); return; }
    var a = b.getAttribute('data-rv');
    if(a === 'comecar') iniciarRev();
    else if(a === 'proxima' || a === 'pular'){ rev.i++; if(rev.i < rev.lista.length) carregarQuestao(false); else reRender(); }
    else if(a === 'variar' || a === 'tentar') carregarQuestao(a === 'variar');
    else if(a === 'sair'){ rev = null; errosModo = 'caderno'; ERROS = null; render(); }
  });

  // ---------- Estudo Estratégico: só o que mais cai (80/20) ----------
  var INC = null, paretoSel = null, paretoTudo = false, paretoMat = '', timerP = null;
  var NOME_MAT = { POR:'Português', DP:'Penal', PP:'Processo Penal', PC:'Processo Civil', CO:'Constitucional', AD:'Administrativo', LI:'Normas do TJSP', AT:'Atualidades', MA:'Matemática', IN:'Informática', RL:'Raciocínio Lógico' };
  var VIDEOS = {};
  function carregarInc(){ if(INC) return Promise.resolve(INC); fetch('/data/videos.json').then(function(r){ return r.json(); }).then(function(j){ VIDEOS = j || {}; if(rotaAtual() === 'pareto') reRender(); }).catch(function(){}); return fetch('/data/incidencia.json').then(function(r){ return r.json(); }).then(function(j){ INC = j; return j; }); }
  function blocoVideos(mat){
    var L = VIDEOS[mat] || []; if(!L.length) return '';
    return '<div class="vids">' + L.map(function(v){ return '<a class="vid" href="https://www.youtube.com/watch?v=' + encodeURIComponent(v.id) + '" target="_blank" rel="noopener"><img src="https://i.ytimg.com/vi/' + encodeURIComponent(v.id) + '/mqdefault.jpg" alt="" loading="lazy"><span><b>' + esc(v.t) + '</b><small>' + esc(v.c) + '</small></span></a>'; }).join('') + '</div>';
  }
  function rankingPareto(){
    var lista = [];
    Object.keys(INC).forEach(function(mat){
      var M = INC[mat], soma = 0, q25 = +M.porProva['2025'] || 0;
      Object.keys(M.assuntos).forEach(function(c){ soma += M.assuntos[c].total; });
      Object.keys(M.assuntos).forEach(function(c){
        var a = M.assuntos[c];
        lista.push({ cod: mat + ':' + c, mat: mat, c: c, nome: a.nome, total: a.total, anos: { '2018': a['2018'] || 0, '2021': a['2021'] || 0, '2025': a['2025'] || 0 }, esperado: soma ? a.total / soma * q25 : 0, metas: [] });
      });
    });
    var porCod = {}; lista.forEach(function(x){ porCod[x.cod] = x; });
    PLANO.forEach(function(d){ d.metas.forEach(function(m){ var x = porCod[m.mat + ':' + m.cod]; if(x) x.metas.push({ m:m, d:d }); }); });
    lista.sort(function(p, q){ return q.esperado - p.esperado || q.total - p.total; });
    var totalEsp = lista.reduce(function(s, x){ return s + x.esperado; }, 0), acum = 0;
    lista.forEach(function(x, i){ x.rank = i + 1; acum += x.esperado; x.acum = acum / totalEsp; x.prioritario = (acum - x.esperado) / totalEsp < 0.8; });
    return lista;
  }
  function statsAssunto(x, S){
    var M = S.m || {}, a = 0, e = 0, b = 0, ids = {};
    x.metas.forEach(function(o){ var st = M[o.m.id] || {}; a += +st.a || 0; e += +st.e || 0; b += +st.b || 0; ids[o.m.id] = 1; });
    var t = a + e + b, rec = Math.min(60, 20 + Math.round(x.esperado * 10));
    var revs = revisoesAte(S, isoHoje()).filter(function(r){ return ids[r.m.id]; }).length;
    var P = ((S.p || {})[x.cod]) || {}, feitas = Object.keys(P.t || {}).filter(function(k){ return P.t[k]; }).length;
    var nivel = !t && !feitas ? 'Não iniciado' : (t >= rec && a / t >= 0.7 ? 'Dominado' : (t >= 10 && a / t >= 0.6 ? 'Quase lá' : 'Aprendendo'));
    return { a:a, e:e, b:b, t:t, pct: t ? Math.round(a * 100 / t) : null, rec:rec, revs:revs, nivel:nivel, feitas:feitas, P:P };
  }
  function tarefasAssunto(x){
    var temRes = x.metas.some(function(o){ return RESUMOS && RESUMOS[o.m.id]; });
    var temLei = x.metas.some(function(o){ return LEIMETAS[o.m.id]; });
    var temAud = x.metas.some(function(o){ return ((TJ.mapa && TJ.mapa.pod) || {})[o.m.id]; });
    var T = [];
    if(temRes) T.push(['res', 'Ler o resumo do assunto', 10]);
    if(temLei) T.push(['lei', 'Ler os artigos na lei seca', 15]);
    if(temAud) T.push(['aud', 'Ouvir o áudio (Lei Corrida ou Podcast)', 15]);
    T.push(['q1', 'Resolver 10 questões no TEC', 20]);
    T.push(['reg', 'Registrar acertos e erros na meta', 2]);
    T.push(['err', 'Registrar no Caderno de erros o que errou', 10]);
    T.push(['q2', 'Resolver mais 10 questões', 20]);
    T.push(['rev', 'Revisão: refazer as questões que errou', 10]);
    return T;
  }
  function proximaTarefa(x, st){ var T = tarefasAssunto(x), t = (st.P.t || {}); for(var i = 0; i < T.length; i++){ if(!t[T[i][0]]) return T[i]; } return ['mais', 'Resolver mais 10 questões até passar de 70% de acertos', 20]; }
  function oQueEstudarAgora(lista, S){
    for(var i = 0; i < lista.length; i++){ var x = lista[i]; if(!x.prioritario) break; if(statsAssunto(x, S).nivel !== 'Dominado') return x; }
    return null;
  }
  var COR_NIVEL = { 'Não iniciado':'', 'Aprendendo':'warn', 'Quase lá':'brand', 'Dominado':'ok' };
  function paginaPareto(r){
    if(!INC || !RESUMOS){ Promise.all([carregarInc(), carregarResumos()]).then(function(){ if(rotaAtual() === 'pareto') render(); }); return cabecalho(r) + '<div class="card empty">Carregando…</div>'; }
    var S = lerS(), lista = rankingPareto();
    if(paretoSel){ var sx = lista.filter(function(x){ return x.cod === paretoSel; })[0]; if(sx) return detalhePareto(sx, S, lista); paretoSel = null; }
    var pri = lista.filter(function(x){ return x.prioritario; }), dom = pri.filter(function(x){ return statsAssunto(x, S).nivel === 'Dominado'; }).length;
    var espPri = pri.reduce(function(s, x){ return s + x.esperado; }, 0), pctPri = pri.length ? Math.round(dom * 100 / pri.length) : 0;
    var agora = oQueEstudarAgora(lista, S);
    var mats = []; lista.forEach(function(x){ if(mats.indexOf(x.mat) < 0) mats.push(x.mat); });
    var vis = lista.filter(function(x){ return (paretoTudo || x.prioritario) && (!paretoMat || x.mat === paretoMat); });
    return '<div class="page-h"><h1>Só o que mais cai</h1><p>Estudo estratégico 80/20: os assuntos que somam cerca de 80% das questões</p></div>'
      + '<div class="card pareto-top"><div><div class="lbl s">Prioritários dominados</div><div class="val num">' + dom + '<small> / ' + pri.length + '</small></div><div class="bar"><i style="width:' + pctPri + '%"></i></div></div>'
      + '<div class="s">' + pri.length + ' de ' + lista.length + ' assuntos concentram cerca de <b>' + Math.round(espPri) + ' das 70 questões</b> da prova (estimativa).</div>'
      + (agora ? '<button class="btn primary agora" data-par="agora">O que estudar agora?</button>' : '<div class="tag ok">Todos os prioritários dominados</div>') + '</div>'
      + '<div class="chips" style="margin-top:16px">' + [''].concat(mats).map(function(c){ return '<button class="chip' + (paretoMat === c ? ' on' : '') + '" data-parmat="' + c + '">' + (c ? NOME_MAT[c] : 'Todas') + '</button>'; }).join('') + '</div>'
      + (paretoMat && VIDEOS[paretoMat] ? '<div class="card" style="margin-bottom:12px"><h2 style="margin-bottom:10px">Vídeos de ' + NOME_MAT[paretoMat] + ' no YouTube</h2>' + blocoVideos(paretoMat) + '</div>' : '')
      + '<div class="card par-lista">' + vis.map(function(x){
          var st = statsAssunto(x, S);
          return '<button class="par-i' + (x.prioritario ? '' : ' baixa') + '" data-par="' + x.cod + '"><span class="par-rank num">' + x.rank + '</span><span class="main"><span class="t">' + esc(x.nome) + '</span><span class="s">' + NOME_MAT[x.mat] + ' · caiu ' + x.total + '× em 3 provas · ≈' + x.esperado.toFixed(1).replace('.', ',') + ' por prova</span></span>'
            + '<span class="tag ' + COR_NIVEL[st.nivel] + '">' + st.nivel + (st.pct != null ? ' · ' + st.pct + '%' : '') + '</span></button>';
        }).join('') + '</div>'
      + '<div style="margin:12px 0"><button class="btn sm" data-par="tudo">' + (paretoTudo ? 'Esconder os de baixa incidência' : 'Mostrar também os de baixa incidência (' + (lista.length - pri.length) + ')') + '</button></div>'
      + '<p class="s fonte-inc">Fonte: classificação, por assunto do edital, das 270 questões das provas VUNESP de Escrevente Técnico Judiciário do TJSP de 2018 (Interior), 2021 e 2025. "Caiu N×" é a contagem real nessas provas. "≈ por prova" é uma estimativa: a participação do assunto na matéria, aplicada ao número de questões da matéria na prova de 2025 (formato atual, 70 questões). Os assuntos fora da lista continuam no Cronograma.</p>';
  }
  function linhasPegadinha(html){
    var d = document.createElement('div'); d.innerHTML = html || ''; var out = [];
    d.querySelectorAll('p,li,div').forEach(function(e){ var t = (e.textContent || '').trim(); if(/^Pegadinha/i.test(t) && t.length < 400 && out.indexOf(t) < 0) out.push(t.replace(/^Pegadinha\s*:?\s*/i, '')); });
    return out;
  }
  function detalhePareto(x, S, lista){
    var st = statsAssunto(x, S), T = tarefasAssunto(x), feitos = st.P.t || {}, prox = proximaTarefa(x, st), map = (TJ.mapa && TJ.mapa.tecLinks) || {};
    var metasOrd = x.metas.slice().sort(function(p, q){ return p.d.n - q.d.n; }), vistas = {}, unicas = [];
    metasOrd.forEach(function(o){ if(!vistas[o.m.assunto]){ vistas[o.m.assunto] = 1; unicas.push(o); } });
    var arts = []; [x.nome].concat(unicas.map(function(o){ return o.m.assunto; })).forEach(function(t){ (t.match(/arts?\.?\s*[\d.º°ºA-Z–\-, e]+/g) || []).forEach(function(a){ a = a.replace(/[,\s]+$/, ''); if(arts.indexOf(a) < 0) arts.push(a); }); });
    var resumos = unicas.filter(function(o){ return RESUMOS[o.m.id]; });
    var peg = []; resumos.forEach(function(o){ linhasPegadinha(RESUMOS[o.m.id]).forEach(function(l){ if(peg.indexOf(l) < 0) peg.push(l); }); });
    var g = ((S.g || {})[x.cod]);
    var leiMeta = unicas.filter(function(o){ return LEIMETAS[o.m.id]; })[0];
    var tec = unicas.filter(function(o){ return o.m.tec; })[0], tecLinks = tec ? (tec.m.tec.links || [tec.m.tec]) : [];
    var sec = function(t, h){ return h ? '<div class="par-sec"><h3>' + t + '</h3>' + h + '</div>' : ''; };
    var lst = function(a){ return '<ul class="par-ul">' + a.map(function(i){ return '<li>' + i + '</li>'; }).join('') + '</ul>'; };
    var timer = timerP && timerP.cod === x.cod ? timerP : null;
    return '<a class="voltar" href="#/pareto" data-par="voltar">← Só o que mais cai</a>'
      + '<div class="lhead"><div class="s">#' + x.rank + ' · ' + NOME_MAT[x.mat] + (x.prioritario ? ' · <b style="color:var(--brand)">prioritário</b>' : ' · baixa incidência') + '</div><h1>' + esc(x.nome) + '</h1>'
      + '<div class="meta-h"><span class="tag brand">caiu ' + x.total + '× · 2018: ' + x.anos['2018'] + ' · 2021: ' + x.anos['2021'] + ' · 2025: ' + x.anos['2025'] + '</span><span class="tag">≈ ' + x.esperado.toFixed(1).replace('.', ',') + ' questões por prova</span></div></div>'
      + '<div class="card agora-card"><div class="s">Agora · uma coisa de cada vez</div><div class="t big">' + esc(prox[1]) + '</div><div class="s">cerca de ' + prox[2] + ' minutos</div>'
      + '<div class="acoes" style="margin-top:12px">' + (timer ? '<span class="timer num" id="parTimer">' + fmtTimer(timer) + '</span><button class="btn sm" data-par="pausar">' + (timer.rodando ? 'Pausar' : 'Continuar') + '</button>' : '<button class="btn sm" data-par="timer:' + prox[2] + '">Começar ' + prox[2] + ' min</button>')
      + (prox[0] !== 'mais' ? '<button class="btn primary sm" data-partarefa="' + prox[0] + '">Feito</button>' : '') + '</div></div>'
      + '<div class="grid g4 sec"><div class="card stat"><div class="lbl">Domínio</div><div class="val" style="font-size:20px">' + st.nivel + '</div></div><div class="card stat"><div class="lbl">Acertos</div><div class="val num">' + (st.pct != null ? st.pct + '%' : '–') + '</div><div class="sub num">' + st.a + ' certas · ' + st.e + ' erradas</div></div>'
      + '<div class="card stat"><div class="lbl">Questões</div><div class="val num">' + st.t + '<small> / ' + st.rec + '</small></div><div class="sub">recomendadas, com 70%+</div></div><div class="card stat"><div class="lbl">Revisões</div><div class="val num">' + st.revs + '</div><div class="sub">pendentes</div></div></div>'
      + '<div class="card sec par-det">'
      + sec('O que estudar, na ordem', (function(){
          var M0 = S.m || {}, base = unicas.filter(function(o){ return !/refor[cç]o|^Revis[aã]o/i.test(o.m.assunto); }), extra = unicas.length - base.length;
          var item = function(o){ var ok = (M0[o.m.id] || {}).done; return (ok ? '<s>' : '') + esc(o.m.assunto) + (ok ? '</s>' : '') + ' <span class="s">· ' + dataBR(o.d.data) + (ok ? ' · feito' : '') + '</span>'; };
          var pend = base.filter(function(o){ return !(M0[o.m.id] || {}).done; }), feitosB = base.filter(function(o){ return (M0[o.m.id] || {}).done; });
          var prim = pend.slice(0, 3), resto = feitosB.concat(pend.slice(3));
          return lst(prim.map(item)) + (resto.length ? '<details class="par-mais"><summary class="s">Ver todos (' + base.length + ')' + (extra ? ' · mais ' + extra + ' reforços e revisões no Cronograma' : '') + '</summary>' + lst(base.map(item)) + '</details>' : (extra ? '<div class="s" style="margin-top:6px">Mais ' + extra + ' reforços e revisões no Cronograma.</div>' : ''));
        })())
      + sec('Artigos para ler', (arts.length ? '<div>' + arts.map(esc).join(' · ') + '</div>' : '<div class="s">Assunto sem artigos específicos.</div>') + (leiMeta ? '<div style="margin-top:8px"><a class="btn sm" href="#/lei/' + leiMeta.m.id + '">Ler a lei seca</a></div>' : ''))
      + sec('O que compreender e memorizar', resumos.length ? resumos.map(function(o){ return '<details class="par-res"><summary>Resumo · ' + esc(o.m.assunto) + '</summary><div class="resumo-txt">' + RESUMOS[o.m.id] + '</div></details>'; }).join('') : '<div class="s">Resumo ainda não disponível para este assunto.</div>')
      + sec('Principais pegadinhas', peg.length ? lst(peg.map(function(p){ return mdSimples(p); })) : '')
      + sec('Como a banca cobra', '<div>Caiu <b>' + x.total + ' vezes</b> nas 3 provas analisadas (' + x.anos['2018'] + ' em 2018, ' + x.anos['2021'] + ' em 2021, ' + x.anos['2025'] + ' em 2025).</div>'
          + (g ? '<div class="guia"><div class="s">Gerado pelo tutor a partir do resumo e da lei. Confira na lei seca.</div>' + (g.cobra ? lst(g.cobra.map(mdSimples)) : '') + (g.memorizar ? '<div class="er-l" style="margin-top:8px">Para memorizar</div>' + lst(g.memorizar.map(mdSimples)) : '') + '</div>'
              : '<div style="margin-top:8px"><button class="btn sm" data-par="guia">Gerar guia de como a VUNESP cobra (tutor grátis)</button></div>'))
      + sec('Vídeos no YouTube · ' + NOME_MAT[x.mat], blocoVideos(x.mat))
      + sec('Questões', '<div>Faça pelo menos <b>' + st.rec + ' questões</b>, até passar de 70% de acertos.</div>' + (tecLinks.length ? '<div class="acoes" style="margin-top:8px">' + tecLinks.map(function(l){ return '<a class="btn sm primary" href="' + esc(map[l.url] || l.url) + '" target="_blank" rel="noopener">TEC · ' + esc(l.nome.replace(/^\d+ - /, '')) + '</a>'; }).join('') + '</div><div class="s" style="margin-top:6px">Caderno completo da matéria no TEC. Dentro dele, filtre pelo assunto acima.</div>' : ''))
      + sec('Checklist', '<div class="par-check">' + T.map(function(t){ return '<label class="chk"><input type="checkbox" data-partarefa="' + t[0] + '"' + (feitos[t[0]] ? ' checked' : '') + '> ' + esc(t[1]) + ' <span class="s">· ' + t[2] + ' min</span></label>'; }).join('') + '</div>')
      + '</div>';
  }
  function fmtTimer(t){ var s = Math.max(0, Math.round(t.resta)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }
  setInterval(function(){
    if(!timerP || !timerP.rodando) return;
    timerP.resta = (timerP.fim - Date.now()) / 1000;
    var el = $('parTimer'); if(el) el.textContent = fmtTimer(timerP);
    if(timerP.resta <= 0){ timerP.rodando = false; mostrarDica('Tempo! Marque como feito ou dê mais um pouco.'); if(rotaAtual() === 'pareto') reRender(); }
  }, 1000);
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-par],[data-parmat]'); if(!b) return;
    if(b.hasAttribute('data-parmat')){ paretoMat = b.getAttribute('data-parmat'); reRender(); return; }
    var a = b.getAttribute('data-par');
    if(a === 'voltar'){ ev.preventDefault(); paretoSel = null; reRender(); return; }
    if(a === 'tudo'){ paretoTudo = !paretoTudo; reRender(); return; }
    if(a === 'agora'){ ev.preventDefault(); Promise.all([carregarInc(), carregarResumos()]).then(function(){ var x = oQueEstudarAgora(rankingPareto(), lerS()); paretoSel = x ? x.cod : null; if(location.hash !== '#/pareto') location.hash = '#/pareto'; else render(); window.scrollTo(0, 0); }); return; }
    if(a.indexOf('timer:') === 0){ var min = +a.split(':')[1]; timerP = { cod: paretoSel, rodando: true, fim: Date.now() + min * 60000, resta: min * 60 }; reRender(); return; }
    if(a === 'pausar'){ if(timerP.rodando){ timerP.rodando = false; timerP.resta = (timerP.fim - Date.now()) / 1000; } else { timerP.rodando = true; timerP.fim = Date.now() + timerP.resta * 1000; } reRender(); return; }
    if(a === 'guia'){ gerarGuia(paretoSel, b); return; }
    paretoSel = a; render(); window.scrollTo(0, 0);
  });
  function marcarTarefa(id, v){
    var S = lerS(); S.p = S.p || {}; var P = S.p[paretoSel] = S.p[paretoSel] || {}; P.t = P.t || {};
    P.t[id] = v; if(v) P.ultimo = new Date().toISOString(); salvar(S);
    if(timerP && timerP.cod === paretoSel) timerP = null;
    reRender();
  }
  document.addEventListener('click', function(ev){ var b = ev.target.closest && ev.target.closest('button[data-partarefa]'); if(!b) return; marcarTarefa(b.getAttribute('data-partarefa'), true); mostrarDica('Feito. Próximo passo pronto.'); });
  document.addEventListener('change', function(ev){ var el = ev.target; if(!el.matches || !el.matches('input[data-partarefa]')) return; marcarTarefa(el.getAttribute('data-partarefa'), el.checked); });
  function gerarGuia(cod, btn){
    var lista = rankingPareto(), x = lista.filter(function(y){ return y.cod === cod; })[0]; if(!x) return;
    btn.disabled = true; btn.textContent = 'Gerando…';
    var txt = x.metas.map(function(o){ var h = RESUMOS[o.m.id]; if(!h) return ''; var d = document.createElement('div'); d.innerHTML = h; return d.textContent; }).join('\n').replace(/\s+\n/g, '\n').slice(0, 5000);
    var ctx = 'Assunto do edital: ' + x.nome + ' (' + NOME_MAT[x.mat] + '). Caiu ' + x.total + ' vezes nas provas VUNESP de Escrevente TJSP 2018, 2021 e 2025.\nResumo do planner:\n' + txt;
    var pedido = 'Com base SOMENTE no contexto, responda em JSON {"cobra": [até 4 frases curtas sobre como a VUNESP costuma cobrar este assunto], "memorizar": [até 5 pontos para memorizar]}. Sem inventar artigos ou números que não estejam no contexto.';
    token().then(function(t){ return fetch('/api/tutor', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + t }, body: JSON.stringify({ contexto: ctx, mensagens: [{ role:'user', content: pedido }] }) }); })
      .then(function(r){ return r.json().then(function(j){ if(!r.ok) throw j; return j; }); })
      .then(function(j){
        var m = String(j.texto || '').match(/\{[\s\S]*\}/); var g = JSON.parse(m ? m[0] : '{}');
        if(!g.cobra && !g.memorizar) throw {};
        var S = lerS(); S.g = S.g || {}; S.g[cod] = { cobra: (g.cobra || []).slice(0, 4), memorizar: (g.memorizar || []).slice(0, 5), em: isoHoje() }; salvar(S); reRender();
      })
      .catch(function(e){ btn.disabled = false; btn.textContent = 'Gerar guia de como a VUNESP cobra (tutor grátis)'; mostrarDica(e && e.erro === 'limite' ? 'Limite grátis atingido por agora.' : 'Não consegui gerar agora. Tente de novo.'); });
  }

  // salvar a partir das páginas novas (mesmo formato do planner)
  function salvar(S){
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch(e){}
    window.__nuvem(S);
    if(cronFrame){ cronFrame.remove(); cronFrame = null; var ch = $('cronH'); if(ch) ch.remove(); }
  }
  document.addEventListener('change', function(ev){
    var el = ev.target; if(!el.closest || !el.closest('#view section') || el.type === 'checkbox' || !el.dataset.k) return;
    var y = window.scrollY; render(); window.scrollTo(0, y);
  });
  document.addEventListener('input', function(ev){
    var el = ev.target; if(!el.closest || !el.closest('#view section')) return;
    var k = el.dataset.k; if(!k) return;
    var id = el.dataset.id, f = el.dataset.f, S = lerS();
    ['m','d','r','s','v'].forEach(function(x){ S[x] = S[x] || {}; });
    if(k === 'v'){ S.v[id] = el.checked; salvar(S); setTimeout(render, 250); return; }
    var o = S[k][id] = S[k][id] || {};
    if(el.type === 'checkbox'){ o[f] = el.checked; if(k === 'm' && f === 'done') o.at = el.checked ? isoHoje() : undefined; }
    else o[f] = el.value === '' ? undefined : el.value;
    salvar(S);
    if(el.type === 'checkbox') render();

  });

  function paginaMateriais(r){
    var grupos = {};
    CAD.forEach(function(c){ (grupos[c.materia] = grupos[c.materia] || []).push(c); });
    var map = (TJ.mapa && TJ.mapa.tecLinks) || {};
    var html = Object.keys(grupos).map(function(g){
      return grupos[g].map(function(c){
        return '<div class="row"><div class="main"><div class="t">' + esc(c.nome) + '</div><div class="s">' + esc(g) + '</div></div>'
          + '<span class="tag num">' + c.q.toLocaleString('pt-BR') + ' questões</span>'
          + '<a class="btn sm" href="' + esc(map[c.url] || c.url) + '" target="_blank" rel="noopener">Abrir ' + ic('ext').replace('<svg', '<svg width="14" height="14"') + '</a></div>';
      }).join('');
    }).join('');
    return cabecalho(r) + '<div class="card"><h2>Cadernos completos no TEC</h2><div class="list">' + html + '</div></div>'
      + '<div class="card sec"><h2>Resumos</h2><p class="s" style="margin:0;color:var(--muted)">Ficam dentro de cada meta no Cronograma. Esta página vai reunir todos na próxima etapa.</p></div>';
  }

  function paginaConta(r){
    var e = (TJ.sessao && TJ.sessao.email) || '';
    return cabecalho(r)
      + '<div class="card" style="max-width:480px"><h2>Acesso</h2><div class="s" style="color:var(--muted)">Conectada como</div><div class="t" style="font-weight:500">' + esc(e) + '</div>'
      + '<div style="margin-top:16px"><button class="btn" onclick="__tj.sair()">Sair</button></div></div>'
      + '<div class="card sec" style="max-width:480px"><h2>Trocar senha</h2>'
      + '<label for="tjS1">Nova senha</label><input id="tjS1" type="password" autocomplete="new-password">'
      + '<label for="tjS2">Repita a nova senha</label><input id="tjS2" type="password" autocomplete="new-password">'
      + '<div class="hint">Mínimo de 8 caracteres.</div>'
      + '<button class="btn primary" style="margin-top:16px" onclick="__tj.salvarSenha()">Salvar nova senha</button><div class="msg" id="tjSM"></div></div>';
  }

  function paginaEmBreve(r){
    return cabecalho(r) + '<div class="card empty">' + ic('relogio') + '<div class="t">Esta página chega na próxima etapa</div><div>Enquanto isso, os resultados continuam no Cronograma.</div>'
      + '<div style="margin-top:16px"><a class="btn" href="#/cronograma">Abrir o Cronograma</a></div></div>';
  }
  // ---------- Do zero: plano novo a partir de 23/12, progresso separado em S.z ----------
  var ZERO_INICIO = '2026-12-23', ZERO_FIM = '2027-03-13', ZERO_REVFINAL = '2027-03-08', zeroCache = null, zeroDiaSel = null;
  var ZDOW = ['dom','seg','ter','qua','qui','sex','sab'];
  function addDias(iso, n){ var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoData(d); }
  function planoZero(){
    if(zeroCache) return zeroCache;
    var todas = [], diaDe = {}, reds = [], sims = [];
    PLANO.forEach(function(d){ d.metas.forEach(function(m){ todas.push(m); diaDe[m.id] = d.n; }); if(d.redacao) reds.push(d.redacao); if(d.simulado) sims.push(d.simulado); });
    var diasEstudo = 0; for(var x = ZERO_INICIO; x < ZERO_REVFINAL; x = addDias(x, 1)) diasEstudo++;
    var vagas = diasEstudo * 2;
    // escolhe as metas: vagas divididas entre os assuntos pelo peso real na prova (questões esperadas por prova)
    var rank = rankingPareto(), escolhidas = {}, fora = [];
    rank.forEach(function(a){ a.vz = 0; });
    for(var v = 0; v < vagas; v++){
      var melhor = null;
      rank.forEach(function(a){ if(a.vz < a.metas.length && a.esperado > 0 && (!melhor || a.esperado / (a.vz + 1) > melhor.esperado / (melhor.vz + 1))) melhor = a; });
      if(!melhor) break; melhor.vz++;
    }
    rank.forEach(function(a){
      var k = a.metas.length, s = a.vz;
      if(!s){ if(k) fora.push(a); return; }
      for(var t = 0; t < s; t++) escolhidas[a.metas[Math.floor(t * k / s)].m.id] = 1;
    });
    var q = {}; todas.forEach(function(m){ if(escolhidas[m.id]) (q[m.mat] = q[m.mat] || []).push(m); });
    var resta = function(){ return Object.keys(q).reduce(function(s2, k2){ return s2 + q[k2].length; }, 0); };
    var totMat = {}, feitoMat = {}; Object.keys(q).forEach(function(mt){ totMat[mt] = q[mt].length; feitoMat[mt] = 0; });
    var dias = [], data = ZERO_INICIO, n = 0, ri = 0, si = 0;
    while(data < ZERO_REVFINAL){
      n++; var dow = ZDOW[new Date(data + 'T12:00:00').getDay()], metas = [], usadas = {};
      var porDia = Math.ceil(resta() / Math.max(1, diasEstudo - n + 1));
      for(var k = 0; k < porDia; k++){
        var atraso = function(mt){ return totMat[mt] * n / diasEstudo - feitoMat[mt]; };
        var mats = Object.keys(q).filter(function(mt){ return q[mt].length; }).sort(function(a, b){ return (usadas[a] || 0) - (usadas[b] || 0) || atraso(b) - atraso(a); });
        if(!mats.length) break;
        usadas[mats[0]] = (usadas[mats[0]] || 0) + 1; feitoMat[mats[0]]++; metas.push(q[mats[0]].shift());
      }
      var dia = { n:n, data:data, dow:dow, metas:metas };
      if(dow === 'dom' && (n % 14) < 7 && sims[si]) dia.simulado = sims[si++];
      if(dow === 'sab' && reds[ri]) dia.redacao = reds[ri++];
      dias.push(dia); data = addDias(data, 1);
    }
    var mats2 = ['POR','DP','PP','PC','CO','AD','LI','MA','RL','IN','AT'], j = 0;
    while(data <= ZERO_FIM){
      n++; var dw = ZDOW[new Date(data + 'T12:00:00').getDay()], rev = [];
      for(var c = 0; c < 2 && j < mats2.length; c++) rev.push(mats2[j++]);
      var df = { n:n, data:data, dow:dw, metas:[], final:rev };
      if(data === '2027-03-10') df.simuladoFinal = true;
      dias.push(df); data = addDias(data, 1);
    }
    zeroCache = { dias:dias, diaDe:diaDe, fora:fora };
    return zeroCache;
  }
  function zDados(S){ var z = S.z = S.z || {}; z.inicio = z.inicio || ZERO_INICIO; ['m','v','r','s','f'].forEach(function(k){ z[k] = z[k] || {}; }); return z; }
  function revisoesZero(z, limite, ids){
    var out = [];
    Object.keys(z.m).forEach(function(id){
      var st = z.m[id]; if(!st.done || !st.at || !ids[id]) return;
      [[1,'24 horas'],[7,'7 dias'],[15,'15 dias'],[30,'30 dias']].forEach(function(x){
        var w = addDias(st.at, x[0]), key = id + '_' + x[0];
        if(!z.v[key] && w <= limite) out.push({ key:key, quando:w, l:x[1], m:ids[id] });
      });
    });
    return out.sort(function(a, b){ return a.quando < b.quando ? -1 : 1; });
  }
  function antesDe(S, id){ var st = (S.m || {})[id] || {}, a = +st.a || 0, t = a + (+st.e || 0) + (+st.b || 0); return t ? 'antes: ' + Math.round(a * 100 / t) + '% em ' + t : ''; }
  function metaRowZero(m, S, z, map, P){
    var st = z.m[m.id] || {}, links = m.tec ? (m.tec.links || [m.tec]) : [];
    var a = +st.a || 0, t = a + (+st.e || 0) + (+st.b || 0), ant = antesDe(S, m.id);
    var info = esc(m.materia) + (t ? ' · ' + Math.round(a * 100 / t) + '% em ' + t + ' questões' : '') + (m.nivel === 'Alta' ? ' · <span class="alta">cai muito</span>' : '') + (ant ? ' · <span class="s">' + ant + '</span>' : '');
    var tec = links.map(function(l, i){ return '<a class="btn sm' + (i ? '' : ' primary') + '" href="' + esc(map[l.url] || l.url) + '" target="_blank" rel="noopener">' + (links.length > 1 ? esc(l.nome.replace(/^\d+ - /, '').replace(/\(VUNESP\) - /, '')) : 'Resolver no TEC') + '</a>'; }).join('');
    return '<details class="mrow' + (st.done ? ' done' : '') + '" id="mz_' + m.id + '"><summary>'
      + '<label class="chk" onclick="event.stopPropagation()"><input type="checkbox" data-z="m" data-id="' + m.id + '"' + (st.done ? ' checked' : '') + ' aria-label="Meta concluída"></label>'
      + '<div class="main"><div class="t">' + esc(m.assunto) + '</div><div class="s">' + info + '</div></div><span class="seta" aria-hidden="true"></span></summary>'
      + '<div class="mbody"><div class="acoes">' + tec + (LEIMETAS[m.id] ? '<a class="btn sm" href="#/lei/' + m.id + '">Ler a lei seca</a>' : '') + '<a class="btn sm" href="#/estudo/' + P.diaDe[m.id] + '">Resumo e anotações</a><button class="btn sm" data-falar="' + m.id + '">Ouvir resumo</button></div>'
      + audiosMeta(m.id)
      + blocoQuestoes('z:' + m.id, st) + '</div></details>';
  }
  function itensDiaZero(d, S, z, map, P){
    var h = d.metas.map(function(m){ return metaRowZero(m, S, z, map, P); }).join('');
    if(d.final) h += d.final.map(function(mt){ var k = 'rf_' + mt, ok = z.f[k];
      return '<div class="xrow"><label class="chk"><input type="checkbox" data-z="f" data-id="' + k + '"' + (ok ? ' checked' : '') + ' aria-label="Revisão feita"></label><div class="main"><div class="t">Revisão final: ' + esc(CURTO[mt]) + '</div><div class="s">Releia a lei seca e os resumos dos assuntos que mais caem e faça 20 questões</div></div><a class="btn sm" href="#/pareto" data-parmat="' + mt + '">Ver assuntos</a></div>'; }).join('');
    if(d.simuladoFinal) h += '<div class="xrow"><label class="chk"><input type="checkbox" data-z="s" data-id="final"' + (z.s.final ? ' checked' : '') + ' aria-label="Simulado feito"></label><div class="main"><div class="t">Simulado completo</div><div class="s">70 questões e redação, no horário da prova</div></div><a class="btn sm" href="#/simulados">Lançar nota</a></div>';
    if(d.redacao) h += '<div class="xrow"><label class="chk"><input type="checkbox" data-z="r" data-id="' + d.redacao.id + '"' + (z.r[d.redacao.id] ? ' checked' : '') + ' aria-label="Redação feita"></label><div class="main"><div class="t">Redação: ' + esc(d.redacao.tema) + '</div><div class="s">Escreva a redação completa, de 20 a 30 linhas</div></div><a class="btn sm" href="#/redacoes">Notas</a></div>';
    if(d.simulado) h += '<div class="xrow"><label class="chk"><input type="checkbox" data-z="s" data-id="' + d.simulado.id + '"' + (z.s[d.simulado.id] ? ' checked' : '') + ' aria-label="Simulado feito"></label><div class="main"><div class="t">Simulado</div><div class="s">' + esc(d.simulado.tipo) + '</div></div><a class="btn sm" href="#/simulados">Lançar nota</a></div>';
    return h;
  }
  function feitoZero(d, z){ var t = 0, f = 0; d.metas.forEach(function(m){ t++; if((z.m[m.id] || {}).done) f++; }); (d.final || []).forEach(function(mt){ t++; if(z.f['rf_' + mt]) f++; }); return [f, t]; }
  function paginaZero(r){
    if(!INC){ carregarInc().then(function(){ if(rotaAtual() === 'zero') render(); }); return cabecalho(r) + '<div class="card empty">Carregando…</div>'; }
    var S = lerS(), z = zDados(S), P = planoZero(), h = isoHoje(), map = (TJ.mapa && TJ.mapa.tecLinks) || {};
    var ids = {}, total = 0, feitas = 0, pend = 0, A = 0, T = 0;
    P.dias.forEach(function(d){ d.metas.forEach(function(m){ ids[m.id] = m; total++; var st = z.m[m.id] || {}; if(st.done) feitas++; else if(d.data < h) pend++; A += +st.a || 0; T += (+st.a || 0) + (+st.e || 0) + (+st.b || 0); }); });
    var hoje = P.dias.filter(function(d){ return d.data >= h; })[0] || P.dias[P.dias.length - 1];
    var sel = P.dias.filter(function(d){ return d.n === zeroDiaSel; })[0] || hoje;
    var fz = feitoZero(sel, z), dias = Math.max(0, Math.ceil((PROVA - new Date(new Date().toDateString())) / 864e5));
    var revs = revisoesZero(z, h, ids);
    var revHtml = revs.length ? revs.slice(0, 6).map(function(x){ return '<div class="xrow"><label class="chk"><input type="checkbox" data-z="v" data-id="' + x.key + '" aria-label="Revisão feita"></label><div class="main"><div class="t">' + esc(x.m.assunto) + '</div><div class="s">' + esc(x.m.materia) + ' · ' + x.l + (x.quando < h ? ' · atrasada' : '') + '</div></div></div>'; }).join('') + (revs.length > 6 ? '<div class="s more">Mais ' + (revs.length - 6) + ' revisões pendentes</div>' : '') : '<div class="s">Nenhuma revisão para hoje. Elas aparecem 1, 7, 15 e 30 dias depois de cada meta concluída.</div>';
    var titulo = sel.data === h ? 'Hoje' : (DOW[sel.dow] || '') + ', ' + dataBR(sel.data);
    var lista = P.dias.map(function(d){
      var f = feitoZero(d, z), atras = d.data < h && f[0] < f[1], cls = 'zd' + (d === sel ? ' on' : '') + (f[1] && f[0] === f[1] ? ' ok' : '') + (atras ? ' atras' : '');
      var mats = d.final ? 'Revisão final: ' + d.final.map(function(mt){ return CURTO[mt]; }).join(', ') : d.metas.map(function(m){ return CURTO[m.mat] || m.materia; }).join(' · ');
      return '<button class="' + cls + '" data-zdia="' + d.n + '"><span class="num zd-d">' + dataBR(d.data) + '</span><span class="zd-m">' + esc(mats) + '</span><span class="num zd-f">' + f[0] + '/' + f[1] + '</span></button>';
    }).join('');
    return '<div class="zpage"><div class="zhero"><div class="zh-t"><span class="zh-k">Do zero</span><h1>Só o que mais cai, 2 assuntos por dia</h1><p>De 23/12 até a prova. O progresso daqui é separado do plano antigo.</p></div>'
      + '<div class="zh-n">' + anel(total ? Math.round(feitas * 100 / total) : 0)
      + '<div class="zh-i"><b class="num">' + feitas + '<small>/' + total + '</small></b><span>metas</span></div>'
      + '<div class="zh-i"><b class="num">' + fmtPct(A, T) + '</b><span>acertos' + (T ? ' em ' + T : '') + '</span></div>'
      + '<div class="zh-i"><b class="num">' + dias + '</b><span>dias' + (pend ? ' · ' + pend + ' atrasadas' : ' até a prova') + '</span></div></div></div>'
      + '<div class="card sec"><div class="card-h"><h2>' + titulo + '</h2><span class="s num">dia ' + sel.n + ' de ' + P.dias.length + ' · ' + fz[0] + ' de ' + fz[1] + ' concluídas</span></div>'
      + (sel !== hoje ? '<div class="acoes" style="margin-bottom:10px"><button class="btn sm" data-zdia="' + hoje.n + '">Voltar para hoje</button></div>' : '')
      + '<div class="mlist">' + itensDiaZero(sel, S, z, map, P) + '</div></div>'
      + '<div class="card sec"><div class="card-h"><h2>Revisões do plano novo</h2>' + (revs.length ? '<span class="s num">' + revs.length + ' pendentes</span>' : '') + '</div>' + revHtml + '</div>'
      + (P.fora.length ? '<details class="card sec par-mais"><summary><b>' + P.fora.length + ' assuntos que quase não caem ficaram de fora</b> <span class="s">· continuam no Cronograma</span></summary><ul class="par-ul">' + P.fora.map(function(a){ return '<li>' + esc(CURTO[a.mat]) + ': ' + esc(a.nome) + ' <span class="s">(caiu ' + a.total + '× em 3 provas)</span></li>'; }).join('') + '</ul></details>' : '')
      + '<div class="card sec"><div class="card-h"><h2>Todos os dias</h2><span class="s">toque num dia para abrir</span></div><div class="zlista">' + lista + '</div></div></div>';
  }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-zdia]'); if(!b) return;
    zeroDiaSel = +b.getAttribute('data-zdia'); render(); var v = $('view'); if(v) window.scrollTo(0, v.querySelector('.card.sec').offsetTop - 70);
  });
  document.addEventListener('change', function(ev){
    var el = ev.target; if(!el.dataset || !el.dataset.z) return;
    var S = lerS(), z = zDados(S), k = el.dataset.z, id = el.dataset.id;
    if(k === 'm'){ var o = z.m[id] = z.m[id] || {}; o.done = el.checked; o.at = el.checked ? isoHoje() : undefined; }
    else z[k][id] = el.checked;
    salvar(S); reRender();
  });
  // resumo em áudio: voz do próprio aparelho, grátis
  var falando = null;
  function textoResumo(id){ var h = (RESUMOS || {})[id] || ''; var d = document.createElement('div'); d.innerHTML = h.replace(/<\/(p|li|h\d|div)>/g, '.</$1> '); return (d.textContent || '').replace(/\.\s*\./g, '.').replace(/\s+/g, ' ').trim(); }
  function pararFala(){ try { speechSynthesis.cancel(); } catch(_){} if(falando){ falando.textContent = 'Ouvir resumo'; falando.classList.remove('primary'); } falando = null; }
  document.addEventListener('click', function(ev){
    var b = ev.target.closest && ev.target.closest('[data-falar]'); if(!b) return;
    ev.preventDefault();
    if(!('speechSynthesis' in window)){ mostrarDica('Este aparelho não lê textos em voz alta.'); return; }
    if(falando === b){ pararFala(); return; }
    pararFala();
    var id = b.getAttribute('data-falar');
    carregarResumos().then(function(){
      var txt = textoResumo(id);
      if(!txt){ mostrarDica('Resumo ainda não disponível para este tópico.'); return; }
      var vozes = speechSynthesis.getVoices().filter(function(v){ return /^pt(-|_)BR/i.test(v.lang); });
      var partes = txt.match(/[^.!?;]+[.!?;]*/g) || [txt];
      falando = b; b.textContent = 'Parar'; b.classList.add('primary');
      partes.forEach(function(p, i){
        var u = new SpeechSynthesisUtterance(p.trim()); u.lang = 'pt-BR'; u.rate = 1.1; if(vozes[0]) u.voice = vozes[0];
        if(i === partes.length - 1) u.onend = function(){ if(falando === b) pararFala(); };
        speechSynthesis.speak(u);
      });
    }).catch(function(){ mostrarDica('Não consegui carregar o resumo.'); });
  });
  window.addEventListener('hashchange', pararFala);

  var PAGINAS = { zero: paginaZero, pareto: paginaPareto, erros: paginaErros, leis: function(r){ if(!LEIS){ setTimeout(function(){ carregarLeis().then(function(){ if(rotaAtual() === 'leis') render(); }); }, 0); return cabecalho(r) + '<div class="card empty">Carregando…</div>'; } return conteudoLei(); }, podcasts: paginaPodcasts, redacoes: paginaRedacoes, simulados: paginaSimulados, hoje: paginaHoje, cronograma: paginaCronograma, revisoes: paginaRevisoes, desempenho: paginaDesempenho, materiais: paginaMateriais, conta: paginaConta };

  // Cronograma: o planner atual dentro da nova estrutura, até ser reconstruído
  function paginaEstudo(v){
    if(cronFrame){ focarDia(); return; }
    v.insertAdjacentHTML('beforeend', '<div id="cronH"><a class="voltar" href="#/cronograma">← Cronograma</a>' + cabecalho('estudo') + '</div>');
    cronFrame = document.createElement('iframe');
    cronFrame.className = 'frame'; cronFrame.title = 'Material de estudo';
    v.appendChild(cronFrame);
    fetch('/planner.html', { cache:'no-cache' }).then(function(r){ return r.text(); }).then(function(html){
      html = html.replace(/<head([^>]*)>/i, function(m){ return m + '<script>window.__tj=parent.__tj;window.__nuvem=parent.__nuvem;<\/script>'; });
      cronFrame.onload = function(){ prepararFrame(cronFrame.contentWindow); setTimeout(focarDia, 300); };
      cronFrame.srcdoc = html;
    });
  }
  function focarDia(){
    var n = diaRota(); if(!n || !cronFrame || !cronFrame.contentDocument) return;
    var el = cronFrame.contentDocument.getElementById('dia' + n); if(!el) return;
    el.open = true; el.scrollIntoView({ block:'start' });
  }
  function prepararFrame(w){
    var extNome = (TJ.mapa && TJ.mapa.ext) || 'ext-v1.js';
    token().then(function(t){ return fetch(SB + '/storage/v1/object/authenticated/app/' + extNome, { headers:{ apikey:ANON, Authorization:'Bearer ' + t }, cache:'no-store' }); })
      .then(function(r){ if(!r.ok) throw new Error('ext ' + r.status); return r.text(); })
      .then(function(code){ new w.Function('TJ', 'token', 'SB', 'ANON', 'KEY', code)(TJ, token, SB, ANON, KEY); })
      .catch(function(err){ try { console.error(err); } catch(_){} });
    w.document.addEventListener('click', tecMesmaAba, true);
  }
  var celular = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  // TEC sempre em aba nova (computador e celular); salva antes de sair
  function tecMesmaAba(ev){
    var a = ev.target && ev.target.closest && ev.target.closest('a[href*="tecconcursos.com.br"]');
    if(!a) return;
    ev.preventDefault(); try { enviar(true); } catch(_){}
    var w = window.top.open(a.href, '_blank');
    if(w){ try { w.opener = null; } catch(_){} } else window.top.location.href = a.href;
  }

  function abrir(){
    mostrar('carregando');
    Promise.all([
      rest('planner_conteudo?id=eq.1&select=id'),
      rest('progresso?select=dados,atualizado_em'),
      rest('planner_conteudo?id=eq.2&select=html').catch(function(){ return null; }),
      fetch('/data/plano.json').then(function(r){ return r.json(); }),
      fetch('/data/cadernos.json').then(function(r){ return r.json(); }),
      fetch('/data/lei-metas.json').then(function(r){ return r.json(); }).catch(function(){ return {}; })
    ]).then(function(res){
      LEIMETAS = res[5] || {};
      if(!res[0] || !res[0][0]) throw new Error('sem_acesso');
      try { TJ.mapa = (res[2] && res[2][0]) ? JSON.parse(res[2][0].html) : null; } catch(e){ TJ.mapa = null; }
      var prog = res[1];
      if(prog && prog[0]){
        var localTxt = localStorage.getItem(KEY), dono = localStorage.getItem('tjsp-dono'), local = null;
        try { local = localTxt ? JSON.parse(localTxt) : null; } catch(e){}
        var final = prog[0].dados;
        if(local && dono === TJ.sessao.uid){
          final = mesclarProgresso(prog[0].dados, local);
          if(JSON.stringify(final) !== JSON.stringify(prog[0].dados)){ ultimoSync = prog[0].atualizado_em; localStorage.setItem(KEY, JSON.stringify(final)); window.__nuvem(final); }
        }
        localStorage.setItem(KEY, JSON.stringify(final)); localStorage.setItem('tjsp-dono', TJ.sessao.uid);
        ultimoSync = prog[0].atualizado_em;
      }
      else { var local = localStorage.getItem(KEY); if(local){ try { window.__nuvem(JSON.parse(local)); } catch(e){} } }
      PLANO = res[3]; CAD = res[4];
      TJ.aberto = true;
      ['carregando','telaLogin','telaPrimeiro'].forEach(function(t){ $(t).classList.add('hide'); });
      $('app').classList.remove('hide');
      $('who').textContent = (TJ.sessao && TJ.sessao.email) || '';
      montarNav(); render();
      if(!$('ttFab')){ var fb = document.createElement('button'); fb.id = 'ttFab'; fb.className = 'tt-fab'; fb.setAttribute('data-tt', 'abrir'); fb.setAttribute('aria-label', 'Abrir o tutor'); fb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg><span>Tutor</span>'; $('app').appendChild(fb); }
      window.addEventListener('hashchange', render);
      document.addEventListener('click', tecMesmaAba, true);
    }).catch(function(e){
      mostrar('telaLogin');
      if(e && e.message === 'sem_acesso') msg('mLogin', 'Esta conta não tem acesso.', 'erro');
      else msg('mLogin', 'Não foi possível carregar. Confira a internet e entre de novo.', 'erro');
      try { localStorage.removeItem(SKEY); } catch(_){}
    });
  }

  // ---------- login ----------
  $('irPrimeiro').onclick = function(){ $('pEmail').value = $('lEmail').value; mostrar('telaPrimeiro'); };
  $('voltarLogin').onclick = function(){ mostrar('telaLogin'); };
  $('fLogin').onsubmit = function(ev){
    ev.preventDefault();
    $('bLogin').disabled = true; msg('mLogin', 'Entrando…');
    auth('token?grant_type=password', { email: $('lEmail').value.trim().toLowerCase(), password: $('lSenha').value })
      .then(function(j){ guardarSessao(j); abrir(); })
      .catch(function(){ msg('mLogin', 'E-mail ou senha incorretos.', 'erro'); })
      .then(function(){ $('bLogin').disabled = false; });
  };

  $('fPrimeiro').onsubmit = function(ev){
    ev.preventDefault();
    var email = $('pEmail').value.trim().toLowerCase(), s1 = $('pSenha').value, s2 = $('pSenha2').value;
    if(s1 !== s2){ msg('mPrimeiro', 'As duas senhas não são iguais.', 'erro'); return; }
    if(s1.length < 8){ msg('mPrimeiro', 'A senha precisa ter pelo menos 8 caracteres.', 'erro'); return; }
    $('bPrimeiro').disabled = true; msg('mPrimeiro', 'Salvando…');
    fetch(SB + '/rest/v1/rpc/definir_senha', { method:'POST', headers:{ apikey:ANON, Authorization:'Bearer ' + ANON, 'Content-Type':'application/json' },
      body: JSON.stringify({ p_email: email, p_codigo: $('pCodigo').value, p_senha: s1 }) })
      .then(function(r){ return r.json(); })
      .then(function(res){
        if(res === 'ok'){
          msg('mPrimeiro', 'Senha criada! Entrando…', 'ok');
          return auth('token?grant_type=password', { email: email, password: s1 }).then(function(j){ guardarSessao(j); abrir(); });
        }
        var t = { codigo_invalido:'Código ou e-mail incorreto (ou o código já foi usado).', bloqueado:'Muitas tentativas erradas. Peça um código novo.', senha_curta:'A senha precisa ter pelo menos 8 caracteres.' }[res] || 'Não deu certo, tente de novo.';
        msg('mPrimeiro', t, 'erro');
      })
      .catch(function(){ msg('mPrimeiro', 'Sem conexão. Tente de novo.', 'erro'); })
      .then(function(){ $('bPrimeiro').disabled = false; });
  };

  // ---------- início ----------
  TJ.sessao = lerSessao();
  if(TJ.sessao && TJ.sessao.refresh_token){ abrir(); } else { mostrar('telaLogin'); }
})();
