// src/lifecycles/lista.ts

export default ({ strapi }) => {
  strapi.db.lifecycles.subscribe({
    models: ['api::lista.lista'],

    async beforeCreate(event) {
      const { data } = event.params;

      console.log('========================');
      console.log('BEFORE CREATE LISTA');
      console.log(JSON.stringify(data, null, 2));
      console.log('========================');

      const userId = data.usuario?.set?.[0]?.id ?? data.usuario?.connect?.[0]?.id ?? data.usuario?.id;

      console.log('USER ID:', userId);

      if (userId) {
        const listas = await strapi.documents('api::lista.lista').findMany({
          filters: {
            usuario: {
              id: userId,
            },
          },
          fields: ['documentId', 'titulo', 'publishedAt'],
        });

        console.log('========================');
        console.log('LISTAS EXISTENTES:', listas.length);
        console.log(JSON.stringify(listas, null, 2));
        console.log('========================');

        if (listas.length >= 11) {
          const error = new Error('LIMIT_LISTAS');

          // evita stack gigante no log
          error.name = 'LimitError';

          throw error;
        }
      }

      const quantidadeAnimes = data.anime?.set?.length ?? data.anime?.connect?.length ?? data.anime?.length ?? 0;

      console.log('ANIMES NA CRIAÇÃO:', quantidadeAnimes);

      if (quantidadeAnimes > 100) {
        const error = new Error('LIMIT_ANIMES');

        error.name = 'LimitError';

        throw error;
      }
    },

    async beforeUpdate(event) {
      const { where, data } = event.params;

      if (!data.anime) {
        return;
      }

      const lista = await strapi.db.query('api::lista.lista').findOne({
        where,
        populate: {
          anime: true,
        },
      });

      if (!lista) {
        return;
      }

      const atuais = lista.anime?.length || 0;

      const adicionados = data.anime?.connect?.length ?? data.anime?.set?.length ?? 0;

      const removidos = data.anime?.disconnect?.length ?? 0;

      const total = atuais + adicionados - removidos;

      console.log('========================');
      console.log('UPDATE LISTA');
      console.log('ATUAIS:', atuais);
      console.log('ADICIONADOS:', adicionados);
      console.log('REMOVIDOS:', removidos);
      console.log('TOTAL:', total);
      console.log('========================');

      if (total > 101) {
        const error = new Error('LIMIT_ANIMES');

        error.name = 'LimitError';

        throw error;
      }
    },
  });
};
