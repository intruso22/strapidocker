export default {
  routes: [
    {
      method: 'GET',
      path: '/listas/usuario/minhas',
      handler: 'lista.minhas',
      config: {
        auth: {
          required: true,
        },
      },
    },
  ],
};
