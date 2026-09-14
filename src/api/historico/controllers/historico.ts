import { factories } from '@strapi/strapi';

export default factories.createCoreController('api::historico.historico', ({ strapi }) => ({
  async salvarProgresso(ctx) {
    return await strapi.service('api::historico.historico').salvarProgresso(ctx);
  },

  async continueAssistindo(ctx) {
    return await strapi.service('api::historico.historico').continueAssistindo(ctx);
  },

  async buscarProgresso(ctx) {
    return await strapi.service('api::historico.historico').buscarProgresso(ctx);
  },

  async limparHistorico(ctx) {
    return await strapi.service('api::historico.historico').limparHistorico(ctx);
  },

  async removerHistorico(ctx) {
    return await strapi.service('api::historico.historico').removerHistorico(ctx);
  },
}));
