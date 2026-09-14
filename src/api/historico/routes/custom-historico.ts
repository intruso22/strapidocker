export default {
  routes: [
    {
      method: 'POST',
      path: '/historico/progresso',
      handler: 'api::historico.historico.salvarProgresso',
    },
    {
      method: 'GET',
      path: '/historico/continue',
      handler: 'api::historico.historico.continueAssistindo',
    },
    {
      method: 'GET',
      path: '/historico/episodio/:episodioId',
      handler: 'api::historico.historico.buscarProgresso',
    },
    {
      method: 'DELETE',
      path: '/historico/limpar',
      handler: 'api::historico.historico.limparHistorico',
    },
    {
      method: 'DELETE',
      path: '/historico/:documentId',
      handler: 'api::historico.historico.removerHistorico',
    },
  ],
};
