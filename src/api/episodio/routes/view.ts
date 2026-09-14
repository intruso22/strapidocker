export default {
  routes: [
    {
      method: 'POST',
      path: '/episodios/:id/view',
      handler: 'api::episodio.episodio.registerView',
      config: {
        auth: false,
      },
    },
  ],
};