import { factories } from '@strapi/strapi';

export default factories.createCoreService('api::historico.historico', ({ strapi }) => ({
  async salvarProgresso(ctx) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Usuário não autenticado.');
    }

    const { episodio, tempoAtual, duracao } = ctx.request.body;

    if (!episodio || tempoAtual == null || !duracao) {
      return ctx.badRequest('Dados inválidos.');
    }

    const percentual = Number(((tempoAtual / duracao) * 100).toFixed(2));
    const assistido = percentual >= 95;

    const registroExistente = await strapi.db.query('api::historico.historico').findOne({
      where: {
        users_permissions_user: user.id,
        episodio: Number(episodio),
      },
    });

    if (registroExistente) {
      await strapi.documents('api::historico.historico').update({
        documentId: registroExistente.documentId,
        data: {
          tempoAtual,
          duracao,
          percentual,
          assistido,
          ultimaVisualizacao: new Date().toISOString(),
        },
        status: 'published',
      });
    } else {
      const epDoc = await strapi.db.query('api::episodio.episodio').findOne({
        where: { id: Number(episodio) },
      });
      const userDoc = await strapi.db.query('plugin::users-permissions.user').findOne({
        where: { id: user.id },
      });

      if (!epDoc) {
        return ctx.badRequest('Episódio não encontrado.');
      }

      await strapi.documents('api::historico.historico').create({
        data: {
          tempoAtual,
          duracao,
          percentual,
          assistido,
          ultimaVisualizacao: new Date().toISOString(),
          episodio: epDoc.documentId,
          users_permissions_user: userDoc?.documentId,
        },
        status: 'published',
      });
    }

    return {
      success: true,
    };
  },

  async continueAssistindo(ctx) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Usuário não autenticado.');
    }

    const historicos = await strapi.documents('api::historico.historico').findMany({
      filters: {
        users_permissions_user: {
          id: user.id,
        },
      },
      populate: {
        episodio: {
          populate: {
            anime: true,
          },
        },
      },
      sort: {
        ultimaVisualizacao: 'desc',
      },
      status: 'published',
    });

    const historicosFormatados = historicos.map((h) => {
      const ep = h.episodio;
      if (!ep) return h;

      return {
        ...h,
        episodio: {
          ...ep,
          episodioId: ep.codigo,
          animeTitulo: ep.anime?.titulo || 'Desconhecido',
        },
      };
    });

    return historicosFormatados;
  },

  async buscarProgresso(ctx) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Usuário não autenticado.');
    }

    const episodioIdParam = ctx.params.episodioId;

    const historico = await strapi.db.query('api::historico.historico').findOne({
      where: {
        users_permissions_user: user.id,
        episodio: Number(episodioIdParam),
      },
    });

    if (!historico) {
      return {
        tempoAtual: 0,
      };
    }

    return historico;
  },

  async limparHistorico(ctx) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Usuário não autenticado.');
    }

    await strapi.db.query('api::historico.historico').deleteMany({
      where: {
        users_permissions_user: user.id,
      },
    });

    return {
      success: true,
      message: 'Histórico limpo com sucesso.',
    };
  },

  async removerHistorico(ctx) {
    const user = ctx.state.user;
    const { documentId } = ctx.params;

    if (!user) {
      return ctx.unauthorized('Usuário não autenticado.');
    }

    const historico = await strapi.db.query('api::historico.historico').findOne({
      where: {
        documentId: documentId,
        users_permissions_user: user.id,
      },
    });

    if (!historico) {
      return ctx.notFound('Registro não encontrado ou não pertence a este usuário.');
    }

    await strapi.documents('api::historico.historico').delete({
      documentId: documentId,
    });

    return {
      success: true,
    };
  },
}));
