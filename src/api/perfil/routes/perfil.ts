export default {
  routes: [
    {
      method: 'GET',

      path: '/perfis/:username',

      handler: 'perfil.publico',

      config: {
        policies: [],

        middlewares: [],
      },
    },

    {
      method: 'PUT',

      path: '/perfil/me',

      handler: 'perfil.atualizar',

      config: {
        policies: [],

        middlewares: [],
      },
    },
  ],
};
