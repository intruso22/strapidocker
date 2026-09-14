// src/extensions/users-permissions/content-types/user/lifecycles.ts

export default {
  async beforeCreate(event) {
    const { data } = event.params;

    // Se já enviou um avatar, não faz nada
    if (data.avatar) return;

    // Busca todos os avatares cadastrados
    const avatars = await strapi.documents('api::anime.anime').findMany({ fields: ['documentId'] });

    if (!avatars.length) return;

    // Escolhe um aleatório
    const randomAvatar = avatars[Math.floor(Math.random() * avatars.length)];

    // Define no usuário
    data.avatar = randomAvatar.id;
  },
};
