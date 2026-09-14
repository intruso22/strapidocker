export default {
  routes: [
    {
      method: 'GET',
      path: '/episodios/:id/like',
      handler: 'api::episodio.episodio.likeStatus',
      config: {
        auth: {},
      },
    },
    {
      method: 'POST',
      path: '/episodios/:id/toggle-like',
      handler: 'api::episodio.episodio.toggleLike',
      config: {
        auth: {},
      },
    },
    {
      method: 'POST',
      path: '/episodios/:id/toggle-dislike',
      handler: 'api::episodio.episodio.toggleDislike',
      config: {
        auth: {},
      },
    },
  ],
};