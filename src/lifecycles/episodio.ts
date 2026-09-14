console.log('LIFECYCLE EPISODIO CARREGADO');

export default ({ strapi }) => {
  console.log('REGISTRANDO LIFECYCLE EPISODIO');

  strapi.db.lifecycles.subscribe({
    models: ['api::episodio.episodio'],

    async beforeDelete(event) {
      console.log('BEFORE DELETE EPISODIO');
      console.log('WHERE DELETE:', event.params.where);

      let documentId = event.params?.where?.documentId;

      if (!documentId && event.params?.where?.id) {
        const episodio = await strapi.db
          .query('api::episodio.episodio')
          .findOne({
            where: {
              id: event.params.where.id,
            },
          });

        documentId = episodio?.documentId;
      }

      if (!documentId) {
        console.log('Não foi possível encontrar documentId do episódio');
        return;
      }

      const episodio = await strapi.documents('api::episodio.episodio').findOne({
        documentId,
        populate: {
          anime: true,
        },
      });

      if (!episodio) {
        console.log('Episódio não encontrado antes da exclusão');
        return;
      }

      event.state = event.state || {};
      event.state.animeDocumentId = episodio.anime?.documentId ?? null;

      console.log('Anime salvo antes do delete:', event.state.animeDocumentId);
    },

    async afterCreate(event) {
      console.log('AFTER CREATE EPISODIO');
      await atualizarTotalEpisodios(event, strapi);
    },

    async afterUpdate(event) {
      console.log('AFTER UPDATE EPISODIO');
      await atualizarTotalEpisodios(event, strapi);
    },

    async afterDelete(event) {
      console.log('AFTER DELETE EPISODIO');

      const animeDocumentId = event.state?.animeDocumentId;

      if (!animeDocumentId) {
        console.log('Nenhum anime encontrado após exclusão');
        return;
      }

      await atualizarTotalPorAnime(animeDocumentId, strapi);
    },
  });
};

async function atualizarTotalEpisodios(event, strapi) {
  const documentId = event.result?.documentId;

  if (!documentId) {
    return;
  }

  const episodio = await strapi.documents('api::episodio.episodio').findOne({
    documentId,
    populate: {
      anime: true,
    },
  });

  const animeDocumentId = episodio?.anime?.documentId;

  if (!animeDocumentId) {
    console.log('Episódio não possui anime relacionado');
    return;
  }

  await atualizarTotalPorAnime(animeDocumentId, strapi);
}

async function atualizarTotalPorAnime(animeDocumentId: string, strapi: any) {
  const episodios = await strapi.documents('api::episodio.episodio').findMany({
    filters: {
      anime: {
        documentId: animeDocumentId,
      },
    },
    fields: ['documentId'],
  });

  const totalEpisodios = episodios.length;

  console.log(`Atualizando anime ${animeDocumentId}: ${totalEpisodios} episódios`);

  await strapi.db.query('api::anime.anime').updateMany({
    where: {
      documentId: animeDocumentId,
    },
    data: {
      totalEpisodios,
    },
  });
}