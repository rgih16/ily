// assets/js/modules/pedidos.js

let listaPedidosGlobal = [];

// ==========================================
// TIPOS DE PEDIDO: VENDA × BRINDE × TESTE
// ==========================================
// Brindes e testes passam pela impressora como qualquer pedido (filamento sai do carretel, dá para
// reimprimir), mas não são venda: ficam num quadro próprio, sem valor, taxas nem Pagamento Recebido.
// Estoque: lote de peças prontas (pronta entrega). Ao concluir, as peças entram no estoque do produto.
const TIPOS_ESPECIAIS_PEDIDO = {
    brinde: { icone: '🎁', nome: 'Brinde', plural: 'brindes' },
    teste: { icone: '🧪', nome: 'Teste', plural: 'testes' },
    estoque: { icone: '📦', nome: 'Estoque', plural: 'lotes de estoque' }
};

// Teste e estoque não são enviados: terminam no acabamento
function tipoSemEnvio(pedido) {
    const tipo = tipoDoPedido(pedido);
    return tipo === 'teste' || tipo === 'estoque';
}

// Venda (ou brinde) atendida inteira com peças prontas: não passa pela impressora
function vendaSoProntaEntrega(pedido) {
    return ['venda', 'brinde'].includes(tipoDoPedido(pedido)) && Number(pedido.unidades_pronta_entrega) > 0 &&
        Number(pedido.unidades_pronta_entrega) >= quantidadeDoPedido(pedido);
}

function tipoDoPedido(pedido) {
    return pedido && TIPOS_ESPECIAIS_PEDIDO[pedido.tipo] ? pedido.tipo : 'venda';
}

function pedidoEhVenda(pedido) {
    return tipoDoPedido(pedido) === 'venda';
}

// "Pedido nº 26", "🎁 Brinde 3" ou "🧪 Teste 2" (comIcone = false tira o emoji, para frases)
function tituloDoPedido(pedido, comIcone = true) {
    const tipo = TIPOS_ESPECIAIS_PEDIDO[tipoDoPedido(pedido)];
    // Pedido com vários produtos: mesmo número para todos os cards, com "1/3", "2/3"...
    if (!tipo) return pedido.grupo_pedido && Number(pedido.item_total) > 1
        ? `Pedido nº ${pedido.grupo_pedido} · ${pedido.item_numero}/${pedido.item_total}`
        : `Pedido nº ${pedido.id}`;
    return `${comIcone ? tipo.icone + ' ' : ''}${tipo.nome} ${pedido.numero_tipo || ''}`.trim();
}

// Quadro mostrado na tela de pedidos: 'vendas' (aba Gestão de Pedidos) ou 'brindes' (aba Brindes e Testes)
let quadroPedidosAtual = 'vendas';

function pedidoDoQuadro(pedido, quadro = quadroPedidosAtual) {
    return (quadro === 'vendas') === pedidoEhVenda(pedido);
}

// Chamado por trocarAba ao abrir uma das duas abas
function definirQuadroPedidos(quadro) {
    const novo = quadro === 'brindes' ? 'brindes' : 'vendas';
    if (novo !== quadroPedidosAtual) {
        quadroPedidosAtual = novo;
        limiteCardsConcluidos = PASSO_CARDS_CONCLUIDOS;
        const busca = document.getElementById('input-busca-pedido');
        if (busca) busca.value = '';
        document.getElementById('btn-limpar-busca')?.classList.add('hidden');
    }
    aplicarVisualQuadroPedidos();
    if (pedidosJaCarregados) desenharKanbanAtual();
}

function aplicarVisualQuadroPedidos() {
    const brindes = quadroPedidosAtual === 'brindes';

    // Na Produção Interna a primeira coluna não é um pedido que chegou: é o que espera a vez de imprimir
    const tituloNovo = document.getElementById('titulo-coluna-novo');
    if (tituloNovo) tituloNovo.textContent = brindes ? 'Na fila' : 'Novo Pedido';
    // Na Produção Interna, só brindes passam pelo envio (lote de estoque e teste concluem no acabamento)
    const dicaEnvio = document.getElementById('dica-coluna-envio');
    if (dicaEnvio) dicaEnvio.innerHTML = brindes && typeof iconeInfoHtml === 'function'
        ? iconeInfoHtml('Só <strong class="text-slate-100">brindes</strong> passam por aqui. Lotes de estoque e testes concluem direto no acabamento.')
        : '';
    const btnNovo = document.getElementById('btn-novo-pedido');
    if (btnNovo) btnNovo.textContent = brindes ? '+ Produção' : '+ Pedido';
    const busca = document.getElementById('input-busca-pedido');
    if (busca) busca.placeholder = brindes
        ? 'Buscar brinde, teste ou estoque por nº, para quem ou produto'
        : 'Buscar pedido por nº, código, cliente ou produto';
}

// Números nas abas do menu: o que ainda está em andamento (de Novo até Aguardando Envio) em cada quadro
function atualizarContadoresQuadros() {
    ['vendas', 'brindes'].forEach(quadro => {
        const el = document.getElementById(`contador-quadro-${quadro}`);
        const botao = document.getElementById(quadro === 'vendas' ? 'nav-pedidos' : 'nav-brindes');
        if (!el) return;
        const emAndamento = listaPedidosGlobal.filter(p => pedidoDoQuadro(p, quadro) && ETAPAS_COM_PRAZO.includes(p.status || 'Novo Pedido'));
        el.textContent = emAndamento.length;
        el.className = `${emAndamento.length ? '' : 'hidden '}min-w-[18px] text-center text-[10px] font-bold px-1.5 py-px rounded-full bg-slate-950/50 text-amber-300`;

        const porEtapa = ETAPAS_COM_PRAZO
            .map(etapa => [etapa, emAndamento.filter(p => (p.status || 'Novo Pedido') === etapa).length])
            .filter(([, n]) => n > 0)
            .map(([etapa, n]) => `${n} ${{ 'Novo Pedido': quadro === 'brindes' ? 'na fila' : 'novo(s)', 'Em Produção': 'em produção', 'Acabamento / Embalagem': 'no acabamento', 'Aguardando Envio': 'aguardando envio' }[etapa]}`);
        if (botao) botao.title = emAndamento.length
            ? `Em andamento: ${porEtapa.join(' · ')}`
            : (quadro === 'vendas' ? 'Nenhuma venda em andamento' : 'Nada em produção interna');
    });
}

// ==========================================
// TOAST DE AVISO (NÃO BLOQUEANTE)
// ==========================================
function mostrarToastAviso(titulo, mensagem) {
    let container = document.getElementById('toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'toast-container';
        container.className = 'fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none max-w-sm';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = 'pointer-events-auto p-3.5 rounded-2xl border shadow-2xl backdrop-blur-md transition-all duration-300 transform translate-y-2 opacity-0 flex items-start gap-3 bg-amber-950/95 border-amber-500/60 text-amber-100 shadow-amber-950/50';

    toast.innerHTML = `
        <span class="text-xl shrink-0">⚠️</span>
        <div class="space-y-0.5 flex-1">
            <h4 class="text-xs font-bold text-amber-300">${titulo}</h4>
            <p class="text-[11px] leading-tight text-slate-300">${mensagem}</p>
        </div>
        <button onclick="this.parentElement.remove()" class="text-slate-400 hover:text-white text-xs font-bold ml-1 shrink-0">✕</button>
    `;

    container.appendChild(toast);
    
    setTimeout(() => {
        toast.classList.remove('translate-y-2', 'opacity-0');
    }, 10);

    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-2');
        setTimeout(() => toast.remove(), 6000);
    }, 6000);
}

// ==========================================
// VERIFICAÇÃO DINÂMICA DE SALDO DE FILAMENTO
// ==========================================
// Resolve os carretéis de um texto de insumo ("[ID:3] PETG Azul (Bambu), PLA Preto (CR)").
// Regra única usada tanto no abate de estoque quanto no alerta de falta de insumo.
function resolverCarreteisDoInsumo(insumoTexto, filamentos) {
    if (!insumoTexto || !Array.isArray(filamentos) || filamentos.length === 0) return [];

    const listaInsumos = insumoTexto.split(',').map(s => s.trim()).filter(Boolean);
    const carreteis = [];

    for (const insumoStr of listaInsumos) {
        let carretel = null;

        const matchId = insumoStr.match(/\[ID:(\d+)\]/i);
        if (matchId) {
            carretel = filamentos.find(f => String(f.id) === matchId[1]);
        } else {
            // Filamento = material + cor; a marca entre parênteses ("PLA Preto (CR)") é ignorada
            const insumoLimpissimo = insumoStr.replace(/\(.*?\)/g, '').replace(/[(),]/g, '').toLowerCase();
            const palavrasChave = insumoLimpissimo.split(' ').filter(p => p.length > 1);
            if (palavrasChave.length === 0) continue;
            carretel = filamentos.find(f => {
                const desc = `${f.material || ''} ${f.cor || ''}`.toLowerCase();
                return palavrasChave.every(p => desc.includes(p));
            });
        }

        if (carretel && !carreteis.includes(carretel)) carreteis.push(carretel);
    }

    return carreteis;
}

// Verifica o saldo dos carretéis do pedido.
// jaAbatido = true (cards do Kanban): o peso já saiu do estoque na criação, então há falta
// quando algum carretel ficou zerado ou negativo. jaAbatido = false (antes de salvar): compara
// o saldo atual com a parte do peso que cada carretel vai fornecer.
function verificarEstoqueFilamentoPedido(pedido, jaAbatido = true) {
    if (!pedido) return { disponivel: true, saldo: 0, necessario: 0, carreteis: [] };

    const pesoNecessario = Number(pedido.peso_consumido_g || pedido.quantidade_g || 0);
    if (pesoNecessario <= 0) {
        return { disponivel: true, saldo: 0, necessario: 0, carreteis: [] };
    }

    const filamentos = (typeof listaFilamentosGlobal !== 'undefined' && Array.isArray(listaFilamentosGlobal))
        ? listaFilamentosGlobal
        : [];

    let carreteis = resolverCarreteisDoInsumo(pedido.insumo, filamentos);
    if (carreteis.length === 0 && pedido.filamento_id) {
        carreteis = filamentos.filter(f => String(f.id) === String(pedido.filamento_id));
    }

    if (carreteis.length === 0) {
        return { disponivel: false, saldo: 0, necessario: pesoNecessario, carreteis: [] };
    }

    // Parte de cada carretel: pelos gramas das cores escolhidas no pedido; sem essa lista, por igual
    const escolhidos = Array.isArray(pedido.insumos_escolhidos) ? pedido.insumos_escolhidos : [];
    const somaEscolhidos = escolhidos.reduce((acc, c) => acc + (Number(c.gramas) || 0), 0);
    const parteDo = (f) => {
        const g = escolhidos.filter(c => String(c.filamento_id) === String(f.id)).reduce((acc, c) => acc + (Number(c.gramas) || 0), 0);
        return somaEscolhidos > 0 ? pesoNecessario * g / somaEscolhidos : pesoNecessario / carreteis.length;
    };
    const detalhes = carreteis.map(f => {
        const saldo = Number(f.peso_restante_g ?? f.peso_restante ?? 0);
        const necessario = parteDo(f);
        return {
            nome: `${f.material || ''} ${f.cor || ''}`.trim(),
            saldo: saldo,
            necessario,
            emFalta: jaAbatido ? saldo <= 0 : saldo < necessario
        };
    });

    return {
        disponivel: detalhes.every(d => !d.emFalta),
        saldo: detalhes.reduce((acc, d) => acc + d.saldo, 0),
        necessario: pesoNecessario,
        carreteis: detalhes
    };
}

// Confirma "desfazer recebimento" ao tirar um pedido de Pagamento Recebido. Resolve true/false.
function confirmarEstornoPagamento(pedido) {
    return new Promise((resolve) => {
        const modal = document.getElementById('modal-confirmacao-estorno');
        const btnConfirmar = document.getElementById('btn-confirmar-estorno');
        const btnCancelar = document.getElementById('btn-cancelar-estorno');
        const btnFechar = document.getElementById('btn-fechar-estorno');

        const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const valorRecebido = pedido && pedido.valor_liquido_recebido != null
            ? ` O valor que caiu na conta (<strong class="text-slate-100">${moeda(pedido.valor_liquido_recebido)}</strong>) é apagado.`
            : '';
        // Crédito mês a mês entra no caixa pelas datas das parcelas, não pelo recebimento
        const parcelado = pedido && typeof pedidoRecebeMesAMes === 'function' && pedidoRecebeMesAMes(pedido);
        document.getElementById('estorno-texto').innerHTML = parcelado
            ? `O pedido nº ${pedido.id} volta para <strong class="text-slate-100">Enviado</strong>.${valorRecebido} As parcelas continuam previstas no Fluxo de Caixa, pelas datas delas.`
            : `O pedido nº ${pedido ? pedido.id : ''} volta para <strong class="text-slate-100">Enviado</strong> e sai das entradas do Resumo Financeiro.${valorRecebido}`;

        modal.classList.remove('hidden');

        const finalizar = (resultado) => {
            modal.classList.add('hidden');
            btnConfirmar.onclick = btnCancelar.onclick = btnFechar.onclick = null;
            resolve(resultado);
        };
        btnConfirmar.onclick = () => finalizar(true);
        btnCancelar.onclick = btnFechar.onclick = () => finalizar(false);
    });
}

// Filtra os pedidos do Kanban
function filtrarPedidosKanban() {
    const inputBusca = document.getElementById('input-busca-pedido');
    const btnLimpar = document.getElementById('btn-limpar-busca');
    if (!inputBusca) return;

    const termo = inputBusca.value.trim().toLowerCase();

    if (btnLimpar) {
        if (termo.length > 0) btnLimpar.classList.remove('hidden');
        else btnLimpar.classList.add('hidden');
    }

    if (!termo) {
        renderizarKanban(listaPedidosGlobal);
        return;
    }

    // "24", "nº 24" ou "#24" também acham o pedido pelo número; no quadro de brindes, "3" ou "brinde 3"
    const termoNumero = termo.replace(/^(brinde|teste)\s*/, '').replace(/^(n[ºo°]?\.?\s*|#)/, '').trim();
    const pedidosFiltrados = listaPedidosGlobal.filter(p => {
        const codigo = (p.codigo_pedido || '').toLowerCase();
        const cliente = (p.cliente || '').toLowerCase();
        const produto = (p.produto || '').toLowerCase();
        const numero = pedidoEhVenda(p) ? String(p.id) : String(p.numero_tipo);
        const tipo = pedidoEhVenda(p) ? '' : tipoDoPedido(p);
        const buscaTipo = /^(brinde|teste)/.test(termo) ? termo.startsWith(tipo || '-') : true;

        return (buscaTipo && numero === termoNumero) || (tipo && tipo === termo) ||
            codigo.includes(termo) || cliente.includes(termo) || produto.includes(termo);
    });

    renderizarKanban(pedidosFiltrados);
}

function limparBuscaPedidos() {
    const inputBusca = document.getElementById('input-busca-pedido');
    const btnLimpar = document.getElementById('btn-limpar-busca');

    if (inputBusca) inputBusca.value = '';
    if (btnLimpar) btnLimpar.classList.add('hidden');

    renderizarKanban(listaPedidosGlobal);
}

function calcularTempoTotalImpressao(tempoBaseStr, quantidade) {
    if (!tempoBaseStr) return '--:--';
    
    const qtd = parseInt(quantidade, 10) || 1;
    let horas = 0;
    let minutos = 0;

    const matchHoras = tempoBaseStr.match(/(\d+)\s*h/i);
    const matchMinutos = tempoBaseStr.match(/(\d+)\s*m/i);

    if (matchHoras) horas = parseInt(matchHoras[1], 10);
    if (matchMinutos) minutos = parseInt(matchMinutos[1], 10);

    if (!matchHoras && !matchMinutos) {
        if (tempoBaseStr.includes(':')) {
            const partes = tempoBaseStr.split(':');
            horas = parseInt(partes[0], 10) || 0;
            minutos = parseInt(partes[1], 10) || 0;
        } else {
            horas = parseInt(tempoBaseStr, 10) || 0;
        }
    }

    const totalMinutosGeral = ((horas * 60) + minutos) * qtd;
    if (totalMinutosGeral <= 0) return '--:--';

    const hResult = Math.floor(totalMinutosGeral / 60);
    const mResult = totalMinutosGeral % 60;

    const strH = hResult > 0 ? `${String(hResult).padStart(2, '0')}h` : '';
    const strM = mResult > 0 ? `${String(mResult).padStart(2, '0')}m` : '';

    return `${strH} ${strM}`.trim();
}

async function carregarOpcoesFilamentos(selectId, idSelecionado = null) {
    const select = document.getElementById(selectId);
    if (!select) return;

    try {
        const { data: filamentos, error } = await _supabase
            .from('filamentos')
            .select('*')
            .order('material', { ascending: true })
            .order('cor', { ascending: true });

        if (error) throw error;

        select.innerHTML = '<option value="">-- Selecione o Filamento --</option>';

        (filamentos || []).forEach(f => {
            const selected = idSelecionado && idSelecionado == f.id ? 'selected' : '';
            select.innerHTML += `<option value="${f.id}" ${selected}>${f.material} ${f.cor} (${Math.round(f.peso_restante_g)} g em estoque)</option>`;
        });
    } catch (err) {
        console.error('Erro ao carregar opções de filamentos:', err);
    }
}

// ==========================================
// BAIXA E ESTORNO DE ESTOQUE DE PRODUTOS (PRONTA-ENTREGA)
// ==========================================

// Aceita o ID do produto ou o nome (pedidos antigos guardam só o nome)
async function resolverIdProduto(identificador) {
    if (!identificador) return null;
    if (!isNaN(identificador) && Number(identificador) > 0) return parseInt(identificador, 10);

    const nome = String(identificador).trim().toLowerCase();
    const local = (typeof listaProdutosGlobal !== 'undefined' && Array.isArray(listaProdutosGlobal))
        ? listaProdutosGlobal.find(p => p.nome && p.nome.trim().toLowerCase() === nome)
        : null;
    if (local) return local.id;

    const { data, error } = await _supabase.from('produtos').select('id').ilike('nome', String(identificador).trim()).limit(1);
    if (error || !data || data.length === 0) return null;
    return data[0].id;
}

// Retira até "quantidade" unidades da pronta-entrega (atômico, nunca abaixo de zero).
// Retorna quantas unidades saíram de fato, para o pedido guardar e devolver só isso se for excluído.
async function abaterEstoqueProdutoProntaEntrega(identificador, quantidade) {
    const qtd = parseInt(quantidade, 10) || 0;
    if (!identificador || qtd <= 0) return 0;

    try {
        const produtoId = await resolverIdProduto(identificador);
        if (!produtoId) return 0;

        const { data: retiradas, error } = await _supabase.rpc('retirar_pronta_entrega', {
            p_produto_id: produtoId,
            p_qtd: qtd
        });
        if (error) throw error;

        if (typeof carregarProdutos === 'function') {
            await carregarProdutos();
        }
        return Number(retiradas) || 0;
    } catch (err) {
        console.error('Erro ao abater estoque pronta-entrega:', err);
        return 0;
    }
}

// Retira peças prontas e devolve { unidades, material_un, maquina_un }: o custo por unidade das peças
// (média dos lotes que as produziram). Peças antigas, sem custo registrado, usam o custo atual do produto.
async function retirarProntaEntregaComCusto(identificador, quantidade, produto = null) {
    const qtd = parseInt(quantidade, 10) || 0;
    const nada = { unidades: 0, material_un: 0, maquina_un: 0 };
    if (!identificador || qtd <= 0) return nada;
    try {
        const produtoId = await resolverIdProduto(identificador);
        if (!produtoId) return nada;
        const { data, error } = await _supabase.rpc('retirar_pronta_entrega_custo', { p_produto_id: produtoId, p_qtd: qtd });
        if (error) throw error;
        const unidades = Number(data?.unidades) || 0;
        if (unidades <= 0) return nada;

        let material = data.material_un != null ? Number(data.material_un) : null;
        let maquina = data.maquina_un != null ? Number(data.maquina_un) : null;
        if ((material == null || maquina == null) && produto && typeof custoProducaoProduto === 'function') {
            const estimado = custoProducaoProduto(produto);
            if (material == null) material = estimado.filamentoBase ?? estimado.filamento;
            if (maquina == null) maquina = estimado.maquina;
        }
        if (typeof carregarProdutos === 'function') carregarProdutos();
        return { unidades, material_un: material || 0, maquina_un: maquina || 0 };
    } catch (err) {
        console.error('Erro ao retirar peças prontas:', err);
        return nada;
    }
}

async function estornarEstoqueProdutoProntaEntrega(identificador, quantidade) {
    const qtd = parseInt(quantidade, 10) || 0;
    if (!identificador || qtd <= 0) return;

    try {
        const produtoId = await resolverIdProduto(identificador);
        if (!produtoId) return;

        const { error } = await _supabase.rpc('devolver_pronta_entrega', {
            p_produto_id: produtoId,
            p_qtd: qtd
        });
        if (error) throw error;

        if (typeof carregarProdutos === 'function') {
            await carregarProdutos();
        }
    } catch (err) {
        console.error('Erro ao estornar estoque pronta-entrega:', err);
    }
}

// ==========================================
// BAIXA E ESTORNO DE FILAMENTOS
// ==========================================

// Atômico no banco. Pode ficar negativo: o saldo negativo indica quanto falta repor.
// Retorna a linha atualizada do filamento (com o custo médio vigente) ou null.
async function abaterEstoqueFilamento(filamentoId, pesoConsumido) {
    if (!filamentoId || !pesoConsumido || pesoConsumido <= 0) return null;

    try {
        const { data, error } = await _supabase.rpc('movimentar_estoque_filamento', {
            p_filamento_id: parseInt(filamentoId, 10),
            p_delta_g: -pesoConsumido
        });
        if (error) throw error;

        if (typeof carregarFilamentos === 'function') carregarFilamentos();
        return data || null;
    } catch (err) {
        console.error('Erro ao abater estoque do filamento:', err);
        return null;
    }
}

async function estornarEstoqueFilamento(filamentoId, pesoDevolvido) {
    if (!filamentoId || !pesoDevolvido || pesoDevolvido <= 0) return;

    try {
        // O saldo é a soma das compras, então não há "peso máximo do carretel" para limitar a devolução
        const { error } = await _supabase.rpc('movimentar_estoque_filamento', {
            p_filamento_id: parseInt(filamentoId, 10),
            p_delta_g: pesoDevolvido
        });
        if (error) throw error;

        if (typeof carregarFilamentos === 'function') carregarFilamentos();
    } catch (err) {
        console.error('Erro ao estornar estoque do filamento:', err);
    }
}

// Abate os filamentos do produto e devolve o detalhe de custo para gravar no pedido:
// [{ filamento_id, nome, peso_g, custo_g, custo_total }] pelo custo médio vigente no momento.
async function abaterFilamentosDoProduto(produtoNome, pesoTotal) {
    if (!produtoNome || !pesoTotal || pesoTotal <= 0) return [];

    const prod = (typeof listaProdutosGlobal !== 'undefined' && Array.isArray(listaProdutosGlobal))
        ? listaProdutosGlobal.find(p => p.nome && p.nome.toLowerCase() === produtoNome.toLowerCase())
        : null;

    if (!prod || !prod.insumo_padrao) return [];

    try {
        const { data: todosFilamentos, error } = await _supabase.from('filamentos').select('*');
        if (error || !todosFilamentos) return [];

        const carreteis = resolverCarreteisDoInsumo(prod.insumo_padrao, todosFilamentos);
        if (carreteis.length === 0) return [];

        const pesoPorInsumo = pesoTotal / carreteis.length;
        const detalhe = [];

        for (const carretel of carreteis) {
            const atualizado = await abaterEstoqueFilamento(carretel.id, pesoPorInsumo);
            const custoG = Number((atualizado || carretel).custo_medio_g || 0);
            detalhe.push({
                filamento_id: carretel.id,
                nome: `${carretel.material || ''} ${carretel.cor || ''}`.trim(),
                peso_g: Math.round(pesoPorInsumo * 100) / 100,
                custo_g: custoG,
                custo_total: Math.round(pesoPorInsumo * custoG * 100) / 100
            });
        }

        return detalhe;
    } catch (err) {
        console.error('Erro ao abater estoque de múltiplos filamentos:', err);
        return [];
    }
}

// Devolve ao estoque o filamento de um pedido excluído.
// Pedidos novos devolvem exatamente o que foi abatido (detalhe gravado); antigos refazem a conta pelo produto.
async function estornarFilamentosDoPedido(pedido) {
    const pesoTotal = Number(pedido?.peso_consumido_g || 0);
    if (!pedido || pesoTotal <= 0) return;

    if (Array.isArray(pedido.custo_insumo_detalhe) && pedido.custo_insumo_detalhe.length > 0) {
        for (const item of pedido.custo_insumo_detalhe) {
            await estornarEstoqueFilamento(item.filamento_id, Number(item.peso_g) || 0);
        }
        return;
    }

    const prod = (typeof listaProdutosGlobal !== 'undefined' && Array.isArray(listaProdutosGlobal))
        ? listaProdutosGlobal.find(p => p.nome && p.nome.toLowerCase() === (pedido.produto || '').toLowerCase())
        : null;
    const insumo = prod?.insumo_padrao || pedido.insumo;
    if (!insumo) return;

    try {
        const { data: todosFilamentos, error } = await _supabase.from('filamentos').select('*');
        if (error || !todosFilamentos) return;

        const carreteis = resolverCarreteisDoInsumo(insumo, todosFilamentos);
        if (carreteis.length === 0) return;

        const pesoPorInsumo = pesoTotal / carreteis.length;
        for (const carretel of carreteis) {
            await estornarEstoqueFilamento(carretel.id, pesoPorInsumo);
        }
    } catch (err) {
        console.error('Erro ao estornar estoque de múltiplos filamentos:', err);
    }
}

// "var" para outros módulos poderem testar com typeof antes deste arquivo rodar; ver carregamentoCoalescido
var carregarPedidos = carregamentoCoalescido(carregarPedidosDoBanco);

async function carregarPedidosDoBanco() {
    try {
        // Filamentos (alerta de falta de insumo nos cards) e pedidos correm juntos
        const [{ data, error }] = await Promise.all([
            _supabase.from('pedidos').select('*').order('created_at', { ascending: false }),
            typeof garantirFilamentosCarregados === 'function' ? garantirFilamentosCarregados() : null,
            // Impressoras: o card mostra em qual está imprimindo e o "Imprimir" pergunta qual usar
            typeof carregarImpressoras === 'function' ? carregarImpressoras() : null
        ]);

        if (error) throw error;

        listaPedidosGlobal = data || [];
        pedidosJaCarregados = true;
        desenharKanbanAtual();
    } catch (err) {
        console.error('Erro ao carregar pedidos:', err.message);
    }
}

let pedidosJaCarregados = false;

// Chamado quando chegam os produtos: só redesenha se os pedidos já estão na tela
function reexibirKanban() {
    if (pedidosJaCarregados) desenharKanbanAtual();
}

// Desenha o Kanban com os pedidos em memória, respeitando a busca digitada
function desenharKanbanAtual() {
    const inputBusca = document.getElementById('input-busca-pedido');
    if (inputBusca && inputBusca.value.trim().length > 0) {
        filtrarPedidosKanban();
    } else {
        renderizarKanban(listaPedidosGlobal);
    }
}

// Quantos cards da coluna Concluído aparecem ("Ver mais" soma mais 10): é a coluna que só cresce
const PASSO_CARDS_CONCLUIDOS = 10;
let limiteCardsConcluidos = PASSO_CARDS_CONCLUIDOS;

function renderizarKanban(pedidos) {
    // Cada quadro mostra só os seus; os números do chaveamento contam os dois
    pedidos = (pedidos || []).filter(p => pedidoDoQuadro(p));
    aplicarVisualQuadroPedidos();
    atualizarContadoresQuadros();

    const colunas = {
        'Novo Pedido': document.getElementById('coluna-novo'),
        'Em Produção': document.getElementById('coluna-producao'),
        'Acabamento / Embalagem': document.getElementById('coluna-embalagem'),
        'Aguardando Envio': document.getElementById('coluna-envio'),
        'Concluído': document.getElementById('coluna-concluido')
    };

    const contadores = {
        'Novo Pedido': document.getElementById('count-novo'),
        'Em Produção': document.getElementById('count-producao'),
        'Acabamento / Embalagem': document.getElementById('count-embalagem'),
        'Aguardando Envio': document.getElementById('count-envio'),
        'Concluído': document.getElementById('count-concluido')
    };

    Object.values(colunas).forEach(col => {
        if (col) {
            col.innerHTML = '';
            col.className = col.className.replace(/p-\d+/g, 'p-1');
        }
    });

    const qtds = { 'Novo Pedido': 0, 'Em Produção': 0, 'Acabamento / Embalagem': 0, 'Aguardando Envio': 0, 'Concluído': 0 };

    // Concluído só cresce: mostra os mais recentes primeiro, de 10 em 10 (a busca mostra todos)
    const buscando = (document.getElementById('input-busca-pedido')?.value || '').trim().length > 0;
    const concluidos = pedidos
        .filter(p => p.status === 'Concluído')
        .sort((a, b) => String(b.data_envio || b.data_pedido || '').localeCompare(String(a.data_envio || a.data_pedido || '')));
    const concluidosVisiveis = new Set((buscando ? concluidos : concluidos.slice(0, limiteCardsConcluidos)).map(p => p.id));

    pedidos.forEach(pedido => {
        const statusVal = colunas[pedido.status] ? pedido.status : (pedido.status === 'Pagamento Recebido' ? 'Concluído' : 'Novo Pedido');
        qtds[statusVal] = (qtds[statusVal] || 0) + 1;
        if (statusVal !== 'Concluído') colunas[statusVal]?.appendChild(criarCardPedido(pedido));
    });

    const colunaConcluidos = colunas['Concluído'];
    if (colunaConcluidos) {
        concluidos.filter(p => concluidosVisiveis.has(p.id)).forEach(p => colunaConcluidos.appendChild(criarCardPedido(p)));
        const ocultos = concluidos.length - concluidosVisiveis.size;
        if (ocultos > 0) {
            const botao = document.createElement('button');
            botao.className = 'w-full py-1.5 rounded-lg text-[11px] font-semibold text-slate-300 bg-slate-800/70 hover:bg-slate-700 hover:text-white transition';
            botao.textContent = `Ver mais (faltam ${ocultos})`;
            botao.onclick = () => {
                limiteCardsConcluidos += PASSO_CARDS_CONCLUIDOS;
                filtrarPedidosKanban();
            };
            colunaConcluidos.appendChild(botao);
        }
    }

    Object.keys(contadores).forEach(status => {
        if (contadores[status]) contadores[status].textContent = qtds[status] || 0;
    });

    const totalNaFila = (qtds['Novo Pedido'] || 0) + 
                        (qtds['Em Produção'] || 0) + 
                        (qtds['Acabamento / Embalagem'] || 0) + 
                        (qtds['Aguardando Envio'] || 0);

    const totalText = document.getElementById('total-pedidos-text');
    if (totalText) totalText.textContent = quadroPedidosAtual === 'brindes'
        ? `${totalNaFila} na fila de produção interna`
        : `${totalNaFila} Pedido(s) na Fila`;
}

// Fluxo das etapas do Kanban: usado pelo card e pelo pop-up de detalhes
const FLUXO_PROXIMO_PEDIDO = {
    'Novo Pedido': { label: 'Imprimir', status: 'Em Produção' },
    'Em Produção': { label: 'Embalar', status: 'Acabamento / Embalagem' },
    'Acabamento / Embalagem': { label: 'Ok p/ Envio', status: 'Aguardando Envio' },
    'Aguardando Envio': { label: 'Enviar', status: 'Concluído' }
    // Concluído é o fim do fluxo: o pagamento é controlado no Financeiro
};

const FLUXO_ANTERIOR_PEDIDO = {
    'Em Produção': 'Novo Pedido',
    'Acabamento / Embalagem': 'Em Produção',
    'Aguardando Envio': 'Acabamento / Embalagem',
    'Concluído': 'Aguardando Envio'
};

// Próxima etapa e etapa anterior conforme o tipo: brinde termina em Concluído (não recebe pagamento);
// teste e estoque não são enviados, então vão do acabamento direto para Concluído;
// venda só com peças prontas não passa pela impressora: vai de Novo direto para Acabamento / Embalagem
function proximaEtapaDoPedido(pedido) {
    const tipo = tipoDoPedido(pedido);
    if (pedido.status === 'Novo Pedido' && vendaSoProntaEntrega(pedido)) return { label: 'Embalar', status: 'Acabamento / Embalagem' };
    if (tipo === 'venda') return FLUXO_PROXIMO_PEDIDO[pedido.status] || null;
    if (pedido.status === 'Concluído') return null;
    if (tipoSemEnvio(pedido) && pedido.status === 'Em Produção') return { label: 'Acabamento', status: 'Acabamento / Embalagem' };
    if (tipoSemEnvio(pedido) && pedido.status === 'Acabamento / Embalagem') {
        return tipo === 'estoque' ? { label: 'Estocar', status: 'Concluído' } : { label: 'Concluir', status: 'Concluído' };
    }
    return FLUXO_PROXIMO_PEDIDO[pedido.status] || null;
}

function etapaAnteriorDoPedido(pedido) {
    if (tipoSemEnvio(pedido) && pedido.status === 'Concluído') return 'Acabamento / Embalagem';
    if (pedido.status === 'Acabamento / Embalagem' && vendaSoProntaEntrega(pedido)) return 'Novo Pedido';
    return FLUXO_ANTERIOR_PEDIDO[pedido.status] || null;
}

// Etapas em que o prazo de entrega ainda importa (o pedido não saiu)
const ETAPAS_COM_PRAZO = ['Novo Pedido', 'Em Produção', 'Acabamento / Embalagem', 'Aguardando Envio'];
// Onde dá para registrar falha de impressão: da produção até antes de enviar
const ETAPAS_REIMPRESSAO = ['Em Produção', 'Acabamento / Embalagem', 'Aguardando Envio'];

function reimpressoesDoPedido(pedido) {
    return Array.isArray(pedido?.reimpressoes) ? pedido.reimpressoes : [];
}
const DIAS_ALERTA_PRAZO = 2;

const CLASSES_BADGE_CANAL = {
    'Shopee': 'bg-shopee text-white',
    'Mercado Livre': 'bg-ml text-black',
    'Site': 'bg-site text-white',
    'WhatsApp': 'bg-wts text-black',
    'Brinde': 'bg-pink-500 text-white',
    'Teste': 'bg-cyan-500 text-black'
};

// Ícones do card (traço, herdam a cor do texto)
const ICONE_VOLTAR = `<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M5 12l6 6M5 12l6-6"/></svg>`;
const ICONE_REIMPRIMIR = `<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/></svg>`;
const ICONE_CAIXA =`<svg xmlns="http://www.w3.org/2000/svg" class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>`;

// Colunas "date" chegam como "AAAA-MM-DD"; new Date() as leria em UTC e mostraria o dia anterior no Brasil
function formatarDataPedidoBR(valor) {
    if (!valor) return null;
    const soData = typeof valor === 'string' && valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (soData && valor.length === 10) return `${soData[3]}/${soData[2]}/${soData[1]}`;
    return new Date(valor).toLocaleDateString('pt-BR');
}

function nomeCanalPedido(pedido) {
    const origem = pedido.origem || 'Direto';
    return origem === 'Site Próprio' ? 'Site' : origem;
}

function produtoDoPedido(pedido) {
    if (typeof listaProdutosGlobal === 'undefined' || !Array.isArray(listaProdutosGlobal)) return null;
    const nome = (pedido.produto || '').toLowerCase();
    return listaProdutosGlobal.find(p => p.nome && p.nome.toLowerCase() === nome) || null;
}

function quantidadeDoPedido(pedido) {
    return parseInt(pedido.quantidade_unidades || pedido.quantidade || 1, 10);
}

function valorTotalDoPedido(pedido) {
    return Number(pedido.valor_total || 0) * quantidadeDoPedido(pedido);
}

// Pedido que já saiu (coluna Concluído)
function pedidoJaEnviado(pedido) {
    return ['Concluído', 'Pagamento Recebido'].includes(pedido.status);
}

// Situação do pagamento de uma venda, para mostrar (só leitura) no card e nos detalhes.
// Quem marca recebido / a receber é a aba Financeiro.
function pedidoFoiRecebido(pedido) {
    return pedido.status_pagamento === 'Pago';
}
function situacaoPagamentoPedido(pedido) {
    const hoje = hojeISO();
    if (typeof pedidoRecebeMesAMes === 'function' && pedidoRecebeMesAMes(pedido)) {
        const parcelas = parcelasDoPedido(pedido);
        const caidas = parcelas.filter(pc => pc.data <= hoje).length;
        const todas = caidas === parcelas.length;
        return {
            codigo: todas ? 'recebido' : 'a_receber',
            texto: `💳 ${caidas}/${parcelas.length} parcelas`,
            classe: todas ? 'text-emerald-400' : 'text-sky-300',
            titulo: `Crédito mês a mês: ${parcelas.map(pc => `${formatarDataPedidoBR(pc.data).slice(0, 5)}`).join(', ')}`
        };
    }
    if (pedidoFoiRecebido(pedido)) {
        const data = pedido.data_pagamento ? formatarDataPedidoBR(pedido.data_pagamento).slice(0, 5) : '';
        return { codigo: 'recebido', texto: `💰 recebido ${data}`.trim(), classe: 'text-emerald-400', titulo: 'Recebido (marcado no Financeiro)' };
    }
    return { codigo: 'a_receber', texto: '🕒 a receber', classe: 'text-sky-300', titulo: 'Ainda não recebido. Marque o recebimento na aba Financeiro.' };
}

// "AAAA-MM-DD" → Date local à meia-noite (evita o desvio de fuso do new Date("AAAA-MM-DD"))
function dataLocalDoISO(valor) {
    const [ano, mes, dia] = String(valor).slice(0, 10).split('-').map(Number);
    return new Date(ano, mes - 1, dia);
}

// Cor da faixa lateral do card conforme o prazo
const FAIXA_PRAZO = {
    noPrazo: 'bg-emerald-500',
    alerta: 'bg-amber-500',
    atrasado: 'bg-red-500'
};

// Situação do prazo de envio. Antes de enviar: verde (3+ dias), amarelo (até DIAS_ALERTA_PRAZO dias, incluindo hoje)
// ou vermelho (passou). Depois de enviar, o resultado congela: verde se saiu até o prazo, vermelho se saiu depois.
// "texto" é a versão completa (pop-up); "curto" cabe no card; "faixa" é a cor da lateral (null = sem faixa).
function situacaoPrazoPedido(pedido) {
    if (!pedido.prazo_envio) return { texto: 'Sem prazo', curto: 'Sem prazo', classe: 'text-slate-500', nivel: 'nenhum', faixa: null };

    const dataBR = formatarDataPedidoBR(pedido.prazo_envio);
    const diaMes = dataBR.slice(0, 5);
    const prazo = dataLocalDoISO(pedido.prazo_envio);
    const plural = (n) => `${n} dia${n > 1 ? 's' : ''}`;

    if (pedidoJaEnviado(pedido)) {
        // Teste não é enviado: a data gravada é a de conclusão
        const verbo = tipoSemEnvio(pedido) ? 'concluído' : 'enviado';
        if (!pedido.data_envio) {
            return { texto: `${dataBR} · data de ${tipoSemEnvio(pedido) ? 'conclusão' : 'envio'} não registrada`, curto: `Prazo ${diaMes}`, classe: 'text-slate-500', nivel: 'normal', faixa: null };
        }
        const atrasoEnvio = Math.round((dataLocalDoISO(pedido.data_envio) - prazo) / 86400000);
        if (atrasoEnvio > 0) {
            return { texto: `${dataBR} · ${verbo} ${plural(atrasoEnvio)} depois`, curto: `Atrasou ${atrasoEnvio}d`, classe: 'text-red-400 font-bold', nivel: 'atrasado', faixa: FAIXA_PRAZO.atrasado };
        }
        return { texto: `${dataBR} · ${verbo} no prazo`, curto: 'No prazo', classe: 'text-emerald-400 font-semibold', nivel: 'noPrazo', faixa: FAIXA_PRAZO.noPrazo };
    }

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const dias = Math.round((prazo - hoje) / 86400000);

    if (dias < 0) {
        return { texto: `${dataBR} · Atrasado ${plural(Math.abs(dias))}`, curto: `Atrasado ${Math.abs(dias)}d`, classe: 'text-red-400 font-bold', nivel: 'atrasado', faixa: FAIXA_PRAZO.atrasado };
    }
    if (dias <= DIAS_ALERTA_PRAZO) {
        const quando = dias === 0 ? 'Hoje' : (dias === 1 ? 'Amanhã' : `Em ${dias} dias`);
        return { texto: `${dataBR} · ${quando}`, curto: dias > 1 ? `Em ${dias}d` : quando, classe: 'text-amber-400 font-bold', nivel: 'alerta', faixa: FAIXA_PRAZO.alerta };
    }
    return { texto: `${dataBR} · em ${plural(dias)}`, curto: diaMes, classe: 'text-slate-400', nivel: 'noPrazo', faixa: FAIXA_PRAZO.noPrazo };
}

function criarCardPedido(pedido) {
    const isColunaNovo = pedido.status === 'Novo Pedido';

    const statusInsumo = verificarEstoqueFilamentoPedido(pedido);
    const temFaltaInsumo = isColunaNovo && !statusInsumo.disponivel;
    const prazo = situacaoPrazoPedido(pedido);

    // A urgência fica só na faixa lateral; a borda destaca apenas falta de filamento e pedido pago
    const card = document.createElement('div');
    card.className = `relative overflow-hidden bg-slate-900 border ${
        temFaltaInsumo ? 'border-red-600/70' : 'border-slate-800'
    } hover:border-slate-600 rounded-xl p-2.5 ${prazo.faixa ? 'pl-3.5' : ''} shadow-lg space-y-2 transition cursor-pointer w-full`;
    card.title = 'Clique para ver os detalhes do pedido e do produto';
    card.onclick = () => abrirDetalhesPedido(pedido.id);

    const produto = produtoDoPedido(pedido);
    const qtd = quantidadeDoPedido(pedido);
    const valorFormatado = valorTotalDoPedido(pedido).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const canal = nomeCanalPedido(pedido);
    const corCanal = (CLASSES_BADGE_CANAL[canal] || 'bg-slate-500').split(' ')[0];
    const proximo = proximaEtapaDoPedido(pedido);
    const anterior = etapaAnteriorDoPedido(pedido);
    const ehVenda = pedidoEhVenda(pedido);
    // Brinde e teste não têm valor de venda: o card mostra quanto custou produzir
    const custoEspecial = !ehVenda && typeof financeiroDoPedido === 'function'
        ? (() => { const f = financeiroDoPedido(pedido); return f.filamento + f.maquina + f.frete; })()
        : 0;

    const foto = produto && produto.imagem_url
        ? `<img src="${escaparHtml(produto.imagem_url)}" alt="" class="w-10 h-10 rounded-lg object-contain bg-[#ffffff] border border-slate-800 shrink-0">`
        : `<div class="w-10 h-10 rounded-lg bg-slate-800 flex items-center justify-center shrink-0 text-slate-500">${ICONE_CAIXA}</div>`;

    // Botão principal na largura toda; com falta de filamento ele mesmo vira o aviso e leva ao estoque
    let botaoPrincipal = '';
    if (proximo && temFaltaInsumo) {
        botaoPrincipal = `
            <button onclick="event.stopPropagation(); trocarAba('estoque'); if (typeof carregarFilamentos === 'function') carregarFilamentos();" title="A produção fica bloqueada até repor o filamento. Clique para abrir o Estoque de Filamentos." class="w-full flex items-center justify-center gap-1.5 bg-red-950/60 hover:bg-red-900/60 border border-red-700/50 text-red-200 font-semibold py-1.5 rounded-lg text-[11px] transition">
                <span class="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></span> Sem filamento · repor
            </button>`;
    } else if (proximo) {
        botaoPrincipal = `
            <button onclick="event.stopPropagation(); atualizarStatusPedido(${pedido.id}, '${proximo.status}')" title="Avançar para ${proximo.status}" class="w-full bg-slate-800 hover:bg-indigo-600 text-slate-100 hover:text-white font-semibold py-1.5 rounded-lg text-[11px] transition active:scale-[0.98]">
                ${proximo.label} →
            </button>`;
    }

    const botaoVoltar = anterior ? `
        <button onclick="event.stopPropagation(); atualizarStatusPedido(${pedido.id}, '${anterior}')" title="Voltar para ${anterior}" class="p-1 text-slate-500 hover:text-white hover:bg-slate-800 rounded-md transition">
            ${ICONE_VOLTAR}
        </button>` : '';

    // Peças que já estavam prontas: "📦 1 de 2 em estoque" (acompanha o card em todas as colunas)
    const prontas = Number(pedido.unidades_pronta_entrega) || 0;
    const etiquetaPronta = prontas > 0 ? `
        <span class="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300 bg-emerald-500/10 border border-emerald-600/40 px-1.5 py-0.5 rounded-md whitespace-nowrap" title="${prontas >= qtd ? 'Todas as peças já estavam prontas no estoque: não precisa imprimir' : `${prontas} peça(s) já estavam prontas; as outras ${qtd - prontas} são impressas`}">
            📦 ${prontas} de ${qtd} em estoque
        </span>` : '';
    // Falha de impressão: o botão só aparece antes do envio e quando há algo impresso neste pedido
    const botaoReimprimir = ETAPAS_REIMPRESSAO.includes(pedido.status) && !vendaSoProntaEntrega(pedido) ? `
        <button onclick="event.stopPropagation(); abrirReimpressaoPedido(${pedido.id})" title="Reimprimir: registrar falha de impressão" class="p-1 text-slate-500 hover:text-amber-300 hover:bg-amber-500/10 rounded-md transition">
            ${ICONE_REIMPRIMIR}
        </button>` : '';
    const qtdReimpressoes = reimpressoesDoPedido(pedido).length;
    const etiquetaReimpressao = qtdReimpressoes ? `
        <span class="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 bg-amber-500/10 border border-amber-600/40 px-1.5 py-0.5 rounded-md whitespace-nowrap" title="Este pedido teve falha de impressão e foi reimpresso">
            🔁 ${qtdReimpressoes > 1 ? `Reimpresso ${qtdReimpressoes}×` : 'Reimpresso'}
        </span>` : '';
    // Em produção: em qual impressora está. Sem impressora (pedido antigo ou reimpressão com a dela ocupada): escolher
    let etiquetaImpressora = '';
    if (pedido.status === 'Em Produção' && !vendaSoProntaEntrega(pedido)) {
        const impressora = impressoraDoPedido(pedido);
        etiquetaImpressora = impressora
            ? `<span class="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-300 bg-indigo-500/10 border border-indigo-600/40 px-1.5 py-0.5 rounded-md whitespace-nowrap max-w-full" title="Imprimindo na ${escaparHtml(impressora.nome)}">${ICONE_IMPRESSORA}<span class="truncate">${escaparHtml(impressora.nome)}</span></span>`
            : `<button onclick="event.stopPropagation(); definirImpressoraDoPedido(${pedido.id})" class="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-600/40 px-1.5 py-0.5 rounded-md whitespace-nowrap transition max-w-full" title="Este pedido está em produção sem impressora definida. Clique para escolher.">${ICONE_IMPRESSORA}<span class="truncate">Escolher impressora</span></button>`;
    }
    const etiquetas = [etiquetaImpressora, etiquetaPronta, etiquetaReimpressao].filter(Boolean).join('');

    // Pagamento: só leitura (quem marca recebido é o Financeiro)
    const pagamento = ehVenda ? situacaoPagamentoPedido(pedido) : null;
    const pagoEm = pagamento ? `<span class="text-[10px] whitespace-nowrap ${pagamento.classe}" title="${pagamento.titulo}">${pagamento.texto}</span>` : '';
    const corTitulo = ehVenda ? 'text-slate-100' : ({ brinde: 'text-pink-300', teste: 'text-cyan-300', estoque: 'text-emerald-300' }[tipoDoPedido(pedido)]);
    const destinatario = ehVenda
        ? escaparHtml(pedido.cliente || 'Cliente não informado')
        : (tipoDoPedido(pedido) === 'estoque' ? 'para o estoque' : (pedido.cliente ? `para ${escaparHtml(pedido.cliente)}` : 'uso interno'));
    const valorRodape = ehVenda
        ? `<span class="text-[13px] font-bold text-white whitespace-nowrap">${valorFormatado}</span>`
        : `<span class="text-[11px] text-slate-400 whitespace-nowrap" title="Custo de produção (filamento + máquina${tipoDoPedido(pedido) === 'brinde' ? ' + frete' : ''}). Não é venda.${tipoDoPedido(pedido) === 'estoque' ? ' Vira custo das vendas que usarem estas peças.' : ''}">custo <span class="font-bold text-slate-200">${custoEspecial.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span></span>`;

    // Uma linha para cada coisa: cabeçalho, canal, produto, etiquetas, valor + ícones, botão principal
    card.innerHTML = `
        ${prazo.faixa ? `<span class="absolute left-0 inset-y-0 w-1 ${prazo.faixa}"></span>` : ''}

        <div class="flex items-baseline justify-between gap-2">
            <span class="text-xs font-bold ${corTitulo} truncate">${tituloDoPedido(pedido)}</span>
            <span class="text-[11px] whitespace-nowrap ${prazo.classe}">${prazo.curto}</span>
        </div>
        ${ehVenda ? `<div class="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-400 -mt-1">
            <span class="w-2 h-2 rounded-full ${corCanal} shrink-0"></span>
            <span class="truncate">${escaparHtml(canal)}${pedido.codigo_pedido ? ` · ${escaparHtml(pedido.codigo_pedido)}` : ''}</span>
        </div>` : ''}

        <div class="flex gap-2.5">
            ${foto}
            <div class="min-w-0 flex-1">
                <h4 class="text-xs font-semibold text-white leading-snug line-clamp-2 break-words">${escaparHtml(pedido.produto || 'Produto não informado')}</h4>
                <p class="text-[11px] text-slate-400 truncate">${destinatario} · ${qtd} un</p>
            </div>
        </div>

        ${etiquetas ? `<div class="flex flex-wrap gap-1">${etiquetas}</div>` : ''}

        <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
            <span class="flex items-baseline gap-1.5 min-w-0">${valorRodape}${pagoEm}</span>
            <span class="flex items-center gap-0.5 shrink-0">${botaoReimprimir}${botaoVoltar}</span>
        </div>
        ${botaoPrincipal}
    `;

    return card;
}

// ==========================================
// POP-UP DE DETALHES (PEDIDO + FINANCEIRO + PRODUTO)
// ==========================================
// As etapas avançam e voltam pelo card; o pop-up mostra tudo e edita o pedido no lugar.
let pedidoDetalhesAbertoId = null;
let pedidoEmEdicao = false;

// Tempo de impressão por unidade ("1:30", "02h 30m", "0:55") → "1h30", "2h" ou "55 min"
function formatarTempoUnidade(tempoStr) {
    const minutos = typeof minutosDeImpressao === 'function' ? Math.round(minutosDeImpressao(tempoStr)) : 0;
    if (!(minutos > 0)) return '-';
    const h = Math.floor(minutos / 60);
    const m = minutos % 60;
    if (h === 0) return `${m} min`;
    return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

function linhaDetalhe(rotulo, valor, classeValor = 'text-slate-200') {
    return `
        <div class="flex justify-between gap-3 py-1 border-b border-slate-800/70 text-[11px]">
            <span class="text-slate-400 shrink-0">${rotulo}</span>
            <span class="${classeValor} text-right break-words min-w-0">${valor}</span>
        </div>`;
}

async function abrirDetalhesPedido(id) {
    const pedido = listaPedidosGlobal.find(p => p.id === id);
    if (!pedido) return;
    pedidoDetalhesAbertoId = id;
    alternarModoEdicaoPedido(false);
    carregarHistoricoPedido(id);

    const produto = produtoDoPedido(pedido);
    const qtd = quantidadeDoPedido(pedido);
    const canal = nomeCanalPedido(pedido);
    const prazo = situacaoPrazoPedido(pedido);
    const statusInsumo = verificarEstoqueFilamentoPedido(pedido);
    const temFaltaInsumo = pedido.status === 'Novo Pedido' && !statusInsumo.disponivel;
    const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    // Cabeçalho: foto + nome do produto, e embaixo os dados do pedido
    document.getElementById('detalhe-pedido-foto').innerHTML = produto && produto.imagem_url
        ? `<img src="${escaparHtml(produto.imagem_url)}" alt="" class="w-14 h-14 rounded-xl object-contain bg-[#ffffff] border border-slate-800">`
        : `<div class="w-14 h-14 rounded-xl bg-slate-800 flex items-center justify-center text-slate-500">${ICONE_CAIXA}</div>`;
    document.getElementById('detalhe-pedido-titulo').innerHTML = `${escaparHtml(pedido.produto || 'Produto não informado')}${
        produto && produto.sku ? ` <span class="text-xs font-normal text-slate-500">· ${escaparHtml(produto.sku)}</span>` : ''}`;
    // Canal, cliente e quantidade ficam em "Dados do pedido"; o cabeçalho só identifica o pedido
    const corCanal = (CLASSES_BADGE_CANAL[canal] || 'bg-slate-500').split(' ')[0];
    const ehVenda = pedidoEhVenda(pedido);
    const tipo = tipoDoPedido(pedido);
    document.getElementById('detalhe-pedido-sub').textContent = tituloDoPedido(pedido);
    document.getElementById('detalhe-pedido-status').textContent = pedido.status === 'Concluído'
        ? (tipoSemEnvio(pedido) ? (tipo === 'estoque' ? 'No estoque' : 'Concluído') : 'Enviado')
        : (pedido.status || 'Novo Pedido');

    // Destaques. O lucro real é preenchido por mostrarFinanceiroDoDetalhe (depende da configuração financeira)
    const destaque = (rotulo, valorHtml, extraHtml = '', idValor = '') => `
        <div class="bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2 min-w-0">
            <p class="text-[11px] text-slate-500">${rotulo}</p>
            <p ${idValor ? `id="${idValor}"` : ''} class="text-base font-bold text-white whitespace-nowrap truncate">${valorHtml}</p>
            ${extraHtml}
        </div>`;
    const envioValor = pedido.data_envio
        ? formatarDataPedidoBR(pedido.data_envio).slice(0, 5)
        : (pedido.prazo_envio ? formatarDataPedidoBR(pedido.prazo_envio).slice(0, 5) : 'Sem prazo');
    const destaqueEnvio = `
        <div class="relative overflow-hidden bg-slate-950/60 border border-slate-800 rounded-xl px-3 py-2 ${prazo.faixa ? 'pl-4' : ''} min-w-0">
            ${prazo.faixa ? `<span class="absolute left-0 inset-y-0 w-1 ${prazo.faixa}"></span>` : ''}
            <p class="text-[11px] text-slate-500">${tipoSemEnvio(pedido)
                ? (pedido.data_envio ? 'Concluído em' : 'Concluir até')
                : (pedido.data_envio ? 'Enviado em' : 'Enviar até')}</p>
            <p class="text-base font-bold text-white whitespace-nowrap">${envioValor}</p>
            <p class="text-[11px] ${prazo.classe} truncate">${prazo.texto.split(' · ')[1] || ''}</p>
        </div>`;
    // Valor personalizado: compara com o preço do catálogo gravado na criação
    const catalogo = Number(pedido.valor_catalogo) || 0;
    const unitario = Number(pedido.valor_total) || 0;
    const desconto = catalogo > 0 && Math.abs(catalogo - unitario) >= 0.01
        ? `<p class="text-[11px] ${unitario < catalogo ? 'text-amber-400' : 'text-emerald-400'} truncate" title="Valor personalizado">catálogo ${moeda(catalogo)} · ${unitario < catalogo ? '−' : '+'}${Math.abs((1 - unitario / catalogo) * 100).toFixed(1)}%</p>`
        : '';
    const extraValor = `${qtd > 1 ? `<p class="text-[11px] text-slate-500">${qtd} × ${moeda(unitario)}</p>` : ''}${desconto}`;

    // Brinde e teste: no lugar de valor e lucro, quanto custou e quanto filamento usou
    const finEspecial = !ehVenda && typeof financeiroDoPedido === 'function' ? financeiroDoPedido(pedido) : null;
    const pesoEspecial = finEspecial ? finEspecial.filamentoItens.reduce((acc, i) => acc + i.peso_g, 0) : 0;
    const destaquesIniciais = ehVenda
        ? destaque('Valor total', moeda(valorTotalDoPedido(pedido)), extraValor) +
          destaque('Lucro real', '—', '<p id="destaque-lucro-margem" class="text-[11px] text-slate-500"></p>', 'destaque-lucro')
        : destaque(`Custo ${{ brinde: 'do brinde', teste: 'do teste', estoque: 'do lote' }[tipo]}`, moeda(finEspecial ? finEspecial.filamento + finEspecial.maquina + finEspecial.frete : 0), '<p class="text-[11px] text-slate-500">não é venda</p>') +
          destaque('Filamento usado', `${Math.round(pesoEspecial)}g`, finEspecial && finEspecial.falhas > 0 ? '<p class="text-[11px] text-amber-400">inclui falhas</p>' : '');
    document.getElementById('detalhe-pedido-destaques').innerHTML = `
        ${destaquesIniciais}
        ${destaqueEnvio}
        ${destaque('Impressão', calcularTempoTotalImpressao(pedido.tempo_impressao, qtd), qtd > 1 && produto ? `<p class="text-[11px] text-slate-500">${formatarTempoUnidade(produto.tempo_impressao)} por unidade</p>` : '')}
    `;

    // Produção: filamentos deste pedido + ficha do produto
    const descreverFalta = (saldo) => saldo < 0 ? `faltam ${Math.abs(Math.round(saldo))}g` : 'carretel vazio';
    const linhasFilamento = statusInsumo.carreteis.length > 0
        ? statusInsumo.carreteis.map(c => linhaDetalhe(
            escaparHtml(c.nome),
            temFaltaInsumo && c.emFalta ? descreverFalta(c.saldo) : `${Math.round(c.necessario)}g`,
            temFaltaInsumo && c.emFalta ? 'text-red-400 font-bold' : 'text-slate-200 font-mono'
        )).join('')
        : linhaDetalhe(escaparHtml(pedido.insumo || 'Não informado'),
            temFaltaInsumo ? 'não encontrado no estoque' : `${pedido.peso_consumido_g || pedido.quantidade_g || 0}g`,
            temFaltaInsumo ? 'text-red-400 font-bold' : 'text-slate-200 font-mono');
    const tituloSecao = (texto) => `<p class="text-[11px] font-semibold text-slate-500 pt-3 pb-0.5">${texto}</p>`;

    const linhasProduto = produto ? `
        ${linhaDetalhe('Por unidade', `${formatarTempoUnidade(produto.tempo_impressao)} · ${produto.peso_gramas ? `${produto.peso_gramas}g` : '-'}`, 'text-slate-200 font-mono')}
        ${linhaDetalhe('Bico · multicor (AMS)', `${escaparHtml(produto.bico_recomendado || '0.4mm')} · ${produto.troca_cor_ams ? 'sim' : 'não'}`)}
        ${produto.pos_processamento ? linhaDetalhe('Pós-processamento', escaparHtml(produto.pos_processamento)) : ''}
        ${produto.insumos_adicionais ? linhaDetalhe('Insumos extras', escaparHtml(produto.insumos_adicionais)) : ''}
        ${linhaDetalhe('Pronta entrega', `${produto.estoque_pronta_entrega || 0} un`)}
        ${produto.link_modelo ? `<a href="${escaparHtml(produto.link_modelo)}" target="_blank" rel="noopener" class="inline-block pt-2 text-[11px] text-indigo-400 hover:text-indigo-300 font-semibold">Abrir modelo 3D ↗</a>` : ''}`
        : `<p class="text-[11px] text-slate-400 pt-1">"${escaparHtml(pedido.produto || '')}" não foi encontrado no catálogo. Ele pode ter sido renomeado ou excluído.</p>`;

    // Dados do pedido: mesmos campos e mesma ordem do formulário de edição; vazio aparece como "—"
    const vazio = '<span class="text-slate-600">—</span>';
    const jaEnviado = pedidoJaEnviado(pedido);
    const temFrete = CANAIS_COM_FRETE.includes(canal);
    const valorUnitarioTexto = `${moeda(unitario)}${catalogo > 0 && Math.abs(catalogo - unitario) >= 0.01 ? ' <span class="text-[10px] text-amber-400">(personalizado)</span>' : ''}`;
    const freteTexto = Number(pedido.frete_pago) > 0
        ? moeda(pedido.frete_pago)
        : (jaEnviado ? 'não pagou' : '<span class="text-slate-500">informado no envio</span>');
    // Só leitura: o recebimento é marcado no Financeiro
    const linkFinanceiro = `<button type="button" onclick="fecharDetalhesPedido(); trocarAba('financeiro'); inicializarFinanceiro();" class="ml-1 text-indigo-300 hover:text-indigo-200 underline">gerenciar no Financeiro →</button>`;
    const recebidoTexto = !pedidoFoiRecebido(pedido)
        ? `<span class="text-sky-300">🕒 a receber</span>${linkFinanceiro}`
        : pedido.valor_liquido_recebido != null
            ? `${moeda(pedido.valor_liquido_recebido)}${pedido.data_pagamento ? ` · ${formatarDataPedidoBR(pedido.data_pagamento).slice(0, 5)}` : ''}`
            : `recebido em ${formatarDataPedidoBR(pedido.data_pagamento) || '-'} (valor estimado)`;

    // Crédito mês a mês: o dinheiro não cai de uma vez; mostra cada parcela com a data e se já caiu
    let linhaRecebimento = linhaDetalhe('Caiu na conta', recebidoTexto, 'text-emerald-400');
    if (typeof parcelasDoPedido === 'function' && pedidoRecebeMesAMes(pedido)) {
        const parcelas = parcelasDoPedido(pedido);
        const hoje = hojeISO();
        const todasCairam = parcelas.every(pc => pc.data <= hoje);
        const total = parcelas.reduce((acc, pc) => acc + pc.valor, 0);
        const lista = parcelas.map(pc => `${pc.numero}/${pc.total} · ${moeda(pc.valor)} em ${formatarDataPedidoBR(pc.data).slice(0, 5)} ${
            pc.data <= hoje ? '<span class="text-emerald-400">✓ caiu</span>' : '<span class="text-slate-500">a receber</span>'}`).join('<br>');
        linhaRecebimento = linhaDetalhe(
            todasCairam ? 'Caiu na conta' : 'Cairá na conta',
            `<span class="text-emerald-400 font-semibold">${moeda(total)} em ${parcelas.length}x${pedido.valor_liquido_recebido == null ? ' (estimado)' : ''}</span><br><span class="text-slate-300 font-mono">${lista}</span>`
        );
    }

    const etiquetaCanal = `<span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full ${corCanal}"></span>${escaparHtml(canal)}</span>`;
    const ehTeste = tipoSemEnvio(pedido); // teste e estoque: sem envio nem frete
    const prontasDetalhe = Number(pedido.unidades_pronta_entrega) || 0;
    document.getElementById('detalhe-pedido-info').innerHTML = ehVenda ? `
        ${linhaDetalhe('Canal de venda', etiquetaCanal)}
        ${linhaDetalhe('Quantidade', `${qtd} un${prontasDetalhe > 0 ? ` <span class="text-emerald-300">· 📦 ${prontasDetalhe} de ${qtd} em estoque</span>` : ''}`)}
        ${linhaDetalhe('Cliente', escaparHtml(pedido.cliente || '') || vazio, 'text-slate-100 font-semibold')}
        ${linhaDetalhe('Código do pedido', pedido.codigo_pedido ? escaparHtml(pedido.codigo_pedido) : vazio, 'text-slate-200 font-mono')}
        ${linhaDetalhe('Data do pedido', formatarDataPedidoBR(pedido.data_pedido || pedido.created_at) || vazio)}
        ${linhaDetalhe('Prazo de envio', prazo.texto, prazo.classe)}
        ${jaEnviado ? linhaDetalhe('Data de envio', pedido.data_envio ? formatarDataPedidoBR(pedido.data_envio) : vazio) : ''}
        ${jaEnviado ? linhaDetalhe('Código de rastreio', pedido.codigo_rastreio ? escaparHtml(pedido.codigo_rastreio) : vazio, 'text-slate-200 font-mono') : ''}
        ${linhaDetalhe('Observações', pedido.observacoes ? `<span class="whitespace-pre-line">${escaparHtml(pedido.observacoes)}</span>` : vazio)}
        ${tituloSecao('Valores do pedido')}
        ${linhaDetalhe('Valor unitário', valorUnitarioTexto)}
        ${CANAIS_PAGAMENTO_PROPRIO.includes(canal) ? linhaDetalhe('Forma de pagamento', descreverPagamento(pedido) || vazio) : ''}
        ${temFrete ? linhaDetalhe('Frete pago', freteTexto) : ''}
        ${linhaRecebimento}
    ` : `
        ${linhaDetalhe('Tipo', etiquetaCanal)}
        ${linhaDetalhe('Quantidade', `${qtd} un`)}
        ${tipo === 'estoque'
            ? linhaDetalhe('Destino', pedido.estoque_lancado ? '<span class="text-emerald-300">✓ já está no estoque pronta entrega</span>' : 'entra no estoque pronta entrega ao concluir')
            : linhaDetalhe('Para quem', escaparHtml(pedido.cliente || '') || (ehTeste ? '<span class="text-slate-500">uso interno</span>' : vazio), 'text-slate-100 font-semibold')}
        ${linhaDetalhe('Data', formatarDataPedidoBR(pedido.data_pedido || pedido.created_at) || vazio)}
        ${linhaDetalhe(ehTeste ? 'Prazo' : 'Prazo de envio', pedido.prazo_envio ? prazo.texto : vazio, prazo.classe)}
        ${jaEnviado ? linhaDetalhe(ehTeste ? 'Concluído em' : 'Data de envio', pedido.data_envio ? formatarDataPedidoBR(pedido.data_envio) : vazio) : ''}
        ${jaEnviado && !ehTeste ? linhaDetalhe('Código de rastreio', pedido.codigo_rastreio ? escaparHtml(pedido.codigo_rastreio) : vazio, 'text-slate-200 font-mono') : ''}
        ${linhaDetalhe('Observações', pedido.observacoes ? `<span class="whitespace-pre-line">${escaparHtml(pedido.observacoes)}</span>` : vazio)}
        ${!ehTeste ? tituloSecao('Envio') + linhaDetalhe('Frete pago', freteTexto) : ''}
    `;

    // Falhas de impressão: lista com o que foi perdido e quanto custou; dá para desfazer lançamento errado
    const reimpressoes = reimpressoesDoPedido(pedido);
    const podeReimprimir = ETAPAS_REIMPRESSAO.includes(pedido.status);
    const secaoReimpressoes = (reimpressoes.length || podeReimprimir) ? `
        <div class="flex items-center justify-between pt-3 pb-0.5">
            <p class="text-[11px] font-semibold text-slate-500">Reimpressões${reimpressoes.length ? ` (${reimpressoes.length})` : ''}</p>
            ${podeReimprimir ? `<button type="button" onclick="abrirReimpressaoPedido(${pedido.id})" class="text-[11px] font-semibold text-amber-300 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 px-2 py-0.5 rounded-md transition">🔁 Registrar falha</button>` : ''}
        </div>
        ${reimpressoes.length ? reimpressoes.map(r => {
            const custo = (r.itens || []).reduce((acc, i) => acc + Number(i.custo_total || 0), 0) + (Number(r.custo_maquina) || 0);
            return `
                <div class="flex items-center justify-between gap-2 py-1 border-b border-slate-800/70 text-[11px]">
                    <span class="min-w-0">
                        <span class="text-slate-300">${formatarDataPedidoBR(r.data) || ''} · <span class="font-mono">${Math.round(r.peso_g)}g</span></span>
                        <span class="block text-[10px] text-slate-500 truncate">${r.motivo ? escaparHtml(r.motivo) : 'sem motivo informado'}</span>
                    </span>
                    <span class="flex items-center gap-1.5 shrink-0">
                        <span class="font-mono text-red-300">− ${moeda(custo)}</span>
                        <button type="button" onclick="desfazerReimpressaoPedido(${pedido.id}, '${r.id}')" title="Desfazer (lançamento errado)" class="text-slate-500 hover:text-red-300 px-1 rounded hover:bg-red-500/10">✕</button>
                    </span>
                </div>`;
        }).join('') : '<p class="text-[11px] text-slate-500 py-1">Nenhuma falha registrada.</p>'}
    ` : '';

    const impressoraPedido = impressoraDoPedido(pedido);
    const linhaImpressora = impressoraPedido
        ? linhaDetalhe(pedido.status === 'Em Produção' ? 'Imprimindo na' : 'Impresso na', `<span class="inline-flex items-center gap-1">${ICONE_IMPRESSORA}${escaparHtml(impressoraPedido.nome)}</span>`, 'text-indigo-300 font-semibold')
        : (pedido.status === 'Em Produção' && !vendaSoProntaEntrega(pedido)
            ? linhaDetalhe('Impressora', `<button type="button" onclick="definirImpressoraDoPedido(${pedido.id}).then(() => abrirDetalhesPedido(${pedido.id}))" class="text-amber-300 hover:text-amber-200 font-semibold">escolher impressora</button>`)
            : '');
    document.getElementById('detalhe-pedido-producao').innerHTML = `
        ${linhaImpressora}
        <p class="text-[11px] font-semibold text-slate-500 pt-1 pb-0.5">Filamento deste pedido</p>
        ${linhasFilamento}
        ${secaoReimpressoes}
        ${tituloSecao('Ficha do produto')}
        ${linhasProduto}
    `;

    document.getElementById('modal-detalhes-pedido').classList.remove('hidden');

    // Financeiro: custos gravados na criação do pedido
    if (typeof carregarConfigFinanceira === 'function') await carregarConfigFinanceira();
    if (pedidoDetalhesAbertoId === id) mostrarFinanceiroDoDetalhe(pedido);
}

// Coluna Financeiro + destaque "Lucro real" do pop-up (também chamado ao vivo durante a edição)
function mostrarFinanceiroDoDetalhe(pedido) {
    if (typeof renderizarResumoFinanceiroPedido !== 'function' || typeof financeiroDoPedido !== 'function') return;
    renderizarResumoFinanceiroPedido(pedido);

    if (!pedidoEhVenda(pedido)) return;
    const f = financeiroDoPedido(pedido);
    const elLucro = document.getElementById('destaque-lucro');
    if (elLucro) {
        elLucro.textContent = f.lucro.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        elLucro.className = `text-base font-bold whitespace-nowrap truncate ${f.lucro >= 0 ? 'text-emerald-400' : 'text-red-400'}`;
    }
    const elMargem = document.getElementById('destaque-lucro-margem');
    if (elMargem) elMargem.textContent = f.bruto > 0 ? `${((f.lucro / f.bruto) * 100).toFixed(0)}% da venda` : '';
}

function fecharDetalhesPedido() {
    document.getElementById('modal-detalhes-pedido').classList.add('hidden');
    alternarModoEdicaoPedido(false);
    pedidoDetalhesAbertoId = null;
}

function alternarModoEdicaoPedido(editando) {
    pedidoEmEdicao = editando;
    document.getElementById('detalhe-pedido-info').classList.toggle('hidden', editando);
    document.getElementById('detalhe-pedido-historico')?.classList.toggle('hidden', editando);
    document.getElementById('form-editar-pedido').classList.toggle('hidden', !editando);
    document.getElementById('detalhe-btn-editar').classList.toggle('hidden', editando);
    document.getElementById('detalhe-pedido-rodape').classList.toggle('hidden', editando);
}

function sairModoEdicaoPedido() {
    alternarModoEdicaoPedido(false);
    const pedido = listaPedidosGlobal.find(p => p.id === pedidoDetalhesAbertoId);
    if (pedido) mostrarFinanceiroDoDetalhe(pedido);
}

// Ações do rodapé do pop-up
function acaoDetalhesPedido(acao) {
    const id = pedidoDetalhesAbertoId;
    if (!listaPedidosGlobal.find(p => p.id === id)) return;
    fecharDetalhesPedido();

    if (acao === 'excluir') excluirPedido(id);
}

let atualizarResumoEdicaoPedido = null;

// "Caiu na conta" só fica editável com o checkbox marcado, para não preencher sem querer.
// Desmarcado = ainda não recebido (o financeiro usa a taxa estimada).
function alternarCampoLiquido() {
    const marcado = document.getElementById('check-editar-liquido').checked;
    const campo = document.getElementById('input-editar-liquido');
    campo.disabled = !marcado;
    campo.required = marcado;
    if (marcado) {
        campo.focus();
    } else {
        campo.value = '';
    }
    if (atualizarResumoEdicaoPedido) atualizarResumoEdicaoPedido();
}

// Troca a coluna "Pedido" do pop-up pelo formulário de edição
function entrarModoEdicaoPedido() {
    const pedido = listaPedidosGlobal.find(p => p.id === pedidoDetalhesAbertoId);
    if (!pedido) return;

    const inputId = document.getElementById('input-editar-id');
    if (inputId) inputId.value = pedido.id;

    const selectOrigem = document.getElementById('input-editar-origem');
    if (selectOrigem) selectOrigem.value = normalizarOrigem(pedido.origem);
    preencherPagamentoNoFormulario('input-editar', pedido);

    if (document.getElementById('input-editar-cliente')) document.getElementById('input-editar-cliente').value = pedido.cliente || '';
    const campoCodigo = document.getElementById('input-editar-codigo');
    campoCodigo.value = pedido.codigo_pedido || '';
    delete campoCodigo.dataset.gerado;
    ajustarCodigoPorCanal('input-editar-origem', 'input-editar-codigo', true);
    if (document.getElementById('input-editar-valor')) document.getElementById('input-editar-valor').value = pedido.valor_total || '';

    // Mesma regra do cadastro: valor travado no preço do catálogo, a não ser que seja personalizado
    const catalogo = precoCatalogoDoPedido(pedido);
    const personalizado = !(catalogo > 0) || Math.abs(catalogo - Number(pedido.valor_total || 0)) >= 0.01;
    document.getElementById('check-editar-valor-personalizado').checked = personalizado;
    document.getElementById('input-editar-valor').readOnly = !personalizado;
    document.getElementById('info-editar-valor-catalogo').textContent = catalogo > 0
        ? `Catálogo: ${catalogo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`
        : 'Produto sem preço no catálogo';
    if (document.getElementById('input-editar-unidades')) document.getElementById('input-editar-unidades').value = pedido.quantidade_unidades || pedido.quantidade || 1;
    
    const rawData = pedido.data_pedido || (pedido.created_at ? pedido.created_at.split('T')[0] : '');
    if (document.getElementById('input-editar-data-pedido')) document.getElementById('input-editar-data-pedido').value = rawData;
    if (document.getElementById('input-editar-prazo')) document.getElementById('input-editar-prazo').value = pedido.prazo_envio || '';

    // Data de envio só existe depois de "Enviar"
    const jaEnviado = pedidoJaEnviado(pedido);
    document.getElementById('campo-editar-data-envio').classList.toggle('hidden', !jaEnviado);
    document.getElementById('grade-editar-datas').classList.toggle('grid-cols-3', jaEnviado);
    document.getElementById('grade-editar-datas').classList.toggle('grid-cols-2', !jaEnviado);
    document.getElementById('input-editar-data-envio').value = pedido.data_envio || '';
    document.getElementById('campo-editar-rastreio').classList.toggle('hidden', !jaEnviado);
    document.getElementById('input-editar-rastreio').value = pedido.codigo_rastreio || '';

    if (document.getElementById('input-editar-obs')) document.getElementById('input-editar-obs').value = pedido.observacoes || '';
    if (document.getElementById('input-editar-frete')) document.getElementById('input-editar-frete').value = Number(pedido.frete_pago) > 0 ? pedido.frete_pago : '';
    // Frete por fora só em Site e WhatsApp (o campo fica para corrigir o que foi informado no envio)
    document.getElementById('campo-editar-frete').classList.toggle('invisible', !CANAIS_COM_FRETE.includes(nomeCanalPedido(pedido)));
    const recebido = pedido.valor_liquido_recebido != null;
    const parcelasLiquido = parcelasDoLiquidoNaEdicao();
    document.getElementById('check-editar-liquido').checked = recebido;
    document.getElementById('input-editar-liquido').value = recebido
        ? (Math.round((Number(pedido.valor_liquido_recebido) / parcelasLiquido) * 100) / 100)
        : '';
    document.getElementById('input-editar-liquido').disabled = !recebido;
    document.getElementById('input-editar-liquido').required = recebido;

    // Recalcula a coluna Financeiro enquanto o valor recebido ou o frete são digitados
    if (typeof renderizarResumoFinanceiroPedido === 'function') {
        const atualizarResumo = () => {
            const liquido = document.getElementById('input-editar-liquido')?.value;
            mostrarFinanceiroDoDetalhe({
                ...pedido,
                ...lerPagamentoDoFormulario('input-editar'),
                valor_liquido_recebido: liquido !== '' && liquido != null ? parseFloat(liquido) * parcelasDoLiquidoNaEdicao() : null,
                frete_pago: parseFloat(document.getElementById('input-editar-frete')?.value) || 0
            });
        };
        ['input-editar-liquido', 'input-editar-frete'].forEach(idCampo => {
            const campo = document.getElementById(idCampo);
            if (campo) campo.oninput = atualizarResumo;
        });
        atualizarResumoEdicaoPedido = atualizarResumo;
    }

    // Brinde e teste: sem canal, código, valor e pagamento (o tipo não muda depois de criado)
    const especial = !pedidoEhVenda(pedido);
    const ehTeste = tipoSemEnvio(pedido);
    const ehEstoque = tipoDoPedido(pedido) === 'estoque';
    ['bloco-editar-canal', 'campo-editar-codigo', 'campo-editar-valor'].forEach(idCampo =>
        document.getElementById(idCampo)?.classList.toggle('hidden', especial));
    // Recebimento é do Financeiro: o campo "Caiu na conta" não aparece mais na edição do pedido
    document.getElementById('campo-editar-liquido')?.classList.add('hidden');
    // Lote de estoque não tem destinatário
    document.getElementById('grade-editar-cliente').classList.toggle('hidden', ehEstoque);
    // Quantidade fixa quando envolve peças prontas: mudar mexeria no estoque pronta entrega
    const qtdTravada = ehEstoque || (Number(pedido.unidades_pronta_entrega) || 0) > 0;
    const inputQtd = document.getElementById('input-editar-unidades');
    inputQtd.readOnly = qtdTravada;
    inputQtd.classList.toggle('opacity-60', qtdTravada);
    inputQtd.title = qtdTravada ? 'A quantidade não muda aqui porque envolve o estoque pronta entrega. Para corrigir, exclua e crie de novo.' : '';
    if (especial) document.getElementById('input-editar-bloco-pagamento').classList.add('hidden');
    document.getElementById('bloco-editar-qtd').classList.toggle('col-span-1', !especial);
    document.getElementById('bloco-editar-qtd').classList.toggle('col-span-4', especial);
    document.getElementById('grade-editar-cliente').classList.toggle('grid-cols-2', !especial);
    document.getElementById('input-editar-valor').required = !especial;
    document.getElementById('rotulo-editar-cliente').textContent = especial
        ? (ehTeste ? 'Para quem (opcional)' : 'Para quem *')
        : 'Nome do Cliente *';
    document.getElementById('input-editar-cliente').required = !ehTeste && !(especial && ehEstoque);
    document.getElementById('rotulo-editar-prazo').textContent = ehTeste ? 'Prazo (opcional)' : 'Prazo de Envio *';
    document.getElementById('input-editar-prazo').required = !ehTeste;
    document.getElementById('titulo-editar-valores').textContent = especial ? 'Envio' : 'Valores do pedido';
    document.getElementById('titulo-editar-valores').classList.toggle('hidden', ehTeste);

    alternarModoEdicaoPedido(true);
    document.getElementById('input-editar-cliente')?.focus();
}

function normalizarOrigem(origem) {
    return origem === 'Site Próprio' ? 'Site' : (origem || 'Shopee');
}

// Pergunta, ao clicar em "Enviar" num pedido de Site ou WhatsApp, se houve frete pago e o rastreio.
// Resolve com { frete, rastreio } ou null se cancelado.
function perguntarDadosEnvio(pedido) {
    return new Promise((resolve) => {
        const modal = document.getElementById('modal-envio');
        const inputFrete = document.getElementById('input-envio-frete');
        const inputRastreio = document.getElementById('input-envio-rastreio');
        const erro = document.getElementById('envio-frete-erro');
        const btnNao = document.getElementById('btn-envio-frete-nao');
        const btnSim = document.getElementById('btn-envio-frete-sim');
        const btnConfirmar = document.getElementById('btn-confirmar-envio');
        const btnCancelar = document.getElementById('btn-cancelar-envio');
        const btnFechar = document.getElementById('btn-fechar-envio');

        document.getElementById('envio-resumo').textContent =
            `${tituloDoPedido(pedido, false)} · ${nomeCanalPedido(pedido)} · ${pedido.cliente || 'Cliente'} · ${pedido.produto || ''}`;
        inputRastreio.value = pedido.codigo_rastreio || '';
        erro.classList.add('hidden');

        let pagouFrete = Number(pedido.frete_pago) > 0;
        const ATIVO = 'bg-indigo-600 border-indigo-500 text-white';
        const INATIVO = 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white';
        const escolher = (pagou) => {
            pagouFrete = pagou;
            btnSim.className = `py-1.5 rounded-lg text-xs font-semibold border transition ${pagou ? ATIVO : INATIVO}`;
            btnNao.className = `py-1.5 rounded-lg text-xs font-semibold border transition ${pagou ? INATIVO : ATIVO}`;
            inputFrete.disabled = !pagou;
            erro.classList.add('hidden');
            if (pagou) {
                inputFrete.focus();
            } else {
                inputFrete.value = '';
            }
        };
        inputFrete.value = pagouFrete ? Number(pedido.frete_pago).toFixed(2) : '';
        escolher(pagouFrete);
        modal.classList.remove('hidden');

        const finalizar = (resultado) => {
            modal.classList.add('hidden');
            btnNao.onclick = btnSim.onclick = btnConfirmar.onclick = btnCancelar.onclick = btnFechar.onclick = null;
            resolve(resultado);
        };
        btnNao.onclick = () => escolher(false);
        btnSim.onclick = () => escolher(true);
        inputFrete.oninput = () => erro.classList.add('hidden');
        btnCancelar.onclick = btnFechar.onclick = () => finalizar(null);
        btnConfirmar.onclick = () => {
            const frete = pagouFrete ? parseFloat(inputFrete.value) : 0;
            if (pagouFrete && !(frete > 0)) {
                erro.classList.remove('hidden');
                inputFrete.focus();
                return;
            }
            finalizar({ frete, rastreio: inputRastreio.value.trim() || null });
        };
    });
}

// Pergunta o valor que realmente caiu na conta e a data, ao marcar o recebimento no Financeiro.
// Resolve com { liquido } (número ou null = usar estimativa) ou null se cancelado.
function perguntarValorRecebido(pedido) {
    return new Promise((resolve) => {
        const modal = document.getElementById('modal-recebimento');
        const input = document.getElementById('input-valor-liquido');
        if (!modal || !input || typeof financeiroDoPedido !== 'function') {
            resolve({ liquido: null });
            return;
        }

        const fin = financeiroDoPedido({ ...pedido, valor_liquido_recebido: null });
        const estimado = Math.round((fin.bruto - fin.taxa) * 100) / 100;
        const moedaLocal = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

        // Crédito mês a mês: pergunta o valor de cada parcela e grava parcela × nº de parcelas
        const parcelas = typeof pedidoRecebeMesAMes === 'function' && pedidoRecebeMesAMes(pedido) ? Number(pedido.parcelas) : 1;
        const estimadoParcela = Math.round((estimado / parcelas) * 100) / 100;

        document.getElementById('recebimento-resumo').innerHTML = `
            <div class="flex justify-between text-slate-400"><span>${pedido.cliente || 'Pedido'} · ${normalizarOrigem(pedido.origem)}</span><span class="text-slate-200">${moedaLocal(fin.bruto)}</span></div>
            <div class="flex justify-between text-slate-400"><span>Taxa estimada</span><span class="text-red-300">- ${moedaLocal(fin.taxa)}</span></div>
            <div class="flex justify-between font-bold border-t border-slate-800 pt-1"><span class="text-slate-300">Estimativa a receber</span><span class="text-emerald-300">${moedaLocal(estimado)}</span></div>
            ${parcelas > 1 ? `<div class="flex justify-between text-slate-400"><span>Em ${parcelas}x, mês a mês</span><span class="text-emerald-300">${parcelas} × ${moedaLocal(estimadoParcela)}</span></div>` : ''}
        `;
        document.getElementById('label-valor-liquido').textContent = parcelas > 1 ? 'Valor de cada parcela (R$)' : 'Valor que caiu na conta (R$)';
        document.getElementById('ajuda-valor-liquido').textContent = parcelas > 1
            ? `Informe quanto cai na conta em cada parcela. O sistema multiplica por ${parcelas} e cada parcela entra no Fluxo de Caixa no mês dela.`
            : 'Já vem preenchido com a estimativa. Ajuste para o valor exato do repasse da plataforma. Se a plataforma descontou frete do repasse, ele já está incluído aqui.';
        input.value = estimadoParcela.toFixed(2);
        const inputData = document.getElementById('input-data-recebimento');
        if (inputData) inputData.value = hojeISO();
        modal.classList.remove('hidden');
        input.focus();
        input.select();

        const btnConfirmar = document.getElementById('btn-confirmar-recebimento');
        const btnSemValor = document.getElementById('btn-recebimento-sem-valor');
        const btnFechar = document.getElementById('btn-fechar-recebimento');

        const finalizar = (resultado) => {
            modal.classList.add('hidden');
            btnConfirmar.removeEventListener('click', onConfirmar);
            btnSemValor.removeEventListener('click', onSemValor);
            btnFechar.removeEventListener('click', onFechar);
            resolve(resultado);
        };
        const onConfirmar = () => {
            const valor = parseFloat(input.value);
            finalizar({ liquido: isNaN(valor) ? null : Math.round(valor * parcelas * 100) / 100, data: inputData?.value || hojeISO() });
        };
        const onSemValor = () => finalizar({ liquido: null, data: inputData?.value || hojeISO() });
        const onFechar = () => finalizar(null);

        btnConfirmar.addEventListener('click', onConfirmar);
        btnSemValor.addEventListener('click', onSemValor);
        btnFechar.addEventListener('click', onFechar);
    });
}

async function salvarEdicaoPedido(event) {
    if (event) event.preventDefault();

    const id = document.getElementById('input-editar-id')?.value;
    if (!id) return;

    // Produto e filamento não são editáveis: ficam como estão no banco
    const pedidoAtualizado = {
        origem: document.getElementById('input-editar-origem')?.value,
        cliente: document.getElementById('input-editar-cliente')?.value,
        codigo_pedido: document.getElementById('input-editar-codigo')?.value,
        valor_total: parseFloat(document.getElementById('input-editar-valor')?.value) || 0,
        quantidade_unidades: parseInt(document.getElementById('input-editar-unidades')?.value, 10) || 1,
        data_pedido: document.getElementById('input-editar-data-pedido')?.value || null,
        prazo_envio: document.getElementById('input-editar-prazo')?.value || null,
        observacoes: document.getElementById('input-editar-obs')?.value,
        frete_pago: parseFloat(document.getElementById('input-editar-frete')?.value) || 0,
        ...lerPagamentoDoFormulario('input-editar')
    };

    // O valor que caiu na conta não é editado aqui: o recebimento é marcado no Financeiro

    const original = listaPedidosGlobal.find(p => String(p.id) === String(id));
    // Brinde e teste: continuam sem canal de venda, valor e pagamento
    if (original && !pedidoEhVenda(original)) {
        Object.assign(pedidoAtualizado, {
            origem: original.origem, codigo_pedido: null, valor_total: 0, valor_liquido_recebido: null,
            forma_pagamento: null, parcelas: null, recebimento_parcelado: null, juros_cliente: null,
            frete_pago: tipoDoPedido(original) === 'brinde' ? pedidoAtualizado.frete_pago : 0
        });
    }
    if (original && pedidoJaEnviado(original)) {
        pedidoAtualizado.data_envio = document.getElementById('input-editar-data-envio')?.value || null;
        pedidoAtualizado.codigo_rastreio = document.getElementById('input-editar-rastreio')?.value.trim() || null;
    }
    // Grava o preço de catálogo do canal escolhido: pedido antigo sem ele, ou canal trocado (cada canal tem o seu)
    if (original && pedidoEhVenda(original) && (!(Number(original.valor_catalogo) > 0) || normalizarOrigem(original.origem) !== pedidoAtualizado.origem)) {
        const catalogo = catalogoNoCanalDaEdicao();
        if (catalogo > 0) pedidoAtualizado.valor_catalogo = catalogo;
    }

    // Se mudou canal, valor, quantidade ou forma de pagamento, a taxa, o imposto e o custo de máquina são
    // recalculados pela configuração atual; caso contrário, os valores gravados na criação são mantidos
    const mudouBaseDeCalculo = !original ||
        normalizarOrigem(original.origem) !== pedidoAtualizado.origem ||
        Number(original.valor_total) !== pedidoAtualizado.valor_total ||
        (parseInt(original.quantidade_unidades, 10) || 1) !== pedidoAtualizado.quantidade_unidades ||
        (original.forma_pagamento || null) !== pedidoAtualizado.forma_pagamento ||
        (original.parcelas || null) !== pedidoAtualizado.parcelas ||
        (original.juros_cliente ?? null) !== pedidoAtualizado.juros_cliente;

    if (mudouBaseDeCalculo && typeof calcularValoresFinanceirosPedido === 'function') {
        if (typeof carregarConfigFinanceira === 'function') await carregarConfigFinanceira();
        Object.assign(pedidoAtualizado, calcularValoresFinanceirosPedido({
            origem: pedidoAtualizado.origem,
            valorUnitario: pedidoAtualizado.valor_total,
            quantidade: pedidoAtualizado.quantidade_unidades,
            tempoImpressao: original?.tempo_impressao,
            formaPagamento: pedidoAtualizado.forma_pagamento,
            parcelas: pedidoAtualizado.parcelas,
            jurosCliente: pedidoAtualizado.juros_cliente
        }));
    }

    try {
        const { error } = await _supabase
            .from('pedidos')
            .update(pedidoAtualizado)
            .eq('id', id);

        if (error) throw error;

        // Volta o pop-up para a visualização, já com os dados salvos
        await carregarPedidos();
        if (pedidoDetalhesAbertoId !== null) await abrirDetalhesPedido(pedidoDetalhesAbertoId);
    } catch (err) {
        alert('Erro ao atualizar pedido: ' + err.message);
    }
}

// Preço do catálogo do produto escolhido, no canal escolhido (0 se nenhum produto)
function precoCatalogoSelecionado() {
    const select = document.getElementById('input-produto-sku');
    if (!select || !select.value) return 0;
    const produto = listaProdutosGlobal.find(p => String(p.id) === String(select.value));
    if (!produto) return 0;
    return typeof precoProdutoNoCanal === 'function'
        ? precoProdutoNoCanal(produto, document.getElementById('input-origem')?.value)
        : Number(produto.preco_base) || 0;
}

// O valor unitário vem do catálogo e fica travado; filamento e estoque saem do produto
function autoPreencherProduto() {
    const personalizado = document.getElementById('check-valor-personalizado')?.checked;
    const inputValor = document.getElementById('input-valor');
    const preco = precoCatalogoSelecionado();

    if (!personalizado && inputValor) inputValor.value = preco > 0 ? preco.toFixed(2) : '';
    const info = document.getElementById('info-valor-catalogo');
    const canal = document.getElementById('input-origem')?.value || '';
    if (info) info.textContent = preco > 0 ? `Preço do catálogo (${canal}): ${preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : '';
}

// "Valor personalizado" libera o campo (promoção, desconto); desmarcado, volta ao preço do catálogo
function alternarValorPersonalizado() {
    const marcado = document.getElementById('check-valor-personalizado').checked;
    const inputValor = document.getElementById('input-valor');
    inputValor.readOnly = !marcado;
    if (marcado) {
        inputValor.focus();
        inputValor.select();
    } else {
        autoPreencherProduto();
    }
}

// Preço de catálogo de um pedido: o gravado na criação ou, nos pedidos antigos, o preço atual do produto no canal
function precoCatalogoDoPedido(pedido) {
    if (Number(pedido.valor_catalogo) > 0) return Number(pedido.valor_catalogo);
    const produto = produtoDoPedido(pedido);
    if (!produto) return 0;
    return typeof precoProdutoNoCanal === 'function' ? precoProdutoNoCanal(produto, pedido.origem) : Number(produto.preco_base) || 0;
}

// Edição: trocar o canal muda o preço de catálogo (cada canal tem o seu); sem valor personalizado, o valor acompanha
// Preço de catálogo para o canal escolhido no formulário de edição (o gravado, se o canal não mudou)
function catalogoNoCanalDaEdicao() {
    const pedido = listaPedidosGlobal.find(p => p.id === pedidoDetalhesAbertoId);
    if (!pedido) return 0;
    const canal = document.getElementById('input-editar-origem').value;
    const produto = produtoDoPedido(pedido);
    if (canal === normalizarOrigem(pedido.origem) || !produto || typeof precoProdutoNoCanal !== 'function') return precoCatalogoDoPedido(pedido);
    return precoProdutoNoCanal(produto, canal);
}

function ajustarValorPorCanalEdicao() {
    const catalogo = catalogoNoCanalDaEdicao();
    if (!(catalogo > 0)) return;
    document.getElementById('info-editar-valor-catalogo').textContent = `Catálogo: ${catalogo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`;
    if (!document.getElementById('check-editar-valor-personalizado').checked) {
        document.getElementById('input-editar-valor').value = catalogo.toFixed(2);
    }
}

// Edição: desmarcar "Valor personalizado" volta o valor ao preço do catálogo
function alternarValorPersonalizadoEdicao() {
    const catalogo = catalogoNoCanalDaEdicao();
    const marcado = document.getElementById('check-editar-valor-personalizado').checked;
    const inputValor = document.getElementById('input-editar-valor');

    if (!marcado && !(catalogo > 0)) {
        // Sem preço no catálogo não há para onde voltar: o valor continua livre
        document.getElementById('check-editar-valor-personalizado').checked = true;
        return;
    }
    inputValor.readOnly = !marcado;
    if (marcado) {
        inputValor.focus();
        inputValor.select();
    } else {
        inputValor.value = catalogo.toFixed(2);
    }
}

// Frete pago por fora só existe em Site e WhatsApp; nos marketplaces ele sai do repasse
// Brinde enviado também tem frete, que sai do seu bolso (informado no "Enviar", direto no card)
const CANAIS_COM_FRETE = ['Site', 'WhatsApp', 'Brinde'];

// Forma de pagamento (Site e WhatsApp). prefixo = 'input' (cadastro) ou 'input-editar' (edição).
// Mostra parcelas/recebimento/juros só no crédito e exibe a taxa que será somada à do canal.
function ajustarPagamentoPorCanal(prefixo) {
    const el = (sufixo) => document.getElementById(`${prefixo}-${sufixo}`);
    const canal = el('origem')?.value;
    const usaPagamento = CANAIS_PAGAMENTO_PROPRIO.includes(canal);
    el('bloco-pagamento').classList.toggle('hidden', !usaPagamento);
    if (!usaPagamento) return;

    const selectParcelas = el('parcelas');
    if (selectParcelas.options.length === 0) {
        selectParcelas.innerHTML = Array.from({ length: MAX_PARCELAS }, (_, i) =>
            `<option value="${i + 1}">${i + 1}x${i === 0 ? ' (à vista)' : ''}</option>`).join('');
    }

    const forma = el('forma-pagamento').value;
    const credito = forma === 'Crédito';
    const parcelado = credito && parseInt(selectParcelas.value, 10) > 1;
    el('bloco-parcelas').classList.toggle('hidden', !credito);
    el('bloco-credito').classList.toggle('hidden', !parcelado);

    const pct = taxaFormaPagamento({
        origem: canal, formaPagamento: forma, parcelas: selectParcelas.value, jurosCliente: parcelado && el('juros-cliente').checked
    });
    el('info-taxa-pagamento').textContent = `Taxa da forma de pagamento: ${pct.toLocaleString('pt-BR')}% (somada à taxa do canal)`;
    if (prefixo === 'input-editar') parcelasDoLiquidoNaEdicao();
}

// Na edição, "Caiu na conta" vira "Valor de cada parcela" quando o pagamento escolhido é crédito mês a mês.
// Devolve por quanto multiplicar o valor digitado (1 = valor cheio) e ajusta o rótulo do campo.
function parcelasDoLiquidoNaEdicao() {
    const pag = lerPagamentoDoFormulario('input-editar');
    const n = pag.forma_pagamento === 'Crédito' && pag.parcelas > 1 && pag.recebimento_parcelado === 'mes_a_mes' ? pag.parcelas : 1;
    const rotulo = document.getElementById('rotulo-editar-liquido');
    if (rotulo) rotulo.textContent = n > 1 ? `Cada parcela (${n}x, R$)` : 'Caiu na conta (R$)';
    return n;
}

// Lê a forma de pagamento do formulário; nos marketplaces volta tudo nulo
function lerPagamentoDoFormulario(prefixo) {
    const el = (sufixo) => document.getElementById(`${prefixo}-${sufixo}`);
    if (!CANAIS_PAGAMENTO_PROPRIO.includes(el('origem')?.value)) {
        return { forma_pagamento: null, parcelas: null, recebimento_parcelado: null, juros_cliente: null };
    }
    const forma = el('forma-pagamento').value;
    const parcelas = forma === 'Crédito' ? parseInt(el('parcelas').value, 10) || 1 : 1;
    return {
        forma_pagamento: forma,
        parcelas,
        recebimento_parcelado: parcelas > 1 ? el('recebimento').value : null,
        juros_cliente: parcelas > 1 ? el('juros-cliente').checked : null
    };
}

// Preenche o bloco de pagamento: com os dados do pedido (edição) ou com os padrões da configuração (cadastro)
function preencherPagamentoNoFormulario(prefixo, pedido = null) {
    const el = (sufixo) => document.getElementById(`${prefixo}-${sufixo}`);
    const padrao = (typeof configFinanceira !== 'undefined' && configFinanceira.taxas_pagamento) || {};
    ajustarPagamentoPorCanal(prefixo); // cria as opções de parcelas
    el('forma-pagamento').value = pedido?.forma_pagamento || 'Pix';
    el('parcelas').value = String(pedido?.parcelas || 1);
    el('recebimento').value = pedido?.recebimento_parcelado || padrao.recebimento_padrao || 'na_hora';
    el('juros-cliente').checked = pedido?.juros_cliente != null ? !!pedido.juros_cliente : !!padrao.juros_cliente_padrao;
    ajustarPagamentoPorCanal(prefixo);
}

// Texto curto da forma de pagamento ("Crédito 3x · mês a mês")
function descreverPagamento(pedido) {
    if (!pedido.forma_pagamento) return null;
    if (pedido.forma_pagamento !== 'Crédito' || !(pedido.parcelas > 1)) {
        return pedido.forma_pagamento === 'Crédito' ? 'Crédito à vista' : pedido.forma_pagamento;
    }
    const recebe = pedido.recebimento_parcelado === 'mes_a_mes' ? 'recebe mês a mês' : 'recebe na hora';
    return `Crédito ${pedido.parcelas}x · ${recebe}${pedido.juros_cliente ? ' · juros do cliente' : ''}`;
}

// Frete: Site, WhatsApp e Brinde informam no "Enviar"; nos marketplaces ele já sai do repasse da plataforma
function ajustarFretePorCanal() {
    const canal = document.getElementById('input-origem')?.value;
    const campo = document.getElementById('campo-frete-novo-pedido');
    const input = document.getElementById('input-frete-novo-aviso');
    if (!campo) return;
    campo.classList.toggle('hidden', !canal);
    if (input) input.placeholder = CANAIS_COM_FRETE.includes(canal)
        ? 'Informado na hora do envio, junto com o rastreio'
        : 'Já descontado no repasse da plataforma';
}

// WhatsApp não tem código de marketplace: o sistema gera 4 números (sem repetir) e trava o campo.
// Nos outros canais o código vem da plataforma e é digitado. manterExistente = true preserva um código
// já gravado (ao abrir a edição); na troca de canal pelo usuário, um código novo é gerado.
function gerarCodigoWhatsApp() {
    const usados = new Set(listaPedidosGlobal.map(p => String(p.codigo_pedido || '')));
    let codigo;
    do {
        codigo = String(Math.floor(1000 + Math.random() * 9000));
    } while (usados.has(codigo));
    return codigo;
}

function ajustarCodigoPorCanal(idSelectCanal, idCampoCodigo, manterExistente = false) {
    const canal = document.getElementById(idSelectCanal)?.value;
    const campo = document.getElementById(idCampoCodigo);
    if (!campo) return;

    if (canal === 'WhatsApp') {
        if (!(manterExistente && campo.value.trim())) {
            campo.value = gerarCodigoWhatsApp();
            campo.dataset.gerado = '1';
        }
        campo.readOnly = true;
        campo.title = 'Gerado automaticamente para vendas pelo WhatsApp';
    } else {
        // Sai do WhatsApp: o código gerado não serve para a plataforma
        if (campo.dataset.gerado === '1') campo.value = '';
        delete campo.dataset.gerado;
        campo.readOnly = false;
        campo.title = '';
    }
}

async function abrirModalNovoPedido() {
    const modal = document.getElementById('modal-novo-pedido');
    if (modal) {
        // Mesmo formulário nas duas abas: em Brindes e Testes o campo de canal lista só Brinde e Teste
        montarOpcoesCanalNovoPedido();
        const form = document.getElementById('form-pedido');
        if (form) form.reset();
        ajustarCodigoPorCanal('input-origem', 'input-codigo');
        ajustarFretePorCanal();
        if (typeof carregarConfigFinanceira === 'function') await carregarConfigFinanceira();
        preencherPagamentoNoFormulario('input');
        document.getElementById('input-valor').readOnly = true;
        document.getElementById('info-valor-catalogo').textContent = '';

        const hoje = new Date().toISOString().split('T')[0];
        const inputData = document.getElementById('input-data-pedido');
        if (inputData) inputData.value = hoje;

        reiniciarItensNovoPedido();
        aoTrocarCanalNovoPedido();

        if (typeof carregarProdutos === 'function') {
            await carregarProdutos();
        }

        modal.classList.remove('hidden');
    }
}

const OPCOES_CANAL_VENDA = [['Shopee', 'Shopee'], ['Mercado Livre', 'Mercado Livre'], ['Site', 'Site'], ['WhatsApp', 'WhatsApp / Venda Direta']];
const OPCOES_CANAL_BRINDES = [['Brinde', '🎁 Brinde'], ['Teste', '🧪 Teste'], ['Estoque', '📦 Estoque (peças prontas)']];
const TIPO_POR_CANAL = { Brinde: 'brinde', Teste: 'teste', Estoque: 'estoque' };

function montarOpcoesCanalNovoPedido() {
    const select = document.getElementById('input-origem');
    const brindes = quadroPedidosAtual === 'brindes';
    if (select.dataset.quadro === quadroPedidosAtual) return;
    select.dataset.quadro = quadroPedidosAtual;
    select.innerHTML = (brindes ? OPCOES_CANAL_BRINDES : OPCOES_CANAL_VENDA)
        .map(([valor, texto]) => `<option value="${valor}">${texto}</option>`).join('');
    document.getElementById('rotulo-canal-novo').textContent = brindes ? 'Tipo *' : 'Canal de Venda *';
}

// Troca de canal (ou de Brinde/Teste) no formulário de novo pedido
function aoTrocarCanalNovoPedido() {
    const canal = document.getElementById('input-origem').value;
    const tipo = TIPO_POR_CANAL[canal] || 'venda';
    escolherTipoNovoPedido(tipo);
    ajustarCodigoPorCanal('input-origem', 'input-codigo');
    ajustarFretePorCanal();
    if (tipo === 'venda') ajustarPagamentoPorCanal('input');
    if (typeof atualizarPrecosItensExtras === 'function') atualizarPrecosItensExtras();
    autoPreencherProduto();
    // Ajusta de novo os campos de brinde/teste/estoque depois das funções de venda
    escolherTipoNovoPedido(tipo);
}

// Venda: avisa quantas peças prontas existem e quantas este pedido vai usar
function atualizarAvisoProntaEntrega() {
    const aviso = document.getElementById('info-pronta-entrega-novo');
    if (!aviso) return;
    const tipo = document.getElementById('input-tipo-pedido')?.value || 'venda';
    const select = document.getElementById('input-produto-sku');
    const produto = (typeof listaProdutosGlobal !== 'undefined' ? listaProdutosGlobal : []).find(p => String(p.id) === String(select?.value));
    const prontas = Math.max(Number(produto?.estoque_pronta_entrega) || 0, 0);
    if (!produto || prontas <= 0) { aviso.classList.add('hidden'); return; }

    const qtd = parseInt(document.getElementById('input-unidades')?.value, 10) || 1;
    const usa = Math.min(prontas, qtd);
    aviso.classList.remove('hidden');
    aviso.innerHTML = tipo !== 'venda'
        ? `📦 ${prontas} peça(s) pronta(s) em estoque deste produto.`
        : usa >= qtd
            ? `📦 <strong>${prontas} pronta(s) em estoque.</strong> Este pedido usa ${usa}: não precisa imprimir e vai direto para a embalagem.`
            : `📦 <strong>${prontas} pronta(s) em estoque.</strong> Este pedido usa ${usa} e imprime as outras ${qtd - usa}.`;
}

// Mostra ou esconde os campos do formulário de novo pedido para 'venda', 'brinde', 'teste' ou 'estoque'
function escolherTipoNovoPedido(tipo) {
    const especial = !!TIPOS_ESPECIAIS_PEDIDO[tipo];
    const ehEstoque = tipo === 'estoque';
    const ehTeste = tipo === 'teste' || ehEstoque; // sem envio: "para quem" e prazo opcionais, sem frete
    const el = (id) => document.getElementById(id);
    el('input-tipo-pedido').value = especial ? tipo : 'venda';
    // Vários produtos no mesmo pedido: só em vendas
    el('bloco-itens-extras')?.classList.toggle('hidden', especial);

    ['campo-codigo-novo', 'bloco-valor-novo'].forEach(id => el(id).classList.toggle('hidden', especial));
    el('grade-cliente-novo').classList.toggle('grid-cols-2', !especial);
    el('grade-cliente-novo').classList.toggle('hidden', ehEstoque); // lote de estoque não tem destinatário
    el('input-valor').required = !especial;
    if (especial) el('input-bloco-pagamento').classList.add('hidden');
    else ajustarPagamentoPorCanal('input');

    el('rotulo-cliente-novo').textContent = especial ? (ehTeste ? 'Para quem (opcional)' : 'Para quem *') : 'Nome do Cliente *';
    el('input-cliente').required = !ehTeste;
    el('input-cliente').placeholder = especial
        ? (ehTeste ? 'Ex: teste de cor nova, protótipo' : 'Ex: influenciador, cliente fiel')
        : 'Ex: Dean Winchester';
    el('rotulo-prazo-novo').textContent = ehTeste ? 'Prazo (opcional)' : 'Prazo de Envio *';
    el('input-prazo').required = !ehTeste;

    // Brinde é enviado: o frete é informado no "Enviar"; teste não sai de casa
    if (especial) el('campo-frete-novo-pedido').classList.toggle('hidden', ehTeste);
    else ajustarFretePorCanal();

    el('modal-titulo').textContent = {
        venda: '🛍️ Cadastrar Novo Pedido', brinde: '🎁 Cadastrar Novo Brinde',
        teste: '🧪 Cadastrar Novo Teste', estoque: '📦 Produzir para o Estoque'
    }[especial ? tipo : 'venda'];
    el('btn-salvar-novo-pedido').textContent = {
        venda: 'Salvar Pedido', brinde: 'Salvar Brinde', teste: 'Salvar Teste', estoque: 'Salvar Lote'
    }[especial ? tipo : 'venda'];
    atualizarAvisoProntaEntrega();
}

function fecharModalNovoPedido() {
    const modal = document.getElementById('modal-novo-pedido');
    if (modal) modal.classList.add('hidden');
}

// Salva o novo pedido e executa a verificação não-bloqueante de insumos
// ==========================================
// NOVO PEDIDO: cores (filamentos com gramas) e vários produtos no mesmo pedido
// ==========================================
// Produto 1 usa os campos principais do formulário; os demais ficam em itensExtrasNovoPedido.
// Cada produto vira um card com o mesmo número: "Pedido nº 45 · 1/3", "2/3"...
let filamentosItemPrincipal = [];   // [{ filamento_id, gramas }] por peça
let itensExtrasNovoPedido = [];      // [{ produtoId, qtd, valor, valorManual, filamentos: [...] }]

const filamentosDisponiveisPedido = () => (typeof listaFilamentosGlobal !== 'undefined' && Array.isArray(listaFilamentosGlobal) ? listaFilamentosGlobal : []);
const produtoPorIdPedido = (id) => (Array.isArray(listaProdutosGlobal) ? listaProdutosGlobal.find(p => String(p.id) === String(id)) : null) || null;

// Cores padrão do produto (cadastro), com os gramas de cada uma
function filamentosPadraoDoProduto(produto) {
    if (!produto || typeof insumosComGramas !== 'function') return [];
    return insumosComGramas(produto, filamentosDisponiveisPedido())
        .filter(i => i.filamento_id)
        .map(i => ({ filamento_id: Number(i.filamento_id), gramas: Math.round(i.gramas * 10) / 10 }));
}

// Linha "Cores": um seletor por posição; trocar a cor mantém os gramas daquela posição
function htmlEscolhaCores(lista, itemIdx) {
    if (!lista.length) return '';
    const filamentos = filamentosDisponiveisPedido();
    return `
        <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span class="text-slate-500">Cores:</span>
            ${lista.map((c, slot) => `
                <span class="inline-flex items-center gap-1 bg-slate-950 border border-slate-800 rounded-lg pl-1 pr-2 py-0.5">
                    <select onchange="mudarCorItemPedido(${itemIdx}, ${slot}, this.value)" title="Troque se o cliente pediu outra cor (os gramas continuam os mesmos)" class="bg-transparent text-slate-100 text-[11px] focus:outline-none max-w-[150px]">
                        ${filamentos.filter(f => !f.arquivado || String(f.id) === String(c.filamento_id)).map(f => `<option value="${f.id}" ${String(f.id) === String(c.filamento_id) ? 'selected' : ''}>${escaparHtml(`${f.material || ''} ${f.cor || ''}`.trim())}</option>`).join('')}
                    </select>
                    <span class="font-mono text-slate-400">${Math.round(c.gramas * 10) / 10} g</span>
                </span>`).join('')}
        </div>`;
}

function renderizarCoresPrincipal() {
    const el = document.getElementById('pedido-filamentos-principal');
    if (el) el.innerHTML = htmlEscolhaCores(filamentosItemPrincipal, -1);
}

// Chamado quando o produto principal muda: volta às cores do cadastro
function aoEscolherProdutoPrincipal() {
    const select = document.getElementById('input-produto-sku');
    filamentosItemPrincipal = filamentosPadraoDoProduto(produtoPorIdPedido(select?.value));
    renderizarCoresPrincipal();
    atualizarTotalItensPedido();
}

function mudarCorItemPedido(itemIdx, slot, filamentoId) {
    const lista = itemIdx < 0 ? filamentosItemPrincipal : itensExtrasNovoPedido[itemIdx]?.filamentos;
    if (!lista || !lista[slot]) return;
    lista[slot].filamento_id = Number(filamentoId);
}

function precoExtraNoCanal(produto) {
    if (!produto) return 0;
    const canal = document.getElementById('input-origem')?.value;
    return typeof precoProdutoNoCanal === 'function' ? precoProdutoNoCanal(produto, canal) : Number(produto.preco_base) || 0;
}

function adicionarItemExtraPedido() {
    itensExtrasNovoPedido.push({ produtoId: '', qtd: 1, valor: 0, valorManual: false, filamentos: [] });
    renderizarItensExtrasPedido();
}
function removerItemExtraPedido(i) {
    itensExtrasNovoPedido.splice(i, 1);
    renderizarItensExtrasPedido();
}
function mudarProdutoItemExtra(i, id) {
    const item = itensExtrasNovoPedido[i];
    const produto = produtoPorIdPedido(id);
    item.produtoId = id;
    item.filamentos = filamentosPadraoDoProduto(produto);
    if (!item.valorManual) item.valor = precoExtraNoCanal(produto);
    renderizarItensExtrasPedido();
}
function mudarQtdItemExtra(i, v) {
    itensExtrasNovoPedido[i].qtd = Math.max(parseInt(v, 10) || 1, 1);
    atualizarTotalItensPedido();
}
function mudarValorItemExtra(i, v) {
    itensExtrasNovoPedido[i].valor = parseFloat(v) || 0;
    itensExtrasNovoPedido[i].valorManual = true;
    atualizarTotalItensPedido();
}
// Trocou o canal: os produtos extras sem valor digitado seguem o preço do catálogo do novo canal
function atualizarPrecosItensExtras() {
    itensExtrasNovoPedido.forEach(item => {
        if (!item.valorManual) item.valor = precoExtraNoCanal(produtoPorIdPedido(item.produtoId));
    });
    renderizarItensExtrasPedido();
}

function renderizarItensExtrasPedido() {
    const el = document.getElementById('pedido-itens-extras');
    if (!el) return;
    const opcoesProduto = document.getElementById('input-produto-sku')?.innerHTML || '';
    el.innerHTML = itensExtrasNovoPedido.map((item, i) => `
        <div class="bg-slate-950/50 border border-slate-800 rounded-xl p-2.5 space-y-1.5">
            <div class="flex items-center justify-between">
                <span class="text-[10px] font-bold uppercase tracking-wide text-indigo-300">Produto ${i + 2}</span>
                <button type="button" onclick="removerItemExtraPedido(${i})" title="Tirar este produto do pedido" class="text-slate-400 hover:text-red-300 text-xs">✕</button>
            </div>
            <div class="grid grid-cols-[1fr_70px_110px] gap-2">
                <select onchange="mudarProdutoItemExtra(${i}, this.value)" class="item-extra-produto bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-slate-100">${opcoesProduto}</select>
                <input type="number" min="1" value="${item.qtd}" oninput="mudarQtdItemExtra(${i}, this.value)" title="Quantidade" class="bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 text-center">
                <input type="number" min="0" step="0.01" value="${item.valor ? Number(item.valor).toFixed(2) : ''}" oninput="mudarValorItemExtra(${i}, this.value)" placeholder="Valor unit." title="Valor unitário (vem do catálogo do canal; dá para mudar)" class="bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 text-right">
            </div>
            ${htmlEscolhaCores(item.filamentos, i)}
        </div>`).join('');
    // Marca o produto escolhido em cada seletor (o HTML das opções é copiado do produto 1)
    el.querySelectorAll('.item-extra-produto').forEach((sel, i) => { sel.value = itensExtrasNovoPedido[i].produtoId || ''; });
    atualizarTotalItensPedido();
}

function atualizarTotalItensPedido() {
    const el = document.getElementById('pedido-total-itens');
    if (!el) return;
    if (!itensExtrasNovoPedido.length) { el.textContent = ''; return; }
    const qtd1 = parseInt(document.getElementById('input-unidades')?.value, 10) || 1;
    const valor1 = parseFloat(document.getElementById('input-valor')?.value) || 0;
    const total = valor1 * qtd1 + itensExtrasNovoPedido.reduce((acc, it) => acc + (Number(it.valor) || 0) * (Number(it.qtd) || 1), 0);
    el.innerHTML = `${itensExtrasNovoPedido.length + 1} produtos · total <strong class="text-slate-100 font-mono">${total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>`;
}

function reiniciarItensNovoPedido() {
    filamentosItemPrincipal = [];
    itensExtrasNovoPedido = [];
    renderizarCoresPrincipal();
    renderizarItensExtrasPedido();
}

// Tira o filamento dos carretéis escolhidos, pelos gramas de cada um (× unidades a imprimir)
async function abaterFilamentosEscolhidos(lista, unidades) {
    const detalhe = [];
    for (const c of lista) {
        const peso = (Number(c.gramas) || 0) * unidades;
        if (!(peso > 0) || !c.filamento_id) continue;
        const carretel = filamentosDisponiveisPedido().find(f => String(f.id) === String(c.filamento_id));
        const atualizado = await abaterEstoqueFilamento(c.filamento_id, peso);
        const custoG = Number((atualizado || carretel || {}).custo_medio_g || 0);
        detalhe.push({
            filamento_id: Number(c.filamento_id),
            nome: carretel ? `${carretel.material || ''} ${carretel.cor || ''}`.trim() : 'Filamento',
            peso_g: Math.round(peso * 100) / 100,
            custo_g: custoG,
            custo_total: Math.round(peso * custoG * 100) / 100
        });
    }
    return detalhe;
}

// Texto de insumo do pedido a partir das cores escolhidas (o resto do sistema lê esse texto)
function textoInsumoEscolhido(lista) {
    const filamentos = filamentosDisponiveisPedido();
    return lista.filter(c => c.filamento_id).map(c => {
        const f = filamentos.find(x => String(x.id) === String(c.filamento_id));
        return `[ID:${c.filamento_id}] ${f ? `${f.material || ''} ${f.cor || ''}`.trim() : 'Filamento'}`;
    }).join(', ');
}

async function salvarNovoPedido(event) {
    event.preventDefault();

    const select = document.getElementById('input-produto-sku');
    const produtoPrincipal = produtoPorIdPedido(select?.value);
    const option = select ? select.options[select.selectedIndex] : null;
    const tipoNovo = document.getElementById('input-tipo-pedido')?.value || 'venda';

    // Lista de produtos do pedido: o principal + os extras (só em vendas)
    const itens = [{
        produto: produtoPrincipal,
        nome: (option && option.getAttribute('data-nome')) || produtoPrincipal?.nome || select?.value,
        tempo: (option && option.getAttribute('data-tempo')) || produtoPrincipal?.tempo_impressao || '',
        qtd: parseInt(document.getElementById('input-unidades')?.value, 10) || 1,
        valor: parseFloat(document.getElementById('input-valor')?.value) || 0,
        valorCatalogo: precoCatalogoSelecionado() || null,
        filamentos: filamentosItemPrincipal.length ? filamentosItemPrincipal : filamentosPadraoDoProduto(produtoPrincipal)
    }];
    if (!TIPOS_ESPECIAIS_PEDIDO[tipoNovo]) {
        for (const extra of itensExtrasNovoPedido) {
            const p = produtoPorIdPedido(extra.produtoId);
            if (!p) {
                dialogoAviso({ titulo: 'Produto não escolhido', mensagem: 'Escolha o produto de cada linha extra ou tire a linha com o ✕.' });
                return;
            }
            itens.push({ produto: p, nome: p.nome, tempo: p.tempo_impressao || '', qtd: extra.qtd, valor: Number(extra.valor) || 0,
                valorCatalogo: precoExtraNoCanal(p) || null, filamentos: extra.filamentos });
        }
    }

    // Dados comuns a todos os itens (cliente, canal, código, prazo, pagamento)
    const base = {
        origem: document.getElementById('input-origem')?.value,
        cliente: document.getElementById('input-cliente')?.value,
        codigo_pedido: document.getElementById('input-codigo')?.value,
        data_pedido: document.getElementById('input-data-pedido')?.value || new Date().toISOString().split('T')[0],
        prazo_envio: document.getElementById('input-prazo')?.value || null,
        observacoes: document.getElementById('input-obs')?.value,
        frete_pago: 0,
        ...lerPagamentoDoFormulario('input'),
        status: 'Novo Pedido',
        status_pagamento: 'Pendente'
    };
    if (TIPOS_ESPECIAIS_PEDIDO[tipoNovo]) {
        // Brinde, teste e estoque: sem canal de venda, código, valor e pagamento. O número (Brinde 1, 2…) vem do banco.
        Object.assign(base, {
            tipo: tipoNovo,
            origem: TIPOS_ESPECIAIS_PEDIDO[tipoNovo].nome,
            cliente: (base.cliente || '').trim(),
            codigo_pedido: null,
            forma_pagamento: null, parcelas: null, recebimento_parcelado: null, juros_cliente: null
        });
    }
    if (typeof carregarConfigFinanceira === 'function') await carregarConfigFinanceira();

    try {
        const total = itens.length;
        let grupo = null;
        const avisosFalta = [];
        for (let k = 0; k < total; k++) {
            const resultado = await criarItemDoPedido(base, itens[k], tipoNovo, total > 1 ? { item_numero: k + 1, item_total: total, grupo_pedido: grupo } : null);
            if (!resultado) continue;
            // O número do pedido é o id do primeiro item: os outros apontam para ele
            if (total > 1 && k === 0) {
                grupo = resultado.pedido.id;
                await _supabase.from('pedidos').update({ grupo_pedido: grupo }).eq('id', grupo);
            }
            if (resultado.falta) avisosFalta.push(resultado.falta);
        }

        fecharModalNovoPedido();
        await carregarPedidos();

        // Aviso (não bloqueia) quando falta filamento: o card fica travado até repor
        if (avisosFalta.length) {
            mostrarToastAviso('Pedido Criado com Alerta!', `O pedido foi registrado na fila, mas há Falta de Insumo no Estoque (${avisosFalta.join('; ')}).`);
        }
    } catch (err) {
        alert('Erro ao salvar pedido: ' + err.message);
    }
}

// Cria um card (um produto do pedido): grava, tira as peças prontas e o filamento das cores escolhidas,
// e congela os custos. Devolve { pedido, falta } (falta = texto do aviso de filamento, se houver)
async function criarItemDoPedido(base, item, tipoNovo, grupoInfo) {
    const qtd = item.qtd;
    const pesoUnitario = item.filamentos.reduce((acc, c) => acc + (Number(c.gramas) || 0), 0) || Number(item.produto?.peso_gramas) || 0;
    const insumoTexto = item.filamentos.length ? textoInsumoEscolhido(item.filamentos) : (item.produto?.insumo_padrao || '');
    const novoPedido = {
        ...base,
        produto: item.nome,
        valor_total: TIPOS_ESPECIAIS_PEDIDO[tipoNovo] ? 0 : item.valor,
        valor_catalogo: TIPOS_ESPECIAIS_PEDIDO[tipoNovo] ? null : item.valorCatalogo,
        filamento_id: item.filamentos[0]?.filamento_id || null,
        peso_consumido_g: pesoUnitario * qtd,
        quantidade_unidades: qtd,
        tempo_impressao: item.tempo,
        insumo: insumoTexto,
        insumos_escolhidos: item.filamentos.length ? item.filamentos : null,
        ...(grupoInfo || {})
    };
    // Frete é do pedido inteiro: fica só no primeiro item
    if (grupoInfo && grupoInfo.item_numero > 1) novoPedido.frete_pago = 0;

    // Congela taxa do canal + forma de pagamento, imposto e custo de máquina pela configuração vigente hoje
    if (typeof calcularValoresFinanceirosPedido === 'function') {
        Object.assign(novoPedido, calcularValoresFinanceirosPedido({
            origem: novoPedido.origem, valorUnitario: novoPedido.valor_total, quantidade: qtd, tempoImpressao: item.tempo,
            formaPagamento: novoPedido.forma_pagamento, parcelas: novoPedido.parcelas, jurosCliente: novoPedido.juros_cliente
        }));
    }

    // Disponibilidade de filamento antes de abater (as peças prontas não gastam filamento)
    const prontasPrevistas = ['venda', 'brinde'].includes(tipoDoPedido(novoPedido))
        ? Math.min(Math.max(Number(item.produto?.estoque_pronta_entrega) || 0, 0), qtd) : 0;
    const checkEstoque = verificarEstoqueFilamentoPedido({ ...novoPedido, peso_consumido_g: pesoUnitario * (qtd - prontasPrevistas) }, false);

    const { data: pedidoCriado, error } = await _supabase.from('pedidos').insert([novoPedido]).select().single();
    if (error) throw error;

    // Peças prontas primeiro (venda e brinde; teste e lote de estoque sempre imprimem)
    const idOuNomeProduto = item.produto ? item.produto.id : novoPedido.produto;
    const usaProntas = ['venda', 'brinde'].includes(tipoDoPedido(novoPedido));
    const pronta = usaProntas ? await retirarProntaEntregaComCusto(idOuNomeProduto, qtd, item.produto) : { unidades: 0 };
    const unidadesImprimir = qtd - pronta.unidades;
    const pesoImprimir = pesoUnitario * unidadesImprimir;

    // Abate o filamento uma única vez, na criação (a exclusão faz o estorno). Saldo pode ficar negativo = quanto falta repor.
    const detalheInsumo = pesoImprimir > 0
        ? (item.filamentos.length ? await abaterFilamentosEscolhidos(item.filamentos, unidadesImprimir) : await abaterFilamentosDoProduto(novoPedido.produto, pesoImprimir))
        : [];
    if (pronta.unidades > 0) {
        detalheInsumo.push({
            filamento_id: null,
            nome: '📦 Peça pronta (estoque)',
            pronta: true,
            peso_g: Math.round(pesoUnitario * pronta.unidades * 100) / 100,
            custo_g: pesoUnitario > 0 ? pronta.material_un / pesoUnitario : 0,
            custo_total: Math.round(pronta.material_un * pronta.unidades * 100) / 100
        });
    }

    // Congela no pedido o custo do filamento (custo médio do momento) e as unidades tiradas da pronta-entrega
    const atualizacao = {
        custo_insumo: detalheInsumo.length > 0 ? Math.round(detalheInsumo.reduce((acc, d) => acc + d.custo_total, 0) * 100) / 100 : null,
        custo_insumo_detalhe: detalheInsumo.length > 0 ? detalheInsumo : null,
        unidades_pronta_entrega: pronta.unidades
    };
    if (pronta.unidades > 0) {
        // Só o que é impresso gasta filamento e máquina agora; as peças prontas trazem o custo do lote
        atualizacao.peso_consumido_g = pesoImprimir;
        atualizacao.custo_pronta_entrega = { material_un: pronta.material_un, maquina_un: pronta.maquina_un };
        const maquinaTotal = Number(novoPedido.custo_maquina) || 0;
        atualizacao.custo_maquina = Math.round((maquinaTotal * unidadesImprimir / qtd + pronta.maquina_un * pronta.unidades) * 100) / 100;
    }
    const { error: errCusto } = await _supabase.from('pedidos').update(atualizacao).eq('id', pedidoCriado.id);
    if (errCusto) console.error('Erro ao gravar custo do insumo no pedido:', errCusto);

    let falta = null;
    if (!checkEstoque.disponivel && pesoImprimir > 0) {
        falta = `${item.nome}: ${checkEstoque.carreteis.filter(c => c.emFalta).map(c => `${c.nome} ${c.saldo}g disp. / ${Math.round(c.necessario)}g nec.`).join(', ') || 'carretel não encontrado no estoque'}`;
    }
    return { pedido: pedidoCriado, falta };
}

async function atualizarStatusPedido(id, novoStatus) {
    try {
        const pedido = listaPedidosGlobal.find(p => p.id === id);

        // Brinde não recebe pagamento e teste não é enviado: explica em vez de mover
        const tipo = pedido ? tipoDoPedido(pedido) : 'venda';
        if (pedido && tipo !== 'venda' && novoStatus === 'Pagamento Recebido') {
            await dialogoAviso({
                titulo: `${tituloDoPedido(pedido, false)} é ${{ brinde: 'um brinde', teste: 'um teste', estoque: 'um lote de estoque' }[tipo]}`,
                icone: TIPOS_ESPECIAIS_PEDIDO[tipo].icone,
                tipo: 'info',
                mensagem: {
                    brinde: 'Brinde é um presente: ninguém paga por ele, então não existe pagamento a receber. A jornada dele termina em <strong>Concluído</strong>, quando é enviado.<br><br>O custo do brinde aparece no Resumo Financeiro, em "Brindes, testes e perdas".',
                    teste: 'Teste é produção interna: ninguém paga por ele. A jornada dele termina em <strong>Concluído</strong>.',
                    estoque: 'Este lote produz peças para a pronta entrega: ninguém paga por ele agora. Ele termina em <strong>Concluído</strong>, quando as peças entram no estoque. O pagamento vem nas vendas que usarem essas peças.'
                }[tipo]
            });
            return;
        }
        if (pedido && tipoSemEnvio(pedido) && novoStatus === 'Aguardando Envio') {
            await dialogoAviso({
                titulo: `${tituloDoPedido(pedido, false)} não é enviado`,
                icone: TIPOS_ESPECIAIS_PEDIDO[tipo].icone, tipo: 'info',
                mensagem: tipo === 'estoque'
                    ? 'As peças deste lote ficam guardadas com você, prontas para vender. Depois do acabamento ele vai direto para <strong>Concluído</strong> e as peças entram no estoque pronta entrega.'
                    : 'Teste fica com você: não tem embalagem para envio nem frete. Depois do acabamento ele vai direto para <strong>Concluído</strong>.'
            });
            return;
        }

        // Lote de estoque: concluir coloca as peças na pronta entrega; sair de Concluído as tira de volta
        if (pedido && tipo === 'estoque' && (novoStatus === 'Concluído') !== (pedido.status === 'Concluído')) {
            const { error: erroLote } = await _supabase.rpc('lancar_producao_estoque', {
                p_pedido_id: pedido.id, p_lancar: novoStatus === 'Concluído'
            });
            if (erroLote) {
                await dialogoAviso({ titulo: 'Não foi possível mover o lote', tipo: 'aviso', mensagem: escaparHtml(erroLote.message) });
                return;
            }
            if (typeof carregarProdutos === 'function') carregarProdutos();
        }

        const updateData = { status: novoStatus };

        // Entrar em produção ocupa uma impressora: pergunta qual (só as livres). Voltar para a fila a libera.
        if (pedido && novoStatus === 'Em Produção' && pedido.status !== 'Em Produção') {
            const impressoraId = await escolherImpressoraParaPedido(pedido);
            if (!impressoraId) return;
            updateData.impressora_id = impressoraId;
        } else if (pedido && novoStatus === 'Novo Pedido') {
            updateData.impressora_id = null;
        }

        // Data de envio: gravada ao clicar em "Enviar" e apagada se o pedido voltar para antes do envio
        // Teste conclui no acabamento: a data gravada é a de conclusão (vale para o prazo)
        if (novoStatus === 'Concluído' && pedido && tipoSemEnvio(pedido)) {
            updateData.data_envio = hojeISO();
        } else if (novoStatus === 'Concluído' && pedido && pedido.status === 'Aguardando Envio') {
            updateData.data_envio = hojeISO();

            // Pedido com vários produtos: só envia quando todos estão em Aguardando Envio, e envia todos juntos
            const irmaos = pedido.grupo_pedido && Number(pedido.item_total) > 1
                ? listaPedidosGlobal.filter(p => p.grupo_pedido === pedido.grupo_pedido && p.id !== pedido.id)
                : [];
            if (irmaos.length) {
                const faltam = irmaos.filter(p => !['Aguardando Envio', 'Concluído'].includes(p.status));
                if (faltam.length) {
                    await dialogoAviso({
                        titulo: 'Ainda não dá para enviar',
                        tipo: 'aviso',
                        mensagem: `<p>O <strong class="text-slate-100">Pedido nº ${pedido.grupo_pedido}</strong> vai junto para o cliente e ainda espera:</p>
                            <ul class="mt-1.5 space-y-0.5">${faltam.sort((a, b) => a.item_numero - b.item_numero).map(p => `<li>• <strong class="text-slate-100">${p.item_numero}/${p.item_total}</strong> ${escaparHtml(p.produto || '')} · ${escaparHtml(p.status || 'Novo Pedido')}</li>`).join('')}</ul>
                            <p class="mt-1.5">Quando todos estiverem em Aguardando Envio, o envio sai junto.</p>`
                    });
                    return;
                }
                const prontos = irmaos.filter(p => p.status === 'Aguardando Envio');
                const resposta = await dialogoConfirmar({
                    titulo: `Enviar o Pedido nº ${pedido.grupo_pedido} inteiro?`,
                    tipo: 'info',
                    confirmar: `Enviar os ${prontos.length + 1} juntos`,
                    mensagem: `<p>Os ${prontos.length + 1} produtos deste pedido estão prontos. Eles vão juntos para Concluído${CANAIS_COM_FRETE.includes(nomeCanalPedido(pedido)) ? ', e o frete e o rastreio são perguntados uma vez só' : ''}.</p>`
                });
                if (resposta !== 'confirmar') return;
                updateData.__irmaos = prontos.map(p => p.id);
            }

            // Site e WhatsApp: pergunta o frete pago e o rastreio
            if (CANAIS_COM_FRETE.includes(nomeCanalPedido(pedido))) {
                const envio = await perguntarDadosEnvio(pedido);
                if (!envio) return;
                updateData.frete_pago = envio.frete;
                updateData.codigo_rastreio = envio.rastreio;
            }

            // Os outros itens vão junto: mesma data e rastreio; o frete fica só no item 1 (é do pedido inteiro)
            if (updateData.__irmaos) {
                const idsIrmaos = updateData.__irmaos;
                delete updateData.__irmaos;
                const primeiro = [pedido, ...irmaos].find(p => Number(p.item_numero) === 1) || pedido;
                const frete = updateData.frete_pago;
                if (frete !== undefined && primeiro.id !== pedido.id) updateData.frete_pago = 0;
                const { error: erroIrmaos } = await _supabase.from('pedidos')
                    .update({ status: 'Concluído', data_envio: updateData.data_envio, codigo_rastreio: updateData.codigo_rastreio ?? null })
                    .in('id', idsIrmaos);
                if (erroIrmaos) throw erroIrmaos;
                if (frete !== undefined && primeiro.id !== pedido.id) {
                    await _supabase.from('pedidos').update({ frete_pago: frete }).eq('id', primeiro.id);
                }
            }
        } else if (ETAPAS_COM_PRAZO.includes(novoStatus)) {
            updateData.data_envio = null;
        }

        const { error } = await _supabase
            .from('pedidos')
            .update(updateData)
            .eq('id', id);

        if (error) throw error;

        // O filamento já foi abatido na criação do pedido; mudar de etapa não mexe no estoque
        await carregarPedidos();
        if (typeof renderizarCardsImpressoras === 'function') renderizarCardsImpressoras();
    } catch (err) {
        dialogoAviso({ titulo: 'Não foi possível mudar a etapa', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

// ==========================================
// REIMPRESSÃO (FALHA DE IMPRESSÃO)
// ==========================================
// A falha é do negócio, não do cliente: o material perdido sai do estoque (mesmos carretéis e
// proporção do pedido) e entra como custo do próprio pedido, reduzindo o lucro dele.
const MOTIVOS_FALHA_IMPRESSAO = [
    'Descolou da mesa', 'Entupiu o bico', 'Warping / empenou', 'Falha de camada',
    'Queda de energia', 'Acabou o filamento', 'Erro no fatiamento', 'Defeito no acabamento'
];

// Como os gramas perdidos se dividem entre os carretéis do pedido, com o custo médio atual
// Máquina perdida na falha: a mesma fração do filamento perdido sobre o custo de máquina da parte impressa
// (mesma conta da função registrar_reimpressao_pedido no banco, que grava o valor)
function maquinaPerdidaNaFalha(pedido, pesoPerdido) {
    const pesoImpresso = Number(pedido.peso_consumido_g) || 0;
    if (!(pesoImpresso > 0) || !(pesoPerdido > 0)) return 0;
    const prontas = Number(pedido.unidades_pronta_entrega) || 0;
    const maquinaProntas = (Number(pedido.custo_pronta_entrega?.maquina_un) || 0) * prontas;
    const maquinaImpressa = Math.max((Number(pedido.custo_maquina) || 0) - maquinaProntas, 0);
    return Math.round(maquinaImpressa * Math.min(pesoPerdido / pesoImpresso, 1) * 100) / 100;
}

function previsaoFalhaPedido(pedido, pesoPerdido) {
    const filamentos = typeof listaFilamentosGlobal !== 'undefined' ? listaFilamentosGlobal : [];
    // Peças prontas do estoque não são reimpressas: só os carretéis impressos neste pedido
    const impressos = (Array.isArray(pedido.custo_insumo_detalhe) ? pedido.custo_insumo_detalhe : []).filter(i => i.filamento_id != null);
    let base = impressos.length
        ? impressos
        : (pedido.filamento_id ? [{ filamento_id: pedido.filamento_id, peso_g: 1, nome: pedido.insumo }] : []);
    const total = base.reduce((acc, i) => acc + Number(i.peso_g || 0), 0);
    return base.map(i => {
        const f = filamentos.find(x => String(x.id) === String(i.filamento_id));
        const parte = total > 0 ? pesoPerdido * Number(i.peso_g || 0) / total : pesoPerdido / base.length;
        const custoG = f ? Number(f.custo_medio_g || 0) : Number(i.custo_g || 0);
        return { nome: f ? `${f.material || ''} ${f.cor || ''}`.trim() : (i.nome || 'Filamento'), peso_g: parte, custo_total: parte * custoG };
    });
}

function abrirReimpressaoPedido(id) {
    const pedido = listaPedidosGlobal.find(p => p.id === id);
    if (!pedido) return;

    const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const qtd = quantidadeDoPedido(pedido);
    const pesoTotal = Number(pedido.peso_consumido_g || 0);
    const pesoUnidade = qtd > 0 ? pesoTotal / qtd : pesoTotal;
    const voltaParaProducao = pedido.status !== 'Em Produção';

    if (!(pesoTotal > 0) && !(Array.isArray(pedido.custo_insumo_detalhe) && pedido.custo_insumo_detalhe.length)) {
        dialogoAviso({ titulo: 'Sem filamento registrado', mensagem: `${pedidoEhVenda(pedido) ? `O pedido nº ${pedido.id}` : `O ${tituloDoPedido(pedido, false)}`} não tem peso de filamento registrado, então não há o que abater do estoque.` });
        return;
    }

    const opcao = (valor, rotulo, detalhe, marcado) => `
        <label class="flex items-center gap-2.5 p-2 rounded-lg border border-slate-800 hover:border-slate-600 cursor-pointer has-[:checked]:border-amber-500/70 has-[:checked]:bg-amber-500/5">
            <input type="radio" name="reimp-opcao" value="${valor}" ${marcado ? 'checked' : ''} class="accent-amber-500">
            <span class="flex-1 text-xs text-slate-200">${rotulo}</span>
            <span class="text-[11px] font-mono text-slate-400">${detalhe}</span>
        </label>`;

    const fundo = document.createElement('div');
    fundo.className = 'fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4';
    fundo.innerHTML = `
        <form role="dialog" aria-modal="true" novalidate class="bg-slate-900 border border-slate-800 w-full max-w-md rounded-2xl p-4 shadow-2xl space-y-3">
            <div class="flex justify-between items-center border-b border-slate-800 pb-2">
                <h3 class="text-sm font-bold text-white flex items-center gap-2">🔁 Reimprimir · ${tituloDoPedido(pedido, false)}</h3>
                <button type="button" data-acao="fechar" title="Fechar" class="text-slate-400 hover:text-white text-base">✕</button>
            </div>

            <p class="text-xs text-slate-300 leading-relaxed">
                <strong class="text-slate-100">${escaparHtml(pedido.produto || 'Produto')}</strong> · ${qtd} un · usa <strong class="text-slate-100">${Math.round(pesoTotal)}g</strong> de filamento.
                Quanto foi perdido na falha?
            </p>

            <div class="space-y-1.5">
                ${opcao('tudo', 'Perdi a impressão inteira', `${Math.round(pesoTotal)}g`, true)}
                ${qtd > 1 ? opcao('unidade', 'Perdi 1 unidade', `${Math.round(pesoUnidade)}g`, false) : ''}
                <label class="flex items-center gap-2.5 p-2 rounded-lg border border-slate-800 hover:border-slate-600 cursor-pointer has-[:checked]:border-amber-500/70 has-[:checked]:bg-amber-500/5">
                    <input type="radio" name="reimp-opcao" value="parte" class="accent-amber-500">
                    <span class="flex-1 text-xs text-slate-200">Falhou no meio: perdi</span>
                    <input type="number" id="reimp-gramas" min="1" step="1" ${pesoTotal > 0 ? `max="${Math.ceil(pesoTotal)}"` : ''} placeholder="0" class="w-24 bg-slate-950 border border-slate-800 rounded-md px-2 py-1 text-xs text-slate-100 font-mono text-right focus:outline-none focus:border-amber-500">
                    <span class="text-[11px] text-slate-400">g</span>
                </label>
            </div>

            <div>
                <label class="block text-[11px] font-semibold text-slate-400 mb-0.5">Motivo <span class="font-normal text-slate-500">(opcional)</span></label>
                ${seletorMotivoHtml('reimp-motivo', MOTIVOS_FALHA_IMPRESSAO, {
                    classe: 'bg-slate-950 border border-slate-800 rounded-lg p-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500',
                    placeholderOutro: 'Ex: falta de filamento no meio',
                    vazio: 'Não informar'
                })}
            </div>

            <div id="reimp-previa" class="bg-slate-950/70 border border-slate-800 rounded-xl p-2.5 text-[11px] space-y-1"></div>

            ${voltaParaProducao ? `<p class="text-[11px] text-amber-300 bg-amber-950/30 border border-amber-800/50 rounded-lg p-2">O pedido volta para <strong>Em Produção</strong> para ser impresso de novo.</p>` : ''}

            <div class="flex justify-end gap-2 pt-2 border-t border-slate-800">
                <button type="button" data-acao="fechar" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white">Cancelar</button>
                <button type="submit" class="bg-amber-600 hover:bg-amber-500 text-white font-bold px-3 py-1.5 rounded-lg text-xs">Registrar falha</button>
            </div>
        </form>
    `;

    const form = fundo.querySelector('form');
    const inputGramas = fundo.querySelector('#reimp-gramas');
    const pesoEscolhido = () => {
        const opcaoMarcada = form.querySelector('input[name="reimp-opcao"]:checked')?.value;
        if (opcaoMarcada === 'unidade') return pesoUnidade;
        if (opcaoMarcada === 'parte') return parseFloat(inputGramas.value) || 0;
        return pesoTotal;
    };
    const atualizarPrevia = () => {
        const peso = pesoEscolhido();
        const itens = previsaoFalhaPedido(pedido, peso);
        const maquina = maquinaPerdidaNaFalha(pedido, peso);
        const custo = itens.reduce((acc, i) => acc + i.custo_total, 0) + maquina;
        if (pesoTotal > 0 && peso > pesoTotal) {
            fundo.querySelector('#reimp-previa').innerHTML = `<p class="text-red-300">A falha não pode passar de ${Math.round(pesoTotal)}g, que é tudo o que o pedido usa. Se falhou mais de uma vez, registre cada falha separada.</p>`;
            return;
        }
        fundo.querySelector('#reimp-previa').innerHTML = peso > 0 ? `
            ${itens.map(i => `<div class="flex justify-between text-slate-400"><span>Sai do estoque: ${escaparHtml(i.nome)}</span><span class="font-mono text-slate-200">− ${Math.round(i.peso_g)}g</span></div>`).join('')}
            ${maquina > 0 ? `<div class="flex justify-between text-slate-400"><span>Máquina perdida (energia + desgaste)</span><span class="font-mono text-slate-200">− ${moeda(maquina)}</span></div>` : ''}
            <div class="flex justify-between font-bold border-t border-slate-800 pt-1"><span class="text-slate-300">Custo da falha</span><span class="font-mono text-red-300">− ${moeda(custo)}</span></div>
            <p class="text-[10px] text-slate-500">Sai do lucro deste pedido. O cliente não paga pela falha.</p>
        ` : '<p class="text-slate-500">Informe quantos gramas foram perdidos.</p>';
    };

    const fechar = () => { document.removeEventListener('keydown', teclado, true); fundo.remove(); };
    const teclado = (e) => { if (e.key === 'Escape') { e.stopPropagation(); fechar(); } };

    form.addEventListener('change', atualizarPrevia);
    inputGramas.addEventListener('input', () => {
        if (inputGramas.value !== '') form.querySelector('input[value="parte"]').checked = true;
        atualizarPrevia();
    });
    // Digitar os gramas já seleciona a opção "falhou no meio"
    inputGramas.addEventListener('focus', () => { form.querySelector('input[value="parte"]').checked = true; atualizarPrevia(); });
    fundo.addEventListener('click', (e) => {
        if (e.target === fundo || e.target.closest('[data-acao="fechar"]')) fechar();
    });
    document.addEventListener('keydown', teclado, true);

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const peso = Math.round(pesoEscolhido() * 100) / 100;
        if (!(peso > 0) || (pesoTotal > 0 && peso > pesoTotal)) {
            inputGramas.focus();
            atualizarPrevia();
            return;
        }
        const botao = form.querySelector('button[type="submit"]');
        botao.disabled = true;
        try {
            const { error } = await _supabase.rpc('registrar_reimpressao_pedido', {
                p_pedido_id: pedido.id,
                p_peso_g: peso,
                p_motivo: valorSeletorMotivo(fundo, 'reimp-motivo'),
                p_voltar_producao: true
            });
            if (error) throw error;
            fechar();
            await posMudancaReimpressao(pedido.id);
        } catch (err) {
            botao.disabled = false;
            dialogoAviso({ titulo: 'Erro ao registrar falha', tipo: 'erro', mensagem: escaparHtml(err.message) });
        }
    });

    ligarSeletorMotivo(fundo, 'reimp-motivo');
    document.body.appendChild(fundo);
    atualizarPrevia();
    form.querySelector('button[type="submit"]').focus();
}

async function desfazerReimpressaoPedido(pedidoId, reimpressaoId) {
    const pedido = listaPedidosGlobal.find(p => p.id === pedidoId);
    const registro = reimpressoesDoPedido(pedido).find(r => String(r.id) === String(reimpressaoId));
    if (!registro) return;

    const resposta = await dialogoConfirmar({
        titulo: 'Desfazer esta falha?',
        tipo: 'perigo',
        confirmar: 'Desfazer',
        mensagem: `<p>A falha de <strong class="text-slate-100">${Math.round(registro.peso_g)}g</strong> em ${formatarDataPedidoBR(registro.data)} sai do pedido e o filamento volta para o estoque.</p><p class="text-amber-300">Use só para corrigir um lançamento errado. A etapa do pedido não muda.</p>`
    });
    if (resposta !== 'confirmar') return;

    try {
        const { error } = await _supabase.rpc('excluir_reimpressao_pedido', { p_pedido_id: pedidoId, p_reimpressao_id: Number(reimpressaoId) });
        if (error) throw error;
        await posMudancaReimpressao(pedidoId);
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao desfazer falha', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

// Pedido, estoque e financeiro mudam juntos; o pop-up de detalhes, se aberto, é redesenhado
async function posMudancaReimpressao(pedidoId) {
    await Promise.all([
        carregarPedidos(),
        typeof carregarFilamentos === 'function' ? carregarFilamentos() : null
    ]);
    if (typeof carregarDadosFinanceiros === 'function') carregarDadosFinanceiros();
    if (pedidoDetalhesAbertoId === pedidoId) abrirDetalhesPedido(pedidoId);
}

window.abrirReimpressaoPedido = abrirReimpressaoPedido;
window.desfazerReimpressaoPedido = desfazerReimpressaoPedido;
window.definirQuadroPedidos = definirQuadroPedidos;

// ==========================================
// IMPRESSORA DO PEDIDO
// ==========================================
// Cada pedido em produção ocupa uma impressora. Ela é escolhida ao entrar em "Em Produção" e fica
// livre quando o pedido sai da produção. Impressora em manutenção ou fora de uso não recebe impressões.
const ICONE_IMPRESSORA = `<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 17h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v4a2 2 0 0 0 2 2h2M17 9V5a2 2 0 0 0-2-2H9a2 2 0 0 0-2 2v4"/><rect x="7" y="13" width="10" height="8" rx="2"/></svg>`;

function impressorasCadastradas() {
    return typeof listaImpressorasGlobal !== 'undefined' && Array.isArray(listaImpressorasGlobal) ? listaImpressorasGlobal : [];
}

function impressoraDoPedido(pedido) {
    return pedido?.impressora_id ? impressorasCadastradas().find(i => String(i.id) === String(pedido.impressora_id)) || null : null;
}

// { codigo: 'livre' | 'imprimindo' | 'manutencao' | 'inativa', pedido? }
function situacaoImpressora(impressora, ignorarPedidoId = null) {
    if (!impressora.ativa) return { codigo: 'inativa' };
    if (impressora.em_manutencao) return { codigo: 'manutencao' };
    const ocupando = listaPedidosGlobal.find(p => p.status === 'Em Produção' && String(p.impressora_id) === String(impressora.id) && p.id !== ignorarPedidoId);
    return ocupando ? { codigo: 'imprimindo', pedido: ocupando } : { codigo: 'livre' };
}

// Pop-up "Em qual impressora?": lista as livres para escolher e mostra por que as outras não estão.
// Resolve com o id escolhido ou null (cancelou / nenhuma livre).
function escolherImpressoraParaPedido(pedido) {
    return new Promise((resolve) => {
        const impressoras = impressorasCadastradas();
        const situacoes = impressoras.map(i => ({ impressora: i, situacao: situacaoImpressora(i, pedido.id) }));
        const livres = situacoes.filter(s => s.situacao.codigo === 'livre');
        const titulo = tituloDoPedido(pedido, false);

        const motivo = (s) => {
            if (s.situacao.codigo === 'imprimindo') return `imprimindo ${escaparHtml(tituloDoPedido(s.situacao.pedido, false))}`;
            return s.situacao.codigo === 'manutencao' ? 'em manutenção' : 'fora de uso';
        };

        const fundo = document.createElement('div');
        fundo.className = 'fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4';
        const preSelecionada = livres.find(s => String(s.impressora.id) === String(pedido.impressora_id)) || livres[0];

        const corpo = impressoras.length === 0
            ? `<p class="text-xs text-slate-300">Nenhuma impressora cadastrada. Cadastre em <strong class="text-slate-100">Impressoras e Manutenção</strong> para mandar pedidos para a produção.</p>`
            : livres.length === 0
                ? `<p class="text-xs text-amber-300 font-semibold">Nenhuma impressora livre agora.</p>
                   <div class="space-y-1">${situacoes.map(s => `
                       <div class="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-slate-800/70">
                           <span class="flex items-center gap-1.5 text-slate-300">${ICONE_IMPRESSORA}${escaparHtml(s.impressora.nome)}</span>
                           <span class="text-slate-500">${motivo(s)}</span>
                       </div>`).join('')}</div>
                   <p class="text-[11px] text-slate-400">${pedido.status === 'Em Produção'
                       ? 'Quando uma impressora ficar livre, escolha aqui pelo aviso "Escolher impressora" do card.'
                       : 'O pedido continua na fila. Quando uma impressora terminar, mande imprimir de novo.'}</p>`
                : `<div class="space-y-1.5">${situacoes.map(s => {
                       const livre = s.situacao.codigo === 'livre';
                       return `
                       <label class="flex items-center justify-between gap-2 p-2.5 rounded-xl border transition ${livre
                           ? 'border-slate-800 bg-slate-950/50 cursor-pointer hover:border-slate-600 has-[:checked]:border-indigo-500/70 has-[:checked]:bg-indigo-500/10'
                           : 'border-slate-800/60 opacity-50 cursor-not-allowed'}">
                           <span class="flex items-center gap-2 min-w-0">
                               <input type="radio" name="impressora-escolhida" value="${s.impressora.id}" ${livre ? '' : 'disabled'} ${s === preSelecionada ? 'checked' : ''} class="accent-indigo-500">
                               <span class="text-slate-400">${ICONE_IMPRESSORA}</span>
                               <span class="min-w-0">
                                   <span class="block text-xs font-semibold text-slate-100 truncate">${escaparHtml(s.impressora.nome)}</span>
                                   ${s.impressora.modelo ? `<span class="block text-[10px] text-slate-500 truncate">${escaparHtml(s.impressora.modelo)}</span>` : ''}
                               </span>
                           </span>
                           <span class="text-[10px] font-semibold shrink-0 ${livre ? 'text-emerald-300' : 'text-slate-500'}">${livre ? 'livre' : motivo(s)}</span>
                       </label>`;
                   }).join('')}</div>`;

        const podeEscolher = livres.length > 0;
        fundo.innerHTML = `
            <div role="dialog" aria-modal="true" class="bg-slate-900 border border-slate-800 w-full max-w-sm rounded-2xl p-4 shadow-2xl space-y-3">
                <div class="flex justify-between items-center border-b border-slate-800 pb-2">
                    <h3 class="text-sm font-bold text-white flex items-center gap-2"><span class="text-indigo-300">${ICONE_IMPRESSORA}</span> Em qual impressora? · ${escaparHtml(titulo)}</h3>
                    <button type="button" data-acao="cancelar" class="text-slate-400 hover:text-white text-base">✕</button>
                </div>
                ${corpo}
                <div class="flex justify-end gap-2 pt-2 border-t border-slate-800">
                    <button type="button" data-acao="cancelar" class="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-white">${podeEscolher ? 'Cancelar' : 'Entendi'}</button>
                    ${podeEscolher ? '<button type="button" data-acao="confirmar" class="bg-indigo-600 hover:bg-indigo-500 text-white font-bold px-3 py-1.5 rounded-lg text-xs">Imprimir</button>' : ''}
                </div>
            </div>`;

        const finalizar = (valor) => {
            document.removeEventListener('keydown', teclado, true);
            fundo.remove();
            resolve(valor);
        };
        const teclado = (e) => { if (e.key === 'Escape') { e.stopPropagation(); finalizar(null); } };
        fundo.addEventListener('click', (e) => {
            if (e.target === fundo) return finalizar(null);
            const acao = e.target.closest('[data-acao]')?.dataset.acao;
            if (acao === 'cancelar') finalizar(null);
            if (acao === 'confirmar') {
                const marcado = fundo.querySelector('input[name="impressora-escolhida"]:checked');
                finalizar(marcado ? parseInt(marcado.value, 10) : null);
            }
        });
        // Duplo clique numa impressora livre já confirma
        fundo.addEventListener('dblclick', (e) => {
            const radio = e.target.closest('label')?.querySelector('input[name="impressora-escolhida"]:not([disabled])');
            if (radio) finalizar(parseInt(radio.value, 10));
        });
        document.addEventListener('keydown', teclado, true);
        document.body.appendChild(fundo);
        fundo.querySelector('[data-acao="confirmar"]')?.focus();
    });
}

// Card em produção sem impressora (pedido antigo ou reimpressão com a impressora ocupada): escolher agora
async function definirImpressoraDoPedido(id) {
    const pedido = listaPedidosGlobal.find(p => p.id === id);
    if (!pedido) return;
    const impressoraId = await escolherImpressoraParaPedido(pedido);
    if (!impressoraId) return;
    const { error } = await _supabase.from('pedidos').update({ impressora_id: impressoraId }).eq('id', id);
    if (error) {
        dialogoAviso({ titulo: 'Não foi possível usar esta impressora', tipo: 'aviso', mensagem: escaparHtml(error.message) });
        return;
    }
    await carregarPedidos();
    if (typeof renderizarCardsImpressoras === 'function') renderizarCardsImpressoras();
}
window.definirImpressoraDoPedido = definirImpressoraDoPedido;
window.aoTrocarCanalNovoPedido = aoTrocarCanalNovoPedido;
window.atualizarAvisoProntaEntrega = atualizarAvisoProntaEntrega;

async function excluirPedido(id) {
    const pedidoAlvo = listaPedidosGlobal.find(p => p.id === id);
    const nome = pedidoAlvo ? tituloDoPedido(pedidoAlvo, false) : 'este pedido';
    const resposta = await dialogoConfirmar({
        titulo: `Excluir ${pedidoAlvo && pedidoEhVenda(pedidoAlvo) ? `o ${nome.toLowerCase()}` : `o ${nome}`}?`,
        tipo: 'perigo',
        icone: '🗑️',
        mensagem: pedidoAlvo && tipoDoPedido(pedidoAlvo) === 'estoque' && pedidoAlvo.estoque_lancado
            ? 'As peças deste lote saem da pronta entrega e o filamento volta para o estoque. Esta ação não pode ser desfeita.'
            : `O filamento usado volta para o estoque${Number(pedidoAlvo?.unidades_pronta_entrega) > 0 ? ' e as peças prontas voltam para a pronta entrega' : ''}. Esta ação não pode ser desfeita.`,
        confirmar: 'Excluir'
    });
    if (resposta !== 'confirmar') return;

    try {
        const pedido = pedidoAlvo;

        // Lote já estocado: as peças saem da pronta entrega antes (falha se parte já foi vendida)
        if (pedido && tipoDoPedido(pedido) === 'estoque' && pedido.estoque_lancado) {
            const { error: erroLote } = await _supabase.rpc('lancar_producao_estoque', { p_pedido_id: pedido.id, p_lancar: false });
            if (erroLote) {
                await dialogoAviso({ titulo: 'Não foi possível excluir o lote', tipo: 'aviso', mensagem: escaparHtml(erroLote.message) });
                return;
            }
        }

        const { error } = await _supabase.from('pedidos').delete().eq('id', id);
        if (error) throw error;

        if (pedido && pedido.peso_consumido_g > 0) {
            await estornarFilamentosDoPedido(pedido);
        }

        if (pedido && pedido.produto) {
            // Pedidos novos devolvem só as unidades que realmente saíram da pronta-entrega;
            // os antigos (sem esse registro) mantêm a regra anterior de devolver a quantidade do pedido
            const qtdEstorno = pedido.unidades_pronta_entrega != null
                ? parseInt(pedido.unidades_pronta_entrega, 10) || 0
                : (parseInt(pedido.quantidade_unidades || pedido.quantidade || 1, 10) || 1);
            const custo = pedido.custo_pronta_entrega;
            if (custo && qtdEstorno > 0) {
                // As peças voltam com o custo que tinham, entrando na média das prontas
                const produtoId = await resolverIdProduto(pedido.produto);
                if (produtoId) {
                    const { error: erroDevolver } = await _supabase.rpc('devolver_pronta_entrega_custo', {
                        p_produto_id: produtoId, p_qtd: qtdEstorno,
                        p_material_un: custo.material_un ?? null, p_maquina_un: custo.maquina_un ?? null
                    });
                    if (erroDevolver) console.error('Erro ao devolver peças prontas:', erroDevolver);
                    if (typeof carregarProdutos === 'function') carregarProdutos();
                }
            } else {
                await estornarEstoqueProdutoProntaEntrega(pedido.produto, qtdEstorno);
            }
        }

        await carregarPedidos();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao excluir', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

function abrirDetalhesProdutoPorNome(nomeProduto) {
    if (typeof listaProdutosGlobal !== 'undefined' && Array.isArray(listaProdutosGlobal)) {
        const produto = listaProdutosGlobal.find(p => p.nome && p.nome.toLowerCase() === nomeProduto.toLowerCase());
        if (produto) {
            const elSku = document.getElementById('detalhe-prod-sku');
            if (elSku) elSku.textContent = produto.sku || 'SEM SKU';

            const elNome = document.getElementById('detalhe-prod-nome');
            if (elNome) elNome.textContent = produto.nome;

            const elCat = document.getElementById('detalhe-prod-categoria');
            if (elCat) elCat.textContent = produto.categoria || 'Geral';

            const elBico = document.getElementById('detalhe-prod-bico');
            if (elBico) elBico.textContent = produto.bico_recomendado || '0.4mm';

            const elTempo = document.getElementById('detalhe-prod-tempo');
            if (elTempo) elTempo.textContent = formatarTempoUnidade(produto.tempo_impressao);

            const elPeso = document.getElementById('detalhe-prod-peso');
            if (elPeso) elPeso.textContent = produto.peso_gramas ? `${produto.peso_gramas}g` : '-';

            const elCusto = document.getElementById('detalhe-prod-custo');
            if (elCusto) elCusto.textContent = Number(produto.custo_estimado || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

            const elPreco = document.getElementById('detalhe-prod-preco');
            if (elPreco) elPreco.textContent = Number(produto.preco_base || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

            const elEstoque = document.getElementById('detalhe-prod-estoque');
            if (elEstoque) elEstoque.textContent = `${produto.estoque_pronta_entrega || 0} un`;

            const elAms = document.getElementById('detalhe-prod-ams');
            if (elAms) elAms.textContent = produto.troca_cor_ams ? 'Sim (Multicor)' : 'Não';

            const elExtras = document.getElementById('detalhe-prod-extras');
            if (elExtras) elExtras.textContent = produto.insumos_adicionais || '-';

            const elPos = document.getElementById('detalhe-prod-pos');
            if (elPos) elPos.textContent = produto.pos_processamento || '-';

            const imgEl = document.getElementById('detalhe-prod-foto');
            const placeholderEl = document.getElementById('detalhe-prod-foto-placeholder');
            if (produto.imagem_url && imgEl && placeholderEl) {
                imgEl.src = produto.imagem_url;
                imgEl.classList.remove('hidden');
                placeholderEl.classList.add('hidden');
            } else if (imgEl && placeholderEl) {
                imgEl.classList.add('hidden');
                placeholderEl.classList.remove('hidden');
            }

            const containerInsumo = document.getElementById('detalhe-prod-insumo');
            if (containerInsumo) {
                if (produto.insumo_padrao) {
                    const tags = produto.insumo_padrao.split(',').map(s => s.trim()).filter(Boolean);
                    containerInsumo.innerHTML = tags.map(t => `<span class="bg-indigo-950 border border-indigo-700/60 text-indigo-200 px-2 py-0.5 rounded text-[10px] font-semibold">🧵 ${t}</span>`).join('');
                } else {
                    containerInsumo.innerHTML = `<span class="text-slate-500 italic">-</span>`;
                }
            }

            const wrapGcode = document.getElementById('wrapper-detalhe-gcode');
            const elGcode = document.getElementById('detalhe-prod-gcode');
            if (produto.gcode_link && wrapGcode && elGcode) {
                elGcode.href = produto.gcode_link;
                wrapGcode.classList.remove('hidden');
            } else if (wrapGcode) {
                wrapGcode.classList.add('hidden');
            }

            const wrapModelo = document.getElementById('wrapper-detalhe-modelo');
            const elModelo = document.getElementById('detalhe-prod-modelo');
            if (produto.link_modelo && wrapModelo && elModelo) {
                elModelo.href = produto.link_modelo;
                wrapModelo.classList.remove('hidden');
            } else if (wrapModelo) {
                wrapModelo.classList.add('hidden');
            }

            const modalDetalhes = document.getElementById('modal-detalhes-produto');
            if (modalDetalhes) modalDetalhes.classList.remove('hidden');
            return;
        }
    }
    alert(`Produto "${nomeProduto}" não foi encontrado no catálogo.`);
}

function fecharModalDetalhesProduto() {
    const modal = document.getElementById('modal-detalhes-produto');
    if (modal) modal.classList.add('hidden');
}

if (typeof window !== 'undefined') {
    window.filtrarPedidosKanban = filtrarPedidosKanban;
    window.limparBuscaPedidos = limparBuscaPedidos;
    window.carregarPedidos = carregarPedidos;
    window.abrirModalNovoPedido = abrirModalNovoPedido;
    window.fecharModalNovoPedido = fecharModalNovoPedido;
    window.salvarNovoPedido = salvarNovoPedido;
    window.entrarModoEdicaoPedido = entrarModoEdicaoPedido;
    window.sairModoEdicaoPedido = sairModoEdicaoPedido;
    window.salvarEdicaoPedido = salvarEdicaoPedido;
    window.atualizarStatusPedido = atualizarStatusPedido;
    window.excluirPedido = excluirPedido;
    window.abrirDetalhesProdutoPorNome = abrirDetalhesProdutoPorNome;
    window.fecharModalDetalhesProduto = fecharModalDetalhesProduto;
    window.abrirDetalhesPedido = abrirDetalhesPedido;
    window.fecharDetalhesPedido = fecharDetalhesPedido;
    window.acaoDetalhesPedido = acaoDetalhesPedido;
    window.autoPreencherProduto = autoPreencherProduto;
    window.abaterEstoqueProdutoProntaEntrega = abaterEstoqueProdutoProntaEntrega;
    window.estornarEstoqueProdutoProntaEntrega = estornarEstoqueProdutoProntaEntrega;
    window.verificarEstoqueFilamentoPedido = verificarEstoqueFilamentoPedido;
    window.mostrarToastAviso = mostrarToastAviso;
}

// A carga inicial é feita por exibirApp() (auth.js), depois que a sessão é confirmada

// Histórico do pedido no detalhe (fechado por padrão): o banco grava cada mudança importante
async function carregarHistoricoPedido(id) {
    const lista = document.getElementById('detalhe-pedido-historico-lista');
    const qtd = document.getElementById('detalhe-pedido-historico-qtd');
    if (!lista) return;
    lista.innerHTML = '<span class="text-slate-500 italic">Carregando…</span>';
    const { data, error } = await _supabase.from('pedido_historico').select('*').eq('pedido_id', id).order('criado_em', { ascending: false }).limit(100);
    if (pedidoDetalhesAbertoId !== id) return; // abriu outro pedido no meio-tempo
    if (error) { lista.innerHTML = '<span class="text-red-300">Não foi possível carregar o histórico.</span>'; return; }
    if (qtd) qtd.textContent = data && data.length ? `(${data.length})` : '';
    lista.innerHTML = data && data.length
        ? data.map(linhaHistoricoHtml).join('')
        : '<span class="text-slate-500 italic">Nenhuma movimentação registrada ainda (o histórico começou em 13/11/2026).</span>';
}
