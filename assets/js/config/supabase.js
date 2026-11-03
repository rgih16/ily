// Configuração e inicialização do Supabase
const SUPABASE_URL = 'https://rqiixcmcpjkrmezvjzbg.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Mxhjsfip9u6PF_Yw-GVhNA_3jm6JRQd';

// Lido antes de criar o client, que consome e limpa o hash da URL ao abrir o link do e-mail
const _hashAuthInicial = new URLSearchParams(window.location.hash.substring(1));

const _supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// Junta chamadas simultâneas de uma mesma função de carga. Se ela já está rodando, quem chama
// agora espera UMA nova execução logo depois da atual (nunca reaproveita uma busca que começou
// antes de uma gravação, para não mostrar dado velho); várias chamadas nesse meio-tempo
// compartilham essa mesma execução seguinte.
// emAndamento(): a carga em curso (ou a já agendada), para quem só precisa "dos dados carregados".
function carregamentoCoalescido(fn) {
    let atual = null;
    let seguinte = null;
    const executar = () => {
        atual = Promise.resolve().then(fn).finally(() => { atual = null; });
        return atual;
    };
    const carregar = () => {
        if (!atual) return executar();
        if (!seguinte) {
            seguinte = atual.catch(() => {}).then(() => {
                seguinte = null;
                return executar();
            });
        }
        return seguinte;
    };
    carregar.emAndamento = () => seguinte || atual;
    return carregar;
}