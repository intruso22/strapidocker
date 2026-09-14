export default {
  async index(ctx) {
    const usuarios = await strapi.db.query('plugin::users-permissions.user').count();

    const animesResult = await strapi.db.connection.from('animes').whereNotNull('published_at').count('* as total');

    {
      /*const episodios = await strapi.db.query('api::episodio.episodio').count(); */
    }

    const episodiosResult = await strapi.db.connection
      .from('episodios')
      .whereNotNull('published_at')
      .count('* as total');

    const viewsResult = await strapi.db.connection
      .from('episodios')
      .whereNotNull('published_at')
      .sum('visualizacoes as total');
    const episodios = Number(episodiosResult[0].total);
    const animes = Number(animesResult[0].total);
    const views = Number(viewsResult[0].total);

    ctx.body = {
      usuarios,
      animes,
      episodios,
      views,
    };
  },
};
