// assets/js/modules/dialogo.js
//
// Pop-up padrão do sistema no lugar do alert() / confirm() do navegador.
// Mesmo visual dos outros pop-ups (fundo escuro, cartão slate, cabeçalho com ✕, botões à direita).
//
//   await dialogoAviso({ titulo, mensagem, tipo })            -> resolve quando fecha
//   await dialogoConfirmar({ titulo, mensagem, confirmar, ... }) -> 'confirmar' | 'extra' | false
//
// "mensagem" é HTML: todo texto vindo do usuário (nome de filamento, cliente...) passa por escaparHtml().

// Texto vindo do usuário dentro de innerHTML
function escaparHtml(texto) {
    return String(texto ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const ESTILOS_DIALOGO = {
    info:    { icone: 'ℹ️', botao: 'bg-indigo-600 hover:bg-indigo-500' },
    sucesso: { icone: '✅', botao: 'bg-emerald-600 hover:bg-emerald-500' },
    aviso:   { icone: '⚠️', botao: 'bg-amber-600 hover:bg-amber-500' },
    perigo:  { icone: '🗑️', botao: 'bg-red-600 hover:bg-red-500' },
    erro:    { icone: '❌', botao: 'bg-red-600 hover:bg-red-500' }
};

function abrirDialogo({ titulo, mensagem, tipo = 'info', icone, confirmar = 'OK', cancelar = null, extra = null, extraClasse = '' }) {
    return new Promise((resolve) => {
        const estilo = ESTILOS_DIALOGO[tipo] || ESTILOS_DIALOGO.info;

        const fundo = document.createElement('div');
        // z-[60]: fica por cima dos outros pop-ups (z-50), ex.: erro ao salvar com o formulário aberto
        fundo.className = 'fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4';
        fundo.innerHTML = `
            <div role="dialog" aria-modal="true" class="bg-slate-900 border border-slate-800 w-full max-w-sm rounded-2xl p-4 shadow-2xl space-y-3">
                <div class="flex justify-between items-center border-b border-slate-800 pb-2">
                    <h3 class="text-sm font-bold text-white flex items-center gap-2"><span>${icone || estilo.icone}</span><span>${escaparHtml(titulo)}</span></h3>
                    <button type="button" data-acao="fechar" title="Fechar" class="text-slate-400 hover:text-white text-base">✕</button>
                </div>
                <div class="text-xs leading-relaxed text-slate-300 space-y-2">${mensagem || ''}</div>
                <div class="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-800">
                    ${cancelar ? `<button type="button" data-acao="cancelar" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white">${escaparHtml(cancelar)}</button>` : ''}
                    ${extra ? `<button type="button" data-acao="extra" class="px-3 py-1.5 rounded-lg text-xs font-bold ${extraClasse || 'border border-slate-700 hover:border-slate-500 text-slate-200'}">${escaparHtml(extra)}</button>` : ''}
                    <button type="button" data-acao="confirmar" class="${estilo.botao} text-white font-bold px-3 py-1.5 rounded-lg text-xs">${escaparHtml(confirmar)}</button>
                </div>
            </div>
        `;

        const anteriorEmFoco = document.activeElement;
        const finalizar = (resultado) => {
            document.removeEventListener('keydown', teclado, true);
            fundo.remove();
            anteriorEmFoco?.focus?.();
            resolve(resultado);
        };
        const teclado = (e) => {
            if (e.key === 'Escape') { e.stopPropagation(); finalizar(false); }
        };

        fundo.addEventListener('click', (e) => {
            if (e.target === fundo) return finalizar(false); // clique fora = cancelar
            const acao = e.target.closest('[data-acao]')?.dataset.acao;
            if (acao === 'confirmar') finalizar('confirmar');
            else if (acao === 'extra') finalizar('extra');
            else if (acao) finalizar(false);
        });
        document.addEventListener('keydown', teclado, true);

        document.body.appendChild(fundo);
        // Em confirmação de risco o foco vai para "Cancelar"; nos demais, para o botão principal (Enter confirma)
        const foco = (tipo === 'perigo' && cancelar) ? '[data-acao="cancelar"]' : '[data-acao="confirmar"]';
        fundo.querySelector(foco)?.focus();
    });
}

// Substitui alert(): um botão só
function dialogoAviso({ titulo = 'Aviso', mensagem, tipo = 'aviso', icone, confirmar = 'Entendi' } = {}) {
    return abrirDialogo({ titulo, mensagem, tipo, icone, confirmar });
}

// Substitui confirm(): devolve 'confirmar', 'extra' (terceiro botão opcional) ou false
function dialogoConfirmar({ titulo = 'Confirmar', mensagem, tipo = 'aviso', icone, confirmar = 'Confirmar', cancelar = 'Cancelar', extra = null, extraClasse = '' } = {}) {
    return abrirDialogo({ titulo, mensagem, tipo, icone, confirmar, cancelar, extra, extraClasse });
}

// ==========================================
// CAMPO "MOTIVO" COM SUGESTÕES
// ==========================================
// Lista suspensa com os motivos comuns + "Outro (escrever)", que abre um campo de texto.
// Ao contrário do <datalist>, a lista reabre sempre com todas as opções, mesmo depois de escolher uma.
//   html:  seletorMotivoHtml('ajuste-motivo', MOTIVOS, { classe, placeholderOutro })
//   ligar: ligarSeletorMotivo(raiz, 'ajuste-motivo', aoMudar)  (depois de inserir o HTML na página)
//   ler:   valorSeletorMotivo(raiz, 'ajuste-motivo')           -> texto ou null
const VALOR_MOTIVO_OUTRO = '__outro__';

function seletorMotivoHtml(id, motivos, { classe = '', placeholderOutro = 'Descreva o motivo', vazio = 'Escolha o motivo' } = {}) {
    return `
        <select id="${id}" class="${classe} w-full">
            <option value="">${escaparHtml(vazio)}</option>
            ${motivos.map(m => `<option value="${escaparHtml(m)}">${escaparHtml(m)}</option>`).join('')}
            <option value="${VALOR_MOTIVO_OUTRO}">Outro (escrever)</option>
        </select>
        <input type="text" id="${id}-outro" maxlength="120" placeholder="${escaparHtml(placeholderOutro)}" class="${classe} w-full mt-1.5 hidden">`;
}

function ligarSeletorMotivo(raiz, id, aoMudar) {
    const select = raiz.querySelector(`#${id}`);
    const outro = raiz.querySelector(`#${id}-outro`);
    if (!select || !outro) return;
    select.addEventListener('change', () => {
        const escreve = select.value === VALOR_MOTIVO_OUTRO;
        outro.classList.toggle('hidden', !escreve);
        if (escreve) outro.focus();
        if (aoMudar) aoMudar();
    });
    if (aoMudar) outro.addEventListener('input', aoMudar);
}

function valorSeletorMotivo(raiz, id) {
    const select = raiz.querySelector(`#${id}`);
    if (!select) return null;
    const texto = select.value === VALOR_MOTIVO_OUTRO ? raiz.querySelector(`#${id}-outro`)?.value : select.value;
    return (texto || '').trim() || null;
}

// ==========================================
// FOTO AMPLIADA AO PASSAR O MOUSE
// ==========================================
// Qualquer <img data-foto-ampliar="url" data-foto-legenda="nome"> mostra a foto grande ao lado do
// cursor enquanto o mouse está em cima. Fica fora da tabela (position: fixed) para não ser cortada.
(function ativarFotoAmpliada() {
    let painel = null;
    const TAMANHO = 260;

    const posicionar = (alvo) => {
        const r = alvo.getBoundingClientRect();
        const margem = 12;
        // À direita da miniatura; se não couber, à esquerda. Na vertical, centralizada e dentro da tela.
        let left = r.right + margem;
        if (left + TAMANHO > window.innerWidth - margem) left = r.left - TAMANHO - margem;
        let top = r.top + r.height / 2 - (TAMANHO + 28) / 2;
        top = Math.max(margem, Math.min(top, window.innerHeight - TAMANHO - 28 - margem));
        painel.style.left = `${Math.max(margem, left)}px`;
        painel.style.top = `${top}px`;
    };

    document.addEventListener('mouseover', (e) => {
        const alvo = e.target.closest?.('[data-foto-ampliar]');
        if (!alvo) return;
        if (!painel) {
            painel = document.createElement('div');
            painel.className = 'fixed z-[70] pointer-events-none bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-2 transition-opacity duration-150';
            painel.innerHTML = `<img class="rounded-xl object-contain bg-[#ffffff]" style="width:${TAMANHO}px;height:${TAMANHO}px"><p class="text-[11px] text-slate-300 font-semibold text-center pt-1.5 truncate" style="max-width:${TAMANHO}px"></p>`;
            document.body.appendChild(painel);
        }
        painel.querySelector('img').src = alvo.dataset.fotoAmpliar;
        painel.querySelector('p').textContent = alvo.dataset.fotoLegenda || '';
        posicionar(alvo);
        painel.style.opacity = '1';
        painel.classList.remove('hidden');
    });

    document.addEventListener('mouseout', (e) => {
        const alvo = e.target.closest?.('[data-foto-ampliar]');
        if (!alvo || !painel) return;
        if (e.relatedTarget && alvo.contains(e.relatedTarget)) return;
        painel.classList.add('hidden');
    });

    // Rolar a página com a foto aberta deixaria o painel no lugar errado
    window.addEventListener('scroll', () => painel?.classList.add('hidden'), true);
})();

// ==========================================
// FORMA DE PAGAMENTO DE UMA COMPRA (impressora e filamento)
// ==========================================
// À vista | Parcelado | Entrada + parcelas. Vira lançamentos em Despesas (função lancar_pagamentos_compra):
// a entrada entra paga na data da compra; as parcelas entram pendentes e o usuário marca cada uma ao pagar.
//
//   montarBlocoPagamento('bloco-pagamento-x', { obterTotal: () => 2000, obterData: () => '2026-11-06' })
//   atualizarBlocoPagamento('bloco-pagamento-x')   // quando o valor ou a data mudarem
//   lerBlocoPagamento('bloco-pagamento-x')          // { erro } ou { entrada, parcelas, primeira }
const MODOS_PAGAMENTO = [
    { codigo: 'vista', rotulo: 'À vista' },
    { codigo: 'parcelado', rotulo: 'Parcelado' },
    { codigo: 'misto', rotulo: 'Entrada + parcelas' }
];
const blocosPagamento = {};
const moedaPagamento = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

// Mesmo dia, N meses depois (dia 31 vira o último dia do mês quando ele não existe), em AAAA-MM-DD
function somarMesesISO(dataISO, meses) {
    const [a, m, d] = String(dataISO).split('-').map(Number);
    const alvo = new Date(a, m - 1 + meses, 1);
    const ultimoDia = new Date(alvo.getFullYear(), alvo.getMonth() + 1, 0).getDate();
    return `${alvo.getFullYear()}-${String(alvo.getMonth() + 1).padStart(2, '0')}-${String(Math.min(d, ultimoDia)).padStart(2, '0')}`;
}
const mesAnoCurto = (iso) => `${MESES_CURTOS[Number(iso.slice(5, 7)) - 1]}/${iso.slice(2, 4)}`;

function montarBlocoPagamento(id, { obterTotal, obterData }) {
    const el = document.getElementById(id);
    if (!el) return;
    blocosPagamento[id] = { modo: 'vista', obterTotal, obterData, primeiraManual: false };
    const campo = 'w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500';
    el.innerHTML = `
        <div class="space-y-2">
            <label class="block text-[11px] font-semibold text-slate-400">Forma de pagamento</label>
            <div class="grid grid-cols-3 gap-1 bg-slate-950 border border-slate-800 rounded-xl p-1" data-pag="modos">
                ${MODOS_PAGAMENTO.map(m => `<button type="button" data-modo="${m.codigo}" class="h-7 rounded-lg text-[11px] font-semibold transition">${m.rotulo}</button>`).join('')}
            </div>
            <div class="grid grid-cols-3 gap-2" data-pag="campos">
                <div data-pag="bloco-entrada">
                    <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Entrada (pago na hora)</label>
                    <input type="number" step="0.01" min="0" data-pag="entrada" placeholder="R$" class="${campo}">
                </div>
                <div>
                    <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">Nº de parcelas</label>
                    <input type="number" step="1" min="1" max="60" data-pag="parcelas" value="2" class="${campo}">
                </div>
                <div>
                    <label class="block text-[10px] font-semibold text-slate-500 mb-0.5">1ª parcela em</label>
                    <input type="date" data-pag="primeira" class="${campo}">
                </div>
            </div>
            <div data-pag="previa" class="text-[11px] leading-relaxed bg-slate-950/60 border border-slate-800 rounded-lg p-2"></div>
        </div>`;

    el.querySelector('[data-pag="modos"]').addEventListener('click', (e) => {
        const modo = e.target.closest('[data-modo]')?.dataset.modo;
        if (!modo) return;
        blocosPagamento[id].modo = modo;
        atualizarBlocoPagamento(id);
    });
    el.querySelector('[data-pag="primeira"]').addEventListener('input', () => { blocosPagamento[id].primeiraManual = true; atualizarBlocoPagamento(id); });
    el.querySelectorAll('[data-pag="entrada"], [data-pag="parcelas"]').forEach(i => i.addEventListener('input', () => atualizarBlocoPagamento(id)));
    atualizarBlocoPagamento(id);
}

// Volta ao estado inicial (à vista) quando o pop-up é aberto de novo
function reiniciarBlocoPagamento(id) {
    const estado = blocosPagamento[id];
    const el = document.getElementById(id);
    if (!estado || !el) return;
    estado.modo = 'vista';
    estado.primeiraManual = false;
    el.querySelector('[data-pag="entrada"]').value = '';
    el.querySelector('[data-pag="parcelas"]').value = 2;
    el.querySelector('[data-pag="primeira"]').value = '';
    atualizarBlocoPagamento(id);
}

// Calcula entrada e parcelas (mesma conta da função no banco). Devolve { erro } ou o plano completo.
function planoDoBlocoPagamento(id) {
    const estado = blocosPagamento[id];
    const el = document.getElementById(id);
    if (!estado || !el) return { erro: 'Forma de pagamento indisponível.' };
    const total = Math.round((Number(estado.obterTotal()) || 0) * 100) / 100;
    const data = estado.obterData() || new Date().toISOString().slice(0, 10);
    const parcelas = parseInt(el.querySelector('[data-pag="parcelas"]').value, 10);
    const primeira = el.querySelector('[data-pag="primeira"]').value || somarMesesISO(data, 1);

    if (estado.modo === 'vista' || total <= 0) return { total, data, entrada: total, parcelas: 0, primeira: null, valoresParcelas: [] };

    const entrada = estado.modo === 'misto' ? Math.round((parseFloat(el.querySelector('[data-pag="entrada"]').value) || 0) * 100) / 100 : 0;
    if (!(parcelas >= 1 && parcelas <= 60)) return { erro: 'Informe de 1 a 60 parcelas.' };
    if (estado.modo === 'misto' && !(entrada > 0)) return { erro: 'Informe o valor da entrada (o que foi pago na hora).' };
    if (entrada >= total) return { erro: 'A entrada precisa ser menor que o valor total. Se pagou tudo na hora, escolha "À vista".' };

    const resto = Math.round((total - entrada) * 100) / 100;
    const base = Math.floor((resto / parcelas) * 100) / 100;
    const valoresParcelas = Array.from({ length: parcelas }, (_, i) =>
        i === parcelas - 1 ? Math.round((resto - base * (parcelas - 1)) * 100) / 100 : base);
    return { total, data, entrada, parcelas, primeira, valoresParcelas };
}

function atualizarBlocoPagamento(id) {
    const estado = blocosPagamento[id];
    const el = document.getElementById(id);
    if (!estado || !el) return;

    el.querySelectorAll('[data-modo]').forEach(b => {
        const ativo = b.dataset.modo === estado.modo;
        b.className = `h-7 rounded-lg text-[11px] font-semibold transition ${ativo ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}`;
    });
    el.querySelector('[data-pag="campos"]').classList.toggle('hidden', estado.modo === 'vista');
    el.querySelector('[data-pag="bloco-entrada"]').classList.toggle('invisible', estado.modo !== 'misto');

    // 1ª parcela: um mês depois da compra, até o usuário escolher outra data
    const campoPrimeira = el.querySelector('[data-pag="primeira"]');
    const data = estado.obterData();
    if (!estado.primeiraManual && data) campoPrimeira.value = somarMesesISO(data, 1);

    const previa = el.querySelector('[data-pag="previa"]');
    const plano = planoDoBlocoPagamento(id);
    if (plano.erro) {
        previa.innerHTML = `<span class="text-amber-300">${plano.erro}</span>`;
        return;
    }
    if (!(plano.total > 0)) {
        previa.innerHTML = '<span class="text-slate-500">Informe o valor para ver como entra em Despesas.</span>';
        return;
    }
    const dataBRPag = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
    const linhas = [];
    if (plano.entrada > 0) linhas.push(`<span class="text-emerald-300 font-semibold">${moedaPagamento(plano.entrada)}</span> pago em ${dataBRPag(plano.data)}`);
    if (plano.parcelas > 0) {
        const iguais = plano.valoresParcelas.every(v => v === plano.valoresParcelas[0]);
        const ultima = somarMesesISO(plano.primeira, plano.parcelas - 1);
        linhas.push(`<span class="text-amber-300 font-semibold">${plano.parcelas}× ${moedaPagamento(plano.valoresParcelas[0])}</span>${iguais ? '' : ` (última ${moedaPagamento(plano.valoresParcelas[plano.parcelas - 1])})`} pendentes, ${plano.parcelas > 1 ? `${mesAnoCurto(plano.primeira)} → ${mesAnoCurto(ultima)}` : mesAnoCurto(plano.primeira)}`);
    }
    previa.innerHTML = `
        <span class="text-slate-400">Entra em Despesas & Investimentos:</span>
        <span class="block text-slate-200">${linhas.join(' <span class="text-slate-500">+</span> ')}</span>
        ${plano.parcelas > 0 ? '<span class="block text-[10px] text-slate-500">Cada parcela fica pendente até você marcar como paga.</span>' : ''}`;
}

function lerBlocoPagamento(id) {
    const plano = planoDoBlocoPagamento(id);
    if (plano.erro) return plano;
    return { entrada: plano.entrada, parcelas: plano.parcelas, primeira: plano.primeira };
}

// ==========================================
// ⓘ COM DICA AO PASSAR O MOUSE (no lugar de textos de observação embaixo das coisas)
// ==========================================
//   iconeInfoHtml('Texto da explicação', { lado: 'centro' | 'direita' })
// "direita" abre a dica para a esquerda (para ícones perto da borda direita da tela).
function iconeInfoHtml(texto, { lado = 'centro' } = {}) {
    const posicao = lado === 'direita' ? 'right-0' : 'left-1/2 -translate-x-1/2';
    return `<span class="relative group inline-flex align-middle ml-1.5 cursor-help" tabindex="0" aria-label="${escaparHtml(texto)}">
        <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 text-slate-500 group-hover:text-slate-200 group-focus:text-slate-200 transition" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v4h1"/></svg>
        <span class="pointer-events-none absolute ${posicao} top-full mt-2 w-72 rounded-lg bg-slate-950 border border-slate-700 p-2.5 text-[11px] leading-relaxed font-normal normal-case tracking-normal text-slate-300 text-left shadow-xl opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition z-30">${texto}</span>
    </span>`;
}

window.iconeInfoHtml = iconeInfoHtml;
window.dialogoAviso = dialogoAviso;
window.dialogoConfirmar = dialogoConfirmar;
window.montarBlocoPagamento = montarBlocoPagamento;
window.reiniciarBlocoPagamento = reiniciarBlocoPagamento;
window.atualizarBlocoPagamento = atualizarBlocoPagamento;
window.lerBlocoPagamento = lerBlocoPagamento;

// Tira o "[ID:3]" interno dos textos de filamento (ele continua guardado para achar o carretel certo)
function textoSemIdInterno(texto) {
    return String(texto || '').replace(/\[ID:\d+\]\s*/gi, '').trim();
}

// Esc fecha a janela que está por cima, em todas as telas.
// Janelas criadas na hora (diálogos, reimpressão, envio...) têm o próprio Esc: aqui só entram as fixas do index.html.
// Fecha "clicando no fundo" (o mesmo que o usuário faria) ou, se o fundo não fecha, no botão ✕ / Fechar da janela.
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const abertas = [...document.querySelectorAll('body > div.fixed.inset-0, body div[id^="modal-"].fixed.inset-0')]
        .filter(el => !el.classList.contains('hidden') && getComputedStyle(el).display !== 'none');
    if (!abertas.length) return;
    const zIndex = (el) => parseInt(getComputedStyle(el).zIndex, 10) || 0;
    const topo = abertas.sort((a, b) => zIndex(a) - zIndex(b) || (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).pop();
    if (!topo.id) return; // janela criada na hora: ela cuida do próprio Esc

    // Detalhe do pedido em edição: pergunta antes de descartar o que foi digitado
    if (topo.id === 'modal-detalhes-pedido' && typeof pedidoEmEdicao !== 'undefined' && pedidoEmEdicao) {
        e.preventDefault();
        dialogoConfirmar({ titulo: 'Descartar a edição?', mensagem: 'O que você mudou neste pedido ainda não foi salvo.', confirmar: 'Descartar', cancelar: 'Continuar editando' })
            .then(r => { if (r === 'confirmar' && typeof fecharDetalhesPedido === 'function') fecharDetalhesPedido(); });
        return;
    }
    e.preventDefault();
    if (topo.getAttribute('onclick')) { topo.click(); if (topo.classList.contains('hidden')) return; }
    const botao = topo.querySelector('[title="Fechar"], [aria-label="Fechar"], [data-acao="fechar"]')
        || [...topo.querySelectorAll('button')].find(b => /^(✕|×|Fechar|Cancelar)$/.test(b.textContent.trim()));
    if (botao) botao.click();
    else topo.classList.add('hidden');
});

// ==========================================
// HISTÓRICO (pedidos e financeiro): uma linha "13/11 14:32 · renato · Etapa · Em Produção → Novo Pedido"
// ==========================================
function linhaHistoricoHtml(h) {
    const d = new Date(h.criado_em);
    const quando = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const valor = h.valor != null ? ` · ${Number(h.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : '';
    const descricao = h.descricao ? ` ${escaparHtml(h.descricao)}` : '';
    return `<div class="flex gap-2 leading-snug">
        <span class="font-mono text-slate-500 whitespace-nowrap">${quando}</span>
        <span class="text-slate-500 whitespace-nowrap">${escaparHtml(h.usuario || '')}</span>
        <span class="min-w-0 text-slate-300"><strong class="text-slate-100">${escaparHtml(h.acao)}</strong>${descricao}${valor}${h.detalhe ? ` <span class="text-slate-400">· ${escaparHtml(h.detalhe)}</span>` : ''}</span>
    </div>`;
}
