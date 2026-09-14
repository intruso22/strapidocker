import { getUserEntitlements } from '../../../utils/entitlements';

export default {
  async me(ctx: any) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Você precisa estar autenticado.');
    }

    try {
      const entitlements = await getUserEntitlements(strapi, user.id);

      ctx.body = {
        data: entitlements,
      };
    } catch (error) {
      strapi.log.error('Erro ao carregar entitlements:', error);

      return ctx.internalServerError('Não foi possível carregar o plano do usuário.');
    }
  },
};
