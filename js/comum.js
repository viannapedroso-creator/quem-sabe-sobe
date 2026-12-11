// Partes compartilhadas entre a TV (anfitriã) e o celular (controle).
(function () {
  const PERSONAGENS = [
    { id: 'bombeiro', nome: 'Bombeiro', fala: 'o Bombeiro' },
    { id: 'astronauta', nome: 'Astronauta', fala: 'o Astronauta' },
    { id: 'marinheiro', nome: 'Marinheiro', fala: 'o Marinheiro' },
    { id: 'cowboy', nome: 'Cowboy', fala: 'o Cowboy' },
    { id: 'vaca', nome: 'Vaca', fala: 'a Vaca' },
    { id: 'hotdog', nome: 'Cachorro-Quente', fala: 'o Cachorro-Quente' },
    { id: 'cientista', nome: 'Cientista', fala: 'a Cientista' },
    { id: 'roqueira', nome: 'Roqueira', fala: 'a Roqueira' },
    { id: 'dinossauro', nome: 'Dinossauro', fala: 'o Dinossauro' },
    { id: 'coxinha', nome: 'Coxinha', fala: 'a Coxinha' },
    { id: 'mergulhador', nome: 'Mergulhador', fala: 'o Mergulhador' },
    { id: 'vovo', nome: 'Vovó', fala: 'a Vovó' }
  ];
  const MAX_JOGADORES = 8;
  const PALAVRAS = ['BOLA', 'PATO', 'GATO', 'SAPO', 'MAPA', 'PIPA', 'TATU', 'FOCA', 'VACA', 'TREM', 'BOLO', 'SUCO', 'DADO', 'NAVE', 'LOJA', 'MOLA', 'RODA', 'SINO', 'TOCA', 'ZEBU'];

  function novoCodigo() {
    const p = PALAVRAS[Math.floor(Math.random() * PALAVRAS.length)];
    return p + String(Math.floor(10 + Math.random() * 90));
  }
  function limparCodigo(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }
  function limparNome(s) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 12); }
  function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function img(id) { return (window.QSS_BASE || '') + 'img/personagens/' + id + '.png'; }
  function pers(id) { return PERSONAGENS.find((p) => p.id === id); }

  function configurado() {
    const c = window.QSS_CONFIG || {};
    return !!(c.supabaseUrl && c.supabaseKey && window.supabase);
  }

  // Um canal de broadcast por sala. Toda mensagem vai no evento "m" com {t: tipo, ...dados}.
  function conectar(codigo, aoReceber, aoStatus) {
    const c = window.QSS_CONFIG;
    const sb = window.supabase.createClient(c.supabaseUrl, c.supabaseKey, { realtime: { params: { eventsPerSecond: 20 } } });
    const canal = sb.channel('qss-sala-' + codigo, { config: { broadcast: { self: false, ack: false } } });
    canal.on('broadcast', { event: 'm' }, ({ payload }) => { try { aoReceber(payload || {}); } catch (e) { console.error(e); } });
    canal.subscribe((status) => { aoStatus && aoStatus(status); });
    return {
      enviar(t, dados) { return canal.send({ type: 'broadcast', event: 'm', payload: Object.assign({ t }, dados || {}) }); },
      sair() { try { sb.removeChannel(canal); } catch (e) {} }
    };
  }

  // Voz provisória da Coruja (voz do navegador). Devolve uma promessa que resolve quando ela termina.
  // Narração: toca o áudio gravado da fala (audio/manifest.json liga o texto ao arquivo);
  // se a fala ainda não foi gravada, usa a voz do navegador.
  const AUDIO_BASE = (document.currentScript && document.currentScript.src || '').replace(/js\/comum\.js.*$/, '') + 'audio/';
  let manifesto = null, tocando = null, vezVoz = 0;
  // iPad/iPhone: o Safari só deixa tocar um elemento de áudio que já tocou dentro de um toque na tela.
  // Por isso a voz e a música usam elementos fixos, liberados no primeiro toque (liberarAudio, mais abaixo).
  // (fora do navegador, como no gerador de áudios, não existe Audio)
  const novoAudio = () => (typeof Audio !== 'undefined' ? new Audio() : { play: () => Promise.resolve(), pause() {}, getAttribute() { return null; }, removeAttribute() {}, paused: true });
  const vozEl = novoAudio(); vozEl.preload = 'auto';
  const musEls = [novoAudio(), novoAudio()]; musEls.forEach((a) => { a.loop = true; a.preload = 'auto'; });
  // iOS 17+: trata o jogo como reprodução de mídia, para tocar mesmo com o iPad no silencioso
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  const chave = (t) => String(t).normalize('NFC').replace(/\s+/g, ' ').trim();
  function carregarAudios() {
    if (manifesto) return Promise.resolve(manifesto);
    return fetch(AUDIO_BASE + 'manifest.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
      .then((m) => { manifesto = {}; for (const k in m) manifesto[chave(k)] = m[k]; return manifesto; });
  }
  // ---------- Pausa: relógio do jogo que para enquanto está pausado ----------
  let pausadoEm = 0, totalPausado = 0;
  const agora = () => Date.now() - totalPausado - (pausadoEm ? Date.now() - pausadoEm : 0);
  const estaPausado = () => !!pausadoEm;
  // Espera em tempo de jogo: não corre enquanto o jogo está pausado
  function esperaJogo(ms) {
    return new Promise((ok) => {
      const alvo = agora() + ms;
      const tique = () => { const f = alvo - agora(); if (f <= 0) ok(); else setTimeout(tique, pausadoEm ? 200 : Math.min(f, 1000)); };
      tique();
    });
  }
  function pausar(sim) {
    if (!!sim === estaPausado()) return;
    if (sim) {
      pausadoEm = Date.now();
      try { if (tocando) tocando.pause(); } catch (e) {}
      try { window.speechSynthesis && window.speechSynthesis.pause(); } catch (e) {}
      try { if (musicaAtual) musicaAtual.pause(); } catch (e) {}
      try { if (ctx && ctx.state === 'running') ctx.suspend(); } catch (e) {}
    } else {
      totalPausado += Date.now() - pausadoEm; pausadoEm = 0;
      try { if (tocando) tocando.play().catch(() => {}); } catch (e) {}
      try { window.speechSynthesis && window.speechSynthesis.resume(); } catch (e) {}
      try { const m = musicaAtual; if (m) m.play().then(() => { if (musicaAtual === m && nivel(m) < 0.01) fade(m, falando ? VOL_FALANDO : VOL_MUSICA, 1200); }).catch(() => {}); } catch (e) {}
      try { if (ctx && ctx.state === 'suspended') ctx.resume(); } catch (e) {}
    }
  }
  function calar() {
    try { if (tocando) { const a = tocando; tocando = null; a.pause(); a.onended = null; a.onerror = null; const f = a._fim; a._fim = null; if (f) f(); } } catch (e) {}
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {}
  }
  function falarNavegador(texto) {
    return new Promise((ok) => {
      try {
        const ss = window.speechSynthesis; if (!ss) return ok();
        ss.cancel();
        const u = new SpeechSynthesisUtterance(texto); u.lang = 'pt-BR'; u.rate = 1.05; u.pitch = 1.15;
        const v = ss.getVoices().find((x) => /pt[-_]BR/i.test(x.lang)); if (v) u.voice = v;
        const fim = () => ok(); u.onend = fim; u.onerror = fim;
        ss.speak(u);
        esperaJogo(15000).then(fim);
      } catch (e) { ok(); }
    });
  }
  function falar(texto) {
    abaixarMusica(true);
    return falarSo(texto).then((r) => { abaixarMusica(false); return r; });
  }
  function falarSo(texto) {
    const arq = manifesto && manifesto[chave(texto)];
    if (!arq) return falarNavegador(texto);
    return new Promise((ok) => {
      calar();
      const a = vozEl, meu = ++vezVoz; tocando = a;
      let feito = false;
      const fim = () => {
        if (feito) return; feito = true;
        if (vezVoz === meu && tocando === a) { tocando = null; a.onended = null; a.onerror = null; a._fim = null; }
        ok();
      };
      a._fim = fim; a.onended = fim;
      // Voz do navegador só quando o arquivo falha de verdade. Se a fala foi interrompida de propósito
      // (outra fala começou, calar() ou pausa), não lê o texto com a voz do navegador.
      // Se o navegador bloqueou o som (falta um toque na tela), avisa na TV e espera o tempo da fala.
      const reserva = (bloqueado) => {
        if (feito) return;
        if (vezVoz !== meu || tocando !== a) { fim(); return; }
        if (bloqueado) { avisarBloqueio(); esperaJogo(Math.min(9000, 1200 + texto.length * 55)).then(fim); return; }
        feito = true; tocando = null; a.onended = null; a.onerror = null; a._fim = null;
        falarNavegador(texto).then(ok);
      };
      a.onerror = () => reserva(false);
      a.src = AUDIO_BASE + arq;
      a.play().catch((e) => {
        if (e && e.name === 'AbortError') { if (vezVoz !== meu || tocando !== a) fim(); return; }
        reserva(!!(e && e.name === 'NotAllowedError'));
      });
      esperaJogo(20000).then(fim);
    });
  }
  carregarAudios();

  // Efeitos sonoros provisórios: bipes com os mesmos nomes do roteiro, trocados depois pelos arquivos finais.
  let ctx = null;
  // Fanfarra de vitória (provisória, até entrar o som final): corneta de brinquedo + sininhos
  function fanfarra() {
    const notas = [[523, 0, 0.16], [659, 0.16, 0.16], [784, 0.32, 0.16], [1046, 0.48, 0.42], [784, 0.95, 0.14], [1046, 1.1, 0.7],
      [1318, 1.1, 0.7], [1568, 1.85, 0.18], [2093, 2.0, 0.6]];
    notas.forEach(([f, ini, dur]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + ini;
      o.type = f > 1500 ? 'sine' : 'square'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(f > 1500 ? 0.12 : 0.08, t + 0.02);
      g.gain.setValueAtTime(f > 1500 ? 0.12 : 0.08, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.05);
    });
  }
  // Efeitos e músicas gravados (audio/sons/*.mp3, lista em audio/sons.json). Sem o arquivo, toca o bipe provisório.
  const buffers = {}; let listaSons = null;
  function carregarSons() {
    if (listaSons) return listaSons;
    listaSons = fetch(AUDIO_BASE + 'sons.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).catch(() => []).then((ids) => {
      try { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return ids; }
      ids.filter((id) => id.startsWith('sfx_')).forEach((id) => {
        fetch(AUDIO_BASE + 'sons/' + id + '.mp3').then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => { buffers[id] = buf; }).catch(() => {});
      });
      return ids;
    });
    return listaSons;
  }
  function tocarGravado(nome) {
    const buf = buffers[nome]; if (!buf || !ctx) return false;
    if (ctx.state === 'suspended') ctx.resume();
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf; g.gain.value = ({ sfx_toque: 0.6, sfx_tictac: 0.7, sfx_sorteio: 1.8, sfx_entrar: 1.3, sfx_porta: 1.3, sfx_gelo: 1.3, sfx_gosma: 1.3, sfx_sair: 1.2 })[nome] || 0.9;
    src.connect(g).connect(ctx.destination); src.start();
    return true;
  }
  // Música de fundo: uma de cada vez, em loop, com troca suave e volume baixo quando a Coruja fala
  const VOL_MUSICA = 0.32, VOL_FALANDO = 0.1;
  let musicaAtual = null, musicaId = null, falando = false;
  // Volume da música: no iPad o volume do elemento não muda por código, então a música passa
  // por um ganho do WebAudio (quando existe) e o volume é controlado ali.
  const ganhos = new Map();
  function rotear(a) {
    if (ganhos.has(a)) return ganhos.get(a);
    let g = null;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      g = ctx.createGain(); g.gain.value = 0;
      ctx.createMediaElementSource(a).connect(g).connect(ctx.destination); a.volume = 1;
    } catch (e) { g = null; }
    ganhos.set(a, g); return g;
  }
  function nivel(a, v) { const g = ganhos.get(a); if (v === undefined) return g ? g.gain.value : a.volume; if (g) g.gain.value = v; else a.volume = v; }
  function fade(a, ate, ms, fim) {
    const ini = nivel(a), t0 = performance.now(), id = (a._fade = (a._fade || 0) + 1);
    const passo = () => {
      if (a._fade !== id) return;
      const k = Math.min(1, (performance.now() - t0) / ms); nivel(a, Math.max(0, Math.min(1, ini + (ate - ini) * k)));
      if (k < 1) requestAnimationFrame(passo); else if (fim) fim();
    };
    requestAnimationFrame(passo);
  }
  function musica(id) {
    if (id === musicaId) return;
    const velha = musicaAtual; musicaId = id; musicaAtual = null;
    if (velha) { velha._bloqueado = false; fade(velha, 0, 900, () => velha.pause()); }
    if (!id) return;
    carregarSons().then((ids) => {
      if (musicaId !== id || !ids.includes(id)) return;
      const a = musEls[0] === velha ? musEls[1] : musEls[0];
      a._fade = (a._fade || 0) + 1; rotear(a); nivel(a, 0);
      a.src = AUDIO_BASE + 'sons/' + id + '.mp3'; a._bloqueado = false;
      musicaAtual = a;
      if (estaPausado()) return;
      a.play().then(() => { if (musicaAtual === a) fade(a, falando ? VOL_FALANDO : VOL_MUSICA, 1200); })
        .catch((e) => { if (e && e.name === 'NotAllowedError' && musicaAtual === a) { a._bloqueado = true; avisarBloqueio(); } });
    });
  }
  function abaixarMusica(sim) {
    falando = sim;
    if (musicaAtual) fade(musicaAtual, sim ? VOL_FALANDO : VOL_MUSICA, sim ? 250 : 700);
  }
  function sfx(nome) {
    try {
      carregarSons();
      if (tocarGravado(nome)) return;
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (nome === 'sfx_vitoria') { fanfarra(); return; }
      const tons = {
        sfx_entrar: [660, 990], sfx_toque: [520], sfx_comecar: [523, 659, 784, 1046], sfx_pronto: [784, 1046], sfx_sair: [440, 330],
        sfx_voto: [700, 760], sfx_porta: [392, 523, 659], sfx_sorteio: [880], sfx_correr: [600, 640, 600, 640], sfx_ponto: [988, 1318], sfx_ranking_sobe: [523, 659, 784], sfx_lancar: [330, 440, 554], sfx_acerta_poder: [196, 147], sfx_espelho: [1318, 1568, 1318], sfx_bum: [110, 82], sfx_gelo: [1760], sfx_gosma: [180], sfx_tictac: [1400], sfx_pergunta: [659, 880], sfx_resposta: [880], sfx_tique: [1200],
        sfx_tempo: [330, 262], sfx_certo: [659, 880, 1175], sfx_errado: [220, 196], sfx_ranking: [523, 784], sfx_fim: [523, 659, 784, 1046, 1318]
      };
      (tons[nome] || [600]).forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.09;
        o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.18, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.18);
      });
    } catch (e) {}
  }

  // ---------- Liberação do som (iPad/iPhone e navegadores que bloqueiam som sem toque) ----------
  const SILENCIO = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAIlYAAESsAAACABAAZGF0YZABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
  const avisosSom = []; let somBloqueado = false, vozLiberada = false;
  function avisarBloqueio() { if (somBloqueado) return; somBloqueado = true; avisosSom.forEach((f) => { try { f(true); } catch (e) {} }); }
  function aoSomBloqueado(f) { avisosSom.push(f); if (somBloqueado) f(true); }
  function liberarAudio() {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state !== 'running' && !estaPausado()) ctx.resume();
      const b = ctx.createBuffer(1, 1, 22050), src = ctx.createBufferSource(); src.buffer = b; src.connect(ctx.destination); src.start(0);
    } catch (e) {}
    [vozEl].concat(musEls).forEach((a) => {
      if (a._bloqueado && a === musicaAtual) {
        a._bloqueado = false;
        if (!estaPausado()) a.play().then(() => { a._liberado = true; if (musicaAtual === a) fade(a, falando ? VOL_FALANDO : VOL_MUSICA, 1200); }).catch(() => {});
        return;
      }
      if (a._liberado || !a.paused || a === tocando || a === musicaAtual) return;
      const antes = a.getAttribute('src');
      a.src = SILENCIO;
      a.play().then(() => { a._liberado = true; if (a.getAttribute('src') === SILENCIO) { a.pause(); if (antes) a.src = antes; else a.removeAttribute('src'); } }).catch(() => {});
    });
    if (!vozLiberada && window.speechSynthesis && !window.speechSynthesis.speaking) {
      try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u); vozLiberada = true; } catch (e) {}
    }
    if (somBloqueado) { somBloqueado = false; avisosSom.forEach((f) => { try { f(false); } catch (e) {} }); }
  }
  if (document.addEventListener) ['touchend', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, liberarAudio, true));

  // ---------- Regras combinadas no quadro de telas ----------
  const TEMPO_RESPOSTA = 15000, TEMPO_VOTO = 15000, RODADAS = 10, RODADA_ASSOCIACAO = 6;
  // Pontuação (tela 13): acertou = 10 + bônus de rapidez. O mais rápido entre os que acertaram
  // ganha N de bônus (N = número de jogadores), o segundo N-1, e assim por diante. Errou = 0.
  function pontos(ordem, n) { return 10 + Math.max(0, n - ordem); }
  const NUMEROS = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze', 'treze', 'catorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove', 'vinte'];

  // Portas das categorias: cor, sombra e ícone (Geografia, Ciência e Esportes como no quadro)
  const ICONES = {
    globo: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3.5 9h17M3.5 15h17"/>',
    frasco: '<path d="M9 3h6M10 3v6l-5 8.5A2 2 0 0 0 6.7 20.5h10.6A2 2 0 0 0 19 17.5L14 9V3"/><path d="M7.5 15h9"/>',
    bola: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5l3.4 2.5-1.3 4h-4.2l-1.3-4z"/><path d="M12 3v4.5M15.4 10l4.4-1.6M14.1 14l2.7 3.8M9.9 14l-2.7 3.8M8.6 10L4.2 8.4"/>',
    claquete: '<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M3 9l1.6-4.6 15.2 0L21 9"/><path d="M9 4.4L7.4 9M14.4 4.4L12.8 9M19.8 4.4L18.2 9"/>',
    talheres: '<path d="M7 3v18M4.5 3v5a2.5 2.5 0 0 0 5 0V3"/><path d="M17.5 21V3c-2.2 1.2-3.5 4-3.5 7.5h3.5"/>',
    nota: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    ampulheta: '<path d="M6 3h12M6 21h12M7 3c0 5 10 7 10 18M17 3c0 5-10 7-10 18"/>',
    pata: '<circle cx="6.5" cy="9.5" r="1.8"/><circle cx="10" cy="5.5" r="1.8"/><circle cx="14" cy="5.5" r="1.8"/><circle cx="17.5" cy="9.5" r="1.8"/><path d="M12 11c-3 0-5.5 3.2-5.5 6a2 2 0 0 0 2 2c1.4 0 2.2-.8 3.5-.8s2.1.8 3.5.8a2 2 0 0 0 2-2c0-2.8-2.5-6-5.5-6z"/>',
    controle: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 10.5v4M5 12.5h4"/><circle cx="15.5" cy="11.5" r=".9"/><circle cx="18" cy="13.8" r=".9"/>',
    losango: '<path d="M12 4l9 8-9 8-9-8z"/><circle cx="12" cy="12" r="3.5"/>',
    balao: '<path d="M12 3a6 6 0 0 1 6 6c0 4-3 7-6 7s-6-3-6-7a6 6 0 0 1 6-6z"/><path d="M11 16l1 1.6 1-1.6M12 17.6c0 1.6 1.2 2.4 0 3.9"/>',
    estrela: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
    livro: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8.5 7.5h6"/>',
    coracao: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>'
  };
  const CATEGORIAS = {
    'Geografia': { cor: '#F2A33A', sombra: '#B86E14', icone: 'globo' },
    'Ciência': { cor: '#6CC24A', sombra: '#43892A', icone: 'frasco' },
    'Esportes': { cor: '#4F8DF7', sombra: '#2F5FB8', icone: 'bola' },
    'Cinema e TV': { cor: '#A77BF3', sombra: '#7650C2', icone: 'claquete' },
    'Comidas e bebidas': { cor: '#F2545B', sombra: '#B83239', icone: 'talheres' },
    'Música': { cor: '#2EC4B6', sombra: '#1E8F85', icone: 'nota' },
    'História': { cor: '#B07A4F', sombra: '#7A4F2C', icone: 'ampulheta' },
    'Animais': { cor: '#A3C93A', sombra: '#6E8A1E', icone: 'pata' },
    'Tecnologia e games': { cor: '#5468D4', sombra: '#3446A0', icone: 'controle' },
    'Brasil': { cor: '#F7C531', sombra: '#BF950C', icone: 'losango' },
    'Desenhos e infância': { cor: '#FF8A5B', sombra: '#C95C2E', icone: 'balao' },
    'Famosos e novelas': { cor: '#D63A8A', sombra: '#9E2363', icone: 'estrela' },
    'Arte e literatura': { cor: '#3FA7D6', sombra: '#23769C', icone: 'livro' },
    'Corpo humano': { cor: '#F49AC1', sombra: '#C0628B', icone: 'coracao' }
  };
  function categoria(nome) { return CATEGORIAS[nome] || { cor: '#4F8DF7', sombra: '#2F5FB8', icone: 'globo' }; }
  function iconeCat(nome, tam, cor) {
    const c = categoria(nome);
    return `<svg width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="${cor || c.sombra}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[c.icone]}</svg>`;
  }


  // ---------- Poderes (telas 08 a 10 e efeitos no celular) ----------
  // Cada poder pode ser usado 2 vezes na Fase 1. Poderes diferentes no mesmo alvo se somam;
  // o mesmo poder vindo de 2 ou mais jogadores fica "forte" (mais difícil de vencer).
  const USOS_PODER = 2;
  const PODERES = [
    { id: 'gosma', nome: 'Gosma', fala: 'a Gosma', cor: '#A77BF3', sombra: '#6E46B8', desc: 'Cobre as respostas. Esfregue a tela para limpar.', dica: 'Esfregue a tela para limpar a gosma.', dicaForte: 'Gosma em dobro: passe o dedo duas vezes. A primeira passada clareia, a segunda limpa.' },
    { id: 'gelo', nome: 'Gelo', fala: 'o Gelo', cor: '#4F8DF7', sombra: '#2F5FB8', desc: 'Congela os botões. 3 toques para quebrar.', dica: 'Toque 3 vezes para quebrar o gelo. O 4º toque escolhe.', dicaForte: 'Gelo duplo: toque 5 vezes para quebrar. O 6º toque escolhe.' },
    { id: 'bombas', nome: 'Bombas', fala: 'as Bombas', cor: '#6CC24A', sombra: '#43892A', desc: 'Bombas sobre as respostas. Tocou, travou.', dica: 'Não toque nas bombas! Elas travam você por um instante.' },
    { id: 'cupins', nome: 'Cupins', fala: 'os Cupins', cor: '#F2A33A', sombra: '#B86E14', desc: 'Comem pedaços das letras.', dica: 'Os cupins comeram pedaços das letras. Leia com atenção!' },
    { id: 'redemoinho', nome: 'Redemoinho', fala: 'o Redemoinho', cor: '#2EC4B6', sombra: '#1A8A80', desc: 'As respostas trocam de lugar.', dica: 'As respostas trocam de lugar a cada 1,5 segundo.', dicaForte: 'Redemoinho duplo: as respostas trocam de lugar a cada segundo.' },
    { id: 'encolhe', nome: 'Encolhe', fala: 'o Encolhe', cor: '#FFD23F', sombra: '#C49A0C', desc: 'Respostas minúsculas. Dê zoom.', dica: 'Respostas minúsculas! Use dois dedos para dar zoom (no computador, a rodinha do mouse).' },
    { id: 'espelho', nome: 'Espelho', fala: 'o Espelho', cor: '#F6B6B8', sombra: '#D78A8D', desc: 'Defesa: devolve o que jogarem em você.' }
  ];
  function poder(id) { return PODERES.find((p) => p.id === id); }
  function imgPoder(id) { return (window.QSS_BASE || '') + 'img/poderes/' + id + '.png'; }
  const RODADAS_SEM_PODER = [1, 6]; // rodada 1 e a associação (rodada 6) não têm poderes

  // Blocos de resposta: cor e forma de cada letra (telas 11 e 12)
  const ALTS = [
    { l: 'A', cor: '#4F8DF7', sh: '#2F5FB8', tx: '#FFFFFF', forma: '<circle cx="10" cy="10" r="8" fill="#1D2A4D"/>' },
    { l: 'B', cor: '#FFD23F', sh: '#C49A0C', tx: '#1D2A4D', forma: '<path d="M10 2 L19 18 H1Z" fill="#1D2A4D"/>' },
    { l: 'C', cor: '#6CC24A', sh: '#43892A', tx: '#1D2A4D', forma: '<rect x="2" y="2" width="16" height="16" rx="3" fill="#1D2A4D"/>' },
    { l: 'D', cor: '#F6B6B8', sh: '#D78A8D', tx: '#1D2A4D', forma: '<path d="M10 1l2.6 5.6 6.1.7-4.5 4.2 1.2 6L10 14.5 4.6 17.5l1.2-6L1.3 7.3l6.1-.7z" fill="#1D2A4D"/>' }
  ];
  function forma(i, tam) { return `<svg width="${tam}" height="${tam}" viewBox="0 0 20 20" aria-hidden="true">${ALTS[i].forma}</svg>`; }

  // Relógio de despertador (mesmo desenho do quadro). frac = parte que ainda falta.
  function relogio(r, num, frac, cor) {
    const R = r * 0.79, cx = r + 30, cy = r + 30, W = 2 * r + 60, f = Math.max(0, Math.min(0.9999, frac));
    const a1 = -Math.PI / 2 + f * 2 * Math.PI, large = f > 0.5 ? 1 : 0, n = (v) => v.toFixed(1);
    const cunha = f <= 0 ? '' : `<path d="M${cx} ${cy}L${cx} ${n(cy - R)}A${n(R)} ${n(R)} 0 ${large} 1 ${n(cx + Math.cos(a1) * R)} ${n(cy + Math.sin(a1) * R)}Z" fill="${cor}"/>`;
    let marcas = '';
    for (let k = 0; k < 12; k++) {
      const s = Math.sin(k / 12 * 6.283), c = Math.cos(k / 12 * 6.283);
      marcas += `<line x1="${n(cx + s * R * 0.82)}" y1="${n(cy - c * R * 0.82)}" x2="${n(cx + s * R * 0.92)}" y2="${n(cy - c * R * 0.92)}" stroke="#1D2A4D" stroke-width="${k % 3 ? 3 : 5}" stroke-linecap="round"/>`;
    }
    return `<svg width="${W}" height="${W + 10}" viewBox="0 0 ${W} ${W + 10}" style="overflow:visible" role="img" aria-label="${num} segundos">
      <path d="M${n(cx - r * 0.6)} ${n(cy - r * 1.12)} a${n(r * 0.42)} ${n(r * 0.42)} 0 0 0 -${n(r * 0.66)} ${n(r * 0.52)} z" fill="#FFD23F" stroke="#C49A0C" stroke-width="4"/><path d="M${n(cx + r * 0.6)} ${n(cy - r * 1.12)} a${n(r * 0.42)} ${n(r * 0.42)} 0 0 1 ${n(r * 0.66)} ${n(r * 0.52)} z" fill="#FFD23F" stroke="#C49A0C" stroke-width="4"/>
      <path d="M${n(cx - r * 0.64)} ${n(cy + r * 0.8)} l-${n(r * 0.2)} ${n(r * 0.34)}" stroke="#B83239" stroke-width="${n(r * 0.12)}" stroke-linecap="round"/><path d="M${n(cx + r * 0.64)} ${n(cy + r * 0.8)} l${n(r * 0.2)} ${n(r * 0.34)}" stroke="#B83239" stroke-width="${n(r * 0.12)}" stroke-linecap="round"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="#F2545B" stroke="#B83239" stroke-width="5"/>
      <circle cx="${cx}" cy="${cy}" r="${n(R)}" fill="#FFFDF5"/>${cunha}${marcas}
      <circle cx="${cx}" cy="${cy}" r="${n(R * 0.5)}" fill="#FFFFFF"/><text x="${cx}" y="${n(cy + R * 0.22)}" text-anchor="middle" font-family="Fredoka, sans-serif" font-weight="700" font-size="${Math.round(R * 0.62)}" fill="#1D2A4D">${num}</text>
    </svg>`;
  }

  // Diminui a fonte até o texto caber na caixa (respostas longas nos blocos e botões)
  function caber(el, max, min) {
    let fs = max; el.style.fontSize = fs + 'px';
    while (fs > min && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) { fs -= 2; el.style.fontSize = fs + 'px'; }
  }
  function fmt(n) { return Number(n || 0).toLocaleString('pt-BR'); }

  carregarSons();
  window.QSS = {
    agora, esperaJogo, pausar, estaPausado, USOS_PODER, PODERES, RODADAS_SEM_PODER, poder, imgPoder, PERSONAGENS, MAX_JOGADORES, TEMPO_RESPOSTA, TEMPO_VOTO, RODADAS, RODADA_ASSOCIACAO, NUMEROS, CATEGORIAS, ALTS, novoCodigo, limparCodigo, limparNome, uid, esc, img, pers, configurado, conectar, falar, calar, carregarAudios, sfx, musica, aoSomBloqueado, liberarAudio, pontos, categoria, iconeCat, forma, relogio, caber, fmt };
})();
