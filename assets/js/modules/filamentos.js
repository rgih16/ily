// assets/js/modules/filamentos.js
//
// Modelo de estoque:
// - Filamento = material + cor (ex: "PLA Preto"). Guarda o saldo total em gramas (peso_restante_g),
//   o custo médio por grama (custo_medio_g) e o estoque mínimo para alerta (estoque_minimo_g).
// - Cada compra é um registro em filamento_compras (data, marca, peso, valor, fornecedor).
//   Registrar uma compra soma o peso ao saldo e recalcula o custo médio (função registrar_compra_filamento).
// - Pedidos consomem do saldo; o saldo pode ficar negativo quando há pedidos aguardando material.

let listaFilamentosGlobal = [];
let listaComprasFilamentoGlobal = [];
let listaFalhasFilamentoGlobal = []; // material perdido em falhas de impressão (vem dos pedidos)
let listaAjustesFilamentoGlobal = []; // ⚖️ pesagem, carretel acabou, perda de material (fora de pedido)

const formatarMoeda = (valor) => Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const formatarGramas = (valor) => `${Math.round(Number(valor || 0)).toLocaleString('pt-BR')}g`;

// Nome de exibição do filamento (a marca fica no histórico de compras)
function nomeFilamento(f) {
    if (!f) return 'Filamento';
    return `${f.material || ''} ${f.cor || ''}`.trim() || 'Filamento';
}

// "AAAA-MM-DD" -> "DD/MM/AAAA" sem passar por Date (evita o deslocamento de fuso)
function formatarDataCompra(valor) {
    const partes = typeof valor === 'string' && valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : '-';
}

// Carrega filamentos + compras + consumo recente e renderiza a tabela.
// "var" (e não const) para outros módulos poderem testar com typeof antes deste arquivo rodar.
var carregarFilamentos = carregamentoCoalescido(carregarFilamentosDoBanco);

// Para quem só precisa dos filamentos na memória: aproveita a carga em curso ou carrega se ainda não há nada
async function garantirFilamentosCarregados() {
    const emCurso = carregarFilamentos.emAndamento();
    if (emCurso) return emCurso;
    if (!listaFilamentosGlobal.length) return carregarFilamentos();
}

// Estado da tela
let filtroSoCriticosFilamento = false;   // alerta "Ver quais" liga/desliga
let mostrarFilamentosArquivados = false; // rodapé "Ver arquivados"
let consumoFilamento = { porId: {}, dias: 30 }; // gramas usadas por filamento na janela de "dias"

const JANELA_CONSUMO_DIAS = 30;

function dataLocalISO(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function carregarFilamentosDoBanco() {
    try {
        const inicioJanela = new Date();
        inicioJanela.setDate(inicioJanela.getDate() - (JANELA_CONSUMO_DIAS - 1));

        const [
            { data: filamentos, error: errFilamentos },
            { data: compras, error: errCompras },
            { data: pedidosRecentes, error: errPedidos },
            { data: primeiroPedido },
            { data: pedidosComFalha, error: errFalhas },
            { data: ajustes, error: errAjustes }
        ] = await Promise.all([
            _supabase.from('filamentos').select('*').order('material', { ascending: true }).order('cor', { ascending: true }),
            _supabase.from('filamento_compras').select('*').order('data_compra', { ascending: false }).order('id', { ascending: false }),
            // Consumo para a previsão de duração: pedidos dos últimos 30 dias
            _supabase.from('pedidos').select('data_pedido, peso_consumido_g, custo_insumo_detalhe, filamento_id').gte('data_pedido', dataLocalISO(inicioJanela)),
            // Quem começou a usar o sistema há menos de 30 dias: a média usa só os dias desde o 1º pedido
            _supabase.from('pedidos').select('data_pedido').order('data_pedido', { ascending: true }).limit(1),
            // Falhas de impressão registradas nos pedidos: saem do estoque e aparecem no histórico do carretel
            _supabase.from('pedidos').select('id, produto, reimpressoes, tipo, numero_tipo').neq('reimpressoes', '[]'),
            // Ajustes de estoque fora de pedido (⚖️ Ajustar)
            _supabase.from('filamento_ajustes').select('*').order('data', { ascending: false }).order('id', { ascending: false })
        ]);

        if (errFilamentos) throw errFilamentos;
        if (errCompras) console.warn('Aviso ao carregar compras de filamento:', errCompras.message);
        if (errPedidos) console.warn('Aviso ao carregar consumo de filamento:', errPedidos.message);

        if (errFalhas) console.warn('Aviso ao carregar falhas de impressão:', errFalhas.message);
        if (errAjustes) console.warn('Aviso ao carregar ajustes de estoque:', errAjustes.message);
        listaAjustesFilamentoGlobal = ajustes || [];

        listaFilamentosGlobal = filamentos || [];
        listaComprasFilamentoGlobal = compras || [];
        // Uma linha por carretel afetado: { pedido_id, produto, data, motivo, filamento_id, peso_g, custo_total }
        listaFalhasFilamentoGlobal = (pedidosComFalha || []).flatMap(p =>
            (Array.isArray(p.reimpressoes) ? p.reimpressoes : []).flatMap(r =>
                (r.itens || []).map(i => ({
                    pedido_id: p.id, titulo: typeof tituloDoPedido === 'function' ? tituloDoPedido(p, false) : `Pedido nº ${p.id}`, produto: p.produto, data: r.data, motivo: r.motivo,
                    filamento_id: i.filamento_id, peso_g: Number(i.peso_g) || 0, custo_total: Number(i.custo_total) || 0
                }))
            )
        );
        consumoFilamento = calcularConsumoFilamento(pedidosRecentes || [], primeiroPedido?.[0]?.data_pedido, listaFalhasFilamentoGlobal);

        renderizarTabelaFilamentos();
    } catch (err) {
        console.error('Erro ao carregar filamentos:', err.message || err);
    }
}

// Soma as gramas usadas por filamento. Pedidos guardam o detalhe exato do que saiu de cada carretel;
// os antigos sem detalhe usam o filamento principal e o peso total.
function calcularConsumoFilamento(pedidos, dataPrimeiroPedido, falhas = []) {
    const porId = {};
    // Falhas também gastam o carretel: entram na média se aconteceram dentro da janela
    const inicio = new Date();
    inicio.setDate(inicio.getDate() - (JANELA_CONSUMO_DIAS - 1));
    const inicioISO = dataLocalISO(inicio);
    falhas.filter(f => String(f.data || '') >= inicioISO).forEach(f => {
        porId[f.filamento_id] = (porId[f.filamento_id] || 0) + f.peso_g;
    });
    pedidos.forEach(p => {
        if (Array.isArray(p.custo_insumo_detalhe) && p.custo_insumo_detalhe.length) {
            p.custo_insumo_detalhe.forEach(item => {
                porId[item.filamento_id] = (porId[item.filamento_id] || 0) + Number(item.peso_g || 0);
            });
        } else if (p.filamento_id) {
            porId[p.filamento_id] = (porId[p.filamento_id] || 0) + Number(p.peso_consumido_g || 0);
        }
    });

    let dias = JANELA_CONSUMO_DIAS;
    if (dataPrimeiroPedido) {
        const [a, m, d] = String(dataPrimeiroPedido).split('-').map(Number);
        const desdePrimeiro = Math.floor((new Date() - new Date(a, m - 1, d)) / 86400000) + 1;
        // Mínimo de 7 dias: com 1 ou 2 dias de uso a média sairia exagerada
        dias = Math.min(JANELA_CONSUMO_DIAS, Math.max(7, desdePrimeiro));
    }
    return { porId, dias };
}

// Situação do filamento: define a etiqueta, a cor do saldo e a ordem na tabela (críticos primeiro)
function situacaoFilamento(f) {
    const saldo = Number(f.peso_restante_g || 0);
    const minimo = Number(f.estoque_minimo_g || 0);
    if (saldo < 0) return { codigo: 'falta', ordem: 0, critico: true };
    if (saldo === 0) return { codigo: 'esgotado', ordem: 1, critico: true };
    if (saldo <= minimo) return { codigo: 'minimo', ordem: 2, critico: true };
    return { codigo: 'ok', ordem: 3, critico: false };
}

// "≈ 12 dias" no ritmo de uso recente. null quando não há saldo.
function previsaoDuracaoFilamento(f) {
    const saldo = Number(f.peso_restante_g || 0);
    if (saldo <= 0) return null;

    const usado = Number(consumoFilamento.porId[f.id] || 0);
    const porDia = usado / consumoFilamento.dias;
    const base = `Usados ${formatarGramas(usado)} nos últimos ${consumoFilamento.dias} dias`;

    if (porDia <= 0) {
        return { texto: `sem uso em ${consumoFilamento.dias} dias`, classe: 'text-slate-500', titulo: 'Nenhum pedido usou este filamento no período.' };
    }

    const dias = Math.floor(saldo / porDia);
    const texto = dias < 1 ? 'acaba hoje' : dias > 90 ? 'dura +90 dias' : `dura ≈ ${dias} dia${dias === 1 ? '' : 's'}`;
    const classe = dias <= 7 ? 'text-red-400' : dias <= 15 ? 'text-amber-400' : 'text-slate-500';
    return { texto, classe, titulo: `${base} (≈ ${formatarGramas(porDia)}/dia).` };
}

function etiquetaSituacao(situacao, f) {
    const saldo = Number(f.peso_restante_g || 0);
    const base = 'inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md mt-1 w-fit whitespace-nowrap border';
    if (situacao.codigo === 'falta') {
        return `<span class="${base} bg-red-950/80 border-red-700/60 text-red-300" title="Pedidos registrados precisam de mais filamento do que há em estoque."><span class="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></span> Faltam ${formatarGramas(Math.abs(saldo))}</span>`;
    }
    if (situacao.codigo === 'esgotado') {
        return `<span class="${base} bg-red-950/80 border-red-700/60 text-red-300"><span class="w-1.5 h-1.5 rounded-full bg-red-500"></span> Esgotado</span>`;
    }
    if (situacao.codigo === 'minimo') {
        return `<span class="${base} bg-amber-950/80 border-amber-600/60 text-amber-300" title="Saldo igual ou abaixo do estoque mínimo (${formatarGramas(f.estoque_minimo_g)})."><span class="w-1.5 h-1.5 rounded-full bg-amber-400"></span> Abaixo do mínimo</span>`;
    }
    return '';
}

// Ícones de traço (herdam a cor do texto), no mesmo estilo dos ícones dos cards do Kanban
const svgIcone = (caminho) => `<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${caminho}</svg>`;
const ICONES_FILAMENTO = {
    compra: svgIcone('<path d="M4 19a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M12.5 17H6V3H4M6 5l14 1-.86 6M16.5 13H6M16 19h6M19 16v6"/>'),
    ajuste: svgIcone('<path d="M4 6h8M16 6h4M4 12h2M10 12h10M4 18h11M19 18h1"/><circle cx="14" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'),
    historico: svgIcone('<path d="M12 8v4l2 2M3.05 11a9 9 0 1 1 .5 4M3 20v-5h5"/>'),
    editar: svgIcone('<path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16v4M13.5 6.5l4 4"/>'),
    arquivar: svgIcone('<path d="M3 4h18v4H3zM5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4"/>'),
    excluir: svgIcone('<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>'),
    restaurar: svgIcone('<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>')
};

// Reservado: o filamento sai do saldo quando o pedido é criado, mas só é gasto na impressão.
// Pedidos ainda em "Novo Pedido" têm o material reservado (continua na prateleira).
function reservasDoFilamento(f) {
    const pedidos = (typeof listaPedidosGlobal !== 'undefined' && Array.isArray(listaPedidosGlobal)) ? listaPedidosGlobal : [];
    const lista = [];
    pedidos.filter(p => (p.status || 'Novo Pedido') === 'Novo Pedido').forEach(p => {
        const g = (Array.isArray(p.custo_insumo_detalhe) ? p.custo_insumo_detalhe : [])
            .filter(i => String(i.filamento_id) === String(f.id))
            .reduce((acc, i) => acc + (Number(i.peso_g) || 0), 0);
        if (g > 0) lista.push({ titulo: typeof tituloDoPedido === 'function' ? tituloDoPedido(p, false) : `Pedido ${p.id}`, gramas: g });
    });
    return { gramas: lista.reduce((acc, r) => acc + r.gramas, 0), pedidos: lista };
}

function linhaFilamento(f, arquivado) {
    const saldo = Number(f.peso_restante_g || 0);
    const reservas = arquivado ? { gramas: 0, pedidos: [] } : reservasDoFilamento(f);
    const prateleira = saldo + reservas.gramas;
    const custoMedioG = Number(f.custo_medio_g || 0);
    const minimo = Number(f.estoque_minimo_g || 0);
    const valorEmEstoque = Math.max(saldo, 0) * custoMedioG;
    const situacao = arquivado ? { codigo: 'ok', critico: false } : situacaoFilamento(f);
    const previsao = arquivado ? null : previsaoDuracaoFilamento(f);

    const ultimaCompra = listaComprasFilamentoGlobal.find(c => String(c.filamento_id) === String(f.id));
    const qtdCompras = listaComprasFilamentoGlobal.filter(c => String(c.filamento_id) === String(f.id)).length;
    const qtdMovimentos = qtdCompras +
        listaFalhasFilamentoGlobal.filter(x => String(x.filamento_id) === String(f.id)).length +
        listaAjustesFilamentoGlobal.filter(x => String(x.filamento_id) === String(f.id)).length;
    const corSaldo = ['falta', 'esgotado'].includes(situacao.codigo) ? 'text-red-400' : (situacao.codigo === 'minimo' ? 'text-amber-400' : 'text-slate-100');
    const nome = escaparHtml(nomeFilamento(f));

    const row = document.createElement('tr');
    row.className = `hover:bg-slate-800/40 transition border-b border-slate-800/60 ${arquivado ? 'opacity-60' : ['falta', 'esgotado'].includes(situacao.codigo) ? 'bg-red-950/10' : (situacao.codigo === 'minimo' ? 'bg-amber-950/10' : '')}`;
    row.dataset.busca = normalizarBusca(nomeFilamento(f));
    if (situacao.critico) row.dataset.critico = '1';
    if (arquivado) row.dataset.arquivado = '1';

    // Mesmo padrão dos ícones do Kanban: só ícone, cinza, cor ao passar o mouse e dica no title.
    // Ordem por uso: o que muda o estoque primeiro, o Histórico (ver o que aconteceu) por último.
    const ICONE_BOTAO = 'p-1.5 rounded-md transition';
    const botao = (acao, icone, dica, cores) =>
        `<button type="button" onclick="${acao}" title="${dica}" aria-label="${dica}" class="${ICONE_BOTAO} ${cores}">${icone}</button>`;
    const separador = '<span class="w-px h-5 bg-slate-700 mx-1"></span>';
    const botaoHistorico = `
        <button type="button" onclick="abrirModalHistoricoFilamento('${f.id}')" title="Histórico: compras, falhas e ajustes deste filamento" aria-label="Histórico" class="${ICONE_BOTAO} inline-flex items-center gap-1 text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10">
            ${ICONES_FILAMENTO.historico}<span class="text-[11px] font-semibold">${qtdMovimentos}</span>
        </button>`;
    const acoes = arquivado ? `
        ${botao(`restaurarFilamento('${f.id}')`, ICONES_FILAMENTO.restaurar, 'Restaurar: volta para a lista de filamentos ativos', 'text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10')}
        ${separador}
        ${botaoHistorico}
    ` : `
        ${botao(`abrirModalCompraFilamento('${f.id}')`, ICONES_FILAMENTO.compra, '+ Compra: registrar a compra de mais filamento', 'text-emerald-400/80 hover:text-emerald-300 hover:bg-emerald-500/10')}
        ${botao(`abrirAjusteFilamento('${f.id}')`, ICONES_FILAMENTO.ajuste, 'Ajuste: pesei o carretel, o carretel acabou ou perdi material', 'text-slate-400 hover:text-sky-300 hover:bg-sky-500/10')}
        ${botao(`abrirModalEditarFilamento('${f.id}')`, ICONES_FILAMENTO.editar, 'Editar: corrigir material, cor, estoque mínimo ou peso do carretel vazio', 'text-slate-400 hover:text-white hover:bg-slate-800')}
        ${qtdCompras
            ? botao(`excluirFilamento('${f.id}')`, ICONES_FILAMENTO.arquivar, 'Arquivar: tirar da lista. As compras continuam em Despesas e o histórico fica guardado; dá para restaurar depois', 'text-slate-400 hover:text-red-300 hover:bg-red-500/10')
            : botao(`excluirFilamento('${f.id}')`, ICONES_FILAMENTO.excluir, 'Excluir: apagar este filamento (ele não tem nenhuma compra registrada)', 'text-slate-400 hover:text-red-300 hover:bg-red-500/10')}
        ${separador}
        ${botaoHistorico}
    `;

    row.innerHTML = `
        <td class="py-2.5 px-4">
            <div class="font-semibold text-slate-100 truncate" title="${nome}">${nome}</div>
            <div class="text-[10px] font-mono text-slate-500">${arquivado ? '<span class="text-slate-400 font-sans font-bold">🗄️ arquivado</span>' : `mín. ${formatarGramas(minimo)}`}</div>
        </td>
        <td class="py-2.5 px-4 font-mono">
            <div class="flex flex-col items-start">
                ${reservas.gramas > 0 ? `
                <span class="font-bold whitespace-nowrap text-slate-100" title="O que existe de fato no carretel">${formatarGramas(Math.max(prateleira, 0))} <span class="font-sans font-normal text-[10px] text-slate-500">na prateleira</span></span>
                <span class="text-[10px] font-sans whitespace-nowrap text-slate-400 cursor-help" title="${escaparHtml(`Reservado para pedidos em "Novo Pedido":\n${reservas.pedidos.map(r => `• ${r.titulo}: ${formatarGramas(r.gramas)}`).join('\n')}`)}">reservado ${formatarGramas(reservas.gramas)} · <span class="underline decoration-dotted">${reservas.pedidos.length} pedido${reservas.pedidos.length === 1 ? '' : 's'}</span></span>`
                : `<span class="font-bold whitespace-nowrap ${corSaldo}">${formatarGramas(saldo)}</span>`}
                ${etiquetaSituacao(situacao, f)}
                ${previsao ? `<span class="text-[10px] font-sans mt-0.5 whitespace-nowrap ${previsao.classe}" title="${escaparHtml(previsao.titulo)}">${previsao.texto}</span>` : ''}
            </div>
        </td>
        <td class="py-2.5 px-4 font-mono whitespace-nowrap">
            <span class="text-slate-200 font-bold">${formatarMoeda(custoMedioG * 1000)}</span><span class="text-slate-500 text-[10px]">/kg</span>
        </td>
        <td class="py-2.5 px-4 font-mono text-emerald-400 font-bold whitespace-nowrap">${formatarMoeda(valorEmEstoque)}</td>
        <td class="py-2.5 px-4 text-[11px] whitespace-nowrap">
            ${ultimaCompra ? `
                <div class="text-slate-300">${formatarDataCompra(ultimaCompra.data_compra)} · ${escaparHtml(ultimaCompra.marca || 'sem marca')}</div>
                <div class="text-[10px] font-mono text-slate-500">${formatarGramas(ultimaCompra.peso_g)} por ${formatarMoeda(ultimaCompra.valor_pago)}</div>
            ` : '<span class="text-slate-500 italic">Nenhuma compra</span>'}
        </td>
        <td class="py-2.5 px-4 text-center">
            <div class="flex items-center justify-center gap-1.5">${acoes}</div>
        </td>
    `;
    return { row, situacao, valorEmEstoque, saldo };
}

function renderizarTabelaFilamentos() {
    const tabelaBody = document.getElementById('lista-filamentos');
    if (!tabelaBody) return;
    tabelaBody.innerHTML = '';

    const ativos = listaFilamentosGlobal.filter(f => !f.arquivado);
    const arquivados = listaFilamentosGlobal.filter(f => f.arquivado);

    // Críticos primeiro (em falta → esgotado → abaixo do mínimo), depois em ordem alfabética
    const ordenados = ativos
        .map(f => ({ f, situacao: situacaoFilamento(f) }))
        .sort((a, b) => a.situacao.ordem - b.situacao.ordem || nomeFilamento(a.f).localeCompare(nomeFilamento(b.f), 'pt-BR'));

    let valorTotalEstoque = 0;
    let pesoTotalEstoque = 0;
    const criticos = [];

    if (ativos.length === 0) {
        tabelaBody.innerHTML = `
            <tr>
                <td colspan="6" class="py-4 text-center text-slate-500 italic text-xs">Nenhum filamento no estoque. Use <strong class="not-italic text-slate-400">+ Filamento</strong> para lançar a primeira compra.</td>
            </tr>
        `;
    }

    ordenados.forEach(({ f }) => {
        const { row, situacao, valorEmEstoque, saldo } = linhaFilamento(f, false);
        valorTotalEstoque += valorEmEstoque;
        pesoTotalEstoque += Math.max(saldo, 0);
        if (situacao.critico) criticos.push(f);
        tabelaBody.appendChild(row);
    });

    if (mostrarFilamentosArquivados && arquivados.length) {
        const separador = document.createElement('tr');
        separador.innerHTML = `<td colspan="6" class="pt-4 pb-1.5 px-4 text-[10px] font-bold uppercase tracking-wider text-slate-500">🗄️ Arquivados — fora da lista e dos totais; histórico e financeiro preservados</td>`;
        tabelaBody.appendChild(separador);
        arquivados
            .sort((a, b) => nomeFilamento(a).localeCompare(nomeFilamento(b), 'pt-BR'))
            .forEach(f => tabelaBody.appendChild(linhaFilamento(f, true).row));
    }

    const elValor = document.getElementById('resumo-valor-estoque');
    if (elValor) elValor.textContent = formatarMoeda(valorTotalEstoque);
    const elPeso = document.getElementById('resumo-peso-estoque');
    if (elPeso) elPeso.textContent = formatarGramas(pesoTotalEstoque);

    // Sem críticos não há o que filtrar
    if (!criticos.length) filtroSoCriticosFilamento = false;
    atualizarBannerEstoqueCritico(criticos);
    atualizarRodapeArquivados(arquivados.length);

    // Mantém a busca digitada quando a tabela recarrega (compra, edição, tempo real)
    filtrarFilamentos(document.getElementById('input-busca-filamento')?.value || '');
}

function atualizarRodapeArquivados(qtd) {
    const rodape = document.getElementById('rodape-filamentos-arquivados');
    if (!rodape) return;
    if (!qtd) {
        mostrarFilamentosArquivados = false;
        rodape.innerHTML = '';
        return;
    }
    rodape.innerHTML = `
        <button type="button" onclick="alternarFilamentosArquivados()" class="text-[11px] font-semibold text-slate-500 hover:text-slate-300 transition">
            ${mostrarFilamentosArquivados ? '▴ Ocultar arquivados' : `🗄️ Ver arquivados (${qtd})`}
        </button>
    `;
}

function alternarFilamentosArquivados() {
    mostrarFilamentosArquivados = !mostrarFilamentosArquivados;
    renderizarTabelaFilamentos();
}

// ==========================================
// BUSCA (material e cor) + FILTRO "SÓ CRÍTICOS"
// ==========================================
// Minúsculas e sem acento: "laminado" acha "Laminado", "cafe" acha "Café"
function normalizarBusca(texto) {
    return String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

// Cada palavra digitada precisa aparecer no material ou na cor: "petg azul" acha PETG Azul
function filtrarFilamentos(valor) {
    const tabelaBody = document.getElementById('lista-filamentos');
    if (!tabelaBody) return;

    const termo = normalizarBusca(valor);
    const palavras = termo.split(/\s+/).filter(Boolean);
    document.getElementById('btn-limpar-busca-filamento')?.classList.toggle('hidden', !termo);

    let visiveis = 0;
    tabelaBody.querySelectorAll('tr[data-busca]').forEach(row => {
        const passaCritico = !filtroSoCriticosFilamento || row.dataset.critico === '1';
        const mostra = passaCritico && palavras.every(p => row.dataset.busca.includes(p));
        row.classList.toggle('hidden', !mostra);
        if (mostra) visiveis++;
    });

    // O título "Arquivados" some junto quando nenhum arquivado aparece
    const linhasArquivadas = [...tabelaBody.querySelectorAll('tr[data-arquivado]')];
    const separador = linhasArquivadas[0]?.previousElementSibling;
    if (separador && !separador.dataset.busca) {
        separador.classList.toggle('hidden', linhasArquivadas.every(r => r.classList.contains('hidden')));
    }

    tabelaBody.querySelector('#linha-busca-filamento-vazia')?.remove();
    if (palavras.length && visiveis === 0 && tabelaBody.querySelector('tr[data-busca]')) {
        const vazia = document.createElement('tr');
        vazia.id = 'linha-busca-filamento-vazia';
        const td = document.createElement('td');
        td.colSpan = 6;
        td.className = 'py-4 text-center text-slate-500 italic text-xs';
        td.textContent = `Nenhum filamento encontrado para "${valor.trim()}".`;
        vazia.appendChild(td);
        tabelaBody.appendChild(vazia);
    }
}

function limparBuscaFilamentos() {
    const input = document.getElementById('input-busca-filamento');
    if (input) input.value = '';
    filtrarFilamentos('');
    input?.focus();
}

function alternarFiltroCriticosFilamento() {
    filtroSoCriticosFilamento = !filtroSoCriticosFilamento;
    renderizarTabelaFilamentos();
}

window.filtrarFilamentos = filtrarFilamentos;
window.limparBuscaFilamentos = limparBuscaFilamentos;
window.alternarFiltroCriticosFilamento = alternarFiltroCriticosFilamento;
window.alternarFilamentosArquivados = alternarFilamentosArquivados;

// Alerta de filamentos em falta, esgotados ou abaixo do mínimo: diz quais são e filtra a tabela com um clique
function atualizarBannerEstoqueCritico(criticos) {
    const banner = document.getElementById('alerta-estoque-critico');
    if (!banner) return;

    if (!criticos.length) {
        banner.classList.add('hidden');
        banner.innerHTML = '';
        return;
    }

    const nomes = criticos.map(f => `<strong>${escaparHtml(nomeFilamento(f))}</strong>`);
    const listaNomes = nomes.length <= 3
        ? nomes.join(', ').replace(/, ([^,]*)$/, ' e $1')
        : `${nomes.slice(0, 3).join(', ')} e mais ${nomes.length - 3}`;

    banner.innerHTML = `
        <div class="p-2.5 pl-3 bg-amber-950/40 border border-amber-600/40 rounded-xl text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
                <span class="text-base">⚠️</span>
                <span><strong>Atenção ao estoque:</strong> ${listaNomes} ${criticos.length === 1 ? 'está' : 'estão'} em falta ou abaixo do mínimo.</span>
            </div>
            <button type="button" onclick="alternarFiltroCriticosFilamento()" class="shrink-0 font-bold px-2.5 py-1 rounded-lg transition ${filtroSoCriticosFilamento ? 'bg-amber-500/30 text-amber-100 hover:bg-amber-500/40' : 'bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'}">
                ${filtroSoCriticosFilamento ? '✕ Mostrar todos' : `Ver só ${criticos.length === 1 ? 'ele' : `os ${criticos.length}`}`}
            </button>
        </div>
    `;
    banner.classList.remove('hidden');
}

// Recarrega as telas que dependem do estoque de filamento
function notificarMudancaEstoqueFilamento() {
    if (typeof carregarDadosFinanceiros === 'function') carregarDadosFinanceiros();
    if (typeof carregarPedidos === 'function') carregarPedidos();
    if (typeof carregarSugestoesInsumosCatalogo === 'function') carregarSugestoesInsumosCatalogo();
    // Custo médio do filamento entra no custo dos produtos; só grava os produtos cujo preço mudou de fato
    if (typeof registrarHistoricoPrecos === 'function') registrarHistoricoPrecos('Custo do filamento alterado');
}

// ==========================================
// EDIÇÃO (material, cor, mínimo e peso do carretel vazio; o saldo muda só pelo ⚖️ Ajustar)
// ==========================================
function abrirModalEditarFilamento(id) {
    const filamento = listaFilamentosGlobal.find(f => String(f.id) === String(id));
    if (!filamento) return;

    document.getElementById('input-editar-carretel-id').value = filamento.id;
    document.getElementById('input-editar-filamento-material').value = filamento.material || '';
    document.getElementById('input-editar-filamento-cor').value = filamento.cor || '';
    document.getElementById('input-editar-filamento-minimo').value = filamento.estoque_minimo_g ?? 200;
    document.getElementById('input-editar-filamento-tara').value = filamento.tara_carretel_g ?? '';

    const modal = document.getElementById('modal-editar-filamento');
    if (modal) modal.classList.remove('hidden');
}

function fecharModalEditarFilamento() {
    const modal = document.getElementById('modal-editar-filamento');
    if (modal) modal.classList.add('hidden');
}

async function salvarEdicaoFilamento(event) {
    if (event) event.preventDefault();

    const id = document.getElementById('input-editar-carretel-id')?.value;
    if (!id) return;

    const material = document.getElementById('input-editar-filamento-material')?.value?.trim();
    const cor = document.getElementById('input-editar-filamento-cor')?.value?.trim();
    const estoqueMinimo = parseFloat(document.getElementById('input-editar-filamento-minimo')?.value) || 0;
    const taraTexto = document.getElementById('input-editar-filamento-tara')?.value;
    const tara = taraTexto === '' || taraTexto == null ? null : Math.max(parseFloat(taraTexto) || 0, 0);

    if (!material || !cor) {
        await dialogoAviso({ titulo: 'Campos obrigatórios', mensagem: 'Preencha o <strong class="text-slate-100">material</strong> e a <strong class="text-slate-100">cor</strong> do filamento.' });
        return;
    }

    // Renomear para um material + cor que já existe criaria dois carretéis com o mesmo nome
    const outro = buscarFilamentoPorNome(material, cor);
    if (outro && String(outro.id) !== String(id)) {
        await dialogoAviso({
            titulo: 'Filamento já existe',
            mensagem: `Já existe um filamento <strong class="text-slate-100">${escaparHtml(nomeFilamento(outro))}</strong>${outro.arquivado ? ' (arquivado)' : ''}. Use outro material ou outra cor.`
        });
        return;
    }

    try {
        const { error } = await _supabase
            .from('filamentos')
            .update({
                material: material,
                cor: cor,
                estoque_minimo_g: estoqueMinimo,
                tara_carretel_g: tara
            })
            .eq('id', id);

        if (error) throw error;

        fecharModalEditarFilamento();
        await carregarFilamentos();
        notificarMudancaEstoqueFilamento();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao atualizar filamento', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

// Filamento com compras não é excluído: as compras são despesas/investimentos do financeiro.
// Ele é arquivado (sai da lista e dos totais; histórico preservado). Sem compras = cadastro errado, pode excluir.
async function excluirFilamento(id) {
    const filamento = listaFilamentosGlobal.find(f => String(f.id) === String(id));
    if (!filamento) return;

    const nome = `<strong class="text-slate-100">${escaparHtml(nomeFilamento(filamento))}</strong>`;
    const compras = listaComprasFilamentoGlobal.filter(c => String(c.filamento_id) === String(filamento.id));
    const saldo = Number(filamento.peso_restante_g || 0);

    if (compras.length) {
        const totalGasto = compras.reduce((acc, c) => acc + Number(c.valor_pago || 0), 0);
        const avisoSaldo = saldo !== 0
            ? `<p class="text-amber-300">Ainda ${saldo > 0 ? `há <strong>${formatarGramas(saldo)}</strong> em estoque` : `faltam <strong>${formatarGramas(Math.abs(saldo))}</strong> para pedidos`}. Arquivado, esse saldo deixa de contar no Valor em estoque.</p>`
            : '';
        const resposta = await dialogoConfirmar({
            titulo: 'Arquivar filamento?',
            icone: `<span class="text-red-300">${ICONES_FILAMENTO.arquivar}</span>`,
            tipo: 'aviso',
            confirmar: 'Arquivar',
            mensagem: `
                <p>${nome} tem ${compras.length} compra${compras.length === 1 ? '' : 's'} no histórico (${formatarMoeda(totalGasto)}). Para não apagar esse valor de <strong class="text-slate-100">Despesas & Investimentos</strong>, ele não pode ser excluído, só arquivado.</p>
                <p>Arquivado, ele sai da lista e dos totais. O histórico continua guardado, e ele volta sozinho se você lançar uma nova compra dele (ou pelo botão <strong class="text-slate-100">Restaurar</strong>).</p>
                ${avisoSaldo}
            `
        });
        if (resposta !== 'confirmar') return;
        await definirArquivamentoFilamento(filamento.id, true);
        return;
    }

    const resposta = await dialogoConfirmar({
        titulo: 'Excluir filamento?',
        tipo: 'perigo',
        icone: `<span class="text-red-300">${ICONES_FILAMENTO.excluir}</span>`,
        confirmar: 'Excluir',
        mensagem: `<p>${nome} não tem nenhuma compra registrada e será excluído de vez.</p><p class="text-slate-400">Produtos do catálogo ligados a ele deixam de descontar estoque.</p>`
    });
    if (resposta !== 'confirmar') return;

    try {
        const { error } = await _supabase.from('filamentos').delete().eq('id', filamento.id);
        if (error) throw error;

        await carregarFilamentos();
        notificarMudancaEstoqueFilamento();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao excluir filamento', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

async function definirArquivamentoFilamento(id, arquivar) {
    try {
        const { error } = await _supabase.from('filamentos').update({ arquivado: arquivar }).eq('id', id);
        if (error) throw error;

        await carregarFilamentos();
        notificarMudancaEstoqueFilamento();
    } catch (err) {
        dialogoAviso({ titulo: arquivar ? 'Erro ao arquivar filamento' : 'Erro ao restaurar filamento', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

function restaurarFilamento(id) {
    return definirArquivamentoFilamento(id, false);
}

window.excluirFilamento = excluirFilamento;
window.restaurarFilamento = restaurarFilamento;

// ==========================================
// COMPRAS
// ==========================================
// Entrada de filamento: um pop-up só para "comprei filamento".
// Pelo material + cor o sistema reconhece se ele já existe (a compra soma no saldo)
// ou se é novo (cadastra o filamento junto com a compra).

// Mesmo critério de duplicidade em todo o módulo: material + cor, sem diferenciar maiúsculas e espaços
function buscarFilamentoPorNome(material, cor) {
    const m = (material || '').trim().toLowerCase();
    const c = (cor || '').trim().toLowerCase();
    if (!m || !c) return null;
    return listaFilamentosGlobal.find(f =>
        (f.material || '').trim().toLowerCase() === m &&
        (f.cor || '').trim().toLowerCase() === c
    ) || null;
}

function preencherDatalist(id, valores) {
    const datalist = document.getElementById(id);
    if (!datalist) return;
    const unicos = [...new Map(valores.filter(Boolean).map(v => [v.trim().toLowerCase(), v.trim()])).values()];
    datalist.innerHTML = unicos.map(v => `<option value="${escaparHtml(v)}"></option>`).join('');
}

// Sem id: entrada livre (botão do topo). Com id: "+ Compra" da linha, já com o filamento preenchido.
function abrirModalCompraFilamento(id) {
    const filamento = id != null ? listaFilamentosGlobal.find(f => String(f.id) === String(id)) : null;

    document.getElementById('form-compra-filamento')?.reset();
    const inputMarca = document.getElementById('input-compra-marca');
    delete inputMarca.dataset.sugerida;
    delete inputMarca.dataset.sugeridaPor;
    // "+ Compra" da linha: a compra é desse filamento, então material e cor ficam travados.
    // Pelo botão do topo ficam livres (é ali que se escolhe ou cria o filamento).
    ['input-compra-material', 'input-compra-cor'].forEach(idCampo => {
        const campo = document.getElementById(idCampo);
        campo.value = (idCampo === 'input-compra-material' ? filamento?.material : filamento?.cor) || '';
        campo.readOnly = !!filamento;
        campo.tabIndex = filamento ? -1 : 0;
        campo.classList.toggle('opacity-60', !!filamento);
        campo.classList.toggle('cursor-not-allowed', !!filamento);
        campo.title = filamento ? 'Compra deste filamento. Para corrigir o material ou a cor, use ✏️ Editar na linha dele.' : '';
    });

    const hoje = new Date();
    const hojeLocal = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    document.getElementById('input-compra-data').value = hojeLocal;
    document.getElementById('input-compra-peso').value = 1000;

    preencherDatalist('lista-materiais-filamento', listaFilamentosGlobal.filter(f => !f.arquivado).map(f => f.material));
    preencherDatalist('lista-marcas-filamento', listaComprasFilamentoGlobal.map(c => c.marca));

    identificarFilamentoDaEntrada();

    // Forma de pagamento (mesmo bloco da compra de impressora); volta para "À vista" a cada abertura
    if (!document.querySelector('#bloco-pagamento-filamento [data-pag]')) {
        montarBlocoPagamento('bloco-pagamento-filamento', {
            obterTotal: () => parseFloat(document.getElementById('input-compra-valor')?.value) || 0,
            obterData: () => document.getElementById('input-compra-data')?.value
        });
    }
    reiniciarBlocoPagamento('bloco-pagamento-filamento');

    const modal = document.getElementById('modal-compra-filamento');
    if (modal) modal.classList.remove('hidden');
    setTimeout(() => document.getElementById(filamento ? 'input-compra-valor' : 'input-compra-material')?.focus(), 50);
}

function fecharModalCompraFilamento() {
    const modal = document.getElementById('modal-compra-filamento');
    if (modal) modal.classList.add('hidden');
}

// Roda a cada tecla em Material/Cor: decide se é filamento existente ou novo e ajusta o pop-up
function identificarFilamentoDaEntrada() {
    const material = document.getElementById('input-compra-material')?.value?.trim() || '';
    const cor = document.getElementById('input-compra-cor')?.value?.trim() || '';
    const filamento = buscarFilamentoPorNome(material, cor);

    document.getElementById('input-compra-filamento-id').value = filamento ? filamento.id : '';

    // Sugestões de cor: as do material digitado; se o material ainda não existe, todas
    const ativos = listaFilamentosGlobal.filter(f => !f.arquivado);
    const doMaterial = ativos.filter(f => (f.material || '').trim().toLowerCase() === material.toLowerCase());
    preencherDatalist('lista-cores-filamento', (doMaterial.length ? doMaterial : ativos).map(f => f.cor));

    const status = document.getElementById('status-entrada-filamento');
    const blocoMinimo = document.getElementById('bloco-entrada-minimo');

    // Marca preenchida automaticamente por outro filamento deixa de valer quando ele muda
    const inputMarca = document.getElementById('input-compra-marca');
    if (inputMarca && inputMarca.dataset.sugeridaPor && inputMarca.dataset.sugeridaPor !== String(filamento?.id ?? '')) {
        if (inputMarca.value === inputMarca.dataset.sugerida) inputMarca.value = '';
        delete inputMarca.dataset.sugeridaPor;
        delete inputMarca.dataset.sugerida;
    }

    if (!material || !cor) {
        status.className = 'hidden';
        blocoMinimo.classList.add('hidden');
    } else if (filamento) {
        status.className = 'text-[11px] leading-relaxed rounded-lg p-2 border bg-emerald-950/40 border-emerald-700/50 text-emerald-200';
        status.innerHTML = filamento.arquivado
            ? `♻️ <strong>${escaparHtml(nomeFilamento(filamento))}</strong> estava arquivado. Com esta compra ele volta para a lista, com o histórico de antes.`
            : `✅ <strong>${escaparHtml(nomeFilamento(filamento))}</strong> já está no estoque (${formatarGramas(filamento.peso_restante_g)}). Esta compra soma no saldo dele.`;
        blocoMinimo.classList.add('hidden');

        // Sugere a marca da última compra deste filamento, sem apagar o que já foi digitado
        if (inputMarca && !inputMarca.value) {
            const ultimaCompra = listaComprasFilamentoGlobal.find(c => String(c.filamento_id) === String(filamento.id));
            if (ultimaCompra?.marca) {
                inputMarca.value = ultimaCompra.marca;
                inputMarca.dataset.sugerida = ultimaCompra.marca;
                inputMarca.dataset.sugeridaPor = String(filamento.id);
            }
        }
    } else {
        status.className = 'text-[11px] leading-relaxed rounded-lg p-2 border bg-indigo-950/40 border-indigo-700/50 text-indigo-200';
        status.innerHTML = `✨ <strong>${escaparHtml(`${material} ${cor}`)}</strong> é um filamento novo. Ele será cadastrado junto com esta compra.`;
        blocoMinimo.classList.remove('hidden');
    }

    atualizarPreviaCompraFilamento();
}

// Mostra, antes de salvar, como ficam o saldo e o custo médio (mesma conta da função no banco).
// Filamento novo parte de saldo 0g.
function atualizarPreviaCompraFilamento() {
    const previa = document.getElementById('previa-compra-filamento');
    if (!previa) return;

    const material = document.getElementById('input-compra-material')?.value?.trim();
    const cor = document.getElementById('input-compra-cor')?.value?.trim();
    if (!material || !cor) {
        previa.classList.add('hidden');
        return;
    }
    previa.classList.remove('hidden');

    const id = document.getElementById('input-compra-filamento-id')?.value;
    const filamento = id ? listaFilamentosGlobal.find(f => String(f.id) === String(id)) : null;

    const peso = parseFloat(document.getElementById('input-compra-peso')?.value) || 0;
    const valor = parseFloat(document.getElementById('input-compra-valor')?.value) || 0;

    const saldoAtual = Number(filamento?.peso_restante_g || 0);
    const custoAtualG = Number(filamento?.custo_medio_g || 0);
    const saldoValorizado = Math.max(saldoAtual, 0);
    const novoSaldo = saldoAtual + peso;
    const novoCustoG = (saldoValorizado + peso) > 0 ? ((saldoValorizado * custoAtualG) + valor) / (saldoValorizado + peso) : 0;
    const custoCompraG = peso > 0 ? valor / peso : 0;

    previa.innerHTML = `
        ${filamento ? `<div class="flex justify-between text-slate-400"><span>Saldo atual</span><span class="${saldoAtual < 0 ? 'text-red-400' : 'text-slate-200'}">${formatarGramas(saldoAtual)} · ${formatarMoeda(custoAtualG * 1000)}/kg</span></div>` : ''}
        <div class="flex justify-between text-slate-400"><span>Esta compra</span><span class="text-slate-200">+ ${formatarGramas(peso)} · ${formatarMoeda(custoCompraG * 1000)}/kg</span></div>
        <div class="flex justify-between font-bold border-t border-slate-800 pt-1"><span class="text-slate-300">${filamento ? 'Novo saldo' : 'Saldo inicial'}</span><span class="${novoSaldo < 0 ? 'text-red-400' : 'text-emerald-400'}">${formatarGramas(novoSaldo)} · ${formatarMoeda(novoCustoG * 1000)}/kg</span></div>
        ${saldoAtual < 0 ? `<div class="text-[10px] text-amber-300 font-sans pt-0.5">Os ${formatarGramas(Math.abs(saldoAtual))} em falta serão cobertos por esta compra.</div>` : ''}
    `;
}

async function salvarCompraFilamento(event) {
    if (event) event.preventDefault();

    const material = document.getElementById('input-compra-material')?.value?.trim();
    const cor = document.getElementById('input-compra-cor')?.value?.trim();
    const peso = parseFloat(document.getElementById('input-compra-peso')?.value);
    const valor = parseFloat(document.getElementById('input-compra-valor')?.value);

    if (!material || !cor || !(peso > 0) || isNaN(valor) || valor < 0) {
        await dialogoAviso({ titulo: 'Campos obrigatórios', mensagem: 'Informe o <strong class="text-slate-100">material</strong>, a <strong class="text-slate-100">cor</strong>, o <strong class="text-slate-100">peso comprado</strong> e o <strong class="text-slate-100">valor pago</strong>.' });
        return;
    }
    const pagamento = lerBlocoPagamento('bloco-pagamento-filamento');
    if (pagamento.erro) {
        await dialogoAviso({ titulo: 'Forma de pagamento', mensagem: pagamento.erro });
        return;
    }

    const btn = document.getElementById('btn-salvar-compra-filamento');
    if (btn) btn.disabled = true;

    // Busca de novo na hora de salvar: a lista pode ter mudado com o pop-up aberto
    let filamento = buscarFilamentoPorNome(material, cor);
    let criadoAgora = null;

    try {
        if (!filamento) {
            const minimoInput = document.getElementById('input-compra-minimo')?.value;
            const { data, error } = await _supabase.from('filamentos').insert([{
                material: material,
                cor: cor,
                estoque_minimo_g: minimoInput !== '' && minimoInput != null ? parseFloat(minimoInput) : 200,
                peso_restante_g: 0,
                peso_total_g: 0,
                preco_custo: 0,
                custo_medio_g: 0
            }]).select().single();
            if (error) throw error;
            filamento = criadoAgora = data;
        } else if (filamento.arquivado) {
            // Comprou de novo um filamento arquivado: ele volta para a lista
            const { error } = await _supabase.from('filamentos').update({ arquivado: false }).eq('id', filamento.id);
            if (error) throw error;
        }

        const { error } = await _supabase.rpc('registrar_compra_filamento', {
            p_filamento_id: parseInt(filamento.id, 10),
            p_data: document.getElementById('input-compra-data')?.value || null,
            p_marca: document.getElementById('input-compra-marca')?.value || null,
            p_peso_g: peso,
            p_valor: valor,
            p_fornecedor: document.getElementById('input-compra-fornecedor')?.value || null,
            p_entrada: pagamento.entrada,
            p_parcelas: pagamento.parcelas,
            p_primeira_parcela: pagamento.primeira
        });

        if (error) {
            // A compra falhou: desfaz o cadastro feito agora para não sobrar filamento com 0g
            if (criadoAgora) await _supabase.from('filamentos').delete().eq('id', criadoAgora.id);
            throw error;
        }

        fecharModalCompraFilamento();
        await carregarFilamentos();
        notificarMudancaEstoqueFilamento();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao registrar entrada', tipo: 'erro', mensagem: escaparHtml(err.message) });
    } finally {
        if (btn) btn.disabled = false;
    }
}

// ==========================================
// HISTÓRICO DE COMPRAS
// ==========================================
let filamentoHistoricoAbertoId = null;

function abrirModalHistoricoFilamento(id) {
    const filamento = listaFilamentosGlobal.find(f => String(f.id) === String(id));
    if (!filamento) return;

    filamentoHistoricoAbertoId = filamento.id;
    renderizarHistoricoFilamento();

    const modal = document.getElementById('modal-historico-filamento');
    if (modal) modal.classList.remove('hidden');
}

function fecharModalHistoricoFilamento() {
    filamentoHistoricoAbertoId = null;
    const modal = document.getElementById('modal-historico-filamento');
    if (modal) modal.classList.add('hidden');
}

function renderizarHistoricoFilamento() {
    const filamento = listaFilamentosGlobal.find(f => String(f.id) === String(filamentoHistoricoAbertoId));
    const body = document.getElementById('historico-filamento-body');
    if (!filamento || !body) return;

    document.getElementById('historico-filamento-nome').textContent = nomeFilamento(filamento);

    const compras = listaComprasFilamentoGlobal.filter(c => String(c.filamento_id) === String(filamento.id));
    const falhas = listaFalhasFilamentoGlobal.filter(f => String(f.filamento_id) === String(filamento.id));
    const totalPeso = compras.reduce((acc, c) => acc + Number(c.peso_g || 0), 0);
    const totalValor = compras.reduce((acc, c) => acc + Number(c.valor_pago || 0), 0);
    const pesoFalhas = falhas.reduce((acc, f) => acc + f.peso_g, 0);
    const ajustes = listaAjustesFilamentoGlobal.filter(a => String(a.filamento_id) === String(filamento.id));
    const saldoAjustes = ajustes.reduce((acc, a) => acc + Number(a.delta_g || 0), 0);

    document.getElementById('historico-filamento-resumo').innerHTML = `
        <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-2">
            <span class="block text-[10px] text-slate-500 uppercase font-bold">Total comprado</span>
            <span class="font-mono font-bold text-slate-200">${formatarGramas(totalPeso)}</span>
        </div>
        <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-2">
            <span class="block text-[10px] text-slate-500 uppercase font-bold">Total gasto</span>
            <span class="font-mono font-bold text-emerald-400">${formatarMoeda(totalValor)}</span>
        </div>
        <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-2">
            <span class="block text-[10px] text-slate-500 uppercase font-bold">Custo médio atual</span>
            <span class="font-mono font-bold text-indigo-300">${formatarMoeda(Number(filamento.custo_medio_g || 0) * 1000)}/kg</span>
        </div>
        <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-2" title="Material perdido em falhas de impressão (registradas no card do pedido)">
            <span class="block text-[10px] text-slate-500 uppercase font-bold">Perdido em falhas</span>
            <span class="font-mono font-bold ${pesoFalhas > 0 ? 'text-amber-300' : 'text-slate-500'}">${formatarGramas(pesoFalhas)}${totalPeso > 0 && pesoFalhas > 0 ? ` · ${((pesoFalhas / totalPeso) * 100).toFixed(1)}%` : ''}</span>
            ${ajustes.length ? `<span class="block text-[10px] font-mono ${saldoAjustes < 0 ? 'text-amber-300' : 'text-emerald-300'}" title="Soma dos ⚖️ ajustes (pesagens, carretel acabou, perdas)">ajustes ${saldoAjustes > 0 ? '+' : saldoAjustes < 0 ? '−' : ''}${formatarGramas(Math.abs(saldoAjustes))}</span>` : ''}
        </div>
    `;

    // Compras, falhas e ajustes juntos, do mais recente para o mais antigo
    const movimentos = [
        ...compras.map(c => ({ tipo: 'compra', data: c.data_compra, c })),
        ...falhas.map(f => ({ tipo: 'falha', data: f.data, f })),
        ...ajustes.map(a => ({ tipo: 'ajuste', data: a.data, a }))
    ].sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')));

    if (movimentos.length === 0) {
        body.innerHTML = `<tr><td colspan="7" class="py-4 text-center text-slate-500 italic">Nenhuma movimentação registrada.</td></tr>`;
        return;
    }

    body.innerHTML = movimentos.map(m => {
        if (m.tipo === 'ajuste') {
            const a = m.a;
            const tipo = TIPOS_AJUSTE_FILAMENTO[a.tipo] || { icone: '⚖️', nome: 'Ajuste' };
            const delta = Number(a.delta_g || 0);
            const custo = Math.abs(delta) * Number(a.custo_g || 0);
            const detalhe = a.tipo === 'pesagem'
                ? `sistema ${formatarGramas(a.saldo_antes_g)} → balança ${formatarGramas(a.saldo_depois_g)}`
                : (a.motivo || '');
            return `
            <tr class="hover:bg-slate-800/40 bg-sky-950/10">
                <td class="py-1.5 px-2 font-mono whitespace-nowrap">${formatarDataCompra(a.data)}</td>
                <td class="py-1.5 px-2 text-sky-300 whitespace-nowrap">${tipo.icone} ${tipo.nome}</td>
                <td class="py-1.5 px-2 text-right font-mono ${delta < 0 ? 'text-amber-300' : delta > 0 ? 'text-emerald-300' : 'text-slate-400'}">${delta > 0 ? '+ ' : delta < 0 ? '− ' : ''}${formatarGramas(Math.abs(delta))}</td>
                <td class="py-1.5 px-2 text-right font-mono ${delta < 0 ? 'text-red-300' : 'text-slate-400'}" title="Valor do material (já pago na compra; não sai do caixa de novo)">${custo > 0 ? formatarMoeda(custo) : '-'}</td>
                <td class="py-1.5 px-2 text-right font-mono text-slate-500">-</td>
                <td class="py-1.5 px-2 text-slate-400 truncate max-w-[140px]" title="${escaparHtml(detalhe)}">${detalhe ? escaparHtml(detalhe) : '<span class="text-slate-500 italic">-</span>'}</td>
                <td class="py-1.5 px-2 text-right">
                    <button type="button" onclick="desfazerAjusteFilamento(${a.id})" class="text-slate-400 hover:text-red-300 px-1.5 py-0.5 rounded hover:bg-red-500/10" title="Desfazer ajuste lançado errado">↩️</button>
                </td>
            </tr>`;
        }
        if (m.tipo === 'falha') {
            const f = m.f;
            return `
            <tr class="hover:bg-slate-800/40 bg-amber-950/10">
                <td class="py-1.5 px-2 font-mono whitespace-nowrap">${formatarDataCompra(f.data)}</td>
                <td class="py-1.5 px-2 text-amber-300 whitespace-nowrap" title="${escaparHtml(f.produto || '')}">🔁 Falha · ${escaparHtml(f.titulo || `Pedido nº ${f.pedido_id}`)}</td>
                <td class="py-1.5 px-2 text-right font-mono text-amber-300">− ${formatarGramas(f.peso_g)}</td>
                <td class="py-1.5 px-2 text-right font-mono text-red-300" title="Custo do material perdido (entra no custo do pedido)">${formatarMoeda(f.custo_total)}</td>
                <td class="py-1.5 px-2 text-right font-mono text-slate-500">-</td>
                <td class="py-1.5 px-2 text-slate-400 truncate max-w-[140px]">${f.motivo ? escaparHtml(f.motivo) : '<span class="text-slate-500 italic">-</span>'}</td>
                <td class="py-1.5 px-2 text-right text-[10px] text-slate-500" title="Para desfazer, abra o ${escaparHtml(f.titulo || `pedido nº ${f.pedido_id}`)}">no pedido</td>
            </tr>`;
        }
        const c = m.c;
        const custoKg = Number(c.peso_g) > 0 ? (Number(c.valor_pago) / Number(c.peso_g)) * 1000 : 0;
        return `
            <tr class="hover:bg-slate-800/40">
                <td class="py-1.5 px-2 font-mono whitespace-nowrap">${formatarDataCompra(c.data_compra)}</td>
                <td class="py-1.5 px-2">🛒 Compra${c.marca ? ` · ${escaparHtml(c.marca)}` : ''}</td>
                <td class="py-1.5 px-2 text-right font-mono">+ ${formatarGramas(c.peso_g)}</td>
                <td class="py-1.5 px-2 text-right font-mono text-emerald-400">${formatarMoeda(c.valor_pago)}</td>
                <td class="py-1.5 px-2 text-right font-mono text-slate-400">${formatarMoeda(custoKg)}</td>
                <td class="py-1.5 px-2 text-slate-400 truncate max-w-[140px]" title="${escaparHtml(c.observacao || '')}">${c.fornecedor ? escaparHtml(c.fornecedor) : '<span class="text-slate-500 italic">-</span>'}</td>
                <td class="py-1.5 px-2 text-right">
                    <button type="button" onclick="excluirCompraFilamento(${c.id})" class="text-red-400 hover:text-red-300 px-1.5 py-0.5 rounded hover:bg-red-500/10" title="Excluir compra lançada errada">🗑️</button>
                </td>
            </tr>
        `;
    }).join('');
}

async function excluirCompraFilamento(compraId) {
    const compra = listaComprasFilamentoGlobal.find(c => String(c.id) === String(compraId));
    if (!compra) return;

    const resposta = await dialogoConfirmar({
        titulo: 'Excluir compra?',
        tipo: 'perigo',
        confirmar: 'Excluir compra',
        mensagem: `
            <p>Compra de <strong class="text-slate-100">${formatarGramas(compra.peso_g)}</strong> por <strong class="text-slate-100">${formatarMoeda(compra.valor_pago)}</strong> em ${formatarDataCompra(compra.data_compra)}.</p>
            <p>O peso sai do saldo, o custo médio é recalculado pelas compras que sobrarem e o valor sai de Despesas & Investimentos.</p>
            <p class="text-amber-300">Use só para corrigir um lançamento errado.</p>
        `
    });
    if (resposta !== 'confirmar') return;

    try {
        const { error } = await _supabase.rpc('excluir_compra_filamento', { p_compra_id: compra.id });
        if (error) throw error;

        await carregarFilamentos();
        renderizarHistoricoFilamento();
        notificarMudancaEstoqueFilamento();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao excluir compra', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

// ==========================================
// ⚖️ AJUSTAR ESTOQUE (FORA DE PEDIDO)
// ==========================================
// Para o que não passa pela impressora como pedido: conferir o carretel na balança, zerar um carretel
// que acabou antes do previsto e registrar material perdido. Tudo fica no histórico, com motivo.
// O dinheiro não muda (o carretel já foi pago na compra); só o saldo fica certo.
const TIPOS_AJUSTE_FILAMENTO = {
    pesagem: { icone: '⚖️', nome: 'Pesagem' },
    acabou: { icone: '🏁', nome: 'Carretel acabou' },
    perda: { icone: '💧', nome: 'Perda de material' }
};
const MOTIVOS_PERDA_FILAMENTO = ['Umidade (filamento ruim)', 'Quebrou / ressecou', 'Embolou no carretel', 'Ponta descartada na troca', 'Purga / limpeza do bico'];

function abrirAjusteFilamento(id) {
    const f = listaFilamentosGlobal.find(x => String(x.id) === String(id));
    if (!f) return;
    const saldo = Number(f.peso_restante_g || 0);
    const custoG = Number(f.custo_medio_g || 0);
    const tara = f.tara_carretel_g != null ? Number(f.tara_carretel_g) : null;

    const fundo = document.createElement('div');
    fundo.className = 'fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4';
    const campo = 'bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 focus:outline-none focus:border-indigo-500';
    const opcao = (valor, titulo, descricao, conteudo = '', desabilitada = false) => `
        <label class="block p-2.5 rounded-xl border border-slate-800 bg-slate-950/50 ${desabilitada ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:border-slate-600'} has-[:checked]:border-sky-500/70 has-[:checked]:bg-sky-500/10 transition">
            <span class="flex items-start gap-2">
                <input type="radio" name="tipo-ajuste" value="${valor}" ${desabilitada ? 'disabled' : ''} class="mt-0.5 accent-sky-500">
                <span class="min-w-0 flex-1">
                    <span class="block text-xs font-bold text-slate-100">${titulo}</span>
                    <span class="block text-[10px] text-slate-400 leading-snug">${descricao}</span>
                    ${conteudo}
                </span>
            </span>
        </label>`;

    fundo.innerHTML = `
        <form novalidate class="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl p-4 shadow-2xl space-y-3 max-h-[92vh] overflow-y-auto">
            <div class="flex justify-between items-center border-b border-slate-800 pb-2">
                <h3 class="text-sm font-bold text-white flex items-center gap-2"><span class="text-sky-300">${ICONES_FILAMENTO.ajuste}</span> Ajuste de estoque · ${escaparHtml(nomeFilamento(f))}</h3>
                <button type="button" data-fechar class="text-slate-400 hover:text-white text-lg">✕</button>
            </div>
            <p class="text-xs text-slate-300">O sistema calcula <strong class="font-mono text-slate-100">${formatarGramas(saldo)}</strong> neste filamento. O que aconteceu?</p>

            <div class="space-y-2">
                ${opcao('pesagem', '⚖️ Pesei o carretel', 'Coloque o carretel na balança e digite o que ela mostra.', `
                    <span class="mt-2 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                        <span><span class="block text-[10px] text-slate-500 mb-0.5">Peso na balança (g)</span>
                            <input type="number" id="ajuste-balanca" min="0" step="1" class="${campo} w-full font-mono"></span>
                        <span class="text-slate-500 text-xs pb-2">−</span>
                        <span><span class="block text-[10px] text-slate-500 mb-0.5">Carretel vazio (g)</span>
                            <input type="number" id="ajuste-tara" min="0" step="1" value="${tara ?? ''}" placeholder="Ex: 200" class="${campo} w-full font-mono"></span>
                    </span>
                    <span class="block text-[10px] text-slate-500 mt-1">${tara != null ? 'Peso do carretel vazio guardado da última pesagem.' : 'Não sabe? Pese um carretel vazio da mesma marca. O sistema guarda para as próximas vezes.'}</span>`)}
                ${opcao('acabou', '🏁 O carretel acabou', saldo > 0
                    ? `Zera o saldo: saem os ${formatarGramas(saldo)} que o sistema ainda calculava.`
                    : 'O saldo já está zerado ou negativo.', '', saldo <= 0)}
                ${opcao('perda', '💧 Perdi material', 'Filamento que estragou ou foi descartado sem imprimir pedido.', `
                    <span class="mt-2 grid grid-cols-[96px_1fr] gap-2">
                        <span><span class="block text-[10px] text-slate-500 mb-0.5">Gramas</span>
                            <input type="number" id="ajuste-perda" min="1" step="1" class="${campo} w-full font-mono"></span>
                        <span><span class="block text-[10px] text-slate-500 mb-0.5">Motivo</span>
                            ${seletorMotivoHtml('ajuste-motivo-perda', MOTIVOS_PERDA_FILAMENTO, { classe: campo, placeholderOutro: 'Ex: derreteu no bico' })}</span>
                    </span>`)}
            </div>

            <div id="ajuste-previa" class="text-[11px] rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 min-h-[44px]"></div>

            <div class="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button type="button" data-fechar class="px-4 py-2 rounded-lg text-xs font-semibold text-slate-400 hover:text-white">Cancelar</button>
                <button type="submit" class="bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold px-4 py-2 rounded-lg text-xs">Registrar ajuste</button>
            </div>
        </form>`;

    const form = fundo.querySelector('form');
    const $ = (sel) => fundo.querySelector(sel);
    const botao = form.querySelector('button[type="submit"]');
    const tipoEscolhido = () => fundo.querySelector('input[name="tipo-ajuste"]:checked')?.value || null;
    const marcar = (valor) => { const r = fundo.querySelector(`input[name="tipo-ajuste"][value="${valor}"]`); if (r && !r.disabled) r.checked = true; };

    // { ok, delta, novoSaldo, peso, taraG, erro }
    const calcular = () => {
        const tipo = tipoEscolhido();
        if (tipo === 'pesagem') {
            const balanca = parseFloat($('#ajuste-balanca').value);
            const taraG = $('#ajuste-tara').value === '' ? 0 : parseFloat($('#ajuste-tara').value);
            if (!(balanca >= 0) || $('#ajuste-balanca').value === '') return { ok: false, erro: 'Digite o peso que a balança mostrou.' };
            if (!(taraG >= 0)) return { ok: false, erro: 'Peso do carretel vazio inválido.' };
            const peso = balanca - taraG;
            if (peso < 0) return { ok: false, erro: 'O peso na balança ficou menor que o do carretel vazio. Confira os números.' };
            return { ok: true, delta: peso - saldo, novoSaldo: peso, peso, taraG: $('#ajuste-tara').value === '' ? null : taraG };
        }
        if (tipo === 'acabou') return { ok: saldo > 0, delta: -saldo, novoSaldo: 0 };
        if (tipo === 'perda') {
            const g = parseFloat($('#ajuste-perda').value);
            if (!(g > 0)) return { ok: false, erro: 'Digite quantos gramas foram perdidos.' };
            return { ok: true, delta: -g, novoSaldo: saldo - g, peso: g };
        }
        return { ok: false, erro: 'Escolha uma das opções acima.' };
    };

    const atualizarPrevia = () => {
        const r = calcular();
        botao.disabled = !r.ok;
        const el = $('#ajuste-previa');
        if (!r.ok) {
            el.innerHTML = `<span class="text-slate-500">${r.erro || ''}</span>`;
            return;
        }
        const custo = Math.abs(r.delta) * custoG;
        const cor = r.delta < 0 ? 'text-amber-300' : r.delta > 0 ? 'text-emerald-300' : 'text-slate-300';
        const diferenca = r.delta === 0
            ? '<span class="text-emerald-300 font-semibold">Bateu certinho com o sistema.</span> Fica registrado como conferência.'
            : `Diferença: <strong class="font-mono ${cor}">${r.delta > 0 ? '+' : '−'}${formatarGramas(Math.abs(r.delta))}</strong>${custoG > 0 ? ` <span class="text-slate-500">(${formatarMoeda(custo)})</span>` : ''}`;
        el.innerHTML = `
            <p>${diferenca}</p>
            <p class="text-slate-400 mt-0.5">O saldo passa de <span class="font-mono">${formatarGramas(saldo)}</span> para <strong class="font-mono text-slate-100">${formatarGramas(r.novoSaldo)}</strong>.</p>
            ${r.delta > 0 ? '<p class="text-[10px] text-slate-500 mt-0.5">Sobrou mais do que o sistema calculava: os pedidos gastaram menos do que o fatiador estimou.</p>' : ''}
            ${r.novoSaldo < 0 ? '<p class="text-[10px] text-red-300 mt-0.5">O saldo fica negativo: há pedidos esperando mais filamento do que existe.</p>' : ''}`;
    };

    const fechar = () => { fundo.remove(); document.removeEventListener('keydown', aoTeclar); };
    const aoTeclar = (e) => { if (e.key === 'Escape') fechar(); };
    document.addEventListener('keydown', aoTeclar);
    fundo.addEventListener('click', (e) => { if (e.target === fundo || e.target.closest('[data-fechar]')) fechar(); });
    fundo.querySelectorAll('input[name="tipo-ajuste"]').forEach(r => r.addEventListener('change', atualizarPrevia));
    // Digitar num campo já escolhe a opção dele
    [['#ajuste-balanca', 'pesagem'], ['#ajuste-tara', 'pesagem'], ['#ajuste-perda', 'perda'], ['#ajuste-motivo-perda', 'perda'], ['#ajuste-motivo-perda-outro', 'perda']].forEach(([sel, valor]) => {
        const input = $(sel);
        ['input', 'focus', 'change'].forEach(ev => input.addEventListener(ev, () => { marcar(valor); atualizarPrevia(); }));
    });
    ligarSeletorMotivo(fundo, 'ajuste-motivo-perda');

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const r = calcular();
        if (!r.ok) { atualizarPrevia(); return; }
        const tipo = tipoEscolhido();
        botao.disabled = true;
        try {
            const { error } = await _supabase.rpc('ajustar_estoque_filamento', {
                p_filamento_id: f.id,
                p_tipo: tipo,
                p_peso_g: tipo === 'acabou' ? null : Math.round(r.peso * 100) / 100,
                p_motivo: tipo === 'perda' ? valorSeletorMotivo(fundo, 'ajuste-motivo-perda') : null,
                p_tara_g: tipo === 'pesagem' ? r.taraG : null
            });
            if (error) throw error;
            fechar();
            await carregarFilamentos();
            if (filamentoHistoricoAbertoId !== null) renderizarHistoricoFilamento();
            notificarMudancaEstoqueFilamento();
        } catch (err) {
            botao.disabled = false;
            dialogoAviso({ titulo: 'Erro ao registrar ajuste', tipo: 'erro', mensagem: escaparHtml(err.message) });
        }
    });

    document.body.appendChild(fundo);
    marcar('pesagem');
    atualizarPrevia();
    $('#ajuste-balanca').focus();
}

async function desfazerAjusteFilamento(ajusteId) {
    const a = listaAjustesFilamentoGlobal.find(x => String(x.id) === String(ajusteId));
    if (!a) return;
    const tipo = TIPOS_AJUSTE_FILAMENTO[a.tipo] || { nome: 'Ajuste' };
    const delta = Number(a.delta_g || 0);

    const resposta = await dialogoConfirmar({
        titulo: 'Desfazer este ajuste?',
        tipo: 'perigo',
        icone: '↩️',
        confirmar: 'Desfazer',
        mensagem: `
            <p>${tipo.nome} de ${formatarDataCompra(a.data)}: <strong class="text-slate-100">${delta > 0 ? '+' : delta < 0 ? '−' : ''}${formatarGramas(Math.abs(delta))}</strong>.</p>
            <p>O saldo volta ${delta === 0 ? 'como está (não houve diferença)' : `${delta > 0 ? '−' : '+'}${formatarGramas(Math.abs(delta))}`} e o registro sai do histórico. Use só para corrigir um lançamento errado.</p>`
    });
    if (resposta !== 'confirmar') return;

    try {
        const { error } = await _supabase.rpc('excluir_ajuste_filamento', { p_ajuste_id: a.id });
        if (error) throw error;
        await carregarFilamentos();
        renderizarHistoricoFilamento();
        notificarMudancaEstoqueFilamento();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao desfazer ajuste', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

window.abrirAjusteFilamento = abrirAjusteFilamento;
window.desfazerAjusteFilamento = desfazerAjusteFilamento;

window.abrirModalEditarFilamento = abrirModalEditarFilamento;
window.fecharModalEditarFilamento = fecharModalEditarFilamento;
window.salvarEdicaoFilamento = salvarEdicaoFilamento;

// A carga inicial é feita por exibirApp() (auth.js), depois que a sessão é confirmada
