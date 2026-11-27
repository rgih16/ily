// assets/js/modules/manutencao.js
//
// Impressoras e Manutenção (mesmo padrão visual do Estoque de Filamentos):
// - impressoras: cadastro (apelido, modelo, observações, em uso, em manutenção).
// - manutencoes: histórico (data, tipo, o que aconteceu, problema e solução). Uma manutenção pode
//   "parar a impressora" (parou_impressora) até ser liberada (data_liberacao).
// - Peças e insumos comprados na manutenção ficam em "despesas" (categoria "Manutenção & Peças"),
//   ligados à impressora e ao registro. Assim entram direto no Financeiro.
// Tudo é feito pela linha da impressora: 🔧 manutenção, ✓ liberar, ✏️ editar e 🕘 histórico (pop-up).

let listaImpressorasGlobal = [];
let listaManutencoesGlobal = [];
let listaGastosManutencaoGlobal = [];
let listaComprasImpressorasGlobal = [];   // lançamentos da compra de cada impressora (entrada + parcelas)
let filtroSituacaoImpressoras = '';   // '' | 'livre' | 'imprimindo' | 'manutencao'
let impressoraHistoricoAbertaId = null;

const CATEGORIA_MANUTENCAO = 'Manutenção & Peças';
const somaValores = (lista) => lista.reduce((acc, g) => acc + Number(g.valor || 0), 0);

const TIPOS_MANUTENCAO = [
    'Lubrificação', 'Limpeza de bico', 'Troca de bico', 'Troca de peça', 'Calibração / Nivelamento',
    'Ajuste de correia', 'Atualização de firmware', 'Problema / Reparo', 'Upgrade', 'Outro'
];
const ICONES_TIPO_MANUTENCAO = {
    'Lubrificação': '🛢️', 'Limpeza de bico': '🧽', 'Troca de bico': '🔩', 'Troca de peça': '⚙️',
    'Calibração / Nivelamento': '📐', 'Ajuste de correia': '🔗', 'Atualização de firmware': '💾',
    'Problema / Reparo': '🚨', 'Upgrade': '🚀', 'Outro': '📝'
};

// Dias sem manutenção a partir dos quais a "Última manutenção" fica em alerta
const DIAS_ALERTA_MANUTENCAO = 30;

const dataBR = (valor) => {
    const p = typeof valor === 'string' && valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return p ? `${p[3]}/${p[2]}/${p[1]}` : '-';
};
const textoSeguro = (t) => (typeof escaparHtml === 'function' ? escaparHtml(t) : String(t ?? ''));
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function hojeLocalISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const diasEntre = (de, ate) => Math.round((new Date(ate) - new Date(de)) / 86400000);

async function carregarImpressoras() {
    try {
        const { data, error } = await _supabase.from('impressoras').select('*').order('nome', { ascending: true });
        if (error) throw error;
        listaImpressorasGlobal = data || [];
    } catch (err) {
        console.error('Erro ao carregar impressoras:', err.message || err);
    }
    return listaImpressorasGlobal;
}

async function carregarDadosManutencao() {
    try {
        const [, { data: manutencoes, error: errMan }, { data: gastos, error: errGastos }, { data: compras, error: errCompras }] = await Promise.all([
            carregarImpressoras(),
            _supabase.from('manutencoes').select('*').order('data', { ascending: false }).order('id', { ascending: false }),
            // Só peças e insumos de manutenção; investimentos (impressoras, upgrades) ficam em Despesas & Investimentos
            _supabase.from('despesas').select('*').eq('categoria', CATEGORIA_MANUTENCAO).order('data', { ascending: false }),
            _supabase.from('despesas').select('*').eq('origem', 'compra_impressora').order('data', { ascending: true })
        ]);
        if (errMan) throw errMan;
        if (errGastos) throw errGastos;

        listaManutencoesGlobal = manutencoes || [];
        listaGastosManutencaoGlobal = gastos || [];
        if (errCompras) console.warn('Aviso compras de impressoras:', errCompras.message);
        listaComprasImpressorasGlobal = compras || [];

        renderizarTabelaImpressoras();
        if (impressoraHistoricoAbertaId) renderizarHistoricoImpressora();
    } catch (err) {
        console.error('Erro ao carregar dados de manutenção:', err.message || err);
    }
}

async function inicializarModuloManutencao() {
    await carregarDadosManutencao();
}

// ==========================================
// ÍCONES (mesmo traço dos ícones do Kanban e do Estoque)
// ==========================================
const iconeTraco = (caminho, tamanho = 'w-4 h-4') => `<svg xmlns="http://www.w3.org/2000/svg" class="${tamanho} shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${caminho}</svg>`;
const CAMINHOS_MANUTENCAO = {
    impressora: '<path d="M17 17h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2M17 9V5a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v4"/><rect x="7" y="13" width="10" height="8" rx="2"/>',
    editar: '<path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16v4M13.5 6.5l4 4"/>',
    manutencao: '<path d="M7 10h3V7L6.5 3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1-3 3l-6-6a6 6 0 0 1-8-8L7 10"/>',
    liberar: '<circle cx="12" cy="12" r="9"/><path d="M9 12l2 2 4-4"/>',
    historico: '<path d="M12 8v4l2 2M3.05 11a9 9 0 1 1 .5 4M3 20v-5h5"/>',
    excluir: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>'
};
const ICONES_MANUTENCAO = Object.fromEntries(Object.entries(CAMINHOS_MANUTENCAO).map(([k, c]) => [k, iconeTraco(c)]));
// Versão maior para o título dos pop-ups (mesmo ícone do botão clicado)
const iconeTituloManutencao = (nome, cor = 'text-amber-300') => `<span class="${cor}">${iconeTraco(CAMINHOS_MANUTENCAO[nome], 'w-5 h-5')}</span>`;

// Situação da impressora (mesma regra do "Imprimir" na Gestão de Pedidos)
function situacaoDaImpressora(imp) {
    if (typeof situacaoImpressora === 'function') return situacaoImpressora(imp);
    if (!imp.ativa) return { codigo: 'inativa' };
    return { codigo: imp.em_manutencao ? 'manutencao' : 'livre' };
}

// Manutenção que deixou a impressora parada e ainda não foi liberada
const manutencaoAbertaDa = (impId) =>
    listaManutencoesGlobal.find(m => m.impressora_id === impId && m.parou_impressora && !m.data_liberacao);

// ==========================================
// LISTA DE IMPRESSORAS
// ==========================================
const FILTROS_SITUACAO_IMPRESSORA = [
    { codigo: '', rotulo: 'Todas' },
    { codigo: 'livre', rotulo: 'Livres' },
    { codigo: 'imprimindo', rotulo: 'Imprimindo' },
    { codigo: 'manutencao', rotulo: 'Em manutenção' }
];

function filtrarImpressorasPorSituacao(codigo) {
    filtroSituacaoImpressoras = codigo;
    renderizarTabelaImpressoras();
}

function renderizarResumoImpressoras(situacoes) {
    const n = (c) => situacoes.filter(s => s === c).length;
    const resumo = document.getElementById('resumo-impressoras');
    if (resumo) {
        resumo.innerHTML = listaImpressorasGlobal.length === 0 ? '<span class="text-slate-500">Nenhuma impressora</span>' : [
            `<span class="text-emerald-300 font-semibold">${n('livre')} livre(s)</span>`,
            `<span class="text-indigo-300">${n('imprimindo')} imprimindo</span>`,
            n('manutencao') ? `<span class="text-amber-300">${n('manutencao')} em manutenção</span>` : ''
        ].filter(Boolean).join(' <span class="text-slate-600">·</span> ');
    }

    // Gasto do mês corrente com peças e insumos de manutenção
    const mes = hojeLocalISO().slice(0, 7);
    const elTotal = document.getElementById('total-gastos-manutencao');
    if (elTotal) elTotal.textContent = moeda(somaValores(listaGastosManutencaoGlobal.filter(g => String(g.data || '').startsWith(mes))));

    const filtro = document.getElementById('filtro-situacao-impressoras');
    if (filtro) {
        filtro.innerHTML = FILTROS_SITUACAO_IMPRESSORA.map(f => {
            const ativo = filtroSituacaoImpressoras === f.codigo;
            const qtd = f.codigo ? n(f.codigo) : listaImpressorasGlobal.length;
            return `<button type="button" onclick="filtrarImpressorasPorSituacao('${f.codigo}')" class="h-7 px-2.5 rounded-xl text-[11px] font-semibold transition ${ativo ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}">${f.rotulo} <span class="font-mono ${ativo ? 'text-slate-300' : 'text-slate-500'}">${qtd}</span></button>`;
        }).join('');
    }
}

function etiquetaSituacaoImpressora(imp, situacao) {
    const base = 'text-[10px] font-semibold px-1.5 py-0.5 rounded-md border truncate max-w-full';
    if (situacao.codigo === 'imprimindo') {
        const titulo = situacao.pedido ? textoSeguro(tituloDoPedido(situacao.pedido, false)) : '';
        return `<span class="${base} text-indigo-300 bg-indigo-500/10 border-indigo-600/40" title="Imprimindo ${titulo}">Imprimindo · ${titulo}</span>`;
    }
    if (situacao.codigo === 'manutencao') {
        const aberta = manutencaoAbertaDa(imp.id);
        // Manutenção só entra pelo 🔧 (com registro). Parada antiga, sem registro: avisa e o ✓ Liberar resolve
        if (!aberta) {
            return `<span class="${base} text-amber-300 bg-amber-500/10 border-amber-600/40" title="Parada sem manutenção registrada (marcada antes do registro existir). Use ✓ Liberar ou registre pelo 🔧.">Em manutenção · sem registro</span>`;
        }
        const detalhe = ` · ${textoSeguro(aberta.descricao)}`;
        return `<span class="${base} text-amber-300 bg-amber-500/10 border-amber-600/40" title="Em manutenção${detalhe}">Em manutenção${detalhe}</span>`;
    }
    if (situacao.codigo === 'inativa') return `<span class="${base} text-slate-400 bg-slate-800 border-slate-700">Fora de uso</span>`;
    return `<span class="${base} text-emerald-300 bg-emerald-500/10 border-emerald-600/40">Livre</span>`;
}

function linhaImpressora(imp, situacao) {
    const registros = listaManutencoesGlobal.filter(m => m.impressora_id === imp.id);
    const ultima = registros[0];
    const gasto = somaValores(listaGastosManutencaoGlobal.filter(g => g.impressora_id === imp.id));
    const diasDesde = ultima ? diasEntre(ultima.data, hojeLocalISO()) : null;
    const parada = situacao.codigo === 'manutencao';
    const aberta = parada ? manutencaoAbertaDa(imp.id) : null;

    // Mesmo padrão dos ícones do Estoque: só ícone, cinza, cor ao passar o mouse e dica no title
    const ICONE_BOTAO = 'p-1.5 rounded-md transition';
    const botao = (acao, icone, dica, cores) =>
        `<button type="button" onclick="${acao}" title="${dica}" aria-label="${dica}" class="${ICONE_BOTAO} ${cores}">${icone}</button>`;
    const separador = '<span class="w-px h-5 bg-slate-700 mx-1"></span>';
    const botaoHistorico = `
        <button type="button" onclick="abrirModalHistoricoImpressora(${imp.id})" title="Histórico: manutenções e peças desta impressora" aria-label="Histórico" class="${ICONE_BOTAO} inline-flex items-center gap-1 text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10">
            ${ICONES_MANUTENCAO.historico}<span class="text-[11px] font-semibold">${registros.length}</span>
        </button>`;
    // Fora de uso: espaço vazio do mesmo tamanho, para os ícones ficarem alinhados com as outras linhas
    const botaoPrincipal = !imp.ativa ? '<span class="w-7 shrink-0"></span>' : parada
        ? botao(`liberarImpressora(${imp.id})`, ICONES_MANUTENCAO.liberar, 'Liberar: a impressora volta a receber impressões', 'text-amber-300 hover:text-emerald-300 hover:bg-emerald-500/10')
        : botao(`abrirModalManutencao(null, ${imp.id})`, ICONES_MANUTENCAO.manutencao, 'Manutenção: registrar o que foi feito, peça comprada ou parar a impressora', 'text-slate-400 hover:text-amber-300 hover:bg-amber-500/10');

    const corDias = diasDesde === null ? 'text-slate-500' : (diasDesde > DIAS_ALERTA_MANUTENCAO ? 'text-amber-300' : 'text-slate-200');
    const textoDias = diasDesde === null ? '' : (diasDesde <= 0 ? 'hoje' : `há ${diasDesde} dia${diasDesde === 1 ? '' : 's'}`);

    const row = document.createElement('tr');
    row.className = `hover:bg-slate-800/40 transition ${imp.ativa ? '' : 'opacity-60'} ${parada ? 'bg-amber-950/10' : ''}`;
    row.innerHTML = `
        <td class="py-2.5 px-4">
            <div class="font-semibold text-slate-100 truncate flex items-center gap-1.5" title="${textoSeguro(imp.nome)}"><span class="text-slate-500">${ICONES_MANUTENCAO.impressora}</span>${textoSeguro(imp.nome)}</div>
            <div class="text-[10px] text-slate-500 truncate pl-[22px]">${textoSeguro(imp.modelo || 'Modelo não informado')}</div>
        </td>
        <td class="py-2.5 px-4">
            <div class="flex min-w-0">${etiquetaSituacaoImpressora(imp, situacao)}</div>
            ${aberta ? `<div class="text-[10px] text-slate-500 mt-0.5">parada desde ${dataBR(aberta.data)}</div>` : ''}
        </td>
        <td class="py-2.5 px-4 whitespace-nowrap">
            ${ultima ? `
                <div class="text-slate-300 truncate">${ICONES_TIPO_MANUTENCAO[ultima.tipo] || '📝'} ${textoSeguro(ultima.tipo)}</div>
                <div class="text-[10px] font-mono ${corDias}" ${diasDesde > DIAS_ALERTA_MANUTENCAO ? `title="Mais de ${DIAS_ALERTA_MANUTENCAO} dias sem manutenção"` : ''}>${dataBR(ultima.data)} · ${textoDias}</div>
            ` : '<span class="text-slate-500 italic">Nenhuma ainda</span>'}
        </td>
        <td class="py-2.5 px-4 font-mono font-bold whitespace-nowrap ${gasto > 0 ? 'text-amber-300' : 'text-slate-500'}">${moeda(gasto)}</td>
        <td class="py-2.5 px-4 text-center">
            <div class="flex items-center justify-center gap-1.5">
                ${botaoPrincipal}
                ${botao(`abrirModalImpressora(${imp.id})`, ICONES_MANUTENCAO.editar, 'Editar: apelido, modelo, observações ou tirar de uso', 'text-slate-400 hover:text-white hover:bg-slate-800')}
                ${separador}
                ${botaoHistorico}
            </div>
        </td>
    `;
    return row;
}

function renderizarTabelaImpressoras() {
    const corpo = document.getElementById('lista-impressoras');
    if (!corpo) return;

    const itens = listaImpressorasGlobal.map(imp => ({ imp, situacao: situacaoDaImpressora(imp) }));
    renderizarResumoImpressoras(itens.map(i => i.situacao.codigo));

    if (listaImpressorasGlobal.length === 0) {
        corpo.innerHTML = `<tr><td colspan="5" class="py-4 text-center text-slate-500 italic text-xs">Nenhuma impressora cadastrada. Use <strong class="not-italic text-slate-400">+ Impressora</strong> para começar.</td></tr>`;
        return;
    }

    // Livres primeiro (prontas para imprimir), depois imprimindo, em manutenção e, no fim, as fora de uso
    const ordem = { livre: 0, imprimindo: 1, manutencao: 2, inativa: 3 };
    const visiveis = itens
        .filter(i => !filtroSituacaoImpressoras || i.situacao.codigo === filtroSituacaoImpressoras)
        .sort((a, b) => ordem[a.situacao.codigo] - ordem[b.situacao.codigo] || a.imp.nome.localeCompare(b.imp.nome, 'pt-BR'));

    corpo.innerHTML = '';
    if (visiveis.length === 0) {
        corpo.innerHTML = `<tr><td colspan="5" class="py-4 text-center text-slate-500 italic text-xs">Nenhuma impressora nesta situação.</td></tr>`;
        return;
    }
    visiveis.forEach(({ imp, situacao }) => corpo.appendChild(linhaImpressora(imp, situacao)));
}
// Nome antigo, chamado pela Gestão de Pedidos quando uma impressora começa ou termina de imprimir
const renderizarCardsImpressoras = renderizarTabelaImpressoras;

// ==========================================
// LIBERAR IMPRESSORA
// ==========================================
async function liberarImpressora(id) {
    const imp = listaImpressorasGlobal.find(i => i.id === id);
    if (!imp) return;
    const aberta = manutencaoAbertaDa(id);

    // O valor do campo é lido enquanto o pop-up está aberto (ele some ao fechar)
    let solucao = aberta?.solucao || '';
    const lerCampo = (e) => { if (e.target?.id === 'liberar-solucao') solucao = e.target.value; };
    document.addEventListener('input', lerCampo);

    const resposta = await dialogoConfirmar({
        titulo: `Liberar ${imp.nome}`,
        icone: iconeTituloManutencao('liberar', 'text-emerald-300'),
        tipo: 'sucesso',
        confirmar: 'Liberar impressora',
        mensagem: `
            ${aberta ? `<p>Parada desde <strong class="text-slate-100">${dataBR(aberta.data)}</strong>: ${textoSeguro(aberta.descricao)}.</p>` : ''}
            <p class="text-slate-400">Ela volta a aparecer como livre para imprimir.</p>
            ${aberta ? `
                <label class="block text-[11px] font-semibold text-slate-400 mb-0.5">Como resolveu? (opcional)</label>
                <textarea id="liberar-solucao" rows="2" placeholder="Ex: Desentupi o bico com agulha e fiz cold pull" class="w-full bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-500">${textoSeguro(solucao)}</textarea>
                <p class="text-[10px] text-slate-500">Comprou alguma peça? Lance pelo ✏️ do registro no Histórico.</p>` : ''}
        `
    });
    document.removeEventListener('input', lerCampo);
    if (resposta !== 'confirmar') return;

    try {
        if (aberta) {
            const { error } = await _supabase.from('manutencoes')
                .update({ data_liberacao: hojeLocalISO(), solucao: solucao.trim() || null }).eq('id', aberta.id);
            if (error) throw error;
        }
        const { error } = await _supabase.from('impressoras').update({ em_manutencao: false }).eq('id', id);
        if (error) throw error;
        await carregarDadosManutencao();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao liberar impressora', tipo: 'erro', mensagem: textoSeguro(err.message) });
    }
}

// ==========================================
// HISTÓRICO DA IMPRESSORA (POP-UP)
// ==========================================
function abrirModalHistoricoImpressora(id) {
    if (!listaImpressorasGlobal.some(i => i.id === id)) return;
    impressoraHistoricoAbertaId = id;
    renderizarHistoricoImpressora();
    const btnNova = document.getElementById('btn-historico-nova-manutencao');
    if (btnNova) btnNova.onclick = () => abrirModalManutencao(null, id);
    document.getElementById('modal-historico-impressora')?.classList.remove('hidden');
}

function fecharModalHistoricoImpressora() {
    impressoraHistoricoAbertaId = null;
    document.getElementById('modal-historico-impressora')?.classList.add('hidden');
}

function renderizarHistoricoImpressora() {
    const imp = listaImpressorasGlobal.find(i => i.id === impressoraHistoricoAbertaId);
    const body = document.getElementById('historico-impressora-body');
    if (!imp || !body) return;

    document.getElementById('historico-impressora-nome').textContent = imp.nome;

    const registros = listaManutencoesGlobal.filter(m => m.impressora_id === imp.id);
    const gastos = listaGastosManutencaoGlobal.filter(g => g.impressora_id === imp.id);
    const ultima = registros[0];
    const diasParada = registros
        .filter(m => m.parou_impressora)
        .reduce((acc, m) => acc + Math.max(diasEntre(m.data, m.data_liberacao || hojeLocalISO()), 0), 0);

    const cartao = (rotulo, valor, cor = 'text-slate-200', dica = '') => `
        <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-2" ${dica ? `title="${dica}"` : ''}>
            <span class="block text-[10px] text-slate-500 uppercase font-bold">${rotulo}</span>
            <span class="font-mono font-bold ${cor}">${valor}</span>
        </div>`;
    document.getElementById('historico-impressora-resumo').innerHTML = [
        cartao('Manutenções', registros.length),
        cartao('Gasto com peças', moeda(somaValores(gastos)), somaValores(gastos) > 0 ? 'text-amber-300' : 'text-slate-500'),
        cartao('Última', ultima ? dataBR(ultima.data) : '—'),
        cartao('Dias parada', diasParada, diasParada > 0 ? 'text-amber-300' : 'text-slate-500', 'Soma dos dias em que ficou parada por manutenção')
    ].join('');

    if (registros.length === 0) {
        body.innerHTML = `<tr><td colspan="5" class="py-4 text-center text-slate-500 italic">Nenhuma manutenção registrada. Use <strong class="not-italic text-slate-400">🔧 + Manutenção</strong>.</td></tr>`;
        return;
    }

    body.innerHTML = registros.map(m => {
        const gastosDoRegistro = listaGastosManutencaoGlobal.filter(g => g.manutencao_id === m.id);
        const total = somaValores(gastosDoRegistro);
        const ehProblema = m.tipo === 'Problema / Reparo' || !!m.problema;
        const situacaoParada = !m.parou_impressora ? '' : (m.data_liberacao
            ? `<span class="text-[10px] text-slate-500">parada ${Math.max(diasEntre(m.data, m.data_liberacao), 0)} dia(s) · liberada em ${dataBR(m.data_liberacao)}</span>`
            : `<span class="text-[10px] font-semibold text-amber-300">● parada até agora</span>`);
        return `
            <tr class="align-top">
                <td class="py-2 px-2 font-mono text-slate-400 whitespace-nowrap">${dataBR(m.data)}</td>
                <td class="py-2 px-2 whitespace-nowrap"><span class="text-[10px] font-bold px-1.5 py-0.5 rounded border ${ehProblema ? 'bg-red-950/60 border-red-800/60 text-red-300' : 'bg-indigo-950/60 border-indigo-800/60 text-indigo-300'}">${ICONES_TIPO_MANUTENCAO[m.tipo] || '📝'} ${textoSeguro(m.tipo)}</span></td>
                <td class="py-2 px-2 space-y-0.5">
                    <div class="font-semibold text-slate-100">${textoSeguro(m.descricao)}</div>
                    ${m.problema ? `<div class="text-[11px] text-red-200/90"><strong class="text-red-300">Problema:</strong> ${textoSeguro(m.problema)}</div>` : ''}
                    ${m.solucao ? `<div class="text-[11px] text-emerald-200/90"><strong class="text-emerald-300">Solução:</strong> ${textoSeguro(m.solucao)}</div>` : ''}
                    ${gastosDoRegistro.length ? `<div class="text-[10px] text-amber-200/80">🛒 ${gastosDoRegistro.map(g => `${textoSeguro(g.descricao)} (${moeda(g.valor)})`).join(' · ')}</div>` : ''}
                    ${situacaoParada}
                </td>
                <td class="py-2 px-2 text-right font-mono font-bold whitespace-nowrap ${total > 0 ? 'text-amber-300' : 'text-slate-500'}">${total > 0 ? moeda(total) : '—'}</td>
                <td class="py-2 px-2 text-right whitespace-nowrap">
                    <button type="button" onclick="abrirModalManutencao(${m.id})" title="Editar este registro (ou lançar uma peça comprada)" aria-label="Editar" class="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition">${ICONES_MANUTENCAO.editar}</button>
                    <button type="button" onclick="excluirManutencao(${m.id})" title="Excluir este registro" aria-label="Excluir" class="p-1 rounded-md text-slate-400 hover:text-red-300 hover:bg-red-500/10 transition">${ICONES_MANUTENCAO.excluir}</button>
                </td>
            </tr>`;
    }).join('');
}

// ==========================================
// MODAL IMPRESSORA
// ==========================================
// Lançamentos da compra de uma impressora (entrada + parcelas)
const compraDaImpressora = (impId) => listaComprasImpressorasGlobal.filter(d => d.impressora_id === impId);

function resumoCompraImpressoraHtml(lancamentos) {
    const total = somaValores(lancamentos);
    const parcelas = lancamentos.filter(d => d.parcela_numero >= 1);
    const entrada = lancamentos.find(d => !d.parcela_numero);
    const pagas = parcelas.filter(d => d.pago).length;
    const forma = parcelas.length === 0
        ? 'à vista'
        : `${entrada ? `entrada de ${moeda(entrada.valor)} + ` : ''}${parcelas.length}× de ${moeda(parcelas[0].valor)} · ${pagas} de ${parcelas.length} paga(s)`;
    return `
        <div class="flex items-start justify-between gap-2 bg-slate-950/60 border border-slate-800 rounded-lg p-2">
            <div class="text-[11px] leading-relaxed">
                <div class="text-slate-200"><strong class="font-mono text-purple-300">${moeda(total)}</strong> · comprada em ${dataBR(lancamentos[0]?.data)}</div>
                <div class="text-slate-400">${forma}</div>
            </div>
            <button type="button" onclick="refazerCompraImpressora()" class="shrink-0 text-[10px] font-semibold text-slate-400 hover:text-white border border-slate-700 hover:border-slate-500 rounded-lg px-2 py-1 transition" title="Apaga os lançamentos desta compra em Despesas e deixa lançar de novo">Corrigir compra</button>
        </div>
        <p class="text-[10px] text-slate-500 mt-1">Para marcar uma parcela como paga, use Despesas & Investimentos → Contas a pagar.</p>`;
}

// Mostra o resumo da compra já lançada, ou os campos de valor + forma de pagamento
function atualizarSecaoCompraImpressora() {
    const id = parseInt(document.getElementById('input-impressora-id')?.value, 10);
    const lancamentos = id ? compraDaImpressora(id) : [];
    const temCompra = lancamentos.length > 0;
    const semCompra = document.getElementById('input-impressora-sem-compra')?.checked;

    const resumo = document.getElementById('resumo-compra-impressora');
    resumo.classList.toggle('hidden', !temCompra);
    resumo.innerHTML = temCompra ? resumoCompraImpressoraHtml(lancamentos) : '';
    document.getElementById('rotulo-sem-compra-impressora').classList.toggle('hidden', temCompra);
    document.getElementById('campos-compra-impressora').classList.toggle('hidden', temCompra || semCompra);
    document.getElementById('nota-sem-compra-impressora').classList.toggle('hidden', temCompra || !semCompra);
    atualizarBlocoPagamento('bloco-pagamento-impressora');
}

function abrirModalImpressora(id = null) {
    const imp = id ? listaImpressorasGlobal.find(i => i.id === id) : null;
    document.getElementById('form-impressora')?.reset();
    document.getElementById('modal-impressora-titulo').innerHTML = imp
        ? `${iconeTituloManutencao('editar', 'text-slate-300')} Editar Impressora`
        : `${iconeTituloManutencao('impressora', 'text-indigo-300')} Nova Impressora`;
    document.getElementById('input-impressora-id').value = imp ? imp.id : '';
    document.getElementById('input-impressora-nome').value = imp ? imp.nome : '';
    document.getElementById('input-impressora-modelo').value = imp ? (imp.modelo || '') : '';
    document.getElementById('input-impressora-obs').value = imp ? (imp.observacao || '') : '';
    document.getElementById('input-impressora-ativa').checked = imp ? !!imp.ativa : true;
    document.getElementById('input-impressora-data-compra').value = hojeLocalISO();

    if (!document.querySelector('#bloco-pagamento-impressora [data-pag]')) {
        montarBlocoPagamento('bloco-pagamento-impressora', {
            obterTotal: () => parseFloat(document.getElementById('input-impressora-valor')?.value) || 0,
            obterData: () => document.getElementById('input-impressora-data-compra')?.value
        });
    }
    reiniciarBlocoPagamento('bloco-pagamento-impressora');
    atualizarSecaoCompraImpressora();

    document.getElementById('modal-impressora')?.classList.remove('hidden');
    document.getElementById('input-impressora-nome')?.focus();
}

function fecharModalImpressora() {
    document.getElementById('modal-impressora')?.classList.add('hidden');
}

// "Corrigir compra": apaga os lançamentos da compra para lançar de novo
async function refazerCompraImpressora() {
    const id = parseInt(document.getElementById('input-impressora-id')?.value, 10);
    const lancamentos = compraDaImpressora(id);
    if (!lancamentos.length) return;
    const pagas = lancamentos.filter(d => d.pago).length;
    const resposta = await dialogoConfirmar({
        titulo: 'Corrigir a compra?',
        icone: iconeTituloManutencao('editar', 'text-slate-300'),
        tipo: 'perigo',
        confirmar: 'Apagar e lançar de novo',
        mensagem: `<p>Os <strong class="text-slate-100">${lancamentos.length} lançamento(s)</strong> desta compra (${moeda(somaValores(lancamentos))}) serão apagados de Despesas & Investimentos, e você preenche a compra de novo.</p>
            ${pagas ? `<p class="text-amber-300">${pagas} deles já estão marcados como pagos. Ao lançar de novo, marque como pagos outra vez.</p>` : ''}`
    });
    if (resposta !== 'confirmar') return;
    try {
        const { error } = await _supabase.from('despesas').delete().eq('origem', 'compra_impressora').eq('impressora_id', id);
        if (error) throw error;
        listaComprasImpressorasGlobal = listaComprasImpressorasGlobal.filter(d => d.impressora_id !== id);
        atualizarSecaoCompraImpressora();
        if (typeof carregarDadosFinanceiros === 'function') carregarDadosFinanceiros();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao apagar a compra', tipo: 'erro', mensagem: textoSeguro(err.message) });
    }
}

async function salvarImpressora(e) {
    if (e) e.preventDefault();
    const id = document.getElementById('input-impressora-id')?.value;
    const nome = document.getElementById('input-impressora-nome')?.value?.trim();
    if (!nome) {
        await dialogoAviso({ titulo: 'Campo obrigatório', mensagem: 'Informe o apelido da impressora.' });
        return;
    }

    const dados = {
        nome,
        modelo: document.getElementById('input-impressora-modelo')?.value?.trim() || null,
        observacao: document.getElementById('input-impressora-obs')?.value?.trim() || null,
        ativa: document.getElementById('input-impressora-ativa')?.checked ?? true
    };

    // Não dá para tirar de uso uma impressora que está imprimindo um pedido
    const atual = id ? listaImpressorasGlobal.find(i => String(i.id) === String(id)) : null;
    const situacao = atual ? situacaoDaImpressora(atual) : null;
    if (situacao?.codigo === 'imprimindo' && !dados.ativa) {
        await dialogoAviso({
            titulo: `${atual.nome} está imprimindo`,
            mensagem: `Ela está com <strong class="text-slate-100">${textoSeguro(tituloDoPedido(situacao.pedido, false))}</strong>. Avance esse pedido para o acabamento (ou volte para a fila) antes de tirar a impressora de uso.`
        });
        return;
    }

    // Compra: lança se os campos estão visíveis e o valor foi preenchido.
    // Impressora nova exige o valor (ou "Não lançar compra"); na edição, valor vazio só não lança nada.
    const camposVisiveis = !document.getElementById('campos-compra-impressora')?.classList.contains('hidden');
    const valorTexto = document.getElementById('input-impressora-valor')?.value;
    const valor = parseFloat(valorTexto);
    const dataCompra = document.getElementById('input-impressora-data-compra')?.value;
    let pagamento = null;
    if (camposVisiveis && (valorTexto !== '' || !id)) {
        if (!(valor > 0) || !dataCompra) {
            await dialogoAviso({ titulo: 'Compra da impressora', mensagem: 'Informe o <strong class="text-slate-100">valor total</strong> e a <strong class="text-slate-100">data da compra</strong>, ou marque <strong class="text-slate-100">Não lançar compra</strong>.' });
            return;
        }
        pagamento = lerBlocoPagamento('bloco-pagamento-impressora');
        if (pagamento.erro) {
            await dialogoAviso({ titulo: 'Forma de pagamento', mensagem: pagamento.erro });
            return;
        }
    }

    let criadaId = null;
    try {
        let impressoraId = id ? parseInt(id, 10) : null;
        if (id) {
            const { error } = await _supabase.from('impressoras').update(dados).eq('id', id);
            if (error) throw error;
        } else {
            const { data: criada, error } = await _supabase.from('impressoras').insert([dados]).select().single();
            if (error) throw error;
            impressoraId = criadaId = criada.id;
        }

        if (pagamento) {
            const { error } = await _supabase.rpc('lancar_pagamentos_compra', {
                p_descricao: `Impressora ${nome}${dados.modelo ? ` (${dados.modelo})` : ''}`,
                p_categoria: CATEGORIA_INVESTIMENTO,
                p_origem: 'compra_impressora',
                p_data: dataCompra,
                p_total: valor,
                p_entrada: pagamento.entrada,
                p_parcelas: pagamento.parcelas,
                p_primeira_parcela: pagamento.primeira,
                p_impressora_id: impressoraId
            });
            if (error) throw error;
        }

        fecharModalImpressora();
        await carregarDadosManutencao();
        if (pagamento && typeof carregarDadosFinanceiros === 'function') carregarDadosFinanceiros();
    } catch (err) {
        // A compra falhou: desfaz o cadastro feito agora para não ficar impressora sem a compra
        if (criadaId) await _supabase.from('impressoras').delete().eq('id', criadaId);
        dialogoAviso({ titulo: 'Erro ao salvar impressora', tipo: 'erro', mensagem: textoSeguro(err.message) });
    }
}


// ==========================================
// MODAL MANUTENÇÃO (aberto pela 🔧 da linha ou pelo ✏️ do Histórico)
// ==========================================
function abrirModalManutencao(id = null, impressoraId = null) {
    const m = id ? listaManutencoesGlobal.find(x => x.id === id) : null;
    const imp = listaImpressorasGlobal.find(i => i.id === (m ? m.impressora_id : impressoraId));
    if (!imp) return;

    document.getElementById('form-manutencao')?.reset();
    document.getElementById('modal-manutencao-titulo').innerHTML =
        `${iconeTituloManutencao(m ? 'editar' : 'manutencao', m ? 'text-slate-300' : 'text-amber-300')} ${m ? 'Editar manutenção' : 'Manutenção'} · <span class="text-indigo-300">${textoSeguro(imp.nome)}</span>`;
    document.getElementById('input-manutencao-id').value = m ? m.id : '';
    document.getElementById('input-manutencao-impressora').value = imp.id;
    document.getElementById('input-manutencao-tipo').innerHTML = TIPOS_MANUTENCAO.map(t =>
        `<option value="${t}" ${m && m.tipo === t ? 'selected' : ''}>${ICONES_TIPO_MANUTENCAO[t]} ${t}</option>`).join('');

    document.getElementById('input-manutencao-data').value = m ? m.data : hojeLocalISO();
    document.getElementById('input-manutencao-descricao').value = m ? m.descricao : '';
    document.getElementById('input-manutencao-problema').value = m ? (m.problema || '') : '';
    document.getElementById('input-manutencao-solucao').value = m ? (m.solucao || '') : '';

    // "Fica parada" só ao registrar uma nova manutenção numa impressora em uso e não parada
    const blocoParada = document.getElementById('bloco-manutencao-parada');
    if (blocoParada) blocoParada.classList.toggle('hidden', !!m || !imp.ativa || !!imp.em_manutencao);

    // Na edição, gastos já lançados são editados em Despesas; aqui só se adiciona um novo
    const tituloGasto = document.querySelector('#wrapper-manutencao-gasto span');
    if (tituloGasto) tituloGasto.textContent = m ? '🛒 Comprou mais alguma peça ou insumo? (opcional)' : '🛒 Comprou peça ou insumo? (opcional)';

    document.getElementById('modal-manutencao')?.classList.remove('hidden');
    document.getElementById('input-manutencao-descricao')?.focus();
}

function fecharModalManutencao() {
    document.getElementById('modal-manutencao')?.classList.add('hidden');
}

async function salvarManutencao(e) {
    if (e) e.preventDefault();

    const id = document.getElementById('input-manutencao-id')?.value;
    const impressoraId = parseInt(document.getElementById('input-manutencao-impressora')?.value, 10);
    const data = document.getElementById('input-manutencao-data')?.value;
    const descricao = document.getElementById('input-manutencao-descricao')?.value?.trim();
    const gastoItem = document.getElementById('input-manutencao-gasto-item')?.value?.trim();
    const gastoValor = parseFloat(document.getElementById('input-manutencao-gasto-valor')?.value);
    const blocoParada = document.getElementById('bloco-manutencao-parada');
    const parar = !id && !blocoParada?.classList.contains('hidden') && !!document.getElementById('input-manutencao-parada')?.checked;

    if (!impressoraId || !data || !descricao) {
        dialogoAviso({ titulo: 'Campos obrigatórios', mensagem: 'Preencha a data e o que aconteceu / o que foi feito.' });
        return;
    }
    if ((gastoItem && !(gastoValor >= 0)) || (!gastoItem && gastoValor > 0)) {
        dialogoAviso({ titulo: 'Gasto incompleto', mensagem: 'Para lançar a peça ou insumo, informe o item e o valor.' });
        return;
    }

    // Não dá para parar uma impressora que está imprimindo um pedido
    const imp = listaImpressorasGlobal.find(i => i.id === impressoraId);
    const situacao = imp ? situacaoDaImpressora(imp) : null;
    if (parar && situacao?.codigo === 'imprimindo') {
        await dialogoAviso({
            titulo: `${imp.nome} está imprimindo`,
            mensagem: `Ela está com <strong class="text-slate-100">${textoSeguro(tituloDoPedido(situacao.pedido, false))}</strong>. Avance esse pedido para o acabamento (ou volte para a fila) antes de parar a impressora, ou registre a manutenção sem parar.`
        });
        return;
    }

    const dados = {
        impressora_id: impressoraId,
        data,
        tipo: document.getElementById('input-manutencao-tipo')?.value || 'Outro',
        descricao,
        problema: document.getElementById('input-manutencao-problema')?.value?.trim() || null,
        solucao: document.getElementById('input-manutencao-solucao')?.value?.trim() || null
    };
    if (parar) dados.parou_impressora = true;

    try {
        let manutencaoId = id ? parseInt(id, 10) : null;
        if (id) {
            const { error } = await _supabase.from('manutencoes').update(dados).eq('id', id);
            if (error) throw error;
        } else {
            const { data: criada, error } = await _supabase.from('manutencoes').insert([dados]).select().single();
            if (error) throw error;
            manutencaoId = criada.id;
        }

        if (parar) {
            const { error } = await _supabase.from('impressoras').update({ em_manutencao: true }).eq('id', impressoraId);
            if (error) throw error;
        }

        if (gastoItem && gastoValor >= 0) {
            const { error: errGasto } = await _supabase.from('despesas').insert([{
                data,
                descricao: gastoItem,
                categoria: CATEGORIA_MANUTENCAO,
                valor: gastoValor,
                pago: true,
                data_pagamento: data,
                impressora_id: impressoraId,
                manutencao_id: manutencaoId
            }]);
            if (errGasto) throw errGasto;
        }

        fecharModalManutencao();
        await carregarDadosManutencao();
        if (typeof carregarDadosFinanceiros === 'function') carregarDadosFinanceiros();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao salvar manutenção', tipo: 'erro', mensagem: textoSeguro(err.message) });
    }
}

async function excluirManutencao(id) {
    const m = listaManutencoesGlobal.find(x => x.id === id);
    const gastos = listaGastosManutencaoGlobal.filter(g => g.manutencao_id === id);
    const imp = m ? listaImpressorasGlobal.find(i => i.id === m.impressora_id) : null;
    const abertaAgora = m && m.parou_impressora && !m.data_liberacao && imp?.em_manutencao;
    const resposta = await dialogoConfirmar({
        titulo: 'Excluir manutenção?',
        icone: iconeTituloManutencao('excluir', 'text-red-300'),
        tipo: 'perigo',
        confirmar: 'Excluir',
        mensagem: `<p>Registro <strong class="text-slate-100">${textoSeguro(m?.descricao || '')}</strong> de ${dataBR(m?.data)}.</p>${gastos.length > 0
            ? `<p class="text-slate-400">Os ${gastos.length} gasto(s) ligados a ela continuam em Despesas & Investimentos (exclua lá, se necessário).</p>` : ''}${abertaAgora
            ? `<p class="text-amber-300">A impressora está parada por causa deste registro e será liberada.</p>` : ''}`
    });
    if (resposta !== 'confirmar') return;

    try {
        const { error } = await _supabase.from('manutencoes').delete().eq('id', id);
        if (error) throw error;
        if (abertaAgora) {
            const { error: errImp } = await _supabase.from('impressoras').update({ em_manutencao: false }).eq('id', imp.id);
            if (errImp) throw errImp;
        }
        await carregarDadosManutencao();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao excluir manutenção', tipo: 'erro', mensagem: textoSeguro(err.message) });
    }
}

window.inicializarModuloManutencao = inicializarModuloManutencao;
window.carregarImpressoras = carregarImpressoras;
window.carregarDadosManutencao = carregarDadosManutencao;
window.filtrarImpressorasPorSituacao = filtrarImpressorasPorSituacao;
window.liberarImpressora = liberarImpressora;
window.abrirModalHistoricoImpressora = abrirModalHistoricoImpressora;
window.fecharModalHistoricoImpressora = fecharModalHistoricoImpressora;
window.abrirModalImpressora = abrirModalImpressora;
window.fecharModalImpressora = fecharModalImpressora;
window.salvarImpressora = salvarImpressora;
window.abrirModalManutencao = abrirModalManutencao;
window.fecharModalManutencao = fecharModalManutencao;
window.salvarManutencao = salvarManutencao;
window.excluirManutencao = excluirManutencao;
window.atualizarSecaoCompraImpressora = atualizarSecaoCompraImpressora;
window.refazerCompraImpressora = refazerCompraImpressora;
