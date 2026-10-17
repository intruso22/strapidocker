export default {
  routes: [
    {
      method: 'POST',

      path: '/post-votos/toggle/:postDocumentId',

      handler: 'post-voto.toggle',

      config: {
        policies: [],

        middlewares: [],
      },
    },
  ],
};
