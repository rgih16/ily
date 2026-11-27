// assets/js/modules/financeiro.js
//
// Aba "Financeiro": uma tela só para controlar tudo que entra e sai da empresa.
// - Cartões: Vendas do mês, Entrou (+ a receber), Saiu (+ a pagar) e Saldo (entrou − saiu).
//   Clicar num cartão abre um pop-up com os lançamentos que formam aquele número.
// - Extrato: tudo junto, por data. Vendas vêm dos pedidos; filamento do Estoque; impressora das Impressoras;
//   o resto é lançado aqui (+ Saída: despesa ou investimento; + Entrada: aporte, empréstimo...).
// - Pendências: cartões A receber (botão Recebi) e A pagar (botão Paguei). Pendências de meses passados aparecem no mês atual.
// - Gráficos: Saúde do ano (entrou × saiu por mês, saldo acumulado e previsão), para onde foi o dinheiro e vendas por canal.
// - O extrato completo do mês fica no pop-up do cartão Saldo.
//
// Tabelas: despesas (saídas), entradas (entradas manuais), custos_fixos (contas que repetem todo mês), pedidos.
// Depende de financas.js (financeiroDoPedido, parcelasDoPedido, moedaBR...), despesas.js (custos fixos)
// e dialogo.js (pop-ups e bloco de forma de pagamento).

const CATEGORIAS_ENTRADA = ['Aporte do dono', 'Empréstimo', 'Venda fora do sistema', 'Reembolso', 'Outros'];
const OPCAO_OUTRA_CATEGORIA = '__outra__';

let extratoFinanceiro = [];          // linhas do extrato do mês (e pendências antigas)
let pedidosDoMesFinanceiro = [];     // pedidos feitos no período (pop-up do cartão Vendas e gráficos do negócio)
let despesasOperacionaisFin = [];    // despesas do período pela data, sem investimentos (ponto de equilíbrio, de cada R$ 100)
let filtroExtratoFinanceiro = 'tudo';
let categoriasUsadasSaida = [];
let categoriasUsadasEntrada = [];
let lancamentoEmEdicao = null;       // { tipo: 'saida' | 'entrada', registro }
let naturezaLancamento = 'despesa';

const somarValores = (lista, campo = 'valor') => lista.reduce((acc, x) => acc + Number(x[campo] || 0), 0);
const diaMes = (iso) => iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : '-';
const dataISO = (valor) => String(valor || '').slice(0, 10);

// ==========================================
// FILTRO PRINCIPAL DA TELA: ano + meses escolhidos (um ou vários) + atalhos
// Vale para os cartões do período, os gráficos e os pop-ups. As pendências (A receber / A pagar) são sempre de HOJE.
// ==========================================
const NOMES_MESES_FIN = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const filtroFin = { ano: null, meses: new Set() };

function iniciarFiltroFinanceiro() {
    if (filtroFin.ano) return;
    const hoje = hojeISO();
    filtroFin.ano = hoje.slice(0, 4);
    filtroFin.meses = new Set([Number(hoje.slice(5, 7)) - 1]);
}

// 'AAAA-MM' de cada mês escolhido, em ordem
function mesesSelecionadosFin() {
    return [...filtroFin.meses].sort((a, b) => a - b).map(i => `${filtroFin.ano}-${String(i + 1).padStart(2, '0')}`);
}

// Mês de referência (o último escolhido): data padrão dos lançamentos e do custo fixo
function mesFinanceiro() {
    iniciarFiltroFinanceiro();
    const meses = mesesSelecionadosFin();
    return meses[meses.length - 1];
}

// Texto do período: "novembro de 2026" · "out + nov/26" · "ago → nov/26" · "2026 inteiro"
function rotuloPeriodoFin() {
    const idx = [...filtroFin.meses].sort((a, b) => a - b);
    const ano2 = String(filtroFin.ano).slice(2);
    if (idx.length === 1) return new Date(Number(filtroFin.ano), idx[0], 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    if (idx.length === 12) return `${filtroFin.ano} inteiro`;
    const seguidos = idx.every((v, k) => k === 0 || v === idx[k - 1] + 1);
    if (seguidos && idx.length >= 3) return `${NOMES_MESES_FIN[idx[0]]} → ${NOMES_MESES_FIN[idx[idx.length - 1]]}/${ano2}`;
    return `${idx.map(i => NOMES_MESES_FIN[i]).join(' + ')}/${ano2}`;
}

function renderizarFiltroFinanceiro() {
    const elAno = document.getElementById('fin-filtro-ano');
    if (elAno) elAno.textContent = filtroFin.ano;
    const mesAtual = hojeISO().slice(0, 7);
    const elMeses = document.getElementById('fin-filtro-meses');
    if (elMeses) {
        elMeses.innerHTML = NOMES_MESES_FIN.map((nome, i) => {
            const mes = `${filtroFin.ano}-${String(i + 1).padStart(2, '0')}`;
            const ativo = filtroFin.meses.has(i);
            const atual = mes === mesAtual;
            const futuro = mes > mesAtual;
            return `<button type="button" onclick="alternarMesFinanceiro(${i})" title="${atual ? 'Mês atual' : futuro ? 'Mês futuro (previsão)' : ''}"
                class="relative h-7 px-2 rounded-lg text-[11px] font-semibold transition ${ativo ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-100'} ${futuro && !ativo ? 'italic' : ''}">${nome}${atual ? `<span class="absolute left-1/2 -translate-x-1/2 bottom-0.5 w-1 h-1 rounded-full ${ativo ? 'bg-white' : 'bg-indigo-400'}"></span>` : ''}</button>`;
        }).join('');
    }
    const elRotulo = document.getElementById('fin-rotulo-periodo');
    if (elRotulo) elRotulo.textContent = rotuloPeriodoFin();
    // Campo escondido usado por quem precisa de "um mês" (datas padrão dos pop-ups)
    const input = document.getElementById('filtro-financeiro-mes');
    if (input) input.value = mesFinanceiro();
}

function alternarMesFinanceiro(i) {
    if (filtroFin.meses.has(i)) {
        if (filtroFin.meses.size > 1) filtroFin.meses.delete(i); // pelo menos um mês fica marcado
    } else {
        filtroFin.meses.add(i);
    }
    carregarFinanceiro();
}

function mudarAnoFinanceiro(delta) {
    filtroFin.ano = String(Number(filtroFin.ano) + delta);
    carregarFinanceiro();
}

function atalhoFinanceiro(tipo) {
    const hoje = hojeISO();
    const idxAtual = Number(hoje.slice(5, 7)) - 1;
    filtroFin.ano = hoje.slice(0, 4);
    if (tipo === 'mes') filtroFin.meses = new Set([idxAtual]);
    else if (tipo === 'tres') filtroFin.meses = new Set([idxAtual - 2, idxAtual - 1, idxAtual].filter(i => i >= 0));
    else filtroFin.meses = new Set(NOMES_MESES_FIN.map((_, i) => i));
    carregarFinanceiro();
}

// Compatibilidade: setas antigas de mês
function mudarMesFinanceiro(delta) {
    const [a, m] = mesFinanceiro().split('-').map(Number);
    const d = new Date(a, m - 1 + delta, 1);
    filtroFin.ano = String(d.getFullYear());
    filtroFin.meses = new Set([d.getMonth()]);
    carregarFinanceiro();
}

async function inicializarFinanceiro() {
    iniciarFiltroFinanceiro();
    await carregarConfigFinanceira();
    if (typeof carregarCustosFixos === 'function') await carregarCustosFixos();
    await carregarFinanceiro();
}

// Chamado pelas outras abas depois de qualquer mudança que mexe em dinheiro
function carregarDadosFinanceiros() {
    if (document.getElementById('aba-financeiro')?.classList.contains('hidden')) return;
    return carregarFinanceiro();
}

// ==========================================
// CARGA: movimentos do período escolhido + pendências de hoje
// ==========================================
// - Movimentos (recebido / pago): só os que aconteceram nos meses escolhidos.
// - Pendências (a receber / a pagar): sempre as de HOJE, ou seja, o que vence até o fim do mês atual,
//   inclusive atrasadas. Não seguem o filtro: são a lista do que fazer agora.
async function carregarFinanceiro() {
    iniciarFiltroFinanceiro();
    renderizarFiltroFinanceiro();
    const meses = mesesSelecionadosFin();
    const inicio = `${meses[0]}-01`;
    const fim = ultimoDiaDoMes(meses[meses.length - 1]);
    const hoje = hojeISO();
    const mesAtual = hoje.slice(0, 7);
    const inicioMesAtual = `${mesAtual}-01`;
    const fimMesAtual = ultimoDiaDoMes(mesAtual);
    const client = obterSupabaseClient();
    if (!client) return;

    try {
        // Contas fixas entram como lançamento (idempotente): meses escolhidos e o mês atual (pendências)
        await Promise.all([...new Set([...meses, mesAtual])].map(m => client.rpc('gerar_lancamentos_custos_fixos', { p_mes: `${m}-01` })));

        if (typeof carregarImpressoras === 'function' && (typeof listaImpressorasGlobal === 'undefined' || listaImpressorasGlobal.length === 0)) {
            await carregarImpressoras();
        }

        const [
            { data: pedidos, error: errPedidos },
            { data: filamentos },
            { data: despesasPagas, error: errD1 },
            { data: despesasPendentes, error: errD2 },
            { data: entradasRecebidas, error: errE1 },
            { data: entradasPendentes, error: errE2 },
            { data: categoriasSaida },
            { data: categoriasEntrada },
            { data: despesasDoPeriodo }
        ] = await Promise.all([
            client.from('pedidos').select('*'),
            client.from('filamentos').select('*'),
            client.from('despesas').select('*').eq('pago', true).gte('data_pagamento', inicio).lte('data_pagamento', fim),
            client.from('despesas').select('*').eq('pago', false).lte('data', fimMesAtual),
            client.from('entradas').select('*').eq('recebido', true).gte('data_recebimento', inicio).lte('data_recebimento', fim),
            client.from('entradas').select('*').eq('recebido', false).lte('data', fimMesAtual),
            client.from('despesas').select('categoria'),
            client.from('entradas').select('categoria'),
            // Despesas pela data (competência), para o ponto de equilíbrio e o "de cada R$ 100"
            client.from('despesas').select('*').gte('data', inicio).lte('data', fim)
        ]);
        if (errPedidos) throw errPedidos;
        if (errD1 || errD2) throw (errD1 || errD2);
        if (errE1 || errE2) console.warn('Aviso entradas manuais:', (errE1 || errE2).message);

        categoriasUsadasSaida = [...new Set((categoriasSaida || []).map(c => c.categoria).filter(Boolean))];
        categoriasUsadasEntrada = [...new Set((categoriasEntrada || []).map(c => c.categoria).filter(Boolean))];

        const listaFilamentos = filamentos || [];
        const vendas = (pedidos || []).filter(p => !['brinde', 'teste', 'estoque'].includes(p.tipo));
        const noPeriodo = (iso) => meses.includes(String(iso).slice(0, 7));
        const linhas = [];
        const pedidosDoPeriodo = [];

        // ---------- PEDIDOS ----------
        vendas.forEach(p => {
            const fin = financeiroDoPedido(p, listaFilamentos);
            const titulo = typeof tituloDoPedido === 'function' ? tituloDoPedido(p, false) : `Pedido ${p.id}`;
            const canal = normalizarCanal(p.origem);
            const descricao = titulo; // só o número do pedido (sem o nome do cliente) em todo o Financeiro
            const dataPedido = dataISO(p.data_pedido || p.created_at);
            const liquido = Math.round((fin.bruto - fin.taxa) * 100) / 100;
            const recebido = p.status_pagamento === 'Pago'; // marcado no Financeiro
            const mesAMes = pedidoRecebeMesAMes(p);
            const parcelas = mesAMes ? parcelasDoPedido(p, listaFilamentos) : [];
            const dataReceb = dataISO(p.data_pagamento || p.data_pedido || p.created_at);
            const taxaTexto = fin.taxa > 0 ? `venda de ${moedaBR(fin.bruto)} − ${moedaBR(fin.taxa)} de taxa` : '';

            // Pedidos feitos no período (cartão Vendas)
            if (noPeriodo(dataPedido)) {
                let comoRecebe;
                if (mesAMes) comoRecebe = `${parcelas.length}× no crédito: ${parcelas.map(pc => `${moedaBR(pc.valor)} em ${diaMes(pc.data)}`).join(', ')}`;
                else if (recebido) comoRecebe = `${moedaBR(liquido)} caiu na conta em ${diaMes(dataReceb)}`;
                else comoRecebe = `ainda não recebido · vai cair ${moedaBR(liquido)}`;
                if (!mesAMes && fin.taxa > 0.004) comoRecebe += ` (− ${moedaBR(fin.taxa)} de comissão)`;
                const qtd = parseInt(p.quantidade_unidades || p.quantidade || 1, 10) || 1;
                pedidosDoPeriodo.push({ data: dataPedido, descricao, canal, valor: fin.bruto, grupo: grupoDe(p), recebido: recebido && !mesAMes, mesAMes, etapa: p.status || 'Novo Pedido', comoRecebe, pedidoId: p.id,
                    // Prazo de entrega (envio) e a situação dele, igual ao card do Kanban
                    prazo: p.prazo_envio ? String(p.prazo_envio).slice(0, 10) : null,
                    situacaoPrazo: typeof situacaoPrazoPedido === 'function' ? situacaoPrazoPedido(p) : null,
                    // Para os gráficos do negócio (top produtos, de cada R$ 100, ponto de equilíbrio, canais)
                    produto: (p.produto && String(p.produto).trim()) || 'Produto sem nome', qtd,
                    taxa: fin.taxa, imposto: fin.imposto, filamento: fin.filamento, maquina: fin.maquina, frete: fin.frete, trabalho: fin.trabalho || 0,
                    liquido, lucro: fin.lucro });
            }

            // Crédito mês a mês: parcela que já caiu = movimento no mês dela; a que vence até o fim do mês atual = pendência
            if (mesAMes) {
                parcelas.forEach(pc => {
                    const base = { fonte: 'pedido', parcela: true, sentido: 'entrada', data: pc.data, descricao: `${descricao} · parcela ${pc.numero}/${pc.total}`,
                        canal, valor: pc.valor, bruto: pc.valor, taxa: 0, pedidoId: p.id, etapa: p.status || 'Novo Pedido', detalhe: `venda de ${diaMes(dataPedido)}/${dataPedido.slice(2, 4)}` };
                    if (pc.data <= hoje && noPeriodo(pc.data)) linhas.push({ ...base, situacao: 'recebido' });
                    else if (pc.data > hoje && pc.data <= fimMesAtual) linhas.push({ ...base, situacao: 'a_receber' });
                });
                return;
            }

            if (recebido) {
                if (!noPeriodo(dataReceb)) return;
                linhas.push({ fonte: 'pedido', sentido: 'entrada', data: dataReceb, descricao, canal, valor: liquido,
                    situacao: 'recebido', pedidoId: p.id, grupoPedido: grupoMultiplo(p), detalhe: taxaTexto });
                // Frete pago pelo vendedor sai da conta junto com a venda
                if (fin.frete > 0) {
                    linhas.push({ fonte: 'frete', sentido: 'saida', data: dataReceb, descricao: `Frete · ${titulo}`,
                        valor: fin.frete, situacao: 'pago', pedidoId: p.id });
                }
            } else {
                linhas.push({ fonte: 'pedido', sentido: 'entrada', data: dataPedido, descricao, canal, valor: liquido,
                    situacao: 'a_receber', grupo: p.status === 'Concluído' ? 'concluido' : 'andamento', etapa: p.status,
                    caiEm: previsaoRepasseFin(p).data, caiEmExata: previsaoRepasseFin(p).exata,
                    grupoPedido: grupoMultiplo(p), status: p.status,
                    atrasado: p.status === 'Concluído' && dataPedido < inicioMesAtual, pedidoId: p.id, bruto: fin.bruto, taxa: fin.taxa, qtd: parseInt(p.quantidade_unidades || p.quantidade || 1, 10) || 1, detalhe: taxaTexto ? `${taxaTexto} (estimado)` : '' });
            }
        });

        // Frete de brinde: dinheiro que saiu, na data do envio
        (pedidos || []).filter(p => p.tipo === 'brinde' && Number(p.frete_pago) > 0 && noPeriodo(dataISO(p.data_envio || p.data_pedido))).forEach(p => {
            linhas.push({ fonte: 'frete', sentido: 'saida', data: dataISO(p.data_envio || p.data_pedido),
                descricao: `Frete · ${typeof tituloDoPedido === 'function' ? tituloDoPedido(p, false) : 'Brinde'}`,
                valor: Number(p.frete_pago), situacao: 'pago', pedidoId: p.id });
        });

        // ---------- SAÍDAS ----------
        (despesasPagas || []).forEach(d => {
            if (!(Number(d.valor) > 0) || !noPeriodo(dataISO(d.data_pagamento))) return; // conta fixa cancelada / mês fora da seleção
            linhas.push({ fonte: 'despesa', sentido: 'saida', data: dataISO(d.data_pagamento || d.data), descricao: d.descricao,
                categoria: d.categoria, valor: Number(d.valor), situacao: 'pago', registro: d });
        });
        (despesasPendentes || []).forEach(d => {
            if (!(Number(d.valor) > 0)) return;
            const data = dataISO(d.data);
            linhas.push({ fonte: 'despesa', sentido: 'saida', data, descricao: d.descricao, categoria: d.categoria, valor: Number(d.valor),
                situacao: 'a_pagar', atrasado: data < hoje, registro: d });
        });

        // ---------- ENTRADAS MANUAIS ----------
        (entradasRecebidas || []).forEach(e => {
            if (!noPeriodo(dataISO(e.data_recebimento))) return;
            linhas.push({ fonte: 'entrada', sentido: 'entrada', data: dataISO(e.data_recebimento || e.data), descricao: e.descricao,
                categoria: e.categoria, valor: Number(e.valor), situacao: 'recebido', registro: e });
        });
        (entradasPendentes || []).forEach(e => {
            const data = dataISO(e.data);
            linhas.push({ fonte: 'entrada', sentido: 'entrada', data, descricao: e.descricao, categoria: e.categoria,
                valor: Number(e.valor), situacao: 'a_receber', atrasado: data < hoje, registro: e });
        });

        // Despesas do dia a dia do período (sem investimentos e sem compra de filamento, que vira custo quando é usado)
        despesasOperacionaisFin = (despesasDoPeriodo || []).filter(d => Number(d.valor) > 0 && noPeriodo(dataISO(d.data))
            && d.categoria !== CATEGORIA_INVESTIMENTO && d.categoria !== CATEGORIA_FILAMENTO);
        extratoFinanceiro = juntarItensDoPedidoFin(linhas).sort((a, b) => b.data.localeCompare(a.data));
        pedidosDoMesFinanceiro = pedidosDoPeriodo.sort((a, b) => b.data.localeCompare(a.data));
        renderizarCartoesFinanceiro();
        // Pop-up aberto (ex.: depois de "Paguei"): redesenha com os dados novos
        const detalhe = document.getElementById('modal-detalhe-financeiro');
        if (detalhe && !detalhe.classList.contains('hidden') && cartaoDetalheAberto) abrirDetalheCartaoFinanceiro(cartaoDetalheAberto, opcoesDetalheAberto);
        await carregarGraficoAnoFinanceiro(pedidos, listaFilamentos);
    } catch (err) {
        console.error('Erro ao carregar o Financeiro:', err.message || err);
    }
}

// ==========================================
// CARTÕES
// ==========================================
// Período escolhido é só o mês atual? (só então faz sentido o "previsto no fim do mês")
const periodoEhMesAtualFin = () => { const m = mesesSelecionadosFin(); return m.length === 1 && m[0] === hojeISO().slice(0, 7); };

function totaisFinanceiro() {
    const de = (sentido, situacao) => extratoFinanceiro.filter(l => l.sentido === sentido && l.situacao === situacao);
    const entrou = somarValores(de('entrada', 'recebido'));
    const saiu = somarValores(de('saida', 'pago'));
    const aReceber = somarValores(de('entrada', 'a_receber'));
    const aPagar = somarValores(de('saida', 'a_pagar'));
    return { entrou, saiu, aReceber, aPagar, saldo: entrou - saiu, previsto: entrou - saiu + aReceber - aPagar,
        vendas: somarValores(pedidosDoMesFinanceiro), qtdPedidos: contarPedidosFin(pedidosDoMesFinanceiro) };
}

// Lucro do período: vendas − custos dessas vendas (taxas, imposto, filamento, máquina, frete...) − despesas
// do período. É o mesmo "Sobrou" do ponto de equilíbrio e o lucro do "De cada R$ 100"
function lucroDoPeriodoFin() {
    const vendas = somarValores(pedidosDoMesFinanceiro);
    const lucroVendas = pedidosDoMesFinanceiro.reduce((acc, p) => acc + (p.lucro || 0), 0);
    const despesas = somarValores(despesasOperacionaisFin);
    return { vendas, custos: vendas - lucroVendas, despesas, lucro: lucroVendas - despesas };
}

function renderizarFaixaLucroFinanceiro() {
    const el = document.getElementById('fin-faixa-lucro');
    if (!el) return;
    const l = lucroDoPeriodoFin();
    const positivo = l.lucro >= 0;
    const de100 = l.vendas > 0 ? Math.round((l.lucro / l.vendas) * 100) : null;
    const cor = positivo
        ? { fundo: 'bg-emerald-950/30 border-emerald-800/50', texto: 'text-emerald-300', linha: 'border-emerald-800/50' }
        : { fundo: 'bg-red-950/30 border-red-800/50', texto: 'text-red-300', linha: 'border-red-800/50' };
    const linha = (rotulo, valor, extra = '') => `<span class="text-slate-400">${rotulo}</span><span class="font-mono text-right text-slate-200 ${extra}">${valor}</span>`;
    el.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-4 rounded-2xl border ${cor.fundo} px-5 py-3.5 shadow-lg">
            <div>
                <div class="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide ${cor.texto}">Seu ${positivo ? 'lucro' : 'prejuízo'} em ${escaparHtml(rotuloPeriodoFin())}${iconeInfoHtml('<strong class="text-slate-100">Lucro</strong> = o que as vendas do período deixaram depois de todos os custos delas (taxas, imposto, filamento, máquina, frete) e das despesas do período (aluguel, internet, embalagem...).<br><br>É diferente do <strong class="text-slate-100">Saldo do caixa</strong>: uma venda que a plataforma ainda não pagou já conta no lucro, e uma compra de filamento para vários meses não entra inteira no lucro de um mês só.')}</div>
                <div class="text-2xl font-black font-mono ${cor.texto} mt-0.5">${moedaBR(Math.abs(l.lucro))}</div>
                <div class="text-[11px] text-slate-400 mt-0.5">${de100 === null ? 'nenhuma venda no período' : positivo ? `sobram R$ ${de100} de cada R$ 100 vendidos` : `faltaram R$ ${Math.abs(de100)} a cada R$ 100 vendidos`}</div>
            </div>
            <div class="grid grid-cols-[auto_auto] gap-x-6 gap-y-0.5 text-[11px] border-l ${cor.linha} pl-5">
                ${linha('Vendas do período', moedaBR(l.vendas))}
                ${linha('− custos das vendas', moedaBR(l.custos))}
                ${linha('− despesas do período', moedaBR(l.despesas))}
                <span class="font-bold ${cor.texto} border-t ${cor.linha} pt-0.5">= ${positivo ? 'Lucro' : 'Prejuízo'}</span><span class="font-mono font-bold text-right ${cor.texto} border-t ${cor.linha} pt-0.5">${moedaBR(l.lucro)}</span>
            </div>
        </div>`;
}

function renderizarCartoesFinanceiro() {
    renderizarFaixaLucroFinanceiro();
    const t = totaisFinanceiro();
    const setHtml = (id, h) => { const el = document.getElementById(id); if (el) el.innerHTML = h; };
    const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
    const hoje = hojeISO();

    // Período escolhido
    setHtml('fin-rotulo-periodo-cartoes', `📅 ${escaparHtml(rotuloPeriodoFin())}`);
    setHtml('fin-card-vendas', moedaBR(t.vendas));
    // Vendas = valor dos pedidos, o mesmo que aparece no cartão do pedido na Gestão de Pedidos
    // Embaixo: "Líquido: R$ X (comissões: R$ Y)" — o que as vendas rendem sem as comissões das plataformas / maquininha
    const comissoes = pedidosDoMesFinanceiro.reduce((acc, p) => acc + (p.taxa || 0), 0);
    setHtml('fin-card-vendas-sub', !t.qtdPedidos ? 'nenhum pedido'
        : comissoes > 0.004
            ? `<span class="text-emerald-400 font-semibold">Líquido: ${moedaBR(t.vendas - comissoes)}</span> (comissões: ${moedaBR(comissoes)})`
            : 'sem comissões');
    // Produtos vendidos (peças e quantos produtos diferentes) e ticket médio (valor médio de cada pedido) do período
    const unidades = pedidosDoMesFinanceiro.reduce((acc, p) => acc + (p.qtd || 1), 0);
    const qtdProdutos = new Set(pedidosDoMesFinanceiro.map(p => p.produto)).size;
    setHtml('fin-card-produtos', `${unidades} peça${unidades === 1 ? '' : 's'}`);
    setHtml('fin-card-produtos-sub', unidades ? `${qtdProdutos} produto${qtdProdutos === 1 ? '' : 's'} diferente${qtdProdutos === 1 ? '' : 's'}` : 'nenhuma venda');
    setHtml('fin-card-ticket', moedaBR(t.qtdPedidos ? t.vendas / t.qtdPedidos : 0));
    setHtml('fin-card-ticket-sub', t.qtdPedidos ? `por pedido · ${t.qtdPedidos} pedido${t.qtdPedidos === 1 ? '' : 's'}` : 'sem pedidos');
    const entrou = extratoFinanceiro.filter(l => l.sentido === 'entrada' && l.situacao === 'recebido');
    const qtdVendas = entrou.filter(l => l.fonte === 'pedido').length;
    const qtdOutras = entrou.length - qtdVendas;
    setHtml('fin-card-entrou', moedaBR(t.entrou));
    setHtml('fin-card-entrou-sub', entrou.length ? `${plural(qtdVendas, 'venda', 'vendas')}${qtdOutras ? ` + ${plural(qtdOutras, 'outra entrada', 'outras entradas')}` : ''}` : 'nada entrou');
    const saiu = extratoFinanceiro.filter(l => l.sentido === 'saida' && l.situacao === 'pago');
    setHtml('fin-card-saiu', moedaBR(t.saiu));
    setHtml('fin-card-saiu-sub', saiu.length ? plural(saiu.length, 'pagamento', 'pagamentos') : 'nada pago');
    const elSaldo = document.getElementById('fin-card-saldo');
    if (elSaldo) { elSaldo.textContent = moedaBR(t.saldo); elSaldo.className = `block text-xl font-black font-mono mt-1 ${t.saldo >= 0 ? 'text-white' : 'text-red-400'}`; }
    // Embaixo só a previsão ("Previsto: R$ X"); a fórmula e a explicação ficam no ⓘ do título
    setHtml('fin-card-saldo-sub', !periodoEhMesAtualFin() || (t.aReceber === 0 && t.aPagar === 0)
        ? ''
        : `Previsto: <span class="font-semibold ${t.previsto >= 0 ? 'text-slate-200' : 'text-red-300'}">${moedaBR(t.previsto)}</span>`);
    setHtml('fin-titulo-saldo',`Saldo do caixa${iconeInfoHtml('<strong class="text-slate-100">Saldo do caixa</strong> = o dinheiro que entrou − o que saiu da conta no período. Não é o lucro: compra de filamento, venda que ainda não caiu e equipamento mexem no caixa em outros meses.<br><br><strong class="text-slate-100">Previsto</strong> = como o saldo fica se tudo que está a receber e a pagar for quitado até o fim do mês. Só aparece com o mês atual escolhido.', { lado: 'direita' })}`);

    // Pendências: sempre de hoje. Título com ⓘ; os cartões são só de leitura (a seta abre o pop-up para agir)
    setHtml('fin-rotulo-pendencias', `Pendências${iconeInfoHtml(`Pendências atuais (hoje, ${diaMes(hoje)}). <strong class="text-slate-100">Não seguem o filtro de meses</strong>: mostram o que vence até o fim do mês atual, inclusive o que está atrasado.<br><br>Para marcar Recebi ou Paguei, clique no cartão.`)}`);
    const MAX_NA_LISTA = 3;
    // Uma linha só de leitura: descrição, situação curta e valor
    // Três colunas do mesmo tamanho: descrição | situação | valor
    const linhaPendencia = (l, situacao, corSituacao) => `
        <span class="grid grid-cols-3 items-center gap-2 text-[11px]">
            <span class="min-w-0 truncate text-slate-200">${escaparHtml(l.descricao)}</span>
            <span class="min-w-0 truncate text-center ${corSituacao}">${situacao}</span>
            <span class="font-mono font-semibold text-slate-100 text-right">${moedaBR(l.valor)}</span>
        </span>`;
    const maisOutros = (n) => (n > 0 ? `<span class="block text-[11px] text-slate-500">+ ${n} ${n === 1 ? 'outro' : 'outros'}</span>` : '');

    // A receber: concluídos esperando pagamento primeiro (é onde se cobra), depois em andamento, depois parcelas e entradas
    const aReceber = extratoFinanceiro.filter(l => l.situacao === 'a_receber');
    const ordemReceber = (l) => (l.grupo === 'concluido' ? 0 : l.grupo === 'andamento' ? 1 : 2);
    const listaReceber = [...aReceber].sort((a, b) => ordemReceber(a) - ordemReceber(b) || a.data.localeCompare(b.data));
    setHtml('fin-card-areceber', moedaBR(t.aReceber));
    // Embaixo do valor: só a quantidade de pendências
    setHtml('fin-card-areceber-sub', !aReceber.length ? 'nada pendente' : plural(aReceber.length, 'pendência', 'pendências'));
    setHtml('fin-lista-areceber', !listaReceber.length
        ? '<span class="block text-[11px] text-slate-500">Nada a receber.</span>'
        : listaReceber.slice(0, MAX_NA_LISTA).map(l => {
            if (l.grupo === 'concluido') return linhaPendencia(l, `concluído · ${diaMes(l.data)}`, 'text-emerald-300');
            if (l.grupo === 'andamento') return linhaPendencia(l, String(l.etapa || 'em andamento').toLowerCase(), 'text-slate-400');
            if (l.parcela) return l.etapa === 'Concluído' ? linhaPendencia(l, `concluído · ${diaMes(l.data)}`, 'text-emerald-300') : linhaPendencia(l, String(l.etapa || 'a receber').toLowerCase(), 'text-slate-400');
            return linhaPendencia(l, `${l.parcela ? 'parcela' : 'entrada'} · ${diaMes(l.data)}`, 'text-slate-400');
        }).join('') + maisOutros(listaReceber.length - MAX_NA_LISTA));

    // A pagar: vencidas primeiro, depois as próximas a vencer
    const aPagar = extratoFinanceiro.filter(l => l.situacao === 'a_pagar')
        .sort((a, b) => (b.atrasado ? 1 : 0) - (a.atrasado ? 1 : 0) || a.data.localeCompare(b.data));
    setHtml('fin-card-apagar', moedaBR(t.aPagar));
    const qtdVencidas = aPagar.filter(l => l.atrasado).length;
    setHtml('fin-card-apagar-sub', !aPagar.length ? 'nada pendente'
        : qtdVencidas ? `<span class="text-red-300 font-semibold">${plural(qtdVencidas, 'vencida', 'vencidas')}</span>${aPagar.length > qtdVencidas ? ` · ${aPagar.length - qtdVencidas} a vencer` : ''}`
            : plural(aPagar.length, 'conta a vencer', 'contas a vencer'));
    setHtml('fin-lista-apagar', !aPagar.length
        ? '<span class="block text-[11px] text-slate-500">Nada a pagar.</span>'
        : aPagar.slice(0, MAX_NA_LISTA).map(l => linhaPendencia(l, l.atrasado ? `venceu ${diaMes(l.data)}` : `vence ${diaMes(l.data)}`, l.atrasado ? 'text-red-300' : 'text-rose-300/90')).join('')
            + maisOutros(aPagar.length - MAX_NA_LISTA));

    // Resumo do botão "Fixos"
    const elFixos = document.getElementById('resumo-fixos-financeiro');
    if (elFixos && typeof listaCustosFixosGlobal !== 'undefined') {
        const mesAtual = hoje.slice(0, 7);
        const ativos = listaCustosFixosGlobal.filter(c => !(c.fim && String(c.fim).slice(0, 7) < mesAtual));
        elFixos.textContent = ativos.length ? `${ativos.length} · ${moedaBR(somarValores(ativos))}/mês` : '';
    }

    renderizarGraficosDoMes();
}

// ==========================================
// GRÁFICOS DO PERÍODO (Chart.js): para onde foi o dinheiro (rosca), vendas por canal (colunas),
// top 10 produtos (barras horizontais) e ponto de equilíbrio (medidor)
// ==========================================
const graficosFin = {};
// Cria (ou recria) um gráfico dentro do contêiner, num canvas com a altura pedida
function graficoFin(chave, el, altura, config) {
    if (graficosFin[chave]) { graficosFin[chave].destroy(); delete graficosFin[chave]; }
    if (!el || typeof Chart === 'undefined') return null;
    el.innerHTML = `<div class="relative" style="height:${altura}px"><canvas></canvas></div>`;
    graficosFin[chave] = new Chart(el.querySelector('canvas').getContext('2d'), config);
    return graficosFin[chave];
}
function semGraficoFin(chave, el, texto) {
    if (graficosFin[chave]) { graficosFin[chave].destroy(); delete graficosFin[chave]; }
    if (el) el.innerHTML = `<p class="text-slate-500 italic text-[11px] text-center py-4">${texto}</p>`;
}
const corFin = (familia, tom) => (typeof corDoTema === 'function' ? corDoTema(familia, tom) : '#888');
const alfaFin = (c, a) => (String(c).startsWith('#')
    ? `${c}${Math.round(a * 255).toString(16).padStart(2, '0')}`
    : String(c).replace('rgb(', 'rgba(').replace(')', `, ${a})`));
// Cores dos canais em hex (as mesmas do tailwind.config: Shopee, ML, Site e WhatsApp)
const HEX_CANAL_FIN = { 'Shopee': '#EE4D2D', 'Mercado Livre': '#FFE600', 'Site': '#2563EB', 'WhatsApp': '#25D366' };
const hexCanalFin = (canal) => HEX_CANAL_FIN[canal] || (canal === 'Brinde' ? corFin('pink', 500) : canal === 'Teste' ? corFin('cyan', 500) : corFin('slate', 400));

function renderizarGraficosDoMes() {
    renderizarCategoriasFinanceiro();
    renderizarCanaisFinanceiro();
    renderizarTopProdutosFinanceiro();
    renderizarCemReaisFinanceiro();
    renderizarEquilibrioFinanceiro();
}

// ---------- Para onde foi o dinheiro: rosca com cada categoria como fatia do total pago ----------
function renderizarCategoriasFinanceiro() {
    const el = document.getElementById('fin-grafico-categorias');
    if (!el) return;
    const porCategoria = {};
    extratoFinanceiro.filter(l => l.sentido === 'saida' && l.situacao === 'pago').forEach(l => {
        const cat = l.fonte === 'frete' ? 'Frete' : (l.categoria || 'Outros');
        porCategoria[cat] = (porCategoria[cat] || 0) + l.valor;
    });
    const itens = Object.entries(porCategoria).sort((a, b) => b[1] - a[1]);
    if (!itens.length) { semGraficoFin('categorias', el, 'Nada pago no período.'); return; }
    const total = itens.reduce((acc, [, v]) => acc + v, 0);
    const familias = ['rose', 'orange', 'amber', 'purple', 'sky', 'pink', 'teal', 'indigo', 'lime', 'cyan'];
    const cores = itens.map((_, k) => corFin(familias[k % familias.length], 500));
    const abrir = (nome) => abrirDetalheCartaoFinanceiro('saiu', { categoria: nome });
    // Total pago no meio da rosca
    const centro = {
        id: 'centroCategoriasFin',
        afterDraw(chart) {
            const meta = chart.getDatasetMeta(0).data[0];
            if (!meta) return;
            const { ctx } = chart;
            ctx.save();
            ctx.textAlign = 'center';
            ctx.fillStyle = corFin('slate', 100);
            ctx.font = '700 14px ui-monospace, monospace';
            ctx.fillText(valorCurtoFin(total), meta.x, meta.y + 2);
            ctx.fillStyle = corFin('slate', 400);
            ctx.font = '10px sans-serif';
            ctx.fillText('pago', meta.x, meta.y + 16);
            ctx.restore();
        }
    };
    if (graficosFin.categorias) { graficosFin.categorias.destroy(); delete graficosFin.categorias; }
    el.innerHTML = `
        <div class="flex items-center gap-4">
            <div class="relative w-40 h-40 shrink-0"><canvas></canvas></div>
            <div class="flex-1 min-w-0 space-y-1.5">${itens.map(([nome, v], k) => `
                <button type="button" onclick="abrirDetalheCartaoFinanceiro('saiu', { categoria: '${escaparHtml(nome).replace(/'/g, '&#39;')}' })" class="w-full flex items-center justify-between gap-2 text-[11px] hover:bg-slate-800/50 rounded-md px-1.5 py-0.5 transition">
                    <span class="inline-flex items-center gap-1.5 min-w-0 text-slate-300"><span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${cores[k]}"></span><span class="truncate">${escaparHtml(nome)}</span></span>
                    <span class="font-mono whitespace-nowrap text-slate-200">${moedaBR(v)} <span class="text-slate-500">${Math.round((v / total) * 100)}%</span></span>
                </button>`).join('')}
            </div>
        </div>`;
    graficosFin.categorias = new Chart(el.querySelector('canvas').getContext('2d'), {
        type: 'doughnut',
        data: { labels: itens.map(([n]) => n), datasets: [{ data: itens.map(([, v]) => v), backgroundColor: cores, borderColor: corFin('slate', 900), borderWidth: 2, hoverOffset: 4 }] },
        options: {
            responsive: true, maintainAspectRatio: false, cutout: '68%',
            plugins: { legend: { display: false },
                tooltip: { callbacks: { label: (c) => `${c.label}: ${moedaBR(c.parsed)} (${Math.round((c.parsed / total) * 100)}%)` } } },
            onClick: (evt, els) => { if (els.length) abrir(itens[els[0].index][0]); }
        },
        plugins: [centro]
    });
}

// Cor de cada canal: a mesma das etiquetas da Gestão de Pedidos (Shopee laranja, ML amarelo, Site azul, WhatsApp verde)
const CORES_CANAL_FIN = {
    'Shopee': ['bg-shopee', 'bg-shopee/25'],
    'Mercado Livre': ['bg-ml', 'bg-ml/25'],
    'Site': ['bg-site', 'bg-site/25'],
    'WhatsApp': ['bg-wts', 'bg-wts/25'],
    'Brinde': ['bg-pink-500', 'bg-pink-500/25'],
    'Teste': ['bg-cyan-500', 'bg-cyan-500/25']
};
function corCanalFin(canal, clara = false) {
    const cores = CORES_CANAL_FIN[canal] || ['bg-slate-400', 'bg-slate-400/25'];
    return clara ? cores[1] : cores[0];
}

// Cor de cada etapa: a mesma bolinha das colunas do Kanban
const CORES_ETAPA_FIN = {
    'Novo Pedido': 'bg-blue-500',
    'Em Produção': 'bg-amber-500',
    'Acabamento / Embalagem': 'bg-orange-500',
    'Aguardando Envio': 'bg-purple-500',
    'Concluído': 'bg-emerald-500'
};
const ORDEM_ETAPAS_FIN = Object.keys(CORES_ETAPA_FIN);
function corEtapaFin(etapa) {
    return CORES_ETAPA_FIN[etapa] || 'bg-slate-400';
}

// Faixa única dividida por cor (100% = soma das partes): nome e % em cima de cada fatia.
// itens = [[nome, quantidade]]; fatia estreita mostra só a bolinha e o %, e a muito estreita só a cor (detalhe na dica).
function faixaProporcaoFin(itens, corDe, descreverDica = (nome, pct) => `${nome}: ${pct}`) {
    const total = itens.reduce((acc, [, n]) => acc + n, 0);
    const pctDe = (n) => (total > 0 ? (n / total) * 100 : 100 / itens.length);
    const pctTexto = (p) => `${Math.round(p)}%`;
    const bolinha = (nome) => `<span class="w-2 h-2 rounded-full ${corDe(nome)} shrink-0"></span>`;
    const rotulo = ([nome, n]) => {
        const p = pctDe(n);
        const conteudo = p >= 15 ? `${bolinha(nome)}<span class="truncate text-slate-200">${escaparHtml(nome)}</span><span class="text-slate-500">${pctTexto(p)}</span>`
            : p >= 7 ? `${bolinha(nome)}<span class="text-slate-500">${pctTexto(p)}</span>` : '';
        return `<div class="min-w-0 flex items-center gap-1.5 overflow-hidden whitespace-nowrap" style="width:${p}%">${conteudo}</div>`;
    };
    return `
        <div class="space-y-1.5 text-[11px]">
            <div class="flex gap-0.5">${itens.map(rotulo).join('')}</div>
            <div class="flex gap-0.5 h-5 rounded-full overflow-hidden">${itens.map(([nome, n]) => `<div class="${corDe(nome)} h-full" style="width:${pctDe(n)}%" title="${escaparHtml(descreverDica(nome, pctTexto(pctDe(n)), n))}"></div>`).join('')}</div>
        </div>`;
}

// ---------- Vendas por canal: colunas lado a lado, vendeu (clara) × recebe (forte), na cor de cada canal ----------
function renderizarCanaisFinanceiro() {
    const titulo = document.getElementById('fin-titulo-canais');
    if (titulo) titulo.innerHTML = `Vendas por canal${iconeInfoHtml('Pedidos feitos no período, por canal.<br><br><strong class="text-slate-100">Coluna clara</strong> = quanto vendeu. <strong class="text-slate-100">Coluna forte</strong> = quanto caiu (ou vai cair) na conta, já sem a taxa da plataforma / maquininha. Embaixo, a % de taxa que ficou no caminho.<br><br>Clique num canal para ver os pedidos dele.', { lado: 'direita' })}`;
    const el = document.getElementById('fin-grafico-canais');
    if (!el) return;
    const porCanal = {};
    pedidosDoMesFinanceiro.forEach(p => {
        const c = porCanal[p.canal] || (porCanal[p.canal] = { vendido: 0, liquido: 0, qtd: 0 });
        c.vendido += p.valor; c.liquido += p.liquido; c.qtd += 1;
    });
    const itens = Object.entries(porCanal).sort((a, b) => b[1].vendido - a[1].vendido);
    if (!itens.length) { semGraficoFin('canais', el, 'Nenhum pedido feito no período.'); return; }
    const taxaPct = (c) => (c.vendido > 0 ? Math.round(((c.vendido - c.liquido) / c.vendido) * 100) : 0);
    const cores = itens.map(([nome]) => hexCanalFin(nome));
    // Valor em cima de cada coluna
    const rotulos = {
        id: 'rotulosCanaisFin',
        afterDatasetsDraw(chart) {
            const { ctx } = chart;
            ctx.save();
            ctx.font = '600 10px ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = corFin('slate', 300);
            chart.data.datasets.forEach((ds, i) => chart.getDatasetMeta(i).data.forEach((barra, k) => {
                if (ds.data[k] > 0) ctx.fillText(valorCurtoFin(ds.data[k]), barra.x, barra.y - 4);
            }));
            ctx.restore();
        }
    };
    graficoFin('canais', el, 230, {
        type: 'bar',
        data: {
            labels: itens.map(([nome, c]) => [nome, `${taxaPct(c)}% de taxa`]),
            datasets: [
                { label: 'Vendeu', data: itens.map(([, c]) => c.vendido), backgroundColor: cores.map(c => alfaFin(c, 0.3)), borderColor: cores, borderWidth: 1, borderRadius: 4, maxBarThickness: 40 },
                { label: 'Recebe', data: itens.map(([, c]) => c.liquido), backgroundColor: cores, borderRadius: 4, maxBarThickness: 40 }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            layout: { padding: { top: 16 } },
            plugins: { legend: { display: false },
                tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${moedaBR(c.parsed.y)}` } } },
            scales: {
                x: { grid: { display: false }, ticks: { color: corFin('slate', 300), font: { size: 11 } } },
                y: { beginAtZero: true, ticks: { color: corFin('slate', 400), font: { size: 10 }, precision: 0, callback: v => valorCurtoFin(v) },
                     grid: { color: alfaFin(corFin('slate', 500), 0.15) } }
            },
            onClick: (evt, els) => { if (els.length) abrirDetalheCartaoFinanceiro('vendas', { canal: itens[els[0].index][0] }); }
        },
        plugins: [rotulos]
    });
}

// ---------- Top 10 produtos: por quantidade, faturamento ou lucro ----------
let criterioTopFin = 'quantidade';
function alternarCriterioTopFinanceiro(criterio) {
    criterioTopFin = criterio;
    renderizarTopProdutosFinanceiro();
}

function renderizarTopProdutosFinanceiro() {
    const titulo = document.getElementById('fin-titulo-top');
    if (titulo) titulo.innerHTML = `Top 10 produtos${iconeInfoHtml('Produtos dos pedidos feitos no período.<br><br><strong class="text-slate-100">Quantidade:</strong> peças vendidas.<br><strong class="text-slate-100">Faturamento:</strong> valor vendido.<br><strong class="text-slate-100">Lucro:</strong> o que sobra de cada venda depois de taxa, imposto, filamento, máquina e frete (antes das despesas do mês).<br><br>Na ponta de cada barra: o valor e quanto o produto representa do total do período.')}`;
    const chave = document.getElementById('fin-chave-top');
    if (chave) {
        chave.innerHTML = [['quantidade', 'Quantidade'], ['faturamento', 'Faturamento'], ['lucro', 'Lucro']].map(([c, r]) =>
            `<button type="button" onclick="alternarCriterioTopFinanceiro('${c}')" class="h-6 px-2.5 rounded-md text-[11px] font-semibold transition ${criterioTopFin === c ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}">${r}</button>`).join('');
    }
    const el = document.getElementById('fin-grafico-top');
    if (!el) return;
    const porProduto = {};
    pedidosDoMesFinanceiro.forEach(p => {
        const x = porProduto[p.produto] || (porProduto[p.produto] = { quantidade: 0, faturamento: 0, lucro: 0, pedidos: 0 });
        x.quantidade += p.qtd || 1; x.faturamento += p.valor; x.lucro += p.lucro; x.pedidos += 1;
    });
    const todos = Object.entries(porProduto);
    const itens = [...todos].sort((a, b) => b[1][criterioTopFin] - a[1][criterioTopFin]).slice(0, 10);
    if (!itens.length) { semGraficoFin('top', el, 'Nenhum pedido feito no período.'); return; }
    // % do total do período (todos os produtos, não só os 10)
    const totalPeriodo = todos.reduce((acc, [, x]) => acc + Math.max(0, x[criterioTopFin]), 0);
    const ehQtd = criterioTopFin === 'quantidade';
    const formatar = (v) => (ehQtd ? `${v} peça${v === 1 ? '' : 's'}` : moedaBR(v));
    const curto = (v) => (ehQtd ? String(v) : valorCurtoFin(v));
    const pct = (v) => (totalPeriodo > 0 && v > 0 ? `${Math.round((v / totalPeriodo) * 100)}%` : '');
    const corBase = corFin({ quantidade: 'indigo', faturamento: 'sky', lucro: 'emerald' }[criterioTopFin], 500);
    const valores = itens.map(([, x]) => x[criterioTopFin]);
    const nomeCurto = (n) => (n.length > 24 ? `${n.slice(0, 23)}…` : n);
    // Valor e % na ponta de cada barra
    const rotulos = {
        id: 'rotulosTopFin',
        afterDatasetsDraw(chart) {
            const { ctx } = chart;
            ctx.save();
            ctx.font = '600 10px ui-monospace, monospace';
            ctx.textBaseline = 'middle';
            chart.getDatasetMeta(0).data.forEach((barra, k) => {
                const v = valores[k];
                const texto = `${curto(v)}${pct(v) ? ` · ${pct(v)}` : ''}`;
                ctx.fillStyle = v < 0 ? corFin('red', 400) : corFin('slate', 200);
                ctx.textAlign = v < 0 ? 'right' : 'left';
                ctx.fillText(texto, barra.x + (v < 0 ? -6 : 6), barra.y);
            });
            ctx.restore();
        }
    };
    graficoFin('top', el, Math.max(200, 40 + itens.length * 30), {
        type: 'bar',
        data: {
            labels: itens.map(([nome]) => nomeCurto(nome)),
            datasets: [{ data: valores, backgroundColor: valores.map(v => (v < 0 ? corFin('red', 500) : corBase)), borderRadius: 4, maxBarThickness: 18 }]
        },
        options: {
            indexAxis: 'y',
            responsive: true, maintainAspectRatio: false,
            layout: { padding: { right: 70 } },
            plugins: { legend: { display: false },
                tooltip: { callbacks: {
                    title: (c) => itens[c[0].dataIndex][0],
                    label: (c) => {
                        const x = itens[c.dataIndex][1];
                        return [`${formatar(c.parsed.x)}${pct(c.parsed.x) ? ` (${pct(c.parsed.x)} do período)` : ''}`,
                            `${x.pedidos} pedido(s) · ${x.quantidade} peça(s) · vendeu ${moedaBR(x.faturamento)}`];
                    } } } },
            scales: {
                x: { beginAtZero: true, ticks: { color: corFin('slate', 400), font: { size: 10 }, precision: 0, callback: v => curto(v) },
                     grid: { color: alfaFin(corFin('slate', 500), 0.15) } },
                y: { grid: { display: false }, ticks: { color: corFin('slate', 300), font: { size: 11 } } }
            }
        },
        plugins: [rotulos]
    });
}

// ---------- De cada R$ 100 vendidos: para onde vai o dinheiro de cada venda ----------
function renderizarCemReaisFinanceiro() {
    const titulo = document.getElementById('fin-titulo-cem');
    if (titulo) titulo.innerHTML = `De cada R$ 100 vendidos${iconeInfoHtml('Pega tudo que você vendeu no período e mostra, para cada R$ 100, quanto foi para taxas das plataformas, imposto, filamento, máquina (energia + desgaste), frete e as despesas do período (aluguel, almoço, embalagem...). O que sobra é o lucro.<br><br>Se a parte do lucro está pequena, o preço ou os custos precisam de atenção.', { lado: 'direita' })}`;
    const el = document.getElementById('fin-grafico-cem');
    if (!el) return;
    const vendido = somarValores(pedidosDoMesFinanceiro);
    if (!(vendido > 0)) { el.innerHTML = '<p class="text-slate-500 italic text-[11px] text-center py-3">Nenhuma venda no período.</p>'; return; }
    const soma = (campo) => pedidosDoMesFinanceiro.reduce((acc, p) => acc + (p[campo] || 0), 0);
    const partes = [
        ['Taxas', soma('taxa'), 'bg-amber-500'],
        ['Imposto', soma('imposto'), 'bg-orange-500'],
        ['Filamento', soma('filamento'), 'bg-purple-500'],
        ['Máquina', soma('maquina'), 'bg-sky-500'],
        ['Frete', soma('frete'), 'bg-cyan-500'],
        ['Seu trabalho', soma('trabalho'), 'bg-pink-500'],
        ['Despesas', somarValores(despesasOperacionaisFin), 'bg-rose-500']
    ].filter(([, v]) => v > 0);
    const custos = partes.reduce((acc, [, v]) => acc + v, 0);
    const lucro = vendido - custos;
    const em100 = (v) => (v / vendido) * 100;
    const fatias = lucro > 0 ? [...partes, ['Lucro', lucro, 'bg-emerald-500']] : partes;
    const totalBarra = lucro > 0 ? vendido : custos;
    el.innerHTML = `
        <div class="flex h-5 rounded-lg overflow-hidden">${fatias.map(([nome, v, cor]) =>
            `<div class="${cor} h-full" style="width:${(v / totalBarra) * 100}%" title="${nome}: R$ ${em100(v).toFixed(0)} de cada R$ 100"></div>`).join('')}</div>
        <div class="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px]">${fatias.map(([nome, v, cor]) => `
            <span class="inline-flex items-center gap-1.5 whitespace-nowrap"><span class="w-2.5 h-2.5 rounded-sm ${cor}"></span><span class="text-slate-400">${nome}</span><span class="font-mono font-bold ${nome === 'Lucro' ? 'text-emerald-400' : 'text-slate-200'}">R$ ${em100(v).toFixed(0)}</span></span>`).join('')}</div>
        <p class="text-[11px] ${lucro > 0 ? 'text-slate-300' : 'text-red-300'}">${lucro > 0
            ? `Sobram <strong class="text-emerald-400">R$ ${em100(lucro).toFixed(0)}</strong> de lucro em cada R$ 100 vendidos.`
            : `Os custos passaram das vendas: faltaram <strong>R$ ${em100(-lucro).toFixed(0)}</strong> a cada R$ 100 vendidos.`}</p>`;
}

// ---------- Ponto de equilíbrio: medidor (meia-rosca) de quanto das despesas o lucro das vendas já cobriu ----------
function renderizarEquilibrioFinanceiro() {
    const titulo = document.getElementById('fin-titulo-equilibrio');
    if (titulo) titulo.innerHTML = `Ponto de equilíbrio${iconeInfoHtml('Compara o lucro das vendas do período (o que sobra depois de taxa, imposto, filamento, máquina e frete) com as despesas do período (aluguel, internet, almoço, embalagem...).<br><br>O medidor mostra quanto das despesas o lucro já cobriu. Em 100%, o mês está pagando as contas. A estimativa de pedidos que faltam usa o lucro médio por pedido do período.', { lado: 'direita' })}`;
    const el = document.getElementById('fin-grafico-equilibrio');
    if (!el) return;
    const despesas = somarValores(despesasOperacionaisFin);
    const lucroVendas = pedidosDoMesFinanceiro.reduce((acc, p) => acc + (p.lucro || 0), 0);
    if (!(despesas > 0)) {
        semGraficoFin('equilibrio', el, `Nenhuma despesa lançada no período. Lucro das vendas: ${moedaBR(lucroVendas)}.`);
        return;
    }
    const pct = Math.max(0, (lucroVendas / despesas) * 100);
    const falta = despesas - lucroVendas;
    const lucroMedio = pedidosDoMesFinanceiro.length ? lucroVendas / pedidosDoMesFinanceiro.length : 0;
    const pedidosFaltando = falta > 0 && lucroMedio > 0 ? Math.ceil(falta / lucroMedio) : null;
    const coberto = Math.min(100, pct);
    const corCoberto = pct >= 100 ? corFin('emerald', 500) : corFin('amber', 500);
    // % no meio do medidor
    const centro = {
        id: 'centroEquilibrioFin',
        afterDraw(chart) {
            const arco = chart.getDatasetMeta(0).data[0];
            if (!arco) return;
            const { ctx } = chart;
            ctx.save();
            ctx.textAlign = 'center';
            ctx.fillStyle = pct >= 100 ? corFin('emerald', 400) : corFin('slate', 100);
            ctx.font = '800 22px ui-monospace, monospace';
            ctx.fillText(`${Math.round(pct)}%`, arco.x, arco.y - 14);
            ctx.fillStyle = corFin('slate', 400);
            ctx.font = '10px sans-serif';
            ctx.fillText('das despesas cobertas', arco.x, arco.y);
            ctx.restore();
        }
    };
    if (graficosFin.equilibrio) { graficosFin.equilibrio.destroy(); delete graficosFin.equilibrio; }
    el.innerHTML = `
        <div class="flex items-center gap-4">
            <div class="relative w-48 h-28 shrink-0"><canvas></canvas></div>
            <div class="flex-1 min-w-0 space-y-1 text-[11px]">
                <div class="flex justify-between gap-2"><span class="text-slate-400">Lucro das vendas</span><span class="font-mono font-bold text-emerald-400">${moedaBR(lucroVendas)}</span></div>
                <div class="flex justify-between gap-2"><span class="text-slate-400">Despesas</span><span class="font-mono font-bold text-rose-300">${moedaBR(despesas)}</span></div>
                <div class="flex justify-between gap-2 border-t border-slate-800 pt-1"><span class="text-slate-300 font-semibold">${falta > 0 ? 'Falta' : 'Sobrou'}</span><span class="font-mono font-bold ${falta > 0 ? 'text-amber-300' : 'text-emerald-400'}">${moedaBR(Math.abs(falta))}</span></div>
                ${pedidosFaltando ? `<p class="text-slate-500 pt-0.5">uns ${pedidosFaltando} pedido${pedidosFaltando === 1 ? '' : 's'} no ritmo atual</p>` : ''}
            </div>
        </div>`;
    graficosFin.equilibrio = new Chart(el.querySelector('canvas').getContext('2d'), {
        type: 'doughnut',
        data: { datasets: [{ data: [coberto, 100 - coberto], backgroundColor: [corCoberto, alfaFin(corFin('slate', 500), 0.2)], borderWidth: 0 }] },
        options: {
            responsive: true, maintainAspectRatio: false,
            rotation: -90, circumference: 180, cutout: '72%',
            layout: { padding: { bottom: 4 } },
            plugins: { legend: { display: false }, tooltip: { enabled: false } }
        },
        plugins: [centro]
    });
}

// ==========================================
// GRÁFICO "SAÚDE DA EMPRESA": entrou × saiu e saldo de cada mês, com filtro próprio
// (ano + meses escolhidos para comparar) e o painel "Resumo da seleção" ao lado
// ==========================================
let graficoAnoFinanceiro = null;
const estadoGraficoFin = { ano: null, meses: new Set(), anoDoTopo: null, pedidos: [], filamentos: [], dados: null };

// Chamado a cada carga do Financeiro: o gráfico usa o mesmo filtro da tela (ano + meses escolhidos)
async function carregarGraficoAnoFinanceiro(pedidos, listaFilamentos) {
    estadoGraficoFin.pedidos = pedidos || [];
    estadoGraficoFin.filamentos = listaFilamentos || [];
    estadoGraficoFin.ano = filtroFin.ano;
    estadoGraficoFin.meses = filtroFin.meses;
    await recalcularDadosGraficoFinanceiro();
}

async function recalcularDadosGraficoFinanceiro() {
    const client = obterSupabaseClient();
    const ano = estadoGraficoFin.ano;
    const ini = `${ano}-01-01`;
    const fimAno = `${ano}-12-31`;
    const hoje = hojeISO();
    const mesAtual = hoje.slice(0, 7);

    const [{ data: despPagas }, { data: despPend }, { data: entRec }, { data: entPend }] = await Promise.all([
        client.from('despesas').select('*').eq('pago', true).gte('data_pagamento', ini).lte('data_pagamento', fimAno),
        client.from('despesas').select('*').eq('pago', false).lte('data', fimAno),
        client.from('entradas').select('*').eq('recebido', true).gte('data_recebimento', ini).lte('data_recebimento', fimAno),
        client.from('entradas').select('*').eq('recebido', false).lte('data', fimAno)
    ]);

    const meses = NOMES_MESES_FIN.map((_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
    const zero = () => Object.fromEntries(meses.map(m => [m, 0]));
    const d = { meses, mesAtual, entrouReal: zero(), saiuReal: zero(), entrouPrev: zero(), saiuPrev: zero(), vendas: zero(), pedidos: zero() };
    // Pendência atrasada conta no mês atual (mesma regra dos cartões)
    const mesDaPendencia = (data) => (data.slice(0, 7) < mesAtual ? mesAtual : data.slice(0, 7));
    const soma = (alvo, mes, valor) => { if (mes in alvo) alvo[mes] += Number(valor) || 0; };
    const lista = estadoGraficoFin.filamentos;

    estadoGraficoFin.pedidos.forEach(p => {
        if (['brinde', 'teste', 'estoque'].includes(p.tipo)) {
            if (p.tipo === 'brinde' && Number(p.frete_pago) > 0) soma(d.saiuReal, dataISO(p.data_envio || p.data_pedido).slice(0, 7), p.frete_pago);
            return;
        }
        const fin = financeiroDoPedido(p, lista);
        const mesPedido = dataISO(p.data_pedido || p.created_at).slice(0, 7);
        soma(d.vendas, mesPedido, fin.bruto);
        soma(d.pedidos, mesPedido, 1);
        if (pedidoRecebeMesAMes(p)) {
            parcelasDoPedido(p, lista).forEach(pc => soma(pc.data <= hoje ? d.entrouReal : d.entrouPrev, pc.data.slice(0, 7), pc.valor));
            return;
        }
        if (p.status_pagamento === 'Pago') {
            const m = dataISO(p.data_pagamento || p.data_pedido).slice(0, 7);
            soma(d.entrouReal, m, fin.bruto - fin.taxa);
            soma(d.saiuReal, m, fin.frete);
        } else {
            // Previsão no mês em que o dinheiro deve cair (envio + dias do canal); sem data, no mês do pedido
            const cai = previsaoRepasseFin(p).data;
            soma(d.entrouPrev, mesDaPendencia(cai || dataISO(p.data_pedido || p.created_at)), fin.bruto - fin.taxa);
        }
    });
    (despPagas || []).forEach(x => soma(d.saiuReal, dataISO(x.data_pagamento).slice(0, 7), x.valor));
    (despPend || []).forEach(x => soma(d.saiuPrev, mesDaPendencia(dataISO(x.data)), x.valor));
    (entRec || []).forEach(x => soma(d.entrouReal, dataISO(x.data_recebimento).slice(0, 7), x.valor));
    (entPend || []).forEach(x => soma(d.entrouPrev, mesDaPendencia(dataISO(x.data)), x.valor));

    // Contas fixas dos meses futuros que ainda não viraram lançamento
    const lancados = new Set([...(despPagas || []), ...(despPend || [])].filter(x => x.custo_fixo_id).map(x => `${x.custo_fixo_id}|${dataISO(x.data).slice(0, 7)}`));
    (typeof listaCustosFixosGlobal !== 'undefined' ? listaCustosFixosGlobal : []).forEach(c => {
        meses.filter(m => m > mesAtual).forEach(m => {
            const ativo = String(c.inicio).slice(0, 7) <= m && (!c.fim || String(c.fim).slice(0, 7) >= m);
            if (ativo && !lancados.has(`${c.id}|${m}`)) soma(d.saiuPrev, m, c.valor);
        });
    });

    estadoGraficoFin.dados = d;
    renderizarGraficoFinanceiro();
}

// Valor curto para os rótulos do gráfico: R$ 850 · R$ 1,2 mil
function valorCurtoFin(v) {
    const n = Math.round(Number(v) || 0);
    if (Math.abs(n) >= 1000) return `${n < 0 ? '−' : ''}R$ ${(Math.abs(n) / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`;
    return `${n < 0 ? '−' : ''}R$ ${Math.abs(n).toLocaleString('pt-BR')}`;
}

// Chave do gráfico: "real" (só o que já aconteceu, igual aos cartões) ou "previsao" (soma o que está previsto)
let modoGraficoFin = 'real';
function alternarModoGraficoFinanceiro(modo) {
    modoGraficoFin = modo;
    renderizarGraficoFinanceiro();
}

// Desenha a chave "Realizado | Com previsão" e mostra a legenda de "previsto" só no modo previsão
function renderizarChaveGraficoFinanceiro() {
    const el = document.getElementById('fin-chave-grafico');
    if (el) {
        el.innerHTML = [['real', 'Realizado'], ['previsao', 'Com previsão']].map(([modo, rotulo]) => {
            const ativo = modoGraficoFin === modo;
            return `<button type="button" onclick="alternarModoGraficoFinanceiro('${modo}')" title="${modo === 'real' ? 'Só o que já entrou e saiu (igual aos cartões)' : 'Soma também o que está previsto: a receber, a pagar, parcelas e contas fixas'}"
                class="h-6 px-2.5 rounded-md text-[11px] font-semibold transition ${ativo ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}">${rotulo}</button>`;
        }).join('');
    }
    document.getElementById('fin-legenda-previsto')?.classList.toggle('hidden', modoGraficoFin !== 'previsao');

    // Explicação do gráfico no ⓘ do título (em vez de texto embaixo)
    const titulo = document.getElementById('fin-titulo-grafico');
    if (titulo && typeof iconeInfoHtml === 'function') {
        titulo.innerHTML = `Saúde da empresa${iconeInfoHtml(
            'Mostra os meses escolhidos no filtro lá em cima: um mês sozinho, ou vários para comparar.<br><br>' +
            '<strong class="text-slate-100">Realizado:</strong> só o que já entrou e saiu (os mesmos números dos cartões).<br>' +
            '<strong class="text-slate-100">Com previsão:</strong> soma, mais claro e marcado "prev.", o que ainda vai entrar ou sair: vendas a receber, contas a pagar, parcelas e contas fixas.<br><br>' +
            'Barra azul = saldo do caixa (entrou − saiu). Fica abaixo do zero quando o mês fechou no vermelho.')}`;
    }
}

function renderizarGraficoFinanceiro() {
    const d = estadoGraficoFin.dados;
    const canvas = document.getElementById('fin-chart-ano');
    if (!d || !canvas || typeof Chart === 'undefined') return;

    const selecionados = [...estadoGraficoFin.meses].sort((x, y) => x - y);
    // O gráfico mostra só os meses escolhidos (um mês sozinho fica grande e espaçado, como na comparação)
    const umMes = false;
    const destaque = null;
    const indices = selecionados;
    const ms = indices.map(i => d.meses[i]);
    const comPrev = modoGraficoFin === 'previsao';
    const prevEntrou = ms.map(m => (comPrev ? d.entrouPrev[m] : 0));
    const prevSaiu = ms.map(m => (comPrev ? d.saiuPrev[m] : 0));
    const entrou = ms.map((m, k) => d.entrouReal[m] + prevEntrou[k]);
    const saiu = ms.map((m, k) => d.saiuReal[m] + prevSaiu[k]);
    const temPrev = (k) => prevEntrou[k] + prevSaiu[k] > 0;
    const semMovimento = [...entrou, ...saiu].every(v => !(Math.abs(v) > 0.004));
    renderizarChaveGraficoFinanceiro();
    const saldo = ms.map((m, k) => entrou[k] - saiu[k]);
    const comNumeros = umMes || ms.length <= 6;
    const mostrarNumero = (k) => !umMes || indices[k] === destaque; // no ano inteiro, só o mês em destaque ganha números

    const cor = (familia, tom) => (typeof corDoTema === 'function' ? corDoTema(familia, tom) : '#888');
    const alfa = (c, a) => String(c).replace('rgb(', 'rgba(').replace(')', `, ${a})`);
    const verde = cor('emerald', 500), vermelho = cor('rose', 500), roxo = cor('indigo', 400), texto = cor('slate', 300);

    // Números em cima das barras (total entrou / saiu) e do ponto do saldo, quando há até 6 meses
    const rotulos = {
        id: 'rotulosFinanceiro',
        afterDatasetsDraw(chart) {
            if (!comNumeros) return;
            const { ctx } = chart;
            ctx.save();
            ctx.font = '600 10px ui-monospace, monospace';
            ctx.textAlign = 'center';
            const topoDaPilha = (indiceDataset, k) => {
                const barra = chart.getDatasetMeta(indiceDataset).data[k];
                return barra ? barra.y : null;
            };
            ms.forEach((_, k) => {
                if (!mostrarNumero(k)) return;
                // A barra de cima da pilha é a prevista (datasets 1 e 3); se ela for zero, usa a real
                [[0, 1, entrou[k], verde, prevEntrou[k]], [2, 3, saiu[k], vermelho, prevSaiu[k]]].forEach(([real, prev, total, c, previsto]) => {
                    if (!(total > 0)) return;
                    const meta = chart.getDatasetMeta(prev).data[k] || chart.getDatasetMeta(real).data[k];
                    const y = Math.min(topoDaPilha(real, k) ?? Infinity, topoDaPilha(prev, k) ?? Infinity);
                    ctx.fillStyle = c;
                    ctx.fillText(`${valorCurtoFin(total)}${previsto > 0 ? ' prev.' : ''}`, meta.x, y - 4);
                });
                // Saldo: número em cima da barra, ou embaixo quando o saldo é negativo (barra para baixo)
                const barraSaldo = chart.getDatasetMeta(4).data[k];
                if (barraSaldo && saldo[k] !== 0) {
                    ctx.fillStyle = roxo;
                    ctx.fillText(`${valorCurtoFin(saldo[k])}${temPrev(k) ? ' prev.' : ''}`, barraSaldo.x, barraSaldo.y + (saldo[k] > 0 ? -4 : 12));
                }
            });
            ctx.restore();
        }
    };

    // Faixa de destaque atrás do mês escolhido (no modo ano inteiro)
    const faixaDestaque = {
        id: 'faixaDestaqueFinanceiro',
        beforeDatasetsDraw(chart) {
            if (destaque === null) return;
            const k = indices.indexOf(destaque);
            const x = chart.scales.x;
            if (k < 0 || !x) return;
            const largura = x.width / indices.length;
            const centro = x.getPixelForValue(k);
            const { ctx, chartArea } = chart;
            ctx.save();
            ctx.fillStyle = alfa(roxo, 0.12);
            ctx.strokeStyle = alfa(roxo, 0.45);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(centro - largura / 2 + 2, chartArea.top, largura - 4, chartArea.bottom - chartArea.top, 8);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
        }
    };

    if (graficoAnoFinanceiro) graficoAnoFinanceiro.destroy();
    graficoAnoFinanceiro = new Chart(canvas.getContext('2d'), {
        data: {
            // Mês atual ganha um "•"; meses futuros, "(prev.)"
            labels: indices.map(i => `${d.meses[i] === d.mesAtual ? '• ' : ''}${NOMES_MESES_FIN[i]}${d.meses[i] > d.mesAtual && !umMes ? ' (prev.)' : ''}`),
            datasets: [
                { type: 'bar', label: 'Entrou', data: ms.map(m => d.entrouReal[m]), backgroundColor: verde, stack: 'entrou', borderRadius: 4, order: 2, maxBarThickness: 46 },
                { type: 'bar', label: 'Entrada prevista', data: prevEntrou, backgroundColor: alfa(verde, 0.3), borderColor: verde, borderWidth: 1, stack: 'entrou', borderRadius: 4, order: 2, maxBarThickness: 46 },
                { type: 'bar', label: 'Saiu', data: ms.map(m => d.saiuReal[m]), backgroundColor: vermelho, stack: 'saiu', borderRadius: 4, order: 2, maxBarThickness: 46 },
                { type: 'bar', label: 'Saída prevista', data: prevSaiu, backgroundColor: alfa(vermelho, 0.3), borderColor: vermelho, borderWidth: 1, stack: 'saiu', borderRadius: 4, order: 2, maxBarThickness: 46 },
                // Saldo como barra própria: azul forte se o mês fechou; clara se ainda tem previsão (pode mudar)
                { type: 'bar', label: 'Saldo do caixa', data: saldo, stack: 'saldo', borderRadius: 4, order: 2, maxBarThickness: 46,
                  backgroundColor: ms.map((m, k) => (temPrev(k) ? alfa(roxo, 0.35) : roxo)),
                  borderColor: roxo, borderWidth: ms.map((m, k) => (temPrev(k) ? 1 : 0)) }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { top: comNumeros ? 18 : 4 } },
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { display: false },
                // Mês que já passou não tem previsão: a dica mostra só entrou, saiu e saldo
                tooltip: {
                    filter: (item) => !([1, 3].includes(item.datasetIndex) && d.meses[indices[item.dataIndex]] < d.mesAtual),
                    callbacks: { label: (c) => `${c.dataset.label}: ${moedaBR(c.parsed.y)}` }
                }
            },
            scales: {
                x: { stacked: true, grid: { display: false },
                     ticks: { color: c => (indices[c.index] === destaque ? roxo : texto), font: c => ({ size: 11, weight: indices[c.index] === destaque || d.meses[indices[c.index]] === d.mesAtual ? 'bold' : 'normal' }) } },
                // Sem movimento nenhum, o eixo vai de 0 a R$ 100 (senão aparecem "R$ 1, R$ 1, R$ 0"); valores sempre inteiros
                y: { stacked: true, beginAtZero: true, suggestedMax: semMovimento ? 100 : undefined,
                     ticks: { color: cor('slate', 400), font: { size: 10 }, precision: 0, callback: v => valorCurtoFin(v) }, grid: { color: c => (c.tick && c.tick.value === 0 ? alfa(cor('slate', 300), 0.6) : alfa(cor('slate', 500), 0.15)), lineWidth: c => (c.tick && c.tick.value === 0 ? 1.5 : 1) } }
            }
        },
        plugins: [faixaDestaque, rotulos]
    });

    // No ano inteiro, clicar num mês escolhe ele no filtro principal
    canvas.onclick = (evt) => {
        if (!umMes) return;
        const pontos = graficoAnoFinanceiro.getElementsAtEventForMode(evt, 'index', { intersect: false }, false);
        if (!pontos.length) return;
        filtroFin.meses = new Set([indices[pontos[0].index]]);
        carregarFinanceiro();
    };

}

// ==========================================
// EXTRATO: Tudo · A pagar · A receber
// ==========================================
const ABAS_EXTRATO = [
    { codigo: 'tudo', rotulo: 'Tudo' },
    { codigo: 'a_pagar', rotulo: 'A pagar' },
    { codigo: 'a_receber', rotulo: 'A receber' }
];

function filtrarExtratoFinanceiro(codigo) {
    filtroExtratoFinanceiro = codigo;
    renderizarExtratoFinanceiro();
}

function linhasDoFiltroFinanceiro(filtro) {
    if (filtro === 'tudo') return extratoFinanceiro;
    return extratoFinanceiro.filter(l => l.situacao === filtro);
}

const ICONE_EDITAR_FIN = '<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16v4M13.5 6.5l4 4"/></svg>';
const ICONE_EXCLUIR_FIN = '<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/></svg>';
const ICONE_ABRIR_FIN = '<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6M11 13l9-9M15 4h5v5"/></svg>';

// Situação: só informação (bolinha + texto), nada clicável. As ações ficam na coluna Ações.
function etiquetaSituacaoFinanceiro(l) {
    const quitado = l.situacao === 'pago' || l.situacao === 'recebido';
    const [texto, cor, bolinha] = {
        pago: ['Pago', 'text-emerald-300', 'bg-emerald-400'],
        recebido: ['Recebido', 'text-emerald-300', 'bg-emerald-400'],
        a_pagar: l.atrasado ? ['Atrasado', 'text-red-300', 'bg-red-400'] : ['A pagar', 'text-rose-300', 'bg-rose-400'],
        a_receber: l.atrasado ? ['Atrasado', 'text-red-300', 'bg-red-400'] : ['A receber', 'text-sky-300', 'bg-sky-400']
    }[l.situacao] || ['-', 'text-slate-400', 'bg-slate-500'];
    const sub = l.parcela && !quitado ? 'cai sozinha na data' : (quitado && l.data ? `em ${diaMes(l.data)}` : '');
    return `<span class="inline-flex items-center gap-1.5 text-[11px] font-semibold ${cor}"><span class="w-1.5 h-1.5 rounded-full ${bolinha}"></span>${texto}</span>${sub ? `<span class="block text-[10px] text-slate-500 pl-3">${sub}</span>` : ''}`;
}

// Recebi: pergunta quanto caiu e quando (mesmo pop-up de antes) e grava no pedido; o card do Kanban mostra
async function receberPedidoFinanceiro(pedidoId) {
    const client = obterSupabaseClient();
    const { data: pedido } = await client.from('pedidos').select('*').eq('id', pedidoId).single();
    if (!pedido) return;
    if (typeof carregarConfigFinanceira === 'function') await carregarConfigFinanceira();

    // Pedido com vários produtos: um recebimento só para o pedido inteiro, repartido entre os itens
    let itens = [pedido];
    if (pedido.grupo_pedido && Number(pedido.item_total) > 1) {
        const { data: doGrupo } = await client.from('pedidos').select('*').eq('grupo_pedido', pedido.grupo_pedido);
        if (doGrupo && doGrupo.length) itens = doGrupo.filter(p => p.status_pagamento !== 'Pago');
    }
    const fins = itens.map(p => financeiroDoPedido({ ...p, valor_liquido_recebido: null }));
    const somaBruto = fins.reduce((acc, f) => acc + f.bruto, 0);
    const somaTaxa = fins.reduce((acc, f) => acc + f.taxa, 0);
    // Para o diálogo, o pedido inteiro como se fosse um item só (valor e taxa somados)
    const paraDialogo = itens.length > 1
        ? { ...pedido, cliente: `Pedido nº ${pedido.grupo_pedido} (${itens.length} produtos)`, valor_total: somaBruto, quantidade_unidades: 1, taxa_estimada: somaTaxa }
        : pedido;
    const recebimento = await perguntarValorRecebido(paraDialogo);
    if (!recebimento) return;
    try {
        const dataPagamento = recebimento.data ? `${recebimento.data}T12:00:00` : new Date().toISOString();
        const estimadoTotal = fins.reduce((acc, f) => acc + (f.bruto - f.taxa), 0);
        for (let k = 0; k < itens.length; k++) {
            // Valor que caiu repartido pela parte de cada item no valor estimado
            const parte = recebimento.liquido == null ? null
                : (itens.length === 1 ? recebimento.liquido
                    : Math.round(recebimento.liquido * ((fins[k].bruto - fins[k].taxa) / (estimadoTotal || 1)) * 100) / 100);
            const { error } = await client.from('pedidos').update({
                status_pagamento: 'Pago', data_pagamento: dataPagamento, valor_liquido_recebido: parte
            }).eq('id', itens[k].id);
            if (error) throw error;
        }
        await atualizarDepoisDoRecebimento();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao registrar o recebimento', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

async function desfazerRecebimentoFinanceiro(pedidoId) {
    const linha = extratoFinanceiro.find(l => l.pedidoId === pedidoId && l.fonte === 'pedido');
    const resposta = await dialogoConfirmar({
        titulo: 'Voltar para A receber?',
        tipo: 'aviso',
        confirmar: 'Voltar para A receber',
        mensagem: `<p><strong class="text-slate-100">${escaparHtml(linha?.descricao || 'Pedido')}</strong> deixa de contar como recebido. O valor que caiu na conta é apagado.</p>`
    });
    if (resposta !== 'confirmar') return;
    try {
        // Pedido com vários produtos: desfaz o recebimento de todos os itens (pedidoId = número do pedido = item 1)
        const client = obterSupabaseClient();
        const ids = linha?.pedidoIds && linha.pedidoIds.length ? linha.pedidoIds : [pedidoId];
        const { error } = await client.from('pedidos').update({
            status_pagamento: 'Pendente', data_pagamento: null, valor_liquido_recebido: null
        }).in('id', ids);
        if (error) throw error;
        await atualizarDepoisDoRecebimento();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao desfazer', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

async function atualizarDepoisDoRecebimento() {
    await carregarFinanceiro();
    if (typeof carregarPedidos === 'function') carregarPedidos(); // atualiza o selo no card do Kanban
}

// "A receber" em grupos: concluídos esperando pagamento (agir), em andamento (previsão) e outras entradas
function linhasAReceberAgrupadasHtml(linhas, opcoes = {}) {
    const colunas = opcoes.comAcoes === false ? 4 : 5;
    const grupos = [
        { titulo: '🔔 Concluídos, aguardando pagamento', dica: 'confira se a plataforma pagou ou cobre o cliente', itens: linhas.filter(l => l.grupo === 'concluido') },
        { titulo: '🛠 Em andamento', dica: 'previsão · já recebeu (ex.: Pix adiantado)? clique em Recebi', itens: linhas.filter(l => l.grupo === 'andamento') },
        { titulo: '➕ Parcelas e outras entradas', dica: '', itens: linhas.filter(l => !l.grupo) }
    ].filter(g => g.itens.length);
    return grupos.map(g => `
        <tr><td colspan="${colunas}" class="pt-3 pb-1 px-3 text-[11px] font-bold text-slate-300">${g.titulo} <span class="font-normal text-slate-500">(${g.itens.length})${g.dica ? ` · ${g.dica}` : ''}</span>
            <span class="float-right font-mono text-sky-300">${moedaBR(somarValores(g.itens))}</span></td></tr>
        ${g.itens.map(l => linhaExtratoHtml(l, opcoes)).join('')}`).join('');
}

function origemDaLinha(l) {
    if (l.fonte === 'pedido') {
        const etapa = l.grupo === 'andamento' && l.etapa ? ` · ${escaparHtml(String(l.etapa).toLowerCase())}` : '';
        return (l.canal ? `🛒 ${escaparHtml(l.canal)}` : '🛒 Pedido') + etapa;
    }
    if (l.fonte === 'frete') return '🚚 frete do pedido';
    const partes = [];
    if (l.categoria) partes.push(escaparHtml(l.categoria));
    const d = l.registro || {};
    if (d.origem === 'compra_filamento') partes.push('🧵 via Estoque');
    if (d.origem === 'compra_impressora') partes.push('🖨️ via Impressoras');
    if (d.manutencao_id) partes.push('🔧 via Manutenção');
    if (d.custo_fixo_id) partes.push('🔁 conta fixa');
    if (l.fonte === 'entrada') partes.push('➕ entrada manual');
    return partes.join(' · ');
}

const ICONE_CHECK_FIN = '<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg>';
const ICONE_DESFAZER_FIN = '<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';

// Ações: primeiro o botão principal com verbo (Recebi / Paguei), depois os ícones (desfazer, editar, ver, excluir)
function acoesDaLinha(l) {
    const botao = (acao, icone, dica, cores) => `<button type="button" onclick="${acao}" title="${dica}" aria-label="${dica}" class="p-1 rounded-md transition ${cores}">${icone}</button>`;
    const principal = (acao, rotulo, dica) => `<button type="button" onclick="${acao}" title="${dica}" class="inline-flex items-center gap-1 h-6 px-2 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition shadow-sm">${ICONE_CHECK_FIN}${rotulo}</button>`;
    const desfazer = (acao, dica) => botao(acao, ICONE_DESFAZER_FIN, dica, 'text-slate-400 hover:text-amber-300 hover:bg-amber-500/10');
    const pendente = l.situacao === 'a_pagar' || l.situacao === 'a_receber';
    // Três posições fixas (principal | editar | ver ou excluir) para os ícones ficarem alinhados entre as linhas
    const slots = (a, b, c) => `<span class="inline-flex justify-end w-[76px]">${a || ''}</span><span class="inline-flex justify-center w-6">${b || ''}</span><span class="inline-flex justify-center w-6">${c || ''}</span>`;
    const partes = [];

    if (l.fonte === 'pedido' || l.fonte === 'frete') {
        if (l.fonte === 'pedido' && !l.parcela) {
            partes.push(pendente
                ? principal(`receberPedidoFinanceiro(${l.pedidoId})`, 'Recebi', 'Informar quanto caiu na conta e quando')
                : desfazer(`desfazerRecebimentoFinanceiro(${l.pedidoId})`, 'Desfazer: voltar para A receber'));
        }
        return slots(partes[0], '', botao(`abrirDetalhesPedido(${l.pedidoId})`, ICONE_ABRIR_FIN, 'Ver o pedido', 'text-slate-400 hover:text-white hover:bg-slate-800'));
    }

    const tipo = l.fonte === 'entrada' ? 'entrada' : 'saida';
    const d = l.registro;
    partes.push(pendente
        ? principal(`alternarSituacaoFinanceiro('${l.fonte}', ${d.id})`, tipo === 'entrada' ? 'Recebi' : 'Paguei', `Marcar como ${tipo === 'entrada' ? 'recebido' : 'pago'} hoje (dá para ajustar a data no ✏️)`)
        : desfazer(`alternarSituacaoFinanceiro('${l.fonte}', ${d.id})`, `Desfazer: voltar para ${tipo === 'entrada' ? 'A receber' : 'A pagar'}`));
    partes.push(botao(`abrirModalLancamento('${tipo}', ${d.id})`, ICONE_EDITAR_FIN, d.origem ? 'Editar data, valor ou pagamento' : 'Editar', 'text-slate-400 hover:text-white hover:bg-slate-800'));
    if (d.origem === 'compra_filamento') partes.push(botao(`trocarAba('estoque'); carregarFilamentos();`, ICONE_ABRIR_FIN, 'Compra de filamento: corrija ou exclua no Estoque (Histórico)', 'text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10'));
    else if (d.origem === 'compra_impressora') partes.push(botao(`trocarAba('manutencao'); inicializarModuloManutencao();`, ICONE_ABRIR_FIN, 'Compra da impressora: corrija no ✏️ da impressora', 'text-slate-400 hover:text-indigo-300 hover:bg-indigo-500/10'));
    else partes.push(botao(`excluirLancamentoFinanceiro('${tipo}', ${d.id})`, ICONE_EXCLUIR_FIN, 'Excluir', 'text-slate-400 hover:text-red-300 hover:bg-red-500/10'));
    return slots(partes[0], partes[1], partes[2]);
}

// Uma linha do extrato (também usada nos pop-ups dos cartões)
function linhaExtratoHtml(l, { comAcoes = true } = {}) {
    const entrada = l.sentido === 'entrada';
    const pendente = l.situacao === 'a_pagar' || l.situacao === 'a_receber';
    const origem = origemDaLinha(l);
    return `
        <tr class="hover:bg-slate-800/40 transition ${l.atrasado ? 'bg-red-950/10' : ''}">
            <td class="py-2 px-3 font-mono whitespace-nowrap ${l.atrasado ? 'text-red-300' : 'text-slate-400'}">${diaMes(l.data)}${!mesesSelecionadosFin().includes(l.data.slice(0, 7)) ? `<span class="block text-[9px]">${l.data.slice(0, 4)}</span>` : ''}</td>
            <td class="py-2 px-3">
                <div class="font-semibold text-slate-100 truncate" title="${escaparHtml(l.descricao)}">${escaparHtml(l.descricao)}</div>
                ${origem || l.detalhe ? `<div class="text-[10px] text-slate-500">${origem}${origem && l.detalhe ? ' · ' : ''}${l.detalhe ? escaparHtml(l.detalhe) : ''}</div>` : ''}
            </td>
            <td class="py-2 px-3">${etiquetaSituacaoFinanceiro(l)}</td>
            <td class="py-2 px-3 text-right font-mono font-bold whitespace-nowrap ${entrada ? 'text-emerald-400' : 'text-rose-300'} ${pendente ? 'opacity-70' : ''}">${entrada ? '+' : '−'} ${moedaBR(l.valor)}</td>
            ${comAcoes ? `<td class="py-2 px-3"><div class="flex items-center justify-end gap-1">${acoesDaLinha(l)}</div></td>` : ''}
        </tr>`;
}

function renderizarExtratoFinanceiro() {
    const elAbas = document.getElementById('fin-filtros');
    if (elAbas) {
        elAbas.innerHTML = ABAS_EXTRATO.map(a => {
            const ativo = filtroExtratoFinanceiro === a.codigo;
            const qtd = linhasDoFiltroFinanceiro(a.codigo).length;
            return `<button type="button" onclick="filtrarExtratoFinanceiro('${a.codigo}')" class="h-7 px-3 rounded-lg text-[11px] font-semibold transition ${ativo ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}">${a.rotulo} <span class="font-mono ${ativo ? 'text-indigo-100' : 'text-slate-500'}">${qtd}</span></button>`;
        }).join('');
    }

    const corpo = document.getElementById('fin-extrato');
    if (!corpo) return;
    const busca = (document.getElementById('fin-busca')?.value || '').trim().toLowerCase();
    const linhas = linhasDoFiltroFinanceiro(filtroExtratoFinanceiro)
        .filter(l => !busca || `${l.descricao} ${l.categoria || ''} ${l.canal || ''}`.toLowerCase().includes(busca));

    const vazio = {
        tudo: 'Nada neste mês. Use <strong class="not-italic text-slate-400">+ Saída</strong> ou <strong class="not-italic text-slate-400">+ Entrada</strong>.',
        a_pagar: mesFinanceiro() < hojeISO().slice(0, 7) ? 'Mês encerrado: o que ficou sem pagar aparece no mês atual, como atrasado.' : 'Nada a pagar. 🎉',
        a_receber: mesFinanceiro() < hojeISO().slice(0, 7) ? 'Mês encerrado: o que ficou sem receber aparece no mês atual, como atrasado.' : 'Nada a receber.'
    }[filtroExtratoFinanceiro];
    corpo.innerHTML = linhas.length
        ? (filtroExtratoFinanceiro === 'a_receber'
            ? linhasAReceberAgrupadasHtml([...linhas].sort((a, b) => a.data.localeCompare(b.data)))
            : linhas.map(l => linhaExtratoHtml(l)).join(''))
        : `<tr><td colspan="5" class="py-6 text-center text-slate-500 italic">${vazio}</td></tr>`;

    const rodape = document.getElementById('fin-extrato-rodape');
    if (rodape) {
        const ent = somarValores(linhas.filter(l => l.sentido === 'entrada'));
        const sai = somarValores(linhas.filter(l => l.sentido === 'saida'));
        rodape.innerHTML = linhas.length ? `
            <span class="text-slate-500">${linhas.length} lançamento(s)</span>
            ${ent ? `<span class="text-slate-400">entradas <strong class="font-mono text-emerald-400">${moedaBR(ent)}</strong></span>` : ''}
            ${sai ? `<span class="text-slate-400">saídas <strong class="font-mono text-rose-300">${moedaBR(sai)}</strong></span>` : ''}` : '';
    }
}

// Clique na situação: pago ⇄ pendente (despesa) ou recebido ⇄ a receber (entrada manual)
async function alternarSituacaoFinanceiro(fonte, id) {
    const linha = extratoFinanceiro.find(l => l.fonte === fonte && l.registro?.id === id);
    if (!linha) return;
    const hoje = hojeISO();
    try {
        const client = obterSupabaseClient();
        const { error } = fonte === 'despesa'
            ? await client.from('despesas').update({ pago: !linha.registro.pago, data_pagamento: linha.registro.pago ? null : hoje }).eq('id', id)
            : await client.from('entradas').update({ recebido: !linha.registro.recebido, data_recebimento: linha.registro.recebido ? null : hoje }).eq('id', id);
        if (error) throw error;
        await carregarFinanceiro();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao atualizar', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

async function excluirLancamentoFinanceiro(tipo, id) {
    const linha = extratoFinanceiro.find(l => l.fonte === (tipo === 'saida' ? 'despesa' : 'entrada') && l.registro?.id === id);
    const r = linha?.registro;
    if (!r) return;
    const fixo = tipo === 'saida' && r.custo_fixo_id;
    const resposta = await dialogoConfirmar({
        titulo: tipo === 'saida' ? 'Excluir saída?' : 'Excluir entrada?',
        icone: `<span class="text-red-300">${ICONE_EXCLUIR_FIN}</span>`,
        tipo: 'perigo',
        confirmar: 'Excluir',
        mensagem: `<p><strong class="text-slate-100">${escaparHtml(r.descricao)}</strong> · ${moedaBR(r.valor)} · ${diaMes(r.data)}</p>
            ${fixo ? '<p class="text-slate-400">É uma conta fixa: some só deste mês. Para parar de lançar nos próximos meses, encerre a conta em 🔁 Fixos.</p>' : ''}
            ${r.manutencao_id ? '<p class="text-slate-400">O registro da manutenção continua no histórico da impressora.</p>' : ''}`
    });
    if (resposta !== 'confirmar') return;
    try {
        const client = obterSupabaseClient();
        // Conta fixa: zera em vez de apagar, para a geração automática não recriar o lançamento do mês
        const { error } = tipo === 'entrada'
            ? await client.from('entradas').delete().eq('id', id)
            : fixo
                ? await client.from('despesas').update({ valor: 0, pago: true, observacao: 'Lançamento cancelado' }).eq('id', id)
                : await client.from('despesas').delete().eq('id', id);
        if (error) throw error;
        await carregarFinanceiro();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao excluir', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

// ==========================================
// POP-UP + SAÍDA / + ENTRADA (NOVO OU EDITAR)
// ==========================================
function opcoesCategoriaLancamento(tipo, selecionada) {
    const base = tipo === 'entrada' ? CATEGORIAS_ENTRADA : CATEGORIAS_DESPESA.filter(c => c !== CATEGORIA_INVESTIMENTO);
    const usadas = (tipo === 'entrada' ? categoriasUsadasEntrada : categoriasUsadasSaida)
        .filter(c => !base.includes(c) && c !== CATEGORIA_INVESTIMENTO && c !== CATEGORIA_FILAMENTO);
    const todas = [...base, ...usadas.sort((a, b) => a.localeCompare(b, 'pt-BR'))];
    if (selecionada && !todas.includes(selecionada)) todas.push(selecionada);
    return todas.map(c => `<option value="${escaparHtml(c)}" ${c === selecionada ? 'selected' : ''}>${escaparHtml(c)}</option>`).join('') +
        `<option value="${OPCAO_OUTRA_CATEGORIA}">➕ Outra (criar)…</option>`;
}

function escolherNaturezaLancamento(natureza) {
    naturezaLancamento = natureza;
    atualizarCamposLancamento();
}

function atualizarCamposLancamento() {
    const edicao = !!lancamentoEmEdicao?.registro;
    const tipo = lancamentoEmEdicao?.tipo || 'saida';
    const saida = tipo === 'saida';
    const registro = lancamentoEmEdicao?.registro;
    const deCompra = !!registro?.origem;
    const investimento = saida && (edicao ? registro.categoria === CATEGORIA_INVESTIMENTO : naturezaLancamento === 'investimento');
    const mostrar = (id, sim) => document.getElementById(id)?.classList.toggle('hidden', !sim);

    // Despesa | Investimento
    mostrar('lanc-bloco-natureza', saida && !edicao);
    document.querySelectorAll('#lanc-bloco-natureza [data-natureza]').forEach(b => {
        const ativo = b.dataset.natureza === naturezaLancamento;
        b.className = `h-7 rounded-lg text-[11px] font-semibold transition ${ativo ? (b.dataset.natureza === 'investimento' ? 'bg-purple-600 text-white' : 'bg-indigo-600 text-white') : 'text-slate-400 hover:text-slate-200'}`;
    });
    const dica = document.getElementById('lanc-dica-natureza');
    if (dica) {
        dica.classList.toggle('hidden', !saida || edicao);
        dica.textContent = investimento
            ? 'Bem da empresa (AMS, secador, computador...). Sai do caixa, mas não diminui o lucro das vendas. Impressora e filamento são lançados nas abas deles.'
            : 'Gasto do dia a dia: aluguel, almoço, embalagem, internet... Diminui o lucro do mês.';
    }

    // Categoria (investimento e pagamentos de compra têm categoria fixa)
    const sel = document.getElementById('lanc-categoria');
    mostrar('lanc-bloco-categoria', !investimento && !deCompra);
    mostrar('lanc-bloco-categoria-outra', sel?.value === OPCAO_OUTRA_CATEGORIA && !investimento && !deCompra);
    mostrar('lanc-bloco-impressora', saida && !deCompra && (investimento || sel?.value === 'Manutenção & Peças'));
    if (investimento && !deCompra) {
        // No investimento a categoria some: a impressora (upgrade de qual?) fica no lugar dela
        document.getElementById('lanc-bloco-categoria').classList.remove('hidden');
        document.getElementById('lanc-bloco-categoria').firstElementChild.classList.add('hidden');
    } else {
        document.getElementById('lanc-bloco-categoria').firstElementChild.classList.remove('hidden');
    }

    // Forma de pagamento e opções (só no lançamento novo de saída)
    const blocoPag = document.getElementById('lanc-bloco-pagamento');
    blocoPag.classList.toggle('hidden', !saida || edicao);
    const modo = (typeof blocosPagamento !== 'undefined' && blocosPagamento['lanc-bloco-pagamento']?.modo) || 'vista';
    mostrar('lanc-bloco-opcoes', !edicao);
    mostrar('lanc-linha-pendente', !edicao && (!saida || modo === 'vista') && !document.getElementById('lanc-repete')?.checked);
    mostrar('lanc-linha-repete', !edicao && saida && !investimento && modo === 'vista');
    const rotuloPendente = document.getElementById('lanc-rotulo-pendente');
    if (rotuloPendente) rotuloPendente.innerHTML = saida
        ? 'Ainda não paguei <span class="text-[10px] text-slate-500">(vence na data acima; fica em A pagar)</span>'
        : 'Ainda não recebi <span class="text-[10px] text-slate-500">(fica em A receber)</span>';
    const repete = !edicao && saida && !investimento && modo === 'vista' && document.getElementById('lanc-repete')?.checked;
    document.getElementById('lanc-rotulo-valor').textContent = repete ? 'Valor por mês (R$) *' : (saida && !edicao && modo !== 'vista' ? 'Valor total (R$) *' : 'Valor (R$) *');
    document.getElementById('lanc-rotulo-data').textContent = repete ? 'Primeiro vencimento *' : (saida && !edicao && modo !== 'vista' ? 'Data da compra *' : 'Data *');

    // Edição: pago/recebido
    mostrar('lanc-bloco-quitacao', edicao);
    document.getElementById('lanc-rotulo-quitado').textContent = saida ? 'Pago' : 'Recebido';
    document.getElementById('lanc-rotulo-data-quitacao').textContent = saida ? 'Pago em' : 'Recebido em';
    mostrar('lanc-bloco-data-quitacao', edicao && document.getElementById('lanc-quitado')?.checked);
}

async function abrirModalLancamento(tipo, id = null) {
    const saida = tipo === 'saida';
    let registro = null;
    if (id) {
        registro = extratoFinanceiro.find(l => l.registro?.id === id && l.fonte === (saida ? 'despesa' : 'entrada'))?.registro;
        if (!registro) {
            const { data } = await obterSupabaseClient().from(saida ? 'despesas' : 'entradas').select('*').eq('id', id).single();
            registro = data;
        }
        if (!registro) return;
    }
    lancamentoEmEdicao = { tipo, registro };
    naturezaLancamento = registro?.categoria === CATEGORIA_INVESTIMENTO ? 'investimento' : 'despesa';

    document.getElementById('form-lancamento').reset();
    const titulo = registro
        ? (registro.origem ? '✏️ Editar pagamento de compra' : saida ? '✏️ Editar saída' : '✏️ Editar entrada')
        : (saida ? '💸 + Saída' : '💰 + Entrada');
    document.getElementById('lanc-titulo').textContent = titulo;

    const hoje = hojeISO();
    const mesRef = mesFinanceiro();
    const dataPadrao = hoje.slice(0, 7) === mesRef ? hoje : `${mesRef}-01`;
    document.getElementById('lanc-descricao').value = registro?.descricao || '';
    document.getElementById('lanc-descricao').placeholder = saida ? 'Ex: Aluguel de novembro, almoço, caixas de papelão' : 'Ex: Aporte inicial, empréstimo do banco';
    document.getElementById('lanc-valor').value = registro ? registro.valor : '';
    document.getElementById('lanc-data').value = registro ? registro.data : dataPadrao;
    document.getElementById('lanc-observacao').value = registro?.observacao || '';
    document.getElementById('lanc-categoria').innerHTML = opcoesCategoriaLancamento(tipo, registro?.categoria || (saida ? 'Outros' : 'Aporte do dono'));
    document.getElementById('lanc-categoria-outra').value = '';

    const selImp = document.getElementById('lanc-impressora');
    const impressoras = (typeof listaImpressorasGlobal !== 'undefined') ? listaImpressorasGlobal : [];
    selImp.innerHTML = `<option value="">— Nenhuma / geral —</option>` + impressoras.map(i =>
        `<option value="${i.id}" ${registro?.impressora_id === i.id ? 'selected' : ''}>${escaparHtml(i.nome)}</option>`).join('');

    if (registro) {
        const quitado = saida ? registro.pago : registro.recebido;
        document.getElementById('lanc-quitado').checked = !!quitado;
        document.getElementById('lanc-data-quitacao').value = (saida ? registro.data_pagamento : registro.data_recebimento) || hoje;
    }

    const aviso = document.getElementById('lanc-aviso');
    aviso.classList.toggle('hidden', !(registro?.origem || registro?.custo_fixo_id));
    aviso.textContent = registro?.origem
        ? 'Pagamento gerado por uma compra (Estoque ou Impressoras). Aqui dá para ajustar data, valor e se já foi pago.'
        : registro?.custo_fixo_id ? 'Lançamento deste mês de uma conta fixa. Mudanças aqui valem só para este mês.' : '';

    // Bloco de forma de pagamento (montado uma vez)
    if (!document.querySelector('#lanc-bloco-pagamento [data-pag]')) {
        montarBlocoPagamento('lanc-bloco-pagamento', {
            obterTotal: () => parseFloat(document.getElementById('lanc-valor')?.value) || 0,
            obterData: () => document.getElementById('lanc-data')?.value
        });
        document.getElementById('lanc-bloco-pagamento').addEventListener('click', () => atualizarCamposLancamento());
    }
    reiniciarBlocoPagamento('lanc-bloco-pagamento');

    atualizarCamposLancamento();
    document.getElementById('lanc-botao-salvar').textContent = registro ? 'Salvar' : (saida ? 'Lançar saída' : 'Lançar entrada');
    document.getElementById('modal-lancamento').classList.remove('hidden');
    document.getElementById('lanc-descricao').focus();
}

function fecharModalLancamento() {
    document.getElementById('modal-lancamento')?.classList.add('hidden');
    lancamentoEmEdicao = null;
}

async function salvarLancamento(e) {
    if (e) e.preventDefault();
    const { tipo, registro } = lancamentoEmEdicao || { tipo: 'saida' };
    const saida = tipo === 'saida';
    const edicao = !!registro;
    const descricao = document.getElementById('lanc-descricao').value.trim();
    const valor = parseFloat(document.getElementById('lanc-valor').value);
    const data = document.getElementById('lanc-data').value;
    const observacao = document.getElementById('lanc-observacao').value.trim() || null;
    const investimento = saida && (edicao ? registro.categoria === CATEGORIA_INVESTIMENTO : naturezaLancamento === 'investimento');

    let categoria = document.getElementById('lanc-categoria').value;
    if (categoria === OPCAO_OUTRA_CATEGORIA) categoria = document.getElementById('lanc-categoria-outra').value.trim();
    if (investimento) categoria = CATEGORIA_INVESTIMENTO;
    if (registro?.origem) categoria = registro.categoria;

    if (!descricao || !(valor >= 0) || !data || !categoria) {
        await dialogoAviso({ titulo: 'Campos obrigatórios', mensagem: 'Preencha a descrição, o valor, a data e a categoria.' });
        return;
    }
    const impressoraTexto = document.getElementById('lanc-impressora').value;
    const impressoraId = saida && !document.getElementById('lanc-bloco-impressora').classList.contains('hidden') && impressoraTexto ? parseInt(impressoraTexto, 10) : null;

    const client = obterSupabaseClient();
    try {
        if (edicao) {
            const quitado = document.getElementById('lanc-quitado').checked;
            const dataQuitacao = quitado ? (document.getElementById('lanc-data-quitacao').value || data) : null;
            const dados = saida
                ? { descricao, valor, data, observacao, pago: quitado, data_pagamento: dataQuitacao }
                : { descricao, valor, data, observacao, recebido: quitado, data_recebimento: dataQuitacao };
            if (!registro.origem) {
                dados.categoria = categoria;
                if (saida) dados.impressora_id = impressoraId ?? (registro.manutencao_id ? registro.impressora_id : null);
            }
            const { error } = await client.from(saida ? 'despesas' : 'entradas').update(dados).eq('id', registro.id);
            if (error) throw error;
        } else if (!saida) {
            const pendente = document.getElementById('lanc-pendente').checked;
            const { error } = await client.from('entradas').insert([{ descricao, categoria, valor, data, observacao,
                recebido: !pendente, data_recebimento: pendente ? null : data }]);
            if (error) throw error;
        } else {
            const pagamento = lerBlocoPagamento('lanc-bloco-pagamento');
            if (pagamento.erro) { await dialogoAviso({ titulo: 'Forma de pagamento', mensagem: pagamento.erro }); return; }
            const repete = !investimento && pagamento.parcelas === 0 && document.getElementById('lanc-repete').checked;

            if (repete) {
                // Conta fixa: cria o modelo e o lançamento do mês sai pela geração automática
                const { error } = await client.from('custos_fixos').insert([{
                    nome: descricao, valor, categoria, dia_vencimento: parseInt(data.slice(8, 10), 10),
                    inicio: `${data.slice(0, 7)}-01`, fim: null
                }]);
                if (error) throw error;
                if (typeof carregarCustosFixos === 'function') await carregarCustosFixos();
            } else if (pagamento.parcelas > 0) {
                const { error } = await client.rpc('lancar_pagamentos_compra', {
                    p_descricao: descricao, p_categoria: categoria, p_origem: null, p_data: data, p_total: valor,
                    p_entrada: pagamento.entrada, p_parcelas: pagamento.parcelas, p_primeira_parcela: pagamento.primeira,
                    p_impressora_id: impressoraId
                });
                if (error) throw error;
            } else {
                const pendente = document.getElementById('lanc-pendente').checked;
                const { error } = await client.from('despesas').insert([{ descricao, categoria, valor, data, observacao,
                    pago: !pendente, data_pagamento: pendente ? null : data, impressora_id: impressoraId }]);
                if (error) throw error;
            }
        }
        fecharModalLancamento();
        await carregarFinanceiro();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao salvar', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

// ==========================================
// CONTAS FIXAS (pop-up com a lista; edição no pop-up de custo fixo do despesas.js)
// ==========================================
async function abrirModalCustosFixos() {
    if (typeof carregarCustosFixos === 'function') await carregarCustosFixos();
    document.getElementById('modal-lista-fixos')?.classList.remove('hidden');
}
function fecharModalCustosFixos() {
    document.getElementById('modal-lista-fixos')?.classList.add('hidden');
}

// ==========================================
// POP-UP DOS CARTÕES: "quais são esses valores?"
// ==========================================
// Origem em texto simples (sem ícones), para a coluna Origem das tabelas dos pop-ups
function origemTextoFin(l) {
    if (l.fonte === 'pedido') return l.canal || 'Pedido';
    if (l.fonte === 'frete') return 'Frete do pedido';
    const d = l.registro || {};
    const partes = [l.categoria || (l.fonte === 'entrada' ? 'Entrada' : 'Outros')];
    if (d.origem === 'compra_filamento') partes.push('via Estoque');
    else if (d.origem === 'compra_impressora') partes.push('via Impressoras');
    else if (d.manutencao_id) partes.push('via Manutenção');
    else if (d.custo_fixo_id) partes.push('conta fixa');
    return partes.join(' · ');
}

// Tabela dos pop-ups Entrou, Saiu, A pagar e extrato do Saldo: mesmo padrão da tabela do Vendas
// (cabeçalho, colunas fixas e centralizadas, status com bolinha e total no rodapé)
// Ações do extrato do Saldo (só consulta): desfazer (volta para A receber / A pagar) e ver o pedido.
// Recebi / Paguei ficam nos cartões de Pendências; editar e excluir, nos pop-ups Entrou e Saiu.
function acoesExtratoSaldo(l) {
    const botao = (acao, icone, dica, cores) => `<button type="button" onclick="${acao}" title="${dica}" aria-label="${dica}" class="p-1 rounded-md transition ${cores}">${icone}</button>`;
    const desfazer = (acao, dica) => botao(acao, ICONE_DESFAZER_FIN, dica, 'text-slate-400 hover:text-amber-300 hover:bg-amber-500/10');
    const verPedido = (id) => botao(`fecharDetalheCartaoFinanceiro(); abrirDetalhesPedido(${id})`, ICONE_ABRIR_FIN, 'Ver o pedido', 'text-slate-400 hover:text-white hover:bg-slate-800');
    const slots = (a, b) => `<span class="inline-flex justify-center w-6">${a || ''}</span><span class="inline-flex justify-center w-6">${b || ''}</span>`;
    if (l.fonte === 'pedido' || l.fonte === 'frete') {
        const podeDesfazer = l.fonte === 'pedido' && !l.parcela && l.situacao === 'recebido';
        return slots(podeDesfazer ? desfazer(`desfazerRecebimentoFinanceiro(${l.pedidoId})`, 'Desfazer: voltar para A receber') : '', verPedido(l.pedidoId));
    }
    const entrada = l.fonte === 'entrada';
    return slots(desfazer(`alternarSituacaoFinanceiro('${l.fonte}', ${l.registro.id})`, `Desfazer: voltar para ${entrada ? 'A receber' : 'A pagar'}`), '');
}

function tabelaLinhasHtml(linhas, vazio, { rotulo = 'lançamento(s)', acoes = acoesDaLinha } = {}) {
    if (!linhas.length) return `<p class="text-slate-500 italic text-xs text-center py-3">${vazio}</p>`;
    const temEntrada = linhas.some(l => l.sentido === 'entrada');
    const temSaida = linhas.some(l => l.sentido !== 'entrada');
    const misto = temEntrada && temSaida;
    const total = linhas.reduce((acc, l) => acc + (misto && l.sentido !== 'entrada' ? -l.valor : l.valor), 0);
    const corTotal = misto ? (total >= 0 ? 'text-slate-100' : 'text-red-400') : temEntrada ? 'text-emerald-400' : 'text-rose-300';
    const periodo = mesesSelecionadosFin();
    const dataTexto = (d) => (periodo.includes(d.slice(0, 7)) ? diaMes(d) : `${diaMes(d)}/${d.slice(2, 4)}`);
    // Pedido a receber aparece como "A receber" (nunca "Atrasado"); atrasado vale para contas e entradas manuais
    const atrasadoDe = (l) => l.atrasado && !(l.situacao === 'a_receber' && l.fonte === 'pedido');
    const status = (l) => {
        const [texto, cor, bolinha] = {
            pago: ['Pago', 'text-emerald-300', 'bg-emerald-400'],
            recebido: ['Recebido', 'text-emerald-300', 'bg-emerald-400'],
            a_pagar: l.atrasado ? ['Atrasado', 'text-red-300', 'bg-red-400'] : ['A pagar', 'text-rose-300', 'bg-rose-400'],
            a_receber: l.fonte === 'pedido'
                ? ['A receber', 'text-sky-300', 'bg-sky-400']
                : (l.atrasado ? ['Atrasado', 'text-red-300', 'bg-red-400'] : ['A receber', 'text-sky-300', 'bg-sky-400'])
        }[l.situacao] || ['—', 'text-slate-400', 'bg-slate-500'];
        return `<span class="inline-flex items-center gap-1.5 text-[11px] font-semibold ${cor} truncate max-w-full"><span class="w-1.5 h-1.5 rounded-full ${bolinha} shrink-0"></span>${texto}</span>`;
    };
    return `
        <table class="tabela-centralizada w-full table-fixed text-left text-xs text-slate-300">
            <colgroup><col class="w-[9%]"><col class="w-[25%]"><col class="w-[21%]"><col class="w-[14%]"><col class="w-[15%]"><col class="w-[16%]"></colgroup>
            <thead class="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                <tr><th class="py-1.5 px-2 font-semibold">Data</th><th class="py-1.5 px-2 font-semibold">Descrição</th><th class="py-1.5 px-2 font-semibold">Origem</th>
                    <th class="py-1.5 px-2 font-semibold">Valor</th><th class="py-1.5 px-2 font-semibold">Status</th><th class="py-1.5 px-2 font-semibold">Ações</th></tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60">${linhas.map(l => {
                const entrada = l.sentido === 'entrada';
                return `
                <tr class="hover:bg-slate-800/40 ${atrasadoDe(l) ? 'bg-red-950/10' : ''}">
                    <td class="py-2 px-2 font-mono ${atrasadoDe(l) ? 'text-red-300' : 'text-slate-400'}">${dataTexto(l.data)}</td>
                    <td class="py-2 px-2 font-semibold text-slate-100 truncate" title="${escaparHtml([l.descricao, l.detalhe].filter(Boolean).join(' · '))}">${escaparHtml(l.descricao)}</td>
                    <td class="py-2 px-2 text-slate-400 truncate" title="${escaparHtml(origemTextoFin(l))}">${escaparHtml(origemTextoFin(l))}</td>
                    <td class="py-2 px-2 font-mono font-bold ${entrada ? 'text-emerald-400' : 'text-rose-300'}">${misto ? (entrada ? '+ ' : '− ') : ''}${moedaBR(l.valor)}</td>
                    <td class="py-2 px-2">${status(l)}</td>
                    <td class="py-2 px-1"><div class="flex items-center gap-1">${acoes(l)}${botaoHistoricoFin(l)}</div></td>
                </tr>`;
            }).join('')}</tbody>
            <tfoot class="border-t border-slate-700 font-bold">
                <tr><td class="py-2 px-2 text-slate-300" colspan="3">${linhas.length} ${rotulo}${misto ? ' · saldo' : ''}</td>
                    <td class="py-2 px-2 font-mono ${corTotal}">${moedaBR(total)}</td><td colspan="2"></td></tr>
            </tfoot>
        </table>`;
}

function secaoDetalheHtml(titulo, total, cor, conteudo) {
    return `
        <div class="space-y-1.5">
            <div class="flex items-center justify-between border-b border-slate-800 pb-1">
                <span class="text-[11px] font-bold text-slate-300 uppercase tracking-wide">${titulo}</span>
                <span class="font-mono font-bold text-sm ${cor}">${moedaBR(total)}</span>
            </div>
            ${conteudo}
        </div>`;
}

let cartaoDetalheAberto = null;
let opcoesDetalheAberto = {};
function abrirDetalheCartaoFinanceiro(tipo, opcoes = {}) {
    cartaoDetalheAberto = tipo;
    opcoesDetalheAberto = opcoes;
    const t = totaisFinanceiro();
    const nomeMes = rotuloPeriodoFin();
    // Pendências são sempre de hoje; o "previsto" e as pendências no Saldo só fazem sentido com o mês atual escolhido
    const mesPassado = !periodoEhMesAtualFin();
    const hojeTexto = `hoje, ${diaMes(hojeISO())}`;
    const de = (sentido, situacao) => extratoFinanceiro.filter(l => l.sentido === sentido && l.situacao === situacao);
    let titulo = '';
    let corpo = '';
    let acoesCabecalho = ''; // botões ao lado do título (ex.: Gerenciar contas fixas no A pagar)

    if (tipo === 'vendas') {
        // Tabelinha dos pedidos do período: data, pedido, canal, peças, valor, comissão e líquido
        const pedidos = opcoes.canal ? pedidosDoMesFinanceiro.filter(p => p.canal === opcoes.canal) : pedidosDoMesFinanceiro;
        titulo = `Vendas de ${nomeMes}${opcoes.canal ? ` · ${opcoes.canal}` : ''}`;
        const bolinha = (p) => p.mesAMes
            ? '<span class="w-2 h-2 rounded-full bg-purple-400 shrink-0" title="Crédito recebido mês a mês"></span>'
            : p.recebido ? '<span class="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="Recebido"></span>'
                : '<span class="w-2 h-2 rounded-full bg-sky-400 shrink-0" title="A receber"></span>';
        const tot = { qtd: 0, valor: 0, taxa: 0, liquido: 0 };
        pedidos.forEach(p => { tot.qtd += p.qtd || 1; tot.valor += p.valor; tot.taxa += p.taxa || 0; tot.liquido += p.valor - (p.taxa || 0); });
        corpo = pedidos.length ? `
            <table class="tabela-centralizada w-full table-fixed text-left text-xs text-slate-300">
                <colgroup><col class="w-[9%]"><col class="w-[20%]"><col class="w-[17%]"><col class="w-[8%]"><col class="w-[14%]"><col class="w-[13%]"><col class="w-[14%]"><col class="w-[5%]"></colgroup>
                <thead class="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                    <tr><th class="py-1.5 px-2 font-semibold">Data</th><th class="py-1.5 px-2 font-semibold">Pedido</th><th class="py-1.5 px-2 font-semibold">Canal</th>
                        <th class="py-1.5 px-2 font-semibold text-right">Peças</th><th class="py-1.5 px-2 font-semibold text-right">Valor</th>
                        <th class="py-1.5 px-2 font-semibold text-right">Comissão</th><th class="py-1.5 px-2 font-semibold text-right">Líquido</th><th></th></tr>
                </thead>
                <tbody class="divide-y divide-slate-800/60">${pedidos.map(p => `
                    <tr class="hover:bg-slate-800/40">
                        <td class="py-2 px-2 font-mono text-slate-400">${diaMes(p.data)}</td>
                        <td class="py-2 px-2"><div class="flex items-center gap-1.5 min-w-0" title="${escaparHtml(p.comoRecebe)}">${bolinha(p)}<span class="font-semibold text-slate-100 truncate">${escaparHtml(p.descricao)}</span></div></td>
                        <td class="py-2 px-2 text-slate-400 truncate">${escaparHtml(p.canal)}</td>
                        <td class="py-2 px-2 text-right font-mono text-slate-300">${p.qtd || 1}</td>
                        <td class="py-2 px-2 text-right font-mono font-bold text-slate-100">${moedaBR(p.valor)}</td>
                        <td class="py-2 px-2 text-right font-mono ${p.taxa > 0.004 ? 'italic text-slate-100' : 'text-slate-600'}">${p.taxa > 0.004 ? moedaBR(p.taxa) : '—'}</td>
                        <td class="py-2 px-2 text-right font-mono font-bold text-emerald-400">${moedaBR(p.valor - (p.taxa || 0))}</td>
                        <td class="py-2 px-1 text-center"><button type="button" onclick="fecharDetalheCartaoFinanceiro(); abrirDetalhesPedido(${p.pedidoId})" title="Ver o pedido" class="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800">${ICONE_ABRIR_FIN}</button></td>
                    </tr>`).join('')}</tbody>
                <tfoot class="border-t border-slate-700 font-bold">
                    <tr><td class="py-2 px-2 text-slate-300" colspan="3">${pedidos.length} pedido(s)</td>
                        <td class="py-2 px-2 text-right font-mono text-slate-300">${tot.qtd}</td>
                        <td class="py-2 px-2 text-right font-mono text-slate-100">${moedaBR(tot.valor)}</td>
                        <td class="py-2 px-2 text-right font-mono italic text-slate-100">${tot.taxa > 0.004 ? moedaBR(tot.taxa) : '—'}</td>
                        <td class="py-2 px-2 text-right font-mono text-emerald-400">${moedaBR(tot.liquido)}</td><td></td></tr>
                </tfoot>
            </table>
            <div class="flex flex-wrap gap-x-3 text-[10px] text-slate-500">
                <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-emerald-400"></span>recebido</span>
                <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-sky-400"></span>a receber</span>
                <span class="inline-flex items-center gap-1"><span class="w-2 h-2 rounded-full bg-purple-400"></span>crédito mês a mês</span>
            </div>`
            : '<p class="text-slate-500 italic text-xs text-center py-3">Nenhum pedido feito no período.</p>';
    } else if (tipo === 'produtos') {
        // Quais produtos foram vendidos no período: peças, em quantos pedidos, quanto venderam e o % das vendas
        titulo = `Produtos vendidos de ${nomeMes}`;
        const pedidos = pedidosDoMesFinanceiro;
        const porProduto = {};
        pedidos.forEach(p => {
            const g = porProduto[p.produto] || (porProduto[p.produto] = { pecas: 0, pedidos: 0, valor: 0 });
            g.pecas += p.qtd || 1; g.pedidos += 1; g.valor += p.valor;
        });
        // Mais peças primeiro; empate, quem vendeu mais
        const linhas = Object.entries(porProduto).sort((a, b) => b[1].pecas - a[1].pecas || b[1].valor - a[1].valor);
        const totalPecas = linhas.reduce((acc, [, g]) => acc + g.pecas, 0);
        const totalVendido = linhas.reduce((acc, [, g]) => acc + g.valor, 0);
        const pct = (v) => `${totalVendido > 0 ? Math.round((v / totalVendido) * 100) : 0}%`;
        corpo = linhas.length ? `
            <table class="tabela-centralizada w-full table-fixed text-left text-xs text-slate-300">
                <colgroup><col class="w-[38%]"><col class="w-[12%]"><col class="w-[12%]"><col class="w-[20%]"><col class="w-[18%]"></colgroup>
                <thead class="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                    <tr><th class="py-1.5 px-2 font-semibold">Produto</th><th class="py-1.5 px-2 font-semibold">Peças</th><th class="py-1.5 px-2 font-semibold">Pedidos</th>
                        <th class="py-1.5 px-2 font-semibold">Vendido</th><th class="py-1.5 px-2 font-semibold">% das vendas</th></tr>
                </thead>
                <tbody class="divide-y divide-slate-800/60">${linhas.map(([nome, g]) => `
                    <tr class="hover:bg-slate-800/40">
                        <td class="py-2 px-2 font-semibold text-slate-100 truncate" title="${escaparHtml(nome)}">${escaparHtml(nome)}</td>
                        <td class="py-2 px-2 font-mono font-bold text-slate-100">${g.pecas}</td>
                        <td class="py-2 px-2 font-mono text-slate-300">${g.pedidos}</td>
                        <td class="py-2 px-2 font-mono text-slate-300">${moedaBR(g.valor)}</td>
                        <td class="py-2 px-2 font-mono text-slate-300">${pct(g.valor)}</td>
                    </tr>`).join('')}</tbody>
                <tfoot class="border-t border-slate-700 font-bold">
                    <tr><td class="py-2 px-2 text-slate-300">${linhas.length} produto(s)</td>
                        <td class="py-2 px-2 font-mono text-slate-100">${totalPecas}</td>
                        <td class="py-2 px-2 font-mono text-slate-300">${pedidos.length}</td>
                        <td class="py-2 px-2 font-mono text-slate-100">${moedaBR(totalVendido)}</td>
                        <td class="py-2 px-2 font-mono text-slate-300">100%</td></tr>
                </tfoot>
            </table>`
            : '<p class="text-slate-500 italic text-xs text-center py-3">Nenhum produto vendido no período.</p>';
    } else if (tipo === 'ticket') {
        // Onde estão os pedidos maiores: ticket por canal, maior e menor pedido, peças por pedido
        titulo = `Ticket médio de ${nomeMes}`;
        const pedidos = pedidosDoMesFinanceiro;
        if (!pedidos.length) {
            corpo = '<p class="text-slate-500 italic text-xs text-center py-3">Nenhum pedido feito no período.</p>';
        } else {
            const porCanal = {};
            pedidos.forEach(p => {
                const c = porCanal[p.canal] || (porCanal[p.canal] = { grupos: new Set(), pedidos: 0, valor: 0, pecas: 0 });
                c.grupos.add(p.grupo || p.pedidoId); c.pedidos = c.grupos.size; c.valor += p.valor; c.pecas += p.qtd || 1;
            });
            // Pedido com vários produtos conta como 1 pedido
            const qtdPedidosTicket = contarPedidosFin(pedidos);
            // Ordem: quem mais vendeu primeiro (a faixa vai da maior fatia para a menor)
            const linhasCanal = Object.entries(porCanal).sort((a, b) => b[1].valor - a[1].valor);
            const totalVendido = linhasCanal.reduce((acc, [, c]) => acc + c.valor, 0);
            const pctDe = (c) => (totalVendido > 0 ? (c.valor / totalVendido) * 100 : 100 / linhasCanal.length);
            const pctTexto = (p) => `${Math.round(p)}%`;
            const porPedido = (n) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
            const bolinhaCanal = (nome) => `<span class="w-2 h-2 rounded-full ${corCanalFin(nome)} shrink-0"></span>`;
            // Faixa única (100% = vendas do período): nome e % em cima de cada fatia (os números ficam na tabela)
            const faixaCanais = faixaProporcaoFin(linhasCanal.map(([nome, c]) => [nome, c.valor]), corCanalFin,
                (nome, pct) => `${nome}: ${pct} das vendas · ticket ${moedaBR(porCanal[nome].valor / porCanal[nome].pedidos)}`);
            // Tabela no padrão das outras: Canal | Pedidos | Peças/pedido | Ticket médio | Vendido | % do total
            const tabelaCanais = `
                <table class="tabela-centralizada w-full table-fixed text-left text-xs text-slate-300">
                    <colgroup><col class="w-[26%]"><col class="w-[12%]"><col class="w-[16%]"><col class="w-[16%]"><col class="w-[16%]"><col class="w-[14%]"></colgroup>
                    <thead class="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                        <tr><th class="py-1.5 px-2 font-semibold">Canal</th><th class="py-1.5 px-2 font-semibold">Pedidos</th><th class="py-1.5 px-2 font-semibold">Peças/pedido</th>
                            <th class="py-1.5 px-2 font-semibold">Ticket médio</th><th class="py-1.5 px-2 font-semibold">Vendido</th><th class="py-1.5 px-2 font-semibold">% do total</th></tr>
                    </thead>
                    <tbody class="divide-y divide-slate-800/60">${linhasCanal.map(([nome, c]) => `
                        <tr class="hover:bg-slate-800/40">
                            <td class="py-2 px-2"><span class="inline-flex items-center gap-1.5 font-semibold text-slate-100">${bolinhaCanal(nome)}${escaparHtml(nome)}</span></td>
                            <td class="py-2 px-2 font-mono text-slate-300">${c.pedidos}</td>
                            <td class="py-2 px-2 font-mono text-slate-300">${porPedido(c.pecas / c.pedidos)}</td>
                            <td class="py-2 px-2 font-mono font-bold text-slate-100">${moedaBR(c.valor / c.pedidos)}</td>
                            <td class="py-2 px-2 font-mono text-slate-300">${moedaBR(c.valor)}</td>
                            <td class="py-2 px-2 font-mono text-slate-300">${pctTexto(pctDe(c))}</td>
                        </tr>`).join('')}</tbody>
                    <tfoot class="border-t border-slate-700 font-bold">
                        <tr><td class="py-2 px-2 text-slate-300">Total</td>
                            <td class="py-2 px-2 font-mono text-slate-300">${qtdPedidosTicket}</td>
                            <td class="py-2 px-2 font-mono text-slate-300">${porPedido(linhasCanal.reduce((acc, [, c]) => acc + c.pecas, 0) / qtdPedidosTicket)}</td>
                            <td class="py-2 px-2 font-mono text-slate-100">${moedaBR(totalVendido / qtdPedidosTicket)}</td>
                            <td class="py-2 px-2 font-mono text-slate-100">${moedaBR(totalVendido)}</td>
                            <td class="py-2 px-2 font-mono text-slate-300">100%</td></tr>
                    </tfoot>
                </table>`;
            const ordenados = [...pedidos].sort((a, b) => b.valor - a.valor);
            const maior = ordenados[0];
            const menor = ordenados[ordenados.length - 1];
            const pecas = pedidos.reduce((acc, p) => acc + (p.qtd || 1), 0);
            const destaque = (rotulo, p) => `
                <button type="button" onclick="fecharDetalheCartaoFinanceiro(); abrirDetalhesPedido(${p.pedidoId})" class="text-left bg-slate-950/60 border border-slate-800 hover:border-slate-600 rounded-xl p-2.5 transition">
                    <span class="block text-[10px] text-slate-500 uppercase font-bold">${rotulo}</span>
                    <span class="block font-mono font-bold text-white">${moedaBR(p.valor)}</span>
                    <span class="block text-[10px] text-slate-400 truncate">${escaparHtml(p.descricao)} · ${escaparHtml(p.canal)} · ${p.qtd || 1} peça(s)</span>
                </button>`;
            corpo = `
                <div class="grid grid-cols-3 gap-2">
                    <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5"><span class="block text-[10px] text-slate-500 uppercase font-bold">Ticket médio</span><span class="block font-mono font-bold text-white">${moedaBR(somarValores(pedidos) / qtdPedidosTicket)}</span><span class="block text-[10px] text-slate-400">${qtdPedidosTicket} pedido(s)</span></div>
                    ${destaque('Maior pedido', maior)}
                    ${destaque('Menor pedido', menor)}
                </div>
                <div class="space-y-3">
                    <span class="flex justify-between text-[11px] font-bold text-slate-300 uppercase tracking-wide border-b border-slate-800 pb-1">Ticket por canal<span class="normal-case font-normal text-slate-500 tracking-normal">faixa = quanto cada canal representa das vendas do período</span></span>
                    ${faixaCanais}
                    ${tabelaCanais}
                </div>`;
        }
    } else if (tipo === 'entrou') {
        titulo = `O que entrou em ${nomeMes}`;
        const linhas = de('entrada', 'recebido');
        corpo = tabelaLinhasHtml(linhas, 'Nada entrou neste mês.', { rotulo: 'entrada(s)' })
            + linkExcluidosFin('entradas');
    } else if (tipo === 'saiu') {
        const linhas = de('saida', 'pago').filter(l => !opcoes.categoria || (l.fonte === 'frete' ? 'Frete' : (l.categoria || 'Outros')) === opcoes.categoria);
        titulo = `O que saiu em ${nomeMes}${opcoes.categoria ? ` · ${opcoes.categoria}` : ''}`;
        corpo = tabelaLinhasHtml(linhas, 'Nada foi pago neste mês.', { rotulo: 'pagamento(s)' }) + linkExcluidosFin('despesas');
    } else if (tipo === 'a_receber') {
        // Mesmo padrão de tabela do Vendas, com a coluna Status e o botão Recebi
        titulo = `A receber · ${hojeTexto}`;
        // Quando o dinheiro deve cair: pedido = envio + dias do canal (ou estimado pelo prazo); parcela e entrada = a data delas
        const hojeAR = hojeISO();
        const caiEmDe = (l) => (l.fonte === 'pedido' && !l.parcela ? { data: l.caiEm || null, exata: !!l.caiEmExata } : { data: l.data, exata: true });
        const passou = (l) => { const c = caiEmDe(l); return !!c.data && c.exata && c.data < hojeAR; };
        // Ordem: o que já passou da data primeiro, depois pela data em que cai; sem data (ainda em produção) por último
        const linhas = de('entrada', 'a_receber').sort((a, b) => (passou(b) - passou(a)) || String(caiEmDe(a).data || '9999').localeCompare(String(caiEmDe(b).data || '9999')) || a.data.localeCompare(b.data));
        const celulaCaiEm = (l) => {
            const c = caiEmDe(l);
            if (!c.data) return '<span class="text-slate-500 text-[11px]" title="Data definida quando o pedido for enviado">após o envio</span>';
            if (!c.exata) return `<span class="font-mono text-slate-500" title="Estimado pelo prazo de envio + dias do canal">≈ ${diaMes(c.data)}</span>`;
            return `<span class="font-mono ${passou(l) ? 'text-red-300 font-bold' : 'text-slate-200'}" title="${passou(l) ? 'Já deveria ter caído na conta' : 'Data prevista para cair na conta'}">${diaMes(c.data)}</span>`;
        };
        // Pedido mostra a etapa em que está (concluído ou a etapa do Kanban), mesmo que tenha passado do prazo;
        // "Atrasado" fica só para entradas manuais com data vencida
        const atrasadoReal = (l) => l.atrasado && l.fonte !== 'pedido';
        const status = (l) => {
            if (l.grupo === 'concluido') return ['Concluído', 'text-emerald-300', corEtapaFin('Concluído')];
            if (l.grupo === 'andamento') return [String(l.etapa || 'Em andamento'), 'text-slate-300', corEtapaFin(l.etapa)];
            if (l.parcela) return l.etapa === 'Concluído' ? ['Concluído', 'text-emerald-300', corEtapaFin('Concluído')] : [String(l.etapa || 'A receber'), 'text-slate-300', corEtapaFin(l.etapa)];
            if (atrasadoReal(l)) return ['Atrasado', 'text-red-300', 'bg-red-400'];
            return ['A receber', 'text-sky-300', 'bg-sky-400'];
        };
        const acao = (l) => {
            const recebi = (onclick) => `<button type="button" onclick="${onclick}" title="Informar que recebeu" class="inline-flex items-center gap-1 h-6 px-2 rounded-lg text-[11px] font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition">${ICONE_CHECK_FIN}Recebi</button>`;
            const abrir = `<button type="button" onclick="fecharDetalheCartaoFinanceiro(); abrirDetalhesPedido(${l.pedidoId})" title="Ver o pedido" class="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800">${ICONE_ABRIR_FIN}</button>`;
            if (l.fonte === 'pedido' && !l.parcela) return recebi(`receberPedidoFinanceiro(${l.pedidoId})`) + abrir;
            if (l.fonte === 'pedido') return `<span class="text-[10px] text-slate-500 mr-1" title="Crédito mês a mês: a parcela cai sozinha na data">automático</span>` + abrir;
            if (l.fonte === 'entrada') return recebi(`alternarSituacaoFinanceiro('entrada', ${l.registro.id})`);
            return '';
        };
        const tot = { qtd: 0, bruto: 0, taxa: 0, liquido: 0 };
        linhas.forEach(l => { tot.qtd += l.qtd || 0; tot.bruto += l.bruto ?? l.valor; tot.taxa += l.taxa || 0; tot.liquido += l.valor; });
        corpo = linhas.length ? `
            <table class="tabela-centralizada w-full table-fixed text-left text-xs text-slate-300">
                <colgroup><col class="w-[6%]"><col class="w-[15%]"><col class="w-[10%]"><col class="w-[5%]"><col class="w-[9%]"><col class="w-[8%]"><col class="w-[9%]"><col class="w-[9%]"><col class="w-[16%]"><col class="w-[13%]"></colgroup>
                <thead class="text-[10px] text-slate-500 uppercase border-b border-slate-800">
                    <tr><th class="py-1.5 px-2 font-semibold">Data</th><th class="py-1.5 px-2 font-semibold">Pedido</th><th class="py-1.5 px-2 font-semibold">Canal</th>
                        <th class="py-1.5 px-2 font-semibold text-right">Peças</th><th class="py-1.5 px-2 font-semibold text-right">Valor</th>
                        <th class="py-1.5 px-2 font-semibold text-right">Comissão</th><th class="py-1.5 px-2 font-semibold text-right">Líquido</th>
                        <th class="py-1.5 px-2 font-semibold">Cai em</th><th class="py-1.5 px-2 font-semibold">Status</th><th></th></tr>
                </thead>
                <tbody class="divide-y divide-slate-800/60">${linhas.map(l => {
                    const [texto, cor, bolinha] = status(l);
                    return `
                    <tr class="hover:bg-slate-800/40 ${atrasadoReal(l) ? 'bg-red-950/10' : ''}">
                        <td class="py-2 px-2 font-mono ${atrasadoReal(l) ? 'text-red-300' : 'text-slate-400'}">${diaMes(l.data)}</td>
                        <td class="py-2 px-2 font-semibold text-slate-100 truncate" title="${escaparHtml(l.descricao)}">${escaparHtml(l.descricao)}</td>
                        <td class="py-2 px-2 text-slate-400 truncate">${escaparHtml(l.canal || (l.fonte === 'entrada' ? l.categoria || 'Entrada' : '—'))}</td>
                        <td class="py-2 px-2 text-right font-mono text-slate-300">${l.qtd || '—'}</td>
                        <td class="py-2 px-2 text-right font-mono font-bold text-slate-100">${moedaBR(l.bruto ?? l.valor)}</td>
                        <td class="py-2 px-2 text-right font-mono ${l.taxa > 0.004 ? 'italic text-slate-100' : 'text-slate-600'}">${l.taxa > 0.004 ? moedaBR(l.taxa) : '—'}</td>
                        <td class="py-2 px-2 text-right font-mono font-bold text-emerald-400">${moedaBR(l.valor)}</td>
                        <td class="py-2 px-2">${celulaCaiEm(l)}</td>
                        <td class="py-2 px-2"><span class="inline-flex items-center gap-1.5 text-[11px] font-semibold ${cor} truncate max-w-full"><span class="w-1.5 h-1.5 rounded-full ${bolinha} shrink-0"></span>${escaparHtml(texto)}</span></td>
                        <td class="py-2 px-1"><div class="flex items-center justify-end gap-1">${acao(l)}${botaoHistoricoFin(l)}</div></td>
                    </tr>`;
                }).join('')}</tbody>
                <tfoot class="border-t border-slate-700 font-bold">
                    <tr><td class="py-2 px-2 text-slate-300" colspan="3">${linhas.length} pendência(s)</td>
                        <td class="py-2 px-2 text-right font-mono text-slate-300">${tot.qtd || '—'}</td>
                        <td class="py-2 px-2 text-right font-mono text-slate-100">${moedaBR(tot.bruto)}</td>
                        <td class="py-2 px-2 text-right font-mono italic text-slate-100">${tot.taxa > 0.004 ? moedaBR(tot.taxa) : '—'}</td>
                        <td class="py-2 px-2 text-right font-mono text-emerald-400">${moedaBR(tot.liquido)}</td><td colspan="3"></td></tr>
                </tfoot>
            </table>`
            : '<p class="text-slate-500 italic text-xs text-center py-3">Nada a receber.</p>';
    } else if (tipo === 'a_pagar') {
        titulo = `A pagar · ${hojeTexto}`;
        const linhas = de('saida', 'a_pagar').sort((x, y) => x.data.localeCompare(y.data));
        // Contas fixas (aluguel, internet...) são gerenciadas daqui: alterar valor, parar de repetir ou excluir
        const mesAtualFixos = hojeISO().slice(0, 7);
        const qtdFixos = (typeof listaCustosFixosGlobal !== 'undefined' ? listaCustosFixosGlobal : [])
            .filter(c => !(c.fim && String(c.fim).slice(0, 7) < mesAtualFixos)).length;
        acoesCabecalho = `<button type="button" onclick="abrirModalCustosFixos()" title="Contas que se repetem todo mês: alterar o valor, parar de repetir ou excluir" class="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 border border-indigo-800/60 hover:border-indigo-500/70 rounded-lg px-2 py-1 transition">🔁 Gerenciar contas fixas (${qtdFixos})</button>`;
        corpo = tabelaLinhasHtml(linhas, 'Nada a pagar.', { rotulo: 'conta(s) a pagar' });
    } else {
        titulo = `Saldo do caixa · ${nomeMes}`;
        const linha = (rotulo, valor, cor, sinal = '') => `<div class="flex justify-between py-1.5"><span class="text-slate-300">${rotulo}</span><span class="font-mono font-bold ${cor}">${sinal}${moedaBR(valor)}</span></div>`;
        // Título centralizado em cada quadro: os dois ficam com 4 linhas e alinhados
        const tituloQuadro = (texto) => `<div class="flex items-center justify-center gap-1 h-9 leading-none border-b border-slate-800 text-[11px] font-bold uppercase tracking-wide text-slate-400">${texto}</div>`;
        corpo = `
            <div class="grid grid-cols-1 ${mesPassado ? '' : 'md:grid-cols-2'} gap-3">
                <div class="text-sm bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-1">
                    ${tituloQuadro('Atual')}
                    ${linha('Entrou na conta', t.entrou, 'text-emerald-400', '+ ')}
                    ${linha('Saiu da conta', t.saiu, 'text-rose-300', '− ')}
                    <div class="flex justify-between py-2 border-t border-slate-700 font-bold"><span class="text-white">= Saldo do caixa</span><span class="font-mono ${t.saldo >= 0 ? 'text-white' : 'text-red-400'}">${moedaBR(t.saldo)}</span></div>
                </div>
                ${mesPassado ? '' : `
                <div class="text-sm bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-1">
                    ${tituloQuadro(`Previsão<span class="normal-case tracking-normal font-normal text-slate-500">· a partir de <span class="font-mono font-bold ${t.saldo >= 0 ? 'text-slate-300' : 'text-red-400'}">${moedaBR(t.saldo)}</span></span><span class="normal-case tracking-normal font-normal">${iconeInfoHtml('Parte do saldo do caixa (o que já entrou menos o que já saiu), soma o que falta receber e tira o que falta pagar até o fim do mês.')}</span>`)}
                    ${linha('+ A receber', t.aReceber, 'text-sky-300')}
                    ${linha('− A pagar', t.aPagar, 'text-rose-300')}
                    <div class="flex justify-between py-2 border-t border-slate-700 font-bold"><span class="text-white">= Previsto no fim do mês</span><span class="font-mono ${t.previsto >= 0 ? 'text-white' : 'text-red-400'}">${moedaBR(t.previsto)}</span></div>
                </div>`}
            </div>
            <div class="space-y-1.5">
                <div class="flex items-center justify-between border-b border-slate-800 pb-1">
                    <span class="text-[11px] font-bold text-slate-300 uppercase tracking-wide">Extrato do período</span>
                    <span class="text-[10px] text-slate-500">só o que já entrou e saiu, por data</span>
                </div>
                ${tabelaLinhasHtml(extratoFinanceiro.filter(l => l.situacao === 'recebido' || l.situacao === 'pago'), 'Nada entrou nem saiu neste período.', { acoes: acoesExtratoSaldo })}
            </div>`;
    }

    document.getElementById('fin-detalhe-titulo').textContent = titulo;
    document.getElementById('fin-detalhe-corpo').innerHTML = corpo;
    const elAcoes = document.getElementById('fin-detalhe-acoes');
    if (elAcoes) elAcoes.innerHTML = acoesCabecalho;
    document.getElementById('modal-detalhe-financeiro').classList.remove('hidden');
}

function fecharDetalheCartaoFinanceiro() {
    cartaoDetalheAberto = null;
    document.getElementById('modal-detalhe-financeiro')?.classList.add('hidden');
}

window.inicializarFinanceiro = inicializarFinanceiro;
window.carregarFinanceiro = carregarFinanceiro;
window.carregarDadosFinanceiros = carregarDadosFinanceiros;
window.mudarMesFinanceiro = mudarMesFinanceiro;
window.filtrarExtratoFinanceiro = filtrarExtratoFinanceiro;
window.renderizarExtratoFinanceiro = renderizarExtratoFinanceiro;
window.alternarSituacaoFinanceiro = alternarSituacaoFinanceiro;
window.excluirLancamentoFinanceiro = excluirLancamentoFinanceiro;
window.abrirModalLancamento = abrirModalLancamento;
window.fecharModalLancamento = fecharModalLancamento;
window.salvarLancamento = salvarLancamento;
window.escolherNaturezaLancamento = escolherNaturezaLancamento;
window.atualizarCamposLancamento = atualizarCamposLancamento;
window.abrirModalCustosFixos = abrirModalCustosFixos;
window.fecharModalCustosFixos = fecharModalCustosFixos;
window.abrirDetalheCartaoFinanceiro = abrirDetalheCartaoFinanceiro;
window.fecharDetalheCartaoFinanceiro = fecharDetalheCartaoFinanceiro;
window.receberPedidoFinanceiro = receberPedidoFinanceiro;
window.desfazerRecebimentoFinanceiro = desfazerRecebimentoFinanceiro;
window.mudarAnoFinanceiro = mudarAnoFinanceiro;
window.alternarMesFinanceiro = alternarMesFinanceiro;
window.atalhoFinanceiro = atalhoFinanceiro;
window.alternarModoGraficoFinanceiro = alternarModoGraficoFinanceiro;
window.alternarCriterioTopFinanceiro = alternarCriterioTopFinanceiro;

// ==========================================
// REPASSE: quando o dinheiro do pedido deve cair (dias por canal, contados a partir do envio — Parâmetros)
// ==========================================
function diasRepasseCanalFin(canal) {
    const t = (typeof configFinanceira !== 'undefined' && configFinanceira.taxas_canais) || {};
    return Number((t[canal] || {}).dias_repasse) || 0;
}
function somarDiasISOFin(iso, dias) {
    const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
    const dt = new Date(a, m - 1, d + dias);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}
// { data, exata }: enviado = data do envio + dias do canal (exata); ainda não enviado = prazo de envio + dias (estimada)
function previsaoRepasseFin(p) {
    const canal = normalizarCanal(p.origem);
    const dias = diasRepasseCanalFin(canal);
    if (p.data_envio) return { data: somarDiasISOFin(dataISO(p.data_envio), dias), exata: true };
    if (p.prazo_envio) return { data: somarDiasISOFin(dataISO(p.prazo_envio), dias), exata: false };
    return { data: null, exata: false };
}

// ==========================================
// PEDIDO COM VÁRIOS PRODUTOS: no Financeiro ele conta como 1 pedido
// (A receber mostra uma linha com o total; Recebi marca todos os itens; ticket médio e contagem por pedido)
// ==========================================
const grupoDe = (p) => p.grupo_pedido || p.id;
const grupoMultiplo = (p) => (p.grupo_pedido && Number(p.item_total) > 1 ? p.grupo_pedido : null);
function contarPedidosFin(pedidos) {
    return new Set((pedidos || []).map(p => p.grupo || p.pedidoId)).size;
}

// Junta as linhas dos itens do mesmo pedido (a receber e recebido) numa linha só, com os valores somados
function juntarItensDoPedidoFin(linhas) {
    const juntas = new Map();
    const resto = [];
    linhas.forEach(l => {
        if (l.fonte !== 'pedido' || l.parcela || !l.grupoPedido || !['a_receber', 'recebido'].includes(l.situacao)) { resto.push(l); return; }
        const chave = `${l.grupoPedido}|${l.situacao}|${l.situacao === 'recebido' ? l.data : ''}`;
        const g = juntas.get(chave);
        if (!g) { juntas.set(chave, { ...l, itens: [l], pedidoIds: [l.pedidoId] }); return; }
        g.itens.push(l);
        g.pedidoIds.push(l.pedidoId);
        g.valor += l.valor;
        g.bruto = (g.bruto ?? 0) + (l.bruto ?? l.valor);
        g.taxa = (g.taxa || 0) + (l.taxa || 0);
        g.qtd = (g.qtd || 0) + (l.qtd || 0);
    });
    juntas.forEach(g => {
        if (g.itens.length > 1) {
            g.descricao = `Pedido nº ${g.grupoPedido} · ${g.itens.length} produtos`;
            g.pedidoId = g.grupoPedido;
            if (g.situacao === 'a_receber') {
                // Concluído só quando todos estão concluídos; senão mostra a etapa do item mais atrasado
                const pos = (e) => (ORDEM_ETAPAS_FIN.indexOf(e) + 1 || 99);
                const maisAtrasado = [...g.itens].sort((a, b) => pos(a.etapa) - pos(b.etapa))[0];
                g.grupo = g.itens.every(i => i.grupo === 'concluido') ? 'concluido' : 'andamento';
                g.etapa = maisAtrasado.etapa;
                // Cai quando o último item for enviado (vão juntos, então a data é a mesma)
                const datas = g.itens.map(i => i.caiEm).filter(Boolean).sort();
                g.caiEm = datas.length === g.itens.length ? datas[datas.length - 1] : null;
                g.caiEmExata = g.itens.every(i => i.caiEmExata);
            }
        }
        delete g.itens;
        resto.push(g);
    });
    return resto;
}

// ==========================================
// HISTÓRICO NO FINANCEIRO: 🕘 em cada linha dos pop-ups e "Excluídos recentemente"
// ==========================================
const ICONE_HISTORICO_FIN = '<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v4l2 2M3.05 11a9 9 0 1 1 .5 4M3 20v-5h5"/></svg>';

function botaoHistoricoFin(l) {
    const alvo = l.fonte === 'pedido' || l.fonte === 'frete'
        ? `'pedido', ${l.pedidoId}`
        : (l.registro ? `'${l.fonte === 'entrada' ? 'entradas' : 'despesas'}', ${l.registro.id}` : null);
    if (!alvo) return '';
    return `<button type="button" onclick="abrirHistoricoLancamentoFin(${alvo})" title="Histórico: quem mexeu e quando" aria-label="Histórico" class="p-1 rounded-md text-slate-500 hover:text-indigo-300 hover:bg-indigo-500/10">${ICONE_HISTORICO_FIN}</button>`;
}

async function abrirHistoricoLancamentoFin(tabela, id) {
    const client = obterSupabaseClient();
    const consulta = tabela === 'pedido'
        ? client.from('pedido_historico').select('*').eq('pedido_id', id)
        : client.from('financeiro_historico').select('*').eq('tabela', tabela).eq('registro_id', id);
    const { data, error } = await consulta.order('criado_em', { ascending: false }).limit(100);
    dialogoAviso({
        titulo: 'Histórico',
        tipo: 'info',
        confirmar: 'Fechar',
        mensagem: error
            ? '<p class="text-red-300">Não foi possível carregar o histórico.</p>'
            : `<div class="space-y-1 text-[11px] text-left max-h-80 overflow-y-auto">${data && data.length
                ? data.map(linhaHistoricoHtml).join('')
                : '<span class="text-slate-500 italic">Nenhuma movimentação registrada ainda (o histórico começou em 13/11/2026).</span>'}</div>`
    });
}

// Lançamentos excluídos (a linha some do pop-up, mas o histórico guarda o que era, o valor e quem apagou)
async function abrirExcluidosFin(tabela) {
    const { data, error } = await obterSupabaseClient().from('financeiro_historico').select('*')
        .eq('tabela', tabela).eq('acao', 'Excluiu').order('criado_em', { ascending: false }).limit(50);
    dialogoAviso({
        titulo: `${tabela === 'entradas' ? 'Entradas' : 'Saídas'} excluídas recentemente`,
        tipo: 'info',
        confirmar: 'Fechar',
        mensagem: error
            ? '<p class="text-red-300">Não foi possível carregar.</p>'
            : `<div class="space-y-1 text-[11px] text-left max-h-80 overflow-y-auto">${data && data.length
                ? data.map(linhaHistoricoHtml).join('')
                : '<span class="text-slate-500 italic">Nada foi excluído.</span>'}</div>`
    });
}
window.abrirHistoricoLancamentoFin = abrirHistoricoLancamentoFin;
window.abrirExcluidosFin = abrirExcluidosFin;
const linkExcluidosFin = (tabela) => `<div class="text-right"><button type="button" onclick="abrirExcluidosFin('${tabela}')" class="text-[11px] text-slate-500 hover:text-slate-300 underline decoration-dotted">Excluídos recentemente</button></div>`;
