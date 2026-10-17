export default {
  routes: [
    {
      method: 'POST',

      path: '/posts/criar',

      handler: 'post.criar',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'GET',

      path: '/posts/perfil/:usuarioDocumentId',

      handler: 'post.perfil',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'POST',

      path: '/posts/:documentId/like',

      handler: 'post.like',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'POST',

      path: '/posts/:documentId/votar',

      handler: 'post.votar',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    /**
     * Editar post.
     */
    {
      method: 'PUT',

      path: '/posts/:documentId/editar',

      handler: 'post.editar',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    /**
     * Excluir post.
     */
    {
      method: 'DELETE',

      path: '/posts/:documentId/excluir',

      handler: 'post.excluir',

      config: {
        policies: [],
        middlewares: [],
      },
    },
  ],
};
