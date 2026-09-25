export default {
  routes: [
    {
      method: 'GET',
      path: '/aberturas/minha-pendente/:episodioDocumentId',
      handler: 'abertura-sugestao.minhaPendente',
    },

    {
      method: 'POST',
      path: '/aberturas/sugerir',
      handler: 'abertura-sugestao.sugerir',
    },

    {
      method: 'POST',
      path: '/aberturas/aprovar/:documentId',
      handler: 'abertura-sugestao.aprovar',
    },
  ],
};
