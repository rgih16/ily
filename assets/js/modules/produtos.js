// assets/js/modules/produtos.js

let listaProdutosGlobal = [];
let categoriaFiltroAtual = 'Todas';
let termoBuscaAtual = '';
let insumosSelecionadosModal = [];

// Tempo de impressão em qualquer formato antigo ("3:20", "02h 30m", "4") → "3h 20min", "4h" ou "55min"
function formatarTempoCatalogo(tempoStr) {
    const minutos = Math.round(minutosDeImpressao(tempoStr));
    if (!(minutos > 0)) return '-';
    const h = Math.floor(minutos / 60);
    const m = minutos % 60;
    if (h === 0) return `${m}min`;
    return m === 0 ? `${h}h` : `${h}h ${String(m).padStart(2, '0')}min`;
}

// Campos Horas + Minutos do modal → valor padronizado no campo oculto input-prod-tempo ("2h 30m"), lido pelo resto do sistema
function sincronizarTempoModal() {
    const horas = Math.max(parseInt(document.getElementById('input-prod-tempo-h')?.value, 10) || 0, 0);
    const minutos = Math.max(parseInt(document.getElementById('input-prod-tempo-m')?.value, 10) || 0, 0);
    const total = horas * 60 + minutos;
    const campo = document.getElementById('input-prod-tempo');
    if (campo) campo.value = total > 0 ? `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, '0')}m` : '';
    atualizarPrecificacaoModal();
}

function preencherTempoModal(tempoStr) {
    const total = Math.round(minutosDeImpressao(tempoStr));
    const campoH = document.getElementById('input-prod-tempo-h');
    const campoM = document.getElementById('input-prod-tempo-m');
    if (campoH) campoH.value = total > 0 ? Math.floor(total / 60) : '';
    if (campoM) campoM.value = total > 0 ? total % 60 : '';
    const campo = document.getElementById('input-prod-tempo');
    if (campo) campo.value = tempoStr || '';
}

// Preenche a lista de sugestões de insumos do Catálogo com os filamentos cadastrados no Estoque (incluindo o ID)
async function carregarSugestoesInsumosCatalogo() {
    const datalist = document.getElementById('lista-insumos-sugeridos');
    if (!datalist) return;

    try {
        const { data: filamentos, error } = await _supabase
            .from('filamentos')
            .select('id, material, cor')
            .eq('arquivado', false) // arquivados não aparecem para produtos novos
            .order('material', { ascending: true })
            .order('cor', { ascending: true });

        if (error) throw error;

        datalist.innerHTML = '';

        (filamentos || []).forEach(f => {
            const nomeFormatado = `[ID:${f.id}] ${f.material} ${f.cor}`;
            datalist.innerHTML += `<option value="${nomeFormatado}">`;
        });
    } catch (err) {
        console.error('Erro ao carregar insumos do estoque para o catálogo:', err);
    }
}

// "var" para outros módulos poderem testar com typeof antes deste arquivo rodar; ver carregamentoCoalescido
var carregarProdutos = carregamentoCoalescido(carregarProdutosDoBanco);

async function carregarProdutosDoBanco() {
    try {
        // A precificação usa os parâmetros financeiros e o custo médio dos filamentos: as três buscas correm juntas
        const [{ data, error }] = await Promise.all([
            _supabase.from('produtos').select('*').order('nome', { ascending: true }),
            typeof carregarConfigFinanceira === 'function' ? carregarConfigFinanceira() : null,
            typeof garantirFilamentosCarregados === 'function' ? garantirFilamentosCarregados() : null
        ]);

        if (error) throw error;

        listaProdutosGlobal = data || [];
        renderizarFiltrosEBarraBusca();
        aplicarFiltrosEExibir();
        atualizarSelectProdutosModal(listaProdutosGlobal);
        // O Kanban de pedidos tira a foto do produto desta lista: se já foi desenhado sem ela, redesenha
        if (typeof reexibirKanban === 'function') reexibirKanban();
    } catch (err) {
        console.error('Erro ao carregar catálogo de produtos:', err.message);
    }
}

const CATEGORIAS_BASE = [
    'Geek & Games',
    'Casa & Decoração',
    'Vasos & Jardinagem',
    'Luminárias & Iluminação',
    'Utilidades & Acessórios',
    'Escritório & Setup',
    'Colecionáveis & Action Figures'
];

// Categorias padrão + as criadas nos produtos já cadastrados (+ "Geral", usada quando nada é escolhido)
function categoriasDisponiveis() {
    const set = new Set([...CATEGORIAS_BASE, 'Geral']);
    listaProdutosGlobal.forEach(p => { if (p.categoria) set.add(p.categoria); });
    return Array.from(set);
}

// Lista completa no select do modal (o datalist antigo escondia as outras categorias quando o campo já tinha valor)
function preencherCategoriasModal(selecionada = 'Geral') {
    const select = document.getElementById('input-prod-categoria');
    if (!select) return;
    const categorias = categoriasDisponiveis();
    if (selecionada && !categorias.includes(selecionada)) categorias.push(selecionada);
    select.innerHTML = categorias.map(c => `<option value="${escaparHtml(c)}">${escaparHtml(c)}</option>`).join('')
        + '<option value="__nova__">+ Nova categoria…</option>';
    select.value = selecionada || 'Geral';
    select.dataset.anterior = select.value;
}

function aoEscolherCategoriaModal(select) {
    if (select.value !== '__nova__') {
        select.dataset.anterior = select.value;
        return;
    }
    const nome = (prompt('Nome da nova categoria:') || '').trim();
    if (!nome) {
        select.value = select.dataset.anterior || 'Geral';
        return;
    }
    if (![...select.options].some(o => o.value === nome)) {
        select.querySelector('option[value="__nova__"]').insertAdjacentHTML('beforebegin', `<option value="${escaparHtml(nome)}">${escaparHtml(nome)}</option>`);
    }
    select.value = nome;
    select.dataset.anterior = nome;
}

function renderizarFiltrosEBarraBusca() {
    const container = document.getElementById('tabela-catalogo-container');
    if (!container) return;

    // "Geral" só vira filtro quando algum produto está nela (como antes)
    const categorias = ['Todas', ...categoriasDisponiveis().filter(c => c !== 'Geral' || listaProdutosGlobal.some(p => p.categoria === 'Geral'))];

    let controlesHtml = document.getElementById('catalogo-controles');
    if (!controlesHtml) {
        const wrapperControles = document.createElement('div');
        wrapperControles.id = 'catalogo-controles';
        wrapperControles.className = 'space-y-3 mb-4';
        
        // A busca fica no topo da aba (index.html), no mesmo padrão da Gestão de Pedidos
        wrapperControles.innerHTML = `
            <div id="pílulas-categorias" class="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            </div>
        `;
        
        if (container.parentNode) {
            container.parentNode.insertBefore(wrapperControles, container);
        }
    }

    const containerPilulas = document.getElementById('pílulas-categorias');
    if (containerPilulas) {
        containerPilulas.innerHTML = categorias.map(cat => `
            <button onclick="filtrarPorCategoria('${cat}')" class="px-3 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap transition ${categoriaFiltroAtual === cat ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800'}">
                ${cat}
            </button>
        `).join('');
    }
}

function filtrarPorTexto(texto) {
    termoBuscaAtual = texto.toLowerCase().trim();
    document.getElementById('btn-limpar-busca-produto')?.classList.toggle('hidden', !termoBuscaAtual);
    aplicarFiltrosEExibir();
}

function limparBuscaProdutos() {
    const input = document.getElementById('input-busca-produto');
    if (input) input.value = '';
    filtrarPorTexto('');
}

function filtrarPorCategoria(categoria) {
    categoriaFiltroAtual = categoria;
    renderizarFiltrosEBarraBusca();
    aplicarFiltrosEExibir();
}

function aplicarFiltrosEExibir() {
    let filtrados = listaProdutosGlobal.filter(p => {
        const atendeCategoria = categoriaFiltroAtual === 'Todas' || p.categoria === categoriaFiltroAtual;
        const atendeTexto = !termoBuscaAtual || 
            (p.nome && p.nome.toLowerCase().includes(termoBuscaAtual)) ||
            (p.sku && p.sku.toLowerCase().includes(termoBuscaAtual)) ||
            (p.insumo_padrao && p.insumo_padrao.toLowerCase().includes(termoBuscaAtual));

        return atendeCategoria && atendeTexto;
    });

    renderizarTabelaProdutos(filtrados);
}

// Ícones de traço das ações, no mesmo padrão do Kanban e do Estoque de Filamentos
const ICONE_EDITAR_PRODUTO = `<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16v4M13.5 6.5l4 4"/></svg>`;
const ICONE_EXCLUIR_PRODUTO = `<svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>`;

const ICONE_CAIXA_PRODUTO = `<svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 shrink-0 block" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>`;

function renderizarTabelaProdutos(produtos) {
    const container = document.getElementById('tabela-catalogo-container');
    if (!container) return;

    if (produtos.length === 0) {
        container.innerHTML = `
            <div class="text-center py-8 text-slate-500 text-xs">
                Nenhum produto encontrado no catálogo.
            </div>
        `;
        return;
    }

    let html = `
        <div class="overflow-x-auto rounded-xl border border-slate-800">
            <table class="w-full text-left text-xs text-slate-300">
                <thead class="bg-slate-950/80 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                    <tr>
                        <th class="p-3">Foto</th>
                        <th class="p-3">SKU</th>
                        <th class="p-3">Produto</th>
                        <th class="p-3">Categoria</th>
                        <th class="p-3">Insumo / Bico</th>
                        <th class="p-3 text-right">Tempo</th>
                        <th class="p-3 text-right">Peso</th>
                        <th class="p-3">Custo</th>
                        <th class="p-3" title="Valor líquido que você quer receber por unidade, em qualquer canal">Você recebe</th>
                        <th class="p-3">Preço por canal</th>
                        <th class="p-3 text-center">Pronta Entrega</th>
                        <th class="p-3 text-right">Ações</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-800/60 bg-slate-900/40">
    `;

    // Cores das bolinhas de canal (mesmas classes do Kanban)
    const corCanalLista = { 'Shopee': 'bg-shopee', 'Mercado Livre': 'bg-ml', 'Site': 'bg-site', 'WhatsApp': 'bg-wts' };

    produtos.forEach(item => {
        // Custo e preços calculados na hora com os parâmetros atuais
        const precificacao = typeof precificacaoProduto === 'function' ? precificacaoProduto(item) : null;
        const custoFormatado = moedaProduto(precificacao ? precificacao.custo.total : item.custo_estimado);
        const precosCanais = precificacao
            ? CANAIS_VENDA.map(canal => {
                const info = precificacao.canais[canal];
                return `<div class="flex items-center justify-between gap-2 whitespace-nowrap">
                    <span class="flex items-center gap-1 text-[10px] text-slate-400"><span class="w-1.5 h-1.5 rounded-full ${corCanalLista[canal]}"></span>${canal}</span>
                    <span class="${alertaPrecoCanal(info) ? alertaPrecoCanal(info).classe : 'text-emerald-400 font-bold'}" title="${alertaPrecoCanal(info) ? alertaPrecoCanal(info).dica : ''}">${moedaProduto(info.preco)}${info.fixo ? ' <span class="text-[9px] text-amber-400" title="Preço fixado à mão">●</span>' : ''}</span>
                </div>`;
            }).join('')
            : `<span class="text-emerald-400 font-bold">${moedaProduto(item.preco_base)}</span>`;

        html += `
            <tr class="hover:bg-slate-800/40 transition">
                <td class="p-3">
                    ${item.imagem_url ? `
                        <img src="${escaparHtml(item.imagem_url)}" alt="${escaparHtml(item.nome)}" data-foto-ampliar="${escaparHtml(item.imagem_url)}" data-foto-legenda="${escaparHtml(item.nome)}" class="w-14 h-14 rounded-lg object-contain bg-[#ffffff] border border-slate-800 cursor-zoom-in">
                    ` : `
                        <div class="w-14 h-14 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center text-base text-slate-500">📦</div>
                    `}
                </td>
                <td class="p-3 font-mono text-indigo-400 font-bold">${item.sku || '-'}</td>
                <td class="p-3 font-semibold text-white">
                    <div class="flex items-center gap-1.5">
                        <span onclick="abrirDetalhesProdutoPorNome('${item.nome}')" class="hover:text-indigo-400 cursor-pointer transition">${item.nome}</span>${alertaProdutoLista(precificacao)}
                        ${item.troca_cor_ams ? '<span class="text-[9px] bg-indigo-900/80 text-indigo-300 px-1.5 py-0.2 rounded border border-indigo-700/50" title="Exige AMS / Troca de cor">🎨 Multicor</span>' : ''}
                    </div>
                </td>
                <td class="p-3 text-slate-300 whitespace-nowrap">${item.categoria || 'Geral'}</td>
                <td class="p-3 max-w-[180px]">
                    <div class="text-slate-200">${escaparHtml(textoSemIdInterno(item.insumo_padrao)) || '-'}</div>
                    <div class="text-[10px] text-slate-500 font-mono">bico: ${item.bico_recomendado || '0.4mm'}</div>
                </td>
                <td class="p-3 font-mono text-right text-slate-200 whitespace-nowrap">${formatarTempoCatalogo(item.tempo_impressao)}</td>
                <td class="p-3 font-mono text-right text-slate-200 whitespace-nowrap">${item.peso_gramas ? `${item.peso_gramas} g` : '-'}</td>
                <td class="p-3 font-mono text-slate-400">
                    <div>${custoFormatado}</div>
                </td>
                <td class="p-3 font-mono whitespace-nowrap">
                    ${precificacao ? `
                        <div class="text-white font-bold">${moedaProduto(precificacao.alvo)}</div>
                        <div class="text-[10px] text-slate-500">cobra ${vezesCusto(precificacao.alvo, precificacao.custo.total)} o custo · lucro ${moedaProduto(precificacao.alvo - precificacao.custo.total)}/peça</div>
                    ` : '<span class="text-slate-600">-</span>'}
                </td>
                <td class="p-3 font-mono space-y-0.5 min-w-[150px]">${precosCanais}</td>
                <td class="p-3 text-center font-mono">
                    <span class="inline-flex items-center justify-center gap-1 h-6 px-2 rounded border text-[11px] leading-none align-middle ${item.estoque_pronta_entrega > 0 ? 'bg-emerald-950/60 border-emerald-800 text-emerald-400 font-bold' : 'bg-slate-950 border-slate-800 text-slate-600'}">
                        ${ICONE_CAIXA_PRODUTO}<span>${item.estoque_pronta_entrega || 0}</span>
                    </span>
                </td>
                <td class="p-3 text-right">
                    <div class="inline-flex items-center gap-0.5">
                        <button onclick="abrirModalEditarProduto(${item.id})" class="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition" title="Editar: dados, filamentos, foto e preço do produto" aria-label="Editar">${ICONE_EDITAR_PRODUTO}</button>
                        <button onclick="excluirProduto(${item.id})" class="p-1.5 rounded-md text-slate-400 hover:text-red-300 hover:bg-red-500/10 transition" title="Excluir: apagar este produto do catálogo" aria-label="Excluir">${ICONE_EXCLUIR_PRODUTO}</button>
                    </div>
                </td>
            </tr>
        `;
    });

    html += `
                </tbody>
            </table>
        </div>
    `;

    container.innerHTML = html;

    const contadorAba = document.querySelector('#aba-catalogo span span:last-child');
    if (contadorAba) {
        // Total cadastrado, não o resultado da busca/filtro
        const qtdProdutos = listaProdutosGlobal.length;
        contadorAba.textContent = `${qtdProdutos} ${qtdProdutos === 1 ? 'produto cadastrado' : 'produtos cadastrados'}`;
    }
}

function atualizarSelectProdutosModal(produtos) {
    const select = document.getElementById('input-produto-sku');
    if (!select) return;

    let html = `<option value="">-- Escolha um Produto --</option>`;
    produtos.forEach(p => {
        html += `<option value="${p.id}" data-sku="${p.sku || ''}" data-nome="${p.nome}" data-tempo="${p.tempo_impressao || ''}" data-preco="${p.preco_base || 0}" data-insumo="${p.insumo_padrao || ''}">${p.sku ? '[' + p.sku + '] ' : ''}${p.nome}</option>`;
    });

    select.innerHTML = html;
}

// LÓGICA DE UPLOAD DE IMAGEM DO COMPUTADOR PARA O SUPABASE STORAGE
const BUCKET_FOTOS_PRODUTOS = 'produtos-imagens';
const TAMANHO_FOTO_PRODUTO = 800;

// Foto enviada neste modal e ainda não salva no produto: se o modal fechar sem salvar, ou outra foto for escolhida, ela é apagada
let fotoPendenteModal = null;
// Foto que o produto em edição tinha ao abrir o modal: apagada do Storage só depois que a troca for salva
let fotoOriginalModal = null;

function caminhoFotoNoStorage(url) {
    const marcador = `/${BUCKET_FOTOS_PRODUTOS}/`;
    const i = (url || '').indexOf(marcador);
    return i === -1 ? null : decodeURIComponent(url.slice(i + marcador.length).split('?')[0]);
}

async function apagarFotoDoStorage(url) {
    const caminho = caminhoFotoNoStorage(url);
    if (!caminho) return;
    const { error } = await _supabase.storage.from(BUCKET_FOTOS_PRODUTOS).remove([caminho]);
    if (error) console.error('Erro ao apagar foto antiga do Storage:', error);
}

async function descartarFotoPendenteModal() {
    if (!fotoPendenteModal) return;
    const url = fotoPendenteModal;
    fotoPendenteModal = null;
    await apagarFotoDoStorage(url);
}

// Coloca a foto inteira, centralizada, num quadrado 800×800 de fundo branco (padrão de marketplace) e comprime
async function padronizarFotoProduto(file) {
    const urlLocal = URL.createObjectURL(file);
    try {
        const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Não foi possível ler esta imagem. Tente uma foto JPG, PNG ou WebP.'));
            el.src = urlLocal;
        });

        const lado = TAMANHO_FOTO_PRODUTO;
        const canvas = document.createElement('canvas');
        canvas.width = lado;
        canvas.height = lado;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, lado, lado);
        ctx.imageSmoothingQuality = 'high';

        const escala = Math.min(lado / img.naturalWidth, lado / img.naturalHeight);
        const w = Math.round(img.naturalWidth * escala);
        const h = Math.round(img.naturalHeight * escala);
        ctx.drawImage(img, Math.round((lado - w) / 2), Math.round((lado - h) / 2), w, h);

        const gerar = (tipo) => new Promise(resolve => canvas.toBlob(resolve, tipo, 0.85));
        // WebP é bem menor; navegadores que não geram WebP devolvem PNG, então cai para JPEG
        let blob = await gerar('image/webp');
        if (!blob || blob.type !== 'image/webp') blob = await gerar('image/jpeg');
        if (!blob) throw new Error('Não foi possível processar a imagem.');
        return blob;
    } finally {
        URL.revokeObjectURL(urlLocal);
    }
}

async function previewEUploadImagem(event) {
    const file = event.target.files[0];
    if (!file) return;

    const statusText = document.getElementById('upload-status-text');
    const previewImg = document.getElementById('preview-foto-produto');
    const placeholder = document.getElementById('preview-foto-placeholder');
    const inputUrl = document.getElementById('input-prod-imagem-url');
    const btnSalvar = document.getElementById('btn-salvar-produto');

    try {
        if (statusText) statusText.textContent = '⏳ Ajustando e enviando foto...';
        if (btnSalvar) btnSalvar.disabled = true;

        const blob = await padronizarFotoProduto(file);
        const fileExt = blob.type === 'image/webp' ? 'webp' : 'jpg';
        const fileName = `${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${fileExt}`;
        const filePath = `produtos/${fileName}`;

        const { data, error } = await _supabase.storage
            .from(BUCKET_FOTOS_PRODUTOS)
            .upload(filePath, blob, { contentType: blob.type });

        if (error) throw error;

        // Trocou de foto de novo antes de salvar: a anterior (nunca usada) sai do Storage
        await descartarFotoPendenteModal();

        const { data: publicData } = _supabase.storage
            .from(BUCKET_FOTOS_PRODUTOS)
            .getPublicUrl(filePath);

        const urlFinal = publicData.publicUrl;
        fotoPendenteModal = urlFinal;

        if (inputUrl) inputUrl.value = urlFinal;
        if (previewImg) {
            previewImg.src = urlFinal;
            previewImg.classList.remove('hidden');
        }
        if (placeholder) placeholder.classList.add('hidden');
        if (statusText) statusText.textContent = '✅ Imagem salva com sucesso!';

    } catch (err) {
        console.error('Erro no upload da imagem:', err);
        if (statusText) statusText.textContent = '❌ Erro ao enviar foto.';
        alert('Erro ao fazer upload da imagem: ' + err.message);
    } finally {
        if (btnSalvar) btnSalvar.disabled = false;
    }
}

// SELEÇÃO MÚLTIPLA DE INSUMOS
// ==========================================
// FILAMENTOS DA PEÇA (cada um com os gramas). Peso total = soma; o texto de insumo é montado a partir da lista
// ==========================================
let filamentosProdutoModal = []; // [{ filamento_id, gramas }]

const filamentosAtivosProduto = () => (typeof listaFilamentosGlobal !== 'undefined' && Array.isArray(listaFilamentosGlobal) ? listaFilamentosGlobal : []);
const nomeFilamentoProduto = (f) => `${f.material || ''} ${f.cor || ''}`.trim();

function adicionarFilamentoProduto() {
    filamentosProdutoModal.push({ filamento_id: '', gramas: '' });
    renderizarFilamentosProdutoModal();
}
function removerFilamentoProduto(i) {
    filamentosProdutoModal.splice(i, 1);
    renderizarFilamentosProdutoModal();
}
function mudarFilamentoProduto(i, id) {
    filamentosProdutoModal[i].filamento_id = id ? Number(id) : '';
    sincronizarFilamentosProdutoModal();
}
function mudarGramasProduto(i, valor) {
    filamentosProdutoModal[i].gramas = valor === '' ? '' : Number(valor);
    sincronizarFilamentosProdutoModal();
}

function renderizarFilamentosProdutoModal() {
    const el = document.getElementById('prod-filamentos-linhas');
    if (!el) return;
    const lista = filamentosAtivosProduto();
    if (!filamentosProdutoModal.length) {
        el.innerHTML = '<p class="text-[11px] text-slate-500 italic">Nenhum filamento. Clique em + Adicionar filamento.</p>';
    } else {
        el.innerHTML = filamentosProdutoModal.map((item, i) => {
            const opcoes = lista
                .filter(f => !f.arquivado || String(f.id) === String(item.filamento_id))
                .map(f => `<option value="${f.id}" ${String(f.id) === String(item.filamento_id) ? 'selected' : ''}>${escaparHtml(nomeFilamentoProduto(f))} (${Number(f.peso_restante_g) > 0 ? `${Math.round(Number(f.peso_restante_g))} g em estoque` : 'sem estoque'})</option>`).join('');
            return `
                <div class="flex items-center gap-2">
                    <select onchange="mudarFilamentoProduto(${i}, this.value)" class="flex-1 min-w-0 bg-slate-950 border border-slate-800 rounded-lg p-1.5 text-xs text-slate-100 focus:outline-none focus:border-indigo-500">
                        <option value="">Escolha o filamento</option>${opcoes}
                    </select>
                    <div class="relative w-24 shrink-0">
                        <input type="number" min="0" step="0.1" value="${item.gramas}" oninput="mudarGramasProduto(${i}, this.value)" placeholder="0" class="w-full bg-slate-950 border border-slate-800 rounded-lg p-1.5 pr-6 text-xs text-slate-100 text-right focus:outline-none focus:border-indigo-500">
                        <span class="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-500 pointer-events-none">g</span>
                    </div>
                    <button type="button" onclick="removerFilamentoProduto(${i})" title="Tirar este filamento" class="w-7 h-7 shrink-0 rounded-md text-slate-400 hover:text-red-300 hover:bg-red-500/10">✕</button>
                </div>`;
        }).join('');
    }
    sincronizarFilamentosProdutoModal();
}

// Mantém o peso total e o texto de insumo (usado no resto do sistema) em dia com a lista
function sincronizarFilamentosProdutoModal() {
    const lista = filamentosAtivosProduto();
    const validos = filamentosProdutoModal.filter(i => i.filamento_id);
    const peso = filamentosProdutoModal.reduce((acc, i) => acc + (Number(i.gramas) || 0), 0);
    const inputPeso = document.getElementById('input-prod-peso');
    if (inputPeso) inputPeso.value = peso > 0 ? Math.round(peso * 10) / 10 : '';
    insumosSelecionadosModal = validos.map(i => {
        const f = lista.find(x => String(x.id) === String(i.filamento_id));
        return `[ID:${i.filamento_id}] ${f ? nomeFilamentoProduto(f) : 'Filamento'}`;
    });
    atualizarPrecificacaoModal();
}

// Lista do modal a partir do produto: a gravada (insumos_gramas) ou, em produto antigo, o peso dividido por igual
function filamentosDoProdutoParaModal(produto) {
    if (!produto) return [];
    return (typeof insumosComGramas === 'function' ? insumosComGramas(produto) : [])
        .filter(i => i.filamento_id)
        .map(i => ({ filamento_id: Number(i.filamento_id), gramas: Math.round(i.gramas * 10) / 10 }));
}

// ==========================================
// PRECIFICAÇÃO NO CADASTRO DO PRODUTO
// ==========================================
const moedaProduto = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const idCanalPreco = (canal) => canal.toLowerCase().replace(/\s+/g, '-');

// Produto "em edição" montado a partir do formulário, para o cálculo ao vivo
function produtoDoFormularioPreco() {
    const num = (id) => {
        const v = document.getElementById(id)?.value;
        return v === '' || v == null ? null : parseFloat(v);
    };
    const precos_fixos = {};
    CANAIS_VENDA.forEach(canal => {
        const v = num(`input-prod-preco-${idCanalPreco(canal)}`);
        if (v > 0) precos_fixos[canal] = v;
    });
    return {
        peso_gramas: num('input-prod-peso') || 0,
        tempo_impressao: document.getElementById('input-prod-tempo')?.value || '',
        insumo_padrao: insumosSelecionadosModal.join(', '),
        custo_embalagem: num('input-prod-embalagem') || 0,
        margem_pct: num('input-prod-margem'),
        trabalho_min: num('input-prod-trabalho') || 0,
        insumos_gramas: filamentosProdutoModal.filter(i => i.filamento_id && Number(i.gramas) > 0).map(i => ({ filamento_id: Number(i.filamento_id), gramas: Number(i.gramas) })),
        precos_fixos
    };
}

// Monta a tabela de preços por canal (os campos de preço ficam; só os textos são atualizados ao digitar)
function montarTabelaPrecosModal(fixos = {}) {
    const el = document.getElementById('prod-tabela-precos');
    if (!el) return;
    el.innerHTML = `
        <div class="grid grid-cols-[1.3fr_0.7fr_1fr_1.1fr_1fr_1fr] gap-x-2 gap-y-1 items-center text-[11px]">
            <span class="text-slate-500 font-semibold">Canal</span>
            <span class="text-slate-500 font-semibold text-right">Taxa</span>
            <span class="text-slate-500 font-semibold text-right">Sugerido</span>
            <span class="text-slate-500 font-semibold text-center">Preço</span>
            <span class="text-slate-500 font-semibold text-right">Você recebe</span>
            <span class="text-slate-500 font-semibold text-right">Lucro</span>
            ${CANAIS_VENDA.map(canal => {
                const id = idCanalPreco(canal);
                return `
                <span class="text-slate-200 font-semibold">${canal}</span>
                <span id="prod-taxa-${id}" class="text-right text-slate-400 font-mono"></span>
                <span id="prod-sugerido-${id}" class="text-right text-slate-300 font-mono"></span>
                <input type="number" step="0.01" min="0" id="input-prod-preco-${id}" value="${Number(fixos[canal]) > 0 ? fixos[canal] : ''}" oninput="atualizarPrecificacaoModal()" class="w-full bg-slate-950 border border-slate-800 rounded-md p-1 text-xs text-slate-100 text-center focus:outline-none focus:border-indigo-500">
                <span id="prod-recebe-${id}" class="text-right text-emerald-300 font-mono"></span>
                <span id="prod-lucro-${id}" class="text-right font-mono"></span>`;
            }).join('')}
        </div>`;
}

function atualizarPrecificacaoModal() {
    if (typeof precificacaoProduto !== 'function' || !document.getElementById('prod-resumo-custo')) return;
    const produto = produtoDoFormularioPreco();
    const p = precificacaoProduto(produto);
    const c = p.custo;

    const margemInput = document.getElementById('input-prod-margem');
    if (margemInput) margemInput.placeholder = `padrão: ${Number(configFinanceira.margem_padrao_pct ?? 100)}%`;

    const linha = (rotulo, valor, extra = '', classe = 'text-slate-300') =>
        `<div class="flex justify-between gap-2"><span class="text-slate-400">${rotulo}${extra ? ` <span class="text-slate-500">${extra}</span>` : ''}</span><span class="font-mono ${classe}">${valor}</span></div>`;
    document.getElementById('prod-resumo-custo').innerHTML = `
        ${linha('Filamento', moedaProduto(c.filamento), `${c.peso}g × ${moedaProduto(c.custoG)}/g${c.perdaPct > 0 ? ` + ${String(c.perdaPct).replace('.', ',')}% de perda por falha (${moedaProduto(c.perdaFalha)})` : ''}${c.filamentoEstimado ? ' (custo padrão: filamento não achado no estoque)' : ''}`)}
        ${linha('Máquina', moedaProduto(c.maquina), `${c.horas.toFixed(2).replace('.', ',')} h × ${moedaProduto(custoHoraImpressao())}/h`)}
        ${linha('Embalagem e insumos', moedaProduto(c.embalagem))}
        ${c.trabalhoMin > 0 || Number(configFinanceira.valor_hora_trabalho) > 0
            ? linha('Seu trabalho', moedaProduto(c.trabalho), Number(configFinanceira.valor_hora_trabalho) > 0
                ? `${c.trabalhoMin} min × ${moedaProduto(configFinanceira.valor_hora_trabalho)}/h`
                : 'preencha o valor da sua hora nos Parâmetros')
            : ''}
        <div class="flex justify-between gap-2 border-t border-slate-800 pt-1 font-semibold"><span class="text-slate-200">(=) Custo de produção</span><span class="font-mono text-slate-100">${moedaProduto(c.total)}</span></div>
        ${linha('(+) Lucro', moedaProduto(p.alvo - c.total), `${p.margem.pct.toLocaleString('pt-BR')}%${p.margem.origem === 'padrao' ? ' (padrão)' : ''} sobre o custo · você cobra ${vezesCusto(p.alvo, c.total)} o custo`)}
        <div class="flex justify-between gap-2 font-semibold"><span class="text-slate-200">(=) Você quer receber por unidade</span><span class="font-mono text-emerald-300">${moedaProduto(p.alvo)}</span></div>
    `;

    CANAIS_VENDA.forEach(canal => {
        const id = idCanalPreco(canal);
        const info = p.canais[canal];
        const set = (pref, txt, classe) => {
            const e = document.getElementById(`${pref}-${id}`);
            if (!e) return;
            e.textContent = txt;
            if (classe) e.className = classe;
        };
        set('prod-taxa', `${info.pct.toLocaleString('pt-BR')}%`);
        set('prod-sugerido', moedaProduto(info.sugerido));
        const input = document.getElementById(`input-prod-preco-${id}`);
        if (input) input.placeholder = info.sugerido.toFixed(2);
        set('prod-recebe', moedaProduto(info.recebe));
        // Alerta: prejuízo (vermelho) ou lucro baixo, menos de 10% do preço (âmbar). Só avisa, não impede
        const alerta = alertaPrecoCanal(info);
        set('prod-lucro', alerta ? `${moedaProduto(info.lucro)} · ${alerta.texto}` : moedaProduto(info.lucro),
            `text-right font-mono ${alerta ? alerta.classe : 'text-emerald-400'}`);
        const elLucro = document.getElementById(`prod-lucro-${id}`);
        if (elLucro) elLucro.title = alerta ? alerta.dica : '';
    });
}

// Prejuízo ou lucro baixo num canal (usado no cadastro e na bolinha da lista de produtos)
function alertaPrecoCanal(info) {
    if (!info || !(info.preco > 0)) return null;
    if (info.lucro < 0) return { nivel: 'prejuizo', texto: 'prejuízo', classe: 'text-red-400 font-bold', dica: `Prejuízo de ${moedaProduto(-info.lucro)} por peça neste canal` };
    if (info.lucro < info.preco * 0.1) return { nivel: 'baixo', texto: 'lucro baixo', classe: 'text-amber-300', dica: 'Lucro menor que 10% do preço neste canal' };
    return null;
}

// Abre a seção de precificação do modal com os dados do produto (ou vazia, no cadastro)
async function prepararPrecificacaoModal(produto = null) {
    if (typeof carregarConfigFinanceira === 'function') await carregarConfigFinanceira();
    if (typeof carregarFilamentos === 'function' && (typeof listaFilamentosGlobal === 'undefined' || listaFilamentosGlobal.length === 0)) {
        await carregarFilamentos();
    }
    document.getElementById('input-prod-embalagem').value = produto && Number(produto.custo_embalagem) > 0 ? produto.custo_embalagem : '';
    // Produto antigo sem margem gravada: preenche a margem que reproduz o preço atual, para nada mudar ao salvar
    let margem = '';
    if (produto) {
        const m = margemDoProduto(produto, custoProducaoProduto(produto).total);
        if (m.origem !== 'padrao') margem = m.pct;
    }
    document.getElementById('input-prod-margem').value = margem;
    montarTabelaPrecosModal(produto?.precos_fixos || {});
    atualizarPrecificacaoModal();
}

// Nomes antigos mantidos (chamados na abertura do modal): agora desenham a lista de filamentos com gramas
function renderizarTagsInsumosModal() {
    renderizarFilamentosProdutoModal();
}
function configurarListenersInsumo() { /* a lista de filamentos usa os próprios campos */ }

async function abrirModalNovoProduto() {
    const modal = document.getElementById('modal-novo-produto');
    if (!modal) return;
    
    const form = document.getElementById('form-produto');
    if (form) form.reset();
    preencherTempoModal('');
    preencherCategoriasModal('Geral');
    fotoPendenteModal = null;
    fotoOriginalModal = null;
    carregarHistoricoPrecoModal(null);

    filamentosProdutoModal = [];
    insumosSelecionadosModal = [];
    renderizarTagsInsumosModal();
    configurarListenersInsumo();
    await carregarSugestoesInsumosCatalogo();

    const wrapperInput = document.getElementById('wrapper-input-insumo');
    if (wrapperInput) wrapperInput.classList.add('hidden');

    const inputId = document.getElementById('input-produto-id');
    if (inputId) inputId.value = '';

    const inputUrl = document.getElementById('input-prod-imagem-url');
    if (inputUrl) inputUrl.value = '';

    const previewImg = document.getElementById('preview-foto-produto');
    const placeholder = document.getElementById('preview-foto-placeholder');
    if (previewImg) previewImg.classList.add('hidden');
    if (placeholder) placeholder.classList.remove('hidden');

    const statusText = document.getElementById('upload-status-text');
    if (statusText) statusText.textContent = 'Nenhum arquivo enviado';

    const titulo = document.getElementById('modal-produto-titulo');
    if (titulo) titulo.innerText = '📦 Cadastrar Novo Produto';

    await prepararPrecificacaoModal();
    renderizarFilamentosProdutoModal(); // depois de carregar os filamentos (opções da lista)
    modal.classList.remove('hidden');
}

function fecharModalNovoProduto() {
    const modal = document.getElementById('modal-novo-produto');
    if (modal) modal.classList.add('hidden');
    // Fechou sem salvar: a foto enviada não ficou em nenhum produto (após salvar, fotoPendenteModal já é null)
    descartarFotoPendenteModal();
}

// Apaga a foto do Storage se nenhum outro produto do catálogo usa a mesma URL
async function apagarFotoSeSemUso(url, idProdutoIgnorado) {
    if (!url) return;
    const emUso = listaProdutosGlobal.some(p => p.imagem_url === url && String(p.id) !== String(idProdutoIgnorado));
    if (!emUso) await apagarFotoDoStorage(url);
}

async function salvarProduto(event) {
    if (event) event.preventDefault();

    const id = document.getElementById('input-produto-id')?.value;

    const insumoInputVal = document.getElementById('input-prod-insumo')?.value;
    if (insumoInputVal && insumoInputVal.trim()) {
        if (!insumosSelecionadosModal.includes(insumoInputVal.trim())) {
            insumosSelecionadosModal.push(insumoInputVal.trim());
        }
    }

    const insumoFinal = insumosSelecionadosModal.join(', ');

    // Custo e preços vêm da precificação; preco_base = preço da venda direta (WhatsApp/Pix)
    const formPreco = produtoDoFormularioPreco();
    const precificacao = precificacaoProduto(formPreco);

    const dadosProduto = {
        // SKU não vai no payload: o banco gera PRD-0001… no cadastro e o mantém na edição
        nome: document.getElementById('input-prod-nome')?.value,
        categoria: document.getElementById('input-prod-categoria')?.value || 'Geral',
        imagem_url: document.getElementById('input-prod-imagem-url')?.value || null,
        tempo_impressao: document.getElementById('input-prod-tempo')?.value,
        peso_gramas: document.getElementById('input-prod-peso')?.value ? Math.round(parseFloat(document.getElementById('input-prod-peso').value)) : null,
        insumo_padrao: insumoFinal,
        insumos_gramas: formPreco.insumos_gramas.length ? formPreco.insumos_gramas : null,
        trabalho_min: formPreco.trabalho_min,
        bico_recomendado: document.getElementById('input-prod-bico')?.value || '0.4mm',
        custo_estimado: Math.round(precificacao.custo.total * 100) / 100,
        preco_base: precificacao.canais['WhatsApp'].preco,
        custo_embalagem: formPreco.custo_embalagem,
        // Campo vazio: grava a margem que a prévia usou (a padrão). Sem isso, a margem seria deduzida do preço
        // base já arredondado para ,90 e os preços subiriam um degrau depois de salvar
        margem_pct: formPreco.margem_pct ?? precificacao.margem.pct,
        precos_fixos: formPreco.precos_fixos,
        troca_cor_ams: document.getElementById('input-prod-ams')?.checked || insumosSelecionadosModal.length > 1,
        gcode_link: document.getElementById('input-prod-gcode')?.value || '',
        insumos_adicionais: document.getElementById('input-prod-insumos-extra')?.value || '',
        pos_processamento: document.getElementById('input-prod-pos-processamento')?.value || '',
        link_modelo: document.getElementById('input-prod-link-modelo')?.value || ''
    };

    // Peças prontas entram por "📦 Estoque" (Produção Interna) e saem nas vendas. O número só é gravado
    // daqui se foi mudado à mão (contagem/correção): assim salvar o produto não desfaz uma venda feita no meio-tempo.
    const campoEstoque = document.getElementById('input-prod-estoque');
    const estoqueDigitado = campoEstoque?.value !== '' ? parseInt(campoEstoque.value, 10) || 0 : 0;
    if (!id || String(estoqueDigitado) !== String(campoEstoque?.dataset.original ?? '')) {
        dadosProduto.estoque_pronta_entrega = Math.max(estoqueDigitado, 0);
    }

    try {
        let error;
        let idSalvo = id;
        if (id) {
            const res = await _supabase.from('produtos').update(dadosProduto).eq('id', id);
            error = res.error;
        } else {
            const res = await _supabase.from('produtos').insert([dadosProduto]).select('id').single();
            error = res.error;
            idSalvo = res.data?.id;
        }

        if (error) throw error;

        if (idSalvo) await registrarHistoricoPrecos(id ? 'Produto editado' : 'Produto cadastrado', [idSalvo]);

        // A foto nova agora pertence ao produto; a antiga (se trocada) sai do Storage
        fotoPendenteModal = null;
        if (id && fotoOriginalModal && fotoOriginalModal !== dadosProduto.imagem_url) {
            await apagarFotoSeSemUso(fotoOriginalModal, id);
        }
        fotoOriginalModal = null;

        fecharModalNovoProduto();
        await carregarProdutos();
    } catch (err) {
        alert('Erro ao salvar produto: ' + err.message);
    }
}

// Lista do mais recente para o mais antigo; cada linha compara com o registro anterior e só mostra o que mudou
async function carregarHistoricoPrecoModal(produtoId) {
    const wrapper = document.getElementById('prod-historico-preco-wrapper');
    const lista = document.getElementById('prod-historico-preco');
    const contagem = document.getElementById('prod-historico-preco-contagem');
    if (!wrapper || !lista) return;

    wrapper.open = false;
    if (!produtoId) {
        wrapper.classList.add('hidden');
        return;
    }
    wrapper.classList.remove('hidden');
    lista.innerHTML = '<p class="text-slate-500">Carregando…</p>';
    if (contagem) contagem.textContent = '';

    const { data, error } = await _supabase
        .from('produtos_historico_preco')
        .select('*')
        .eq('produto_id', produtoId)
        .order('criado_em', { ascending: false });

    if (error) {
        lista.innerHTML = '<p class="text-red-400">Não foi possível carregar o histórico.</p>';
        return;
    }
    const registros = data || [];
    if (contagem) contagem.textContent = registros.length === 1 ? '1 registro' : `${registros.length} registros`;
    if (!registros.length) {
        lista.innerHTML = '<p class="text-slate-500">Nenhuma alteração registrada ainda.</p>';
        return;
    }

    const mudanca = (antes, depois) => antes === undefined || Number(antes) === Number(depois)
        ? `<span class="text-slate-200">${moedaProduto(depois)}</span>`
        : `<span class="text-slate-500 line-through">${moedaProduto(antes)}</span> <span class="text-slate-500">→</span> <span class="text-indigo-300 font-semibold">${moedaProduto(depois)}</span>`;

    lista.innerHTML = registros.map((r, i) => {
        const anterior = registros[i + 1];
        const data = new Date(r.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        const quem = r.usuario_email ? r.usuario_email.split('@')[0] : '';
        // Primeiro registro mostra todos os canais; os demais, só os que mudaram
        const canais = CANAIS_VENDA.filter(c => !anterior || Number((anterior.precos || {})[c]) !== Number((r.precos || {})[c]));
        return `
            <div class="border-l-2 ${i === 0 ? 'border-indigo-500' : 'border-slate-700'} pl-2.5 space-y-0.5">
                <div class="flex justify-between gap-2">
                    <span class="text-slate-300 font-semibold">${escaparHtml(r.motivo)}</span>
                    <span class="text-[10px] text-slate-500 font-mono whitespace-nowrap">${data}${quem ? ` · ${escaparHtml(quem)}` : ''}</span>
                </div>
                <div class="font-mono text-slate-400">Você recebe ${mudanca(anterior?.recebe, r.recebe)} <span class="text-slate-600">·</span> custo ${mudanca(anterior?.custo, r.custo)}${r.margem_pct != null ? ` <span class="text-slate-600">·</span> margem ${Number(r.margem_pct).toLocaleString('pt-BR')}%` : ''}</div>
                ${canais.length ? `<div class="font-mono text-slate-400 flex flex-wrap gap-x-3">${canais.map(c => `<span>${c} ${mudanca(anterior ? (anterior.precos || {})[c] : undefined, (r.precos || {})[c])}</span>`).join('')}</div>` : ''}
            </div>`;
    }).join('');
}

async function abrirModalEditarProduto(id) {
    const produto = listaProdutosGlobal.find(p => p.id === id);
    if (!produto) return;

    await carregarSugestoesInsumosCatalogo();

    if (document.getElementById('input-produto-id')) document.getElementById('input-produto-id').value = produto.id;
    if (document.getElementById('input-prod-nome')) document.getElementById('input-prod-nome').value = produto.nome || '';
    if (document.getElementById('input-prod-sku')) document.getElementById('input-prod-sku').value = produto.sku || '';
    preencherCategoriasModal(produto.categoria || 'Geral');
    if (document.getElementById('input-prod-imagem-url')) document.getElementById('input-prod-imagem-url').value = produto.imagem_url || '';
    fotoPendenteModal = null;
    fotoOriginalModal = produto.imagem_url || null;
    carregarHistoricoPrecoModal(produto.id);

    const previewImg = document.getElementById('preview-foto-produto');
    const placeholder = document.getElementById('preview-foto-placeholder');
    const statusText = document.getElementById('upload-status-text');

    // O formulário não é resetado na edição: sem isso, o campo mostraria o nome do arquivo enviado no produto anterior
    const inputArquivo = document.getElementById('input-prod-arquivo');
    if (inputArquivo) inputArquivo.value = '';

    if (produto.imagem_url && previewImg && placeholder) {
        previewImg.src = produto.imagem_url;
        previewImg.classList.remove('hidden');
        placeholder.classList.add('hidden');
        if (statusText) statusText.textContent = 'Imagem cadastrada';
    } else {
        if (previewImg) previewImg.classList.add('hidden');
        if (placeholder) placeholder.classList.remove('hidden');
        if (statusText) statusText.textContent = 'Nenhum arquivo enviado';
    }

    preencherTempoModal(produto.tempo_impressao);
    if (document.getElementById('input-prod-peso')) document.getElementById('input-prod-peso').value = produto.peso_gramas || '';
    if (document.getElementById('input-prod-trabalho')) document.getElementById('input-prod-trabalho').value = Number(produto.trabalho_min) > 0 ? produto.trabalho_min : '';
    
    if (produto.insumo_padrao) {
        insumosSelecionadosModal = produto.insumo_padrao.split(',').map(s => s.trim()).filter(Boolean);
    } else {
        insumosSelecionadosModal = [];
    }
    renderizarTagsInsumosModal();
    configurarListenersInsumo();

    const wrapperInput = document.getElementById('wrapper-input-insumo');
    if (wrapperInput) wrapperInput.classList.add('hidden');

    if (document.getElementById('input-prod-bico')) document.getElementById('input-prod-bico').value = produto.bico_recomendado || '0.4mm';
    if (document.getElementById('input-prod-estoque')) {
        document.getElementById('input-prod-estoque').value = produto.estoque_pronta_entrega || 0;
        document.getElementById('input-prod-estoque').dataset.original = String(produto.estoque_pronta_entrega || 0);
    }
    if (document.getElementById('input-prod-ams')) document.getElementById('input-prod-ams').checked = !!produto.troca_cor_ams;
    if (document.getElementById('input-prod-gcode')) document.getElementById('input-prod-gcode').value = produto.gcode_link || '';
    if (document.getElementById('input-prod-insumos-extra')) document.getElementById('input-prod-insumos-extra').value = produto.insumos_adicionais || '';
    if (document.getElementById('input-prod-pos-processamento')) document.getElementById('input-prod-pos-processamento').value = produto.pos_processamento || '';
    if (document.getElementById('input-prod-link-modelo')) document.getElementById('input-prod-link-modelo').value = produto.link_modelo || '';

    const titulo = document.getElementById('modal-produto-titulo');
    if (titulo) titulo.innerText = '✏️ Editar Produto (SKU)';

    await prepararPrecificacaoModal(produto);
    // Filamentos com gramas: só depois de carregar a lista de filamentos
    filamentosProdutoModal = filamentosDoProdutoParaModal(produto);
    renderizarFilamentosProdutoModal();
    const modal = document.getElementById('modal-novo-produto');
    if (modal) modal.classList.remove('hidden');
}

async function excluirProduto(id) {
    const produto = listaProdutosGlobal.find(p => p.id === id);
    const resposta = await dialogoConfirmar({
        titulo: 'Excluir produto?',
        tipo: 'perigo',
        icone: ICONE_EXCLUIR_PRODUTO,
        confirmar: 'Excluir',
        mensagem: `
            <p><strong class="text-slate-100">${escaparHtml(produto?.nome || 'Este produto')}</strong>${produto?.sku ? ` (${escaparHtml(produto.sku)})` : ''} sai do catálogo, junto com a foto.</p>
            <p>Os pedidos já feitos com ele continuam no histórico. Esta ação não pode ser desfeita.</p>`
    });
    if (resposta !== 'confirmar') return;

    try {
        const fotoDoProduto = produto?.imagem_url;
        const { error } = await _supabase.from('produtos').delete().eq('id', id);
        if (error) throw error;

        await apagarFotoSeSemUso(fotoDoProduto, id);
        await carregarProdutos();
    } catch (err) {
        dialogoAviso({ titulo: 'Erro ao excluir produto', tipo: 'erro', mensagem: escaparHtml(err.message) });
    }
}

// A carga inicial é feita por exibirApp() (auth.js), depois que a sessão é confirmada
// "2,1×" (preço ÷ custo): jeito simples de dizer a margem sobre o custo (100% = cobra 2× o custo)
function vezesCusto(preco, custo) {
    if (!(custo > 0)) return '—';
    return `${(preco / custo).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}×`;
}

// Bolinha ao lado do nome na lista: vermelha se algum canal dá prejuízo, âmbar se algum tem lucro baixo
function alertaProdutoLista(precificacao) {
    if (!precificacao) return '';
    const alertas = CANAIS_VENDA.map(c => [c, alertaPrecoCanal(precificacao.canais[c])]).filter(([, a]) => a);
    if (!alertas.length) return '';
    const prejuizo = alertas.some(([, a]) => a.nivel === 'prejuizo');
    const dica = alertas.map(([c, a]) => `${c}: ${a.texto}`).join(' · ');
    return `<span class="w-2 h-2 rounded-full ${prejuizo ? 'bg-red-500' : 'bg-amber-400'} shrink-0" title="${escaparHtml(dica)}"></span>`;
}
