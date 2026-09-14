export default ({ strapi }) => {
  strapi.db.lifecycles.subscribe({
    models: ['plugin::users-permissions.user'],

    async afterCreate(event) {
      const { result } = event;

      // Se já possui avatar, não faz nada
      if (result.avatar) return;

      const avatars = await strapi.documents('api::avatar.avatar').findMany({
        fields: ['documentId'],
      });

      if (!avatars.length) return;

      const random = avatars[Math.floor(Math.random() * avatars.length)];

      await strapi.documents('plugin::users-permissions.user').update({
        documentId: result.documentId,
        data: {
          avatar: random.documentId,
        },
      });

      strapi.log.info(`Avatar atribuído ao usuário ${result.username}`);
    },
  });
};
