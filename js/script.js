const categoriasEl = document.getElementById('categorias');
const resumoListaEl = document.getElementById('resumo-lista');
const totalValorEl = document.getElementById('total-valor');
const copiarBtn = document.getElementById('copiar');
const copiarOrcamentoBtn = document.getElementById('copiar-orcamento');
const limparBtn = document.getElementById('limpar');

// Banner sorteado a cada visita.
const BANNERS = ['banner_1.webp', 'banner_2.webp', 'banner_3.webp', 'banner_4.webp'];
document.getElementById('banner').src = `img/${BANNERS[Math.floor(Math.random() * BANNERS.length)]}`;

let moeda = 'R$ ';
let categorias = [];
let totalAtual = 0;

// Itens simples: quantidades[id] = número. Itens com níveis: niveis[id] = índice do nível (ou -1).
const quantidades = {};
const niveis = {};

function formatarValor(valor) {
  return moeda + valor.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function escapar(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function temNiveis(item) {
  return Array.isArray(item.niveis);
}

function quantidade(item) {
  return quantidades[item.id] || 0;
}

// Subtotal do item: preço do nível escolhido × quantidade, ou preço × quantidade.
function subtotal(item) {
  if (temNiveis(item)) {
    const nivel = niveis[item.id];
    return nivel >= 0 ? item.niveis[nivel] * quantidade(item) : 0;
  }
  return item.preco * quantidade(item);
}

function todosItens() {
  return categorias.flatMap((categoria) => categoria.itens);
}

function selecionados() {
  return todosItens().filter((item) => subtotal(item) > 0);
}

function nomeNoResumo(item) {
  const nivel = temNiveis(item) ? ` (Nível ${niveis[item.id] + 1})` : '';
  return `${item.icone} ${item.nome}${nivel}`;
}

function atualizarResumo() {
  const lista = selecionados();
  resumoListaEl.innerHTML = '';

  if (lista.length === 0) {
    resumoListaEl.innerHTML = '<li class="resumo-vazio">Nenhum serviço selecionado</li>';
  } else {
    lista.forEach((item) => {
      const li = document.createElement('li');
      const qtd = quantidade(item);
      li.innerHTML = `<span>${escapar(nomeNoResumo(item))}${qtd > 1 ? ` x${qtd}` : ''}</span><span>${formatarValor(subtotal(item))}</span>`;
      resumoListaEl.appendChild(li);
    });
  }

  totalAtual = lista.reduce((total, item) => total + subtotal(item), 0);
  totalValorEl.textContent = formatarValor(totalAtual);

  categorias.forEach((categoria) => {
    const contador = document.getElementById(`contador-${categoria.id}`);
    const qtd = categoria.itens.filter((item) => subtotal(item) > 0).length;
    contador.textContent = qtd;
    contador.hidden = qtd === 0;
  });
}

function atualizarLinha(item) {
  const linha = document.getElementById(`linha-${item.id}`);
  const qtd = quantidade(item);
  linha.querySelector('.item-qtd input').value = qtd;
  linha.querySelector('.item-subtotal').textContent = formatarValor(subtotal(item));
  linha.classList.toggle('ativo', subtotal(item) > 0);

  if (temNiveis(item)) {
    linha.querySelectorAll('.nivel').forEach((botao, indice) => {
      const ativo = indice === niveis[item.id];
      botao.classList.toggle('selecionado', ativo);
      botao.setAttribute('aria-pressed', ativo);
    });
    const preco = niveis[item.id] >= 0 ? `${formatarValor(item.niveis[niveis[item.id]])} — Nível ${niveis[item.id] + 1}` : 'Escolha o nível';
    linha.querySelector('.item-preco').textContent = preco;
  }
}

function alterar(item) {
  atualizarLinha(item);
  atualizarResumo();
}

function criarLinha(item) {
  quantidades[item.id] = 0;
  if (temNiveis(item)) niveis[item.id] = -1;

  const linha = document.createElement('div');
  linha.className = 'item-linha';
  linha.id = `linha-${item.id}`;

  const precoTexto = temNiveis(item) ? 'Escolha o nível' : `${formatarValor(item.preco)} / unidade`;
  const niveisHtml = temNiveis(item)
    ? `<div class="item-niveis" role="group" aria-label="Níveis de ${escapar(item.nome)}">
        ${item.niveis.map((preco, i) => `<button type="button" class="nivel" data-nivel="${i}" aria-pressed="false"><strong>Nível ${i + 1}</strong>${formatarValor(preco)}</button>`).join('')}
      </div>`
    : '';

  linha.innerHTML = `
    <span class="item-icone" aria-hidden="true">${item.icone}</span>
    <div class="item-info">
      <p class="item-nome">${escapar(item.nome)}</p>
      ${item.descricao ? `<p class="item-descricao">${escapar(item.descricao)}</p>` : ''}
      <p class="item-preco">${precoTexto}</p>
    </div>
    <div class="item-qtd">
      <button type="button" data-passo="-1" aria-label="Diminuir quantidade de ${escapar(item.nome)}">−</button>
      <input type="number" min="0" value="0" inputmode="numeric" aria-label="Quantidade de ${escapar(item.nome)}">
      <button type="button" data-passo="1" aria-label="Aumentar quantidade de ${escapar(item.nome)}">+</button>
    </div>
    <div class="item-subtotal">${formatarValor(0)}</div>
    ${niveisHtml}
  `;

  linha.querySelectorAll('[data-passo]').forEach((botao) => {
    botao.addEventListener('click', () => {
      quantidades[item.id] = Math.max(0, quantidade(item) + parseInt(botao.dataset.passo, 10));
      // Ao aumentar um item de nível sem nível escolhido, já seleciona o Nível 1.
      if (temNiveis(item) && quantidades[item.id] > 0 && niveis[item.id] < 0) niveis[item.id] = 0;
      alterar(item);
    });
  });

  const input = linha.querySelector('.item-qtd input');
  input.addEventListener('input', () => {
    const valor = parseInt(input.value, 10);
    quantidades[item.id] = isNaN(valor) || valor < 0 ? 0 : valor;
    if (temNiveis(item) && quantidades[item.id] > 0 && niveis[item.id] < 0) niveis[item.id] = 0;
    linha.querySelector('.item-subtotal').textContent = formatarValor(subtotal(item));
    linha.classList.toggle('ativo', subtotal(item) > 0);
    atualizarResumo();
  });
  input.addEventListener('blur', () => atualizarLinha(item));

  // Clicar num nível seleciona (quantidade mínima 1); clicar de novo no mesmo desmarca.
  linha.querySelectorAll('.nivel').forEach((botao) => {
    botao.addEventListener('click', () => {
      const indice = parseInt(botao.dataset.nivel, 10);
      if (niveis[item.id] === indice) {
        niveis[item.id] = -1;
        quantidades[item.id] = 0;
      } else {
        niveis[item.id] = indice;
        if (quantidade(item) === 0) quantidades[item.id] = 1;
      }
      alterar(item);
    });
  });

  return linha;
}

function renderizar() {
  categoriasEl.innerHTML = '';

  categorias.forEach((categoria) => {
    const secao = document.createElement('section');
    secao.className = 'cartao categoria';
    secao.innerHTML = `
      <button type="button" class="categoria-titulo" aria-expanded="true" aria-controls="itens-${categoria.id}">
        <span aria-hidden="true">${categoria.icone}</span>
        <span>${escapar(categoria.nome)}</span>
        <span id="contador-${categoria.id}" class="categoria-contador" hidden>0</span>
        <span class="categoria-seta" aria-hidden="true">▼</span>
      </button>
      <div id="itens-${categoria.id}" class="categoria-itens"></div>
    `;

    const itensEl = secao.querySelector('.categoria-itens');
    categoria.itens.forEach((item) => itensEl.appendChild(criarLinha(item)));

    const titulo = secao.querySelector('.categoria-titulo');
    titulo.addEventListener('click', () => {
      const fechada = secao.classList.toggle('fechada');
      titulo.setAttribute('aria-expanded', !fechada);
    });

    categoriasEl.appendChild(secao);
  });
}

function limparTudo() {
  todosItens().forEach((item) => {
    quantidades[item.id] = 0;
    if (temNiveis(item)) niveis[item.id] = -1;
    atualizarLinha(item);
  });
  atualizarResumo();
}

// Copiar

function copiarComExecCommand(texto) {
  const textarea = document.createElement('textarea');
  textarea.value = texto;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch (e) {
    ok = false;
  }
  document.body.removeChild(textarea);
  return ok;
}

function copiar(texto) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(texto).catch(() => {
      if (!copiarComExecCommand(texto)) throw new Error('Falha ao copiar');
    });
  }
  return copiarComExecCommand(texto) ? Promise.resolve() : Promise.reject(new Error('Falha ao copiar'));
}

function feedback(botao, texto) {
  const original = botao.dataset.original || botao.textContent;
  botao.dataset.original = original;
  botao.textContent = texto;
  botao.classList.add('copiado');
  setTimeout(() => {
    botao.textContent = original;
    botao.classList.remove('copiado');
  }, 1500);
}

function textoOrcamento() {
  const linhas = selecionados().map((item) => {
    const qtd = quantidade(item);
    return `${nomeNoResumo(item)}${qtd > 1 ? ` x${qtd}` : ''} — ${formatarValor(subtotal(item))}`;
  });
  return ["**🔧 Orçamento — Benny's Mecânica**", ...linhas, `**💰 Total: ${formatarValor(totalAtual)}**`].join('\n');
}

copiarBtn.addEventListener('click', () => {
  copiar(String(Math.round(totalAtual))).then(() => feedback(copiarBtn, '✅ Copiado!'));
});

copiarOrcamentoBtn.addEventListener('click', () => {
  if (totalAtual <= 0) {
    feedback(copiarOrcamentoBtn, 'Selecione algum serviço');
    copiarOrcamentoBtn.classList.remove('copiado');
    return;
  }
  copiar(textoOrcamento()).then(() => feedback(copiarOrcamentoBtn, '✅ Orçamento copiado!'));
});

limparBtn.addEventListener('click', limparTudo);

// Carregamento

fetch('data/precos.json', { cache: 'no-cache' })
  .then((resposta) => {
    if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
    return resposta.json();
  })
  .then((dados) => {
    moeda = dados.moeda || 'R$ ';
    categorias = dados.categorias || [];
    renderizar();
    atualizarResumo();
  })
  .catch((erro) => {
    categoriasEl.innerHTML = `<section class="cartao"><p class="erro">Não foi possível carregar os serviços (${escapar(erro.message)}). Verifique o arquivo data/precos.json.</p></section>`;
  });
