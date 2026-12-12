// Funções compartilhadas entre a calculadora e o painel.
(function () {
  const config = window.BD_CONFIG || {};
  const configurado = /^https:\/\/.+\.supabase\.co\/?$/.test(config.supabaseUrl || '')
    && config.supabaseAnonKey && !/^SUA-/.test(config.supabaseAnonKey);

  const BD = {
    configurado,
    moeda: 'R$ ',
    db: configurado && window.supabase
      // Schema exclusivo da Benny's no projeto da Blue Dragons, e sessão própria: os dois sites ficam
      // no mesmo domínio (lorddarkspy.github.io) e não podem dividir o login guardado no navegador.
      ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
        db: { schema: 'bennys' },
        auth: { storageKey: 'bennys-auth' },
      })
      : null,

    formatarValor(valor) {
      return BD.moeda + Number(valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    },

    esc(texto) {
      return String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    },

    // Mensagem legível a partir de um erro do Supabase.
    mensagemErro(erro) {
      if (!erro) return 'Erro desconhecido.';
      const msg = erro.message || String(erro);
      if (/Failed to fetch|NetworkError/i.test(msg)) return 'Sem conexão com o servidor. Verifique sua internet.';
      if (/NAO_CADASTRADO/.test(msg)) return 'Sua conta do Discord não está cadastrada ou foi desativada.';
      if (/JWT expired|Auth session missing/i.test(msg)) return 'Sua sessão expirou. Entre novamente com o Discord.';
      if (/permission denied|row-level security/i.test(msg)) return 'Você não tem permissão para esta ação.';
      return msg;
    },

    // Login com o Discord: sai do site e volta sempre para a calculadora (a home), já logado.
    // Depois de sair (ou com trocarConta), o Discord mostra a tela de autorização em vez de voltar direto
    // com a conta já aberta: nela, "Não é você?" deixa escolher outra conta do Discord.
    async entrarComDiscord(trocarConta) {
      const trocar = trocarConta || BD.lerSalvo('bennys-trocar-conta') === '1';
      const { error } = await BD.db.auth.signInWithOAuth({
        provider: 'discord',
        options: { redirectTo: new URL('./', location.href).href, ...(trocar ? { queryParams: { prompt: 'consent' } } : {}) },
      });
      if (error) throw error;
      BD.salvar('bennys-trocar-conta', '');
    },

    // Sai do site; o próximo login deixa escolher a conta do Discord.
    async sair() {
      BD.salvar('bennys-trocar-conta', '1');
      await BD.db.auth.signOut();
    },

    // { discord_id, cadastrado, id, nome, admin } do usuário logado, ou null sem login.
    async perfil() {
      const { data: { session } } = await BD.db.auth.getSession();
      if (!session) return null;
      // Atualiza nome e cargos do Discord de quem entrou (a resposta chega em 1-2 s).
      for (let i = 0; i < 3; i++) {
        const { data: at, error: erroAt } = await BD.db.rpc('atualizar_meu_discord');
        if (erroAt || !at || !at.pedido) break;
        await new Promise((r) => setTimeout(r, 1200));
      }
      const { data, error } = await BD.db.rpc('meu_perfil');
      if (error) throw error;
      const meta = session.user.user_metadata || {};
      data.apelido = meta.full_name || meta.name || meta.custom_claims?.global_name || '';
      return data;
    },

    // Mostra a mensagem de erro que o Supabase devolve na URL quando o login falha.
    erroDoLogin() {
      const params = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
      const erro = params.get('error_description');
      if (erro) history.replaceState(null, '', location.pathname);
      return erro ? decodeURIComponent(erro.replace(/\+/g, ' ')) : '';
    },

    // O perfil pode isto? (o líder pode tudo; o banco confere de novo em cada ação)
    pode(perfil, permissao) {
      return !!(perfil && (perfil.lider || (perfil.permissoes || {})[permissao]));
    },

    // Esconde os links do topo que o perfil não pode abrir.
    ajustarLinksTopo(perfil) {
      document.querySelectorAll('[data-link-permissao]').forEach((a) => {
        a.hidden = !BD.pode(perfil, a.dataset.linkPermissao);
      });
    },

    // ---------------------------------------------------------------- novidades
    // Mostra, ao entrar, o que chegou desde a última visita (preços, produtos, parcerias, pagamentos e mensagens).
    async novidades(perfil, abrirTodas) {
      if (!perfil || !perfil.cadastrado) return;
      const botao = document.getElementById('botao-novidades');
      const { data, error } = await BD.db.rpc('minhas_novidades', { p_todas: !!abrirTodas });
      if (error || !data) return;
      if (botao) {
        botao.hidden = false;
        botao.querySelector('.contador').textContent = data.novas > 0 ? String(Math.min(data.novas, 99)) : '';
        botao.classList.toggle('tem-novas', data.novas > 0);
        if (!botao._ligado) {
          botao._ligado = true;
          botao.addEventListener('click', () => BD.novidades(perfil, true));
        }
      }
      if (!abrirTodas && !data.novas) return;
      BD._modalNovidades(data.itens || [], abrirTodas);
      if (data.novas > 0) {
        await BD.db.rpc('marcar_novidades_vistas');
        if (botao) { botao.querySelector('.contador').textContent = ''; botao.classList.remove('tem-novas'); }
      }
    },

    _modalNovidades(itens, todas) {
      let modal = document.getElementById('modal-novidades');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-novidades';
        modal.className = 'modal-fundo';
        modal.hidden = true;
        modal.innerHTML = `<div class="modal modal-largo cartao" role="dialog" aria-modal="true" aria-labelledby="novidades-titulo">
            <h2 id="novidades-titulo">🔔 Novidades</h2>
            <div id="novidades-lista"></div>
            <button type="button" class="botao-primario botao-bloco" data-fechar-novidades>Entendi</button>
          </div>`;
        document.body.appendChild(modal);
        modal.addEventListener('click', (e) => {
          if (e.target === modal || e.target.closest('[data-fechar-novidades]')) BD.fecharModal(modal);
        });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) BD.fecharModal(modal); });
      }
      const ICONES = { preco: '💲', produto: '📦', parceria: '🤝', pagamento: '💸', mensagem: '📢' };
      const ROTULOS = { preco: 'Preço', produto: 'Produto', parceria: 'Parceria', pagamento: 'Pagamento', mensagem: 'Mensagem' };
      const origem = (n) => [ROTULOS[n.tipo] || '',
        n.tipo === 'mensagem' && n.autor ? 'de ' + n.autor : '',
        n.individual ? 'só para você' : n.cargo ? 'para o seu cargo' : ''].filter(Boolean).join(' ');
      modal.querySelector('#novidades-titulo').textContent = todas ? '🔔 Novidades dos últimos 30 dias' : '🔔 Novidades desde a sua última visita';
      modal.querySelector('#novidades-lista').innerHTML = itens.length
        ? `<ul class="lista-novidades">${itens.map((n) => `
            <li class="novidade-${BD.esc(n.tipo)}${n.nova ? ' nova' : ''}">
              <span class="novidade-icone" aria-hidden="true">${ICONES[n.tipo] || '🔔'}</span>
              <div>
                <strong>${BD.esc(n.titulo)}</strong>${n.nova && todas ? ' <span class="etiqueta pendente">nova</span>' : ''}
                ${n.descricao ? `<p>${BD.esc(n.descricao)}</p>` : ''}
                <span class="dica">${BD.esc(origem(n))} · ${BD.esc(BD.dataHoraBR(n.criado_em))}</span>
              </div>
            </li>`).join('')}</ul>`
        : '<p class="vazio">Nenhuma novidade nos últimos 30 dias.</p>';
      BD.abrirModal(modal, modal.querySelector('[data-fechar-novidades]'));
    },

    // Imagem do produto (se tiver) ou o emoji.
    iconeProduto(p, classe) {
      if (p.imagem) return `<img class="${classe || 'produto-img'}" src="${BD.esc(p.imagem)}" alt="" loading="lazy">`;
      return BD.esc(p.icone || '📦');
    },

    lerSalvo(chave) {
      try { return localStorage.getItem(chave) || ''; } catch (e) { return ''; }
    },

    salvar(chave, valor) {
      try {
        if (valor) localStorage.setItem(chave, valor);
        else localStorage.removeItem(chave);
      } catch (e) { /* sem localStorage: vale só nesta sessão */ }
    },

    copiar(texto) {
      if (navigator.clipboard && window.isSecureContext) {
        return navigator.clipboard.writeText(texto).catch(() => BD._copiarAntigo(texto));
      }
      return BD._copiarAntigo(texto);
    },

    _copiarAntigo(texto) {
      const area = document.createElement('textarea');
      area.value = texto;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(area);
      return ok ? Promise.resolve() : Promise.reject(new Error('Falha ao copiar'));
    },

    abrirModal(el, foco) {
      el.hidden = false;
      document.body.classList.add('modal-aberto');
      if (foco) setTimeout(() => foco.focus(), 30);
    },

    fecharModal(el) {
      el.hidden = true;
      if (!document.querySelector('.modal-fundo:not([hidden])')) document.body.classList.remove('modal-aberto');
    },

    toast(texto, tipo) {
      let el = document.getElementById('toast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'toast';
        el.setAttribute('role', 'status');
        document.body.appendChild(el);
      }
      el.className = `toast ${tipo || ''}`;
      el.textContent = texto;
      el.hidden = false;
      clearTimeout(el._timer);
      el._timer = setTimeout(() => { el.hidden = true; }, 3500);
    },

    // Datas no formato AAAA-MM-DD, no fuso local do navegador.
    dataISO(data) {
      const d = new Date(data);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    },

    inicioSemana(data) {
      const d = new Date(data);
      d.setHours(12, 0, 0, 0);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // segunda-feira
      return d;
    },

    somarDias(data, dias) {
      const d = new Date(data);
      d.setDate(d.getDate() + dias);
      return d;
    },

    dataBR(iso) {
      return String(iso).slice(0, 10).split('-').reverse().join('/');
    },

    dataHoraBR(iso) {
      return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    },

    mostrarErroConfig(container) {
      container.innerHTML = `
        <section class="cartao erro-config">
          <h2>⚙️ Configuração pendente</h2>
          <p>O site ainda não está conectado ao Supabase. Edite <code>js/config.js</code> com a
          <strong>Project URL</strong> e a <strong>anon public key</strong> do seu projeto
          (Supabase → Project Settings → API) e rode o arquivo <code>supabase/schema.sql</code> no SQL Editor.</p>
          <p>Veja o passo a passo em INSTALACAO.md, no repositório.</p>
        </section>`;
    },

    // Print da venda: reduz para no máximo 1920 px de largura e converte para JPG.
    async prepararPrint(arquivo) {
      if (!arquivo || !/^image\/(png|jpeg|webp)$/.test(arquivo.type)) throw new Error('Use uma imagem PNG, JPG ou WEBP.');
      const bitmap = await createImageBitmap(arquivo);
      const escala = Math.min(1, 1920 / bitmap.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * escala);
      canvas.height = Math.round(bitmap.height * escala);
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
      if (!blob || blob.size > 5 * 1024 * 1024) throw new Error('O print ficou grande demais (máximo 5 MB).');
      return blob;
    },

    // Depois de registrar: envia o print ao Storage e publica no canal (a venda já está gravada, mesmo se falhar).
    async enviarPrint(vendaId, arquivo, status) {
      status.textContent = '📤 Enviando o print para o Discord…';
      status.hidden = false;
      const caminho = `${vendaId}.jpg`;
      const envio = await BD.db.storage.from('bennys-prints').upload(caminho, arquivo, { contentType: 'image/jpeg', upsert: false });
      const { error } = envio.error ? envio : await BD.db.rpc('enviar_print_venda', { p_venda_id: vendaId, p_caminho: caminho });
      status.textContent = error ? `⚠️ A venda foi registrada, mas o print não foi enviado: ${BD.mensagemErro(error)}` : '✅ Print publicado no Discord.';
    },
  };

  window.BD = BD;
})();

// Identidade da organização (nome, logo, banner, cor e tabela de preços), definida na aba Gestão.
// Aplica primeiro o que está guardado no navegador (para não piscar) e depois o que vem do banco.
(function () {
  const BD = window.BD;
  const CHAVE = 'bennys-identidade';
  const PADRAO = { nome: "Benny's Mecânica", logo: null, banner: null, tabela: null, cor: '#ffd400' };
  // Sem banner configurado na Gestão: um dos banners da Benny's, sorteado a cada visita.
  const BANNER_SORTEADO = `img/banner_${1 + Math.floor(Math.random() * 4)}.webp`;

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const paraHex = (c) => '#' + c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
  const misturar = (hex, alvo, p) => { const a = rgb(hex), b = rgb(alvo); return paraHex(a.map((x, i) => x + (b[i] - x) * p)); };

  function aplicarBanner(url) {
    const el = document.querySelector('[data-org-banner]');
    const marca = document.querySelector('[data-org-marca]');
    if (!el) return;
    if (!url) { el.hidden = true; el.innerHTML = ''; el.dataset.url = ''; if (marca) marca.hidden = false; return; }
    if (marca) marca.hidden = true;
    el.hidden = false;
    if (el.dataset.url === url) return;
    el.dataset.url = url;
    if (/\.(mp4|webm)(\?|$)/i.test(url)) {
      el.innerHTML = '<video class="banner-video" muted playsinline preload="auto"></video>';
      const video = el.querySelector('video');
      video.src = url;
      let reduzir = false;
      try { reduzir = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { /* navegador antigo */ }
      const tocar = () => { try { video.currentTime = 0; const p = video.play(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* sem vídeo */ } };
      if (!reduzir) tocar();
      el.onclick = tocar;
    } else {
      el.innerHTML = '<img class="banner-video" alt="">';
      el.querySelector('img').src = url;
      el.onclick = null;
    }
  }

  function aplicar(dados) {
    const d = Object.assign({}, PADRAO, dados || {});
    if (!/^#[0-9a-f]{6}$/i.test(d.cor || '')) d.cor = PADRAO.cor;
    BD.identidade = d;
    const logo = d.logo || 'img/logo.png';
    document.querySelectorAll('[data-org-nome]').forEach((e) => { e.textContent = d.nome; });
    document.querySelectorAll('img[data-org-logo]').forEach((e) => { if (e.getAttribute('src') !== logo) e.setAttribute('src', logo); });
    const fav = document.getElementById('favicon');
    if (fav && fav.getAttribute('href') !== logo) fav.setAttribute('href', logo);
    const titulo = document.querySelector('title[data-titulo]');
    if (titulo) document.title = titulo.dataset.titulo + ' — ' + d.nome;
    const s = document.documentElement.style;
    const [r, g, b] = rgb(d.cor);
    s.setProperty('--azul', d.cor);
    s.setProperty('--azul-claro', misturar(d.cor, '#ffffff', 0.45));
    s.setProperty('--azul-escuro', misturar(d.cor, '#000000', 0.42));
    s.setProperty('--azul-profundo', misturar(d.cor, '#000000', 0.8));
    s.setProperty('--ciano', misturar(d.cor, '#ffffff', 0.3));
    s.setProperty('--borda', misturar(misturar(d.cor, '#000000', 0.72), '#17345f', 0.35));
    s.setProperty('--brilho', `0 0 18px rgba(${r}, ${g}, ${b}, 0.35)`);
    s.setProperty('--carimbo', `url("${new URL(logo, location.href).href}")`);
    aplicarBanner(d.banner || BANNER_SORTEADO);
    const secao = document.getElementById('secao-tabela');
    if (secao) {
      secao.hidden = !d.tabela;
      if (d.tabela) {
        document.getElementById('tabela-link').href = d.tabela;
        document.getElementById('tabela-imagem').src = d.tabela;
        const campo = document.getElementById('link-tabela');
        if (campo) campo.value = d.tabela;
      }
    }
  }

  BD.aplicarIdentidade = aplicar;
  BD.atualizarIdentidade = async function () {
    if (!BD.db) return;
    const { data, error } = await BD.db.rpc('identidade');
    if (error || !data) return;
    aplicar(data);
    if (data.moeda) BD.moeda = data.moeda;
    BD.salvar(CHAVE, JSON.stringify(data));
  };

  let guardada = null;
  try { guardada = JSON.parse(BD.lerSalvo(CHAVE) || 'null'); } catch (e) { guardada = null; }
  aplicar(guardada);
  BD.atualizarIdentidade();
})();
