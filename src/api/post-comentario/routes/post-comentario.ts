export default {
  routes: [
    /**
     * =====================================================
     * LISTAR COMENTÁRIOS DO POST
     * =====================================================
     */

    {
      method: 'GET',

      path: '/posts/:postDocumentId/comentarios',

      handler: 'post-comentario.listarPorPost',

      config: {
        policies: [],

        middlewares: [],
      },
    },

    /**
     * =====================================================
     * CRIAR COMENTÁRIO
     * =====================================================
     */

    {
      method: 'POST',

      path: '/posts/:postDocumentId/comentarios',

      handler: 'post-comentario.criar',

      config: {
        policies: [],

        middlewares: [],
      },
    },

    /**
     * =====================================================
     * RESPONDER COMENTÁRIO
     * =====================================================
     */

    {
      method: 'POST',

      path: '/post-comentarios/:comentarioDocumentId/responder',

      handler: 'post-comentario.responder',

      config: {
        policies: [],

        middlewares: [],
      },
    },

    /**
     * =====================================================
     * EDITAR COMENTÁRIO
     * =====================================================
     */

    {
      method: 'PUT',

      path: '/post-comentarios/:comentarioDocumentId/editar',

      handler: 'post-comentario.editar',

      config: {
        policies: [],

        middlewares: [],
      },
    },

    /**
     * =====================================================
     * EXCLUIR COMENTÁRIO
     * =====================================================
     */

    {
      method: 'DELETE',

      path: '/post-comentarios/:comentarioDocumentId/excluir',

      handler: 'post-comentario.excluir',

      config: {
        policies: [],

        middlewares: [],
      },
    },
  ],
};
