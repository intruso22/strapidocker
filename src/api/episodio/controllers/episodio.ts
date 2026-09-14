/**
 * episodio controller
 */

import { factories } from '@strapi/strapi';

// Trava em memória para impedir que requisições simultâneas (Race Conditions) do mesmo IP e Episódio dupliquem registros.
const activeViewRequests = new Set<string>();

export default factories.createCoreController('api::episodio.episodio', ({ strapi }) => ({
  async likeStatus(ctx) {
    const user = ctx.state.user;
    const { id } = ctx.params;

    const likeUid = 'api::like.like';
    const dislikeUid = 'api::dislike.dislike';

    if (!strapi.contentTypes[dislikeUid]) {
      return ctx.badRequest('O modelo de dislike ainda não foi criado ou compilado no Strapi.');
    }

    const parsedId = Number(id);

    // Busca o episódio diretamente no banco, garantindo que está publicado
    const episodio = await strapi.db.query('api::episodio.episodio').findOne({
      where: {
        $or: [{ id: isNaN(parsedId) ? -1 : parsedId }, { documentId: id }],
        publishedAt: {
          $notNull: true,
        },
      },
    });

    if (!episodio) {
      return ctx.notFound('Episódio não encontrado ou ainda não publicado.');
    }

    // Usa o ID numérico real do banco para contagens
    const likes = await strapi.db.query(likeUid).count({
      where: {
        episodio: episodio.id,
        publishedAt: {
          $notNull: true,
        },
      },
    });

    const dislikes = await strapi.db.query(dislikeUid as any).count({
      where: {
        episodio: episodio.id,
        publishedAt: {
          $notNull: true,
        },
      } as any,
    });

    let liked = false;
    let disliked = false;

    if (user) {
      const existingLike = await strapi.db.query(likeUid).findOne({
        where: {
          user: user.id,
          episodio: episodio.id,
          publishedAt: {
            $notNull: true,
          },
        },
      });

      const existingDislike = await strapi.db.query(dislikeUid as any).findOne({
        where: {
          user: user.id,
          episodio: episodio.id,
          publishedAt: {
            $notNull: true,
          },
        } as any,
      });

      liked = !!existingLike;
      disliked = !!existingDislike;
    }

    return {
      likes,
      liked,
      dislikes,
      disliked,
    };
  },

  async toggleLike(ctx) {
    const user = ctx.state.user;
    const { id } = ctx.params;
    const likeUid = 'api::like.like';
    const dislikeUid = 'api::dislike.dislike';

    if (!strapi.contentTypes[dislikeUid]) {
      return ctx.badRequest('O modelo de dislike ainda não foi criado ou compilado no Strapi.');
    }

    if (!user) {
      return ctx.unauthorized('Você precisa estar logado para curtir.');
    }

    const parsedId = Number(id);

    const episodio = await strapi.db.query('api::episodio.episodio').findOne({
      where: {
        $or: [{ id: isNaN(parsedId) ? -1 : parsedId }, { documentId: id }],
        publishedAt: {
          $notNull: true,
        },
      },
    });

    if (!episodio) {
      return ctx.notFound('Episódio não encontrado ou ainda não publicado.');
    }

    const existingLike = await strapi.db.query(likeUid).findOne({
      where: {
        user: user.id,
        episodio: episodio.id,
      },
    });

    const existingDislike = await strapi.db.query(dislikeUid as any).findOne({
      where: {
        user: user.id,
        episodio: episodio.id,
      } as any,
    });

    if (existingDislike) {
      await strapi.db.query(dislikeUid as any).delete({
        where: { id: existingDislike.id },
      });
    }

    let liked = false;

    if (existingLike) {
      await strapi.db.query(likeUid).delete({
        where: { id: existingLike.id },
      });
    } else {
      // Cria a relação forçando o publishedAt para pular o estado de rascunho
      await strapi.db.query(likeUid).create({
        data: {
          user: user.id,
          episodio: episodio.id,
          publishedAt: new Date(),
        },
      });

      liked = true;
    }

    const likesCount = await strapi.db.query(likeUid).count({
      where: {
        episodio: episodio.id,
        publishedAt: {
          $notNull: true,
        },
      },
    });

    const dislikesCount = await strapi.db.query(dislikeUid as any).count({
      where: {
        episodio: episodio.id,
        publishedAt: {
          $notNull: true,
        },
      } as any,
    });

    return {
      liked,
      likes: likesCount,
      disliked: false,
      dislikes: dislikesCount,
    };
  },

  async toggleDislike(ctx) {
    const user = ctx.state.user;
    const { id } = ctx.params;
    const likeUid = 'api::like.like';
    const dislikeUid = 'api::dislike.dislike';

    if (!strapi.contentTypes[dislikeUid]) {
      return ctx.badRequest('O modelo de dislike ainda não foi criado ou compilado no Strapi.');
    }

    if (!user) {
      return ctx.unauthorized('Você precisa estar logado para descurtir.');
    }

    const parsedId = Number(id);

    const episodio = await strapi.db.query('api::episodio.episodio').findOne({
      where: {
        $or: [{ id: isNaN(parsedId) ? -1 : parsedId }, { documentId: id }],
        publishedAt: {
          $notNull: true,
        },
      },
    });

    if (!episodio) {
      return ctx.notFound('Episódio não encontrado ou ainda não publicado.');
    }

    const existingLike = await strapi.db.query(likeUid).findOne({
      where: {
        user: user.id,
        episodio: episodio.id,
      },
    });

    const existingDislike = await strapi.db.query(dislikeUid as any).findOne({
      where: {
        user: user.id,
        episodio: episodio.id,
      } as any,
    });

    if (existingLike) {
      await strapi.db.query(likeUid).delete({
        where: { id: existingLike.id },
      });
    }

    let disliked = false;

    if (existingDislike) {
      await strapi.db.query(dislikeUid as any).delete({
        where: { id: existingDislike.id },
      });
    } else {
      await strapi.db.query(dislikeUid as any).create({
        data: {
          user: user.id,
          episodio: episodio.id,
          publishedAt: new Date(),
        } as any,
      });

      disliked = true;
    }

    const likesCount = await strapi.db.query(likeUid).count({
      where: {
        episodio: episodio.id,
        publishedAt: {
          $notNull: true,
        },
      },
    });

    const dislikesCount = await strapi.db.query(dislikeUid as any).count({
      where: {
        episodio: episodio.id,
        publishedAt: {
          $notNull: true,
        },
      } as any,
    });

    return {
      liked: false,
      likes: likesCount,
      disliked,
      dislikes: dislikesCount,
    };
  },

  async registerView(ctx) {
    const { id } = ctx.params;

    const rawIp = ctx.request.headers['x-forwarded-for'] || ctx.request.ip || '0.0.0.0';
    const ipString = Array.isArray(rawIp) ? rawIp[0] : rawIp.split(',')[0].trim();

    const lockKey = `${ipString}-${id}`;

    if (activeViewRequests.has(lockKey)) {
      return ctx.send({ message: 'Visualização já está sendo processada para este IP.' });
    }

    activeViewRequests.add(lockKey);

    try {
      const parsedId = Number(id);

      const episodio = await strapi.db.query('api::episodio.episodio').findOne({
        where: {
          $or: [{ id: isNaN(parsedId) ? -1 : parsedId }, { documentId: id }],
          publishedAt: {
            $notNull: true,
          },
        },
      });

      if (!episodio) {
        return ctx.notFound('Episódio não encontrado ou ainda não publicado.');
      }

      const viewExistente = await strapi.db.query('api::view.view').findOne({
        where: {
          ip: ipString,
          episodio: episodio.id,
        },
      });

      if (viewExistente) {
        return ctx.send({ message: 'Visualização já computada para este IP neste episódio.' });
      }

      // Se o view também tiver draftAndPublish ativado, passamos o publishedAt
      await strapi.db.query('api::view.view').create({
        data: {
          ip: ipString,
          episodio: episodio.id,
          publishedAt: new Date(),
        },
      });

      const viewsAtuais = episodio.visualizacoes ? Number(episodio.visualizacoes) : 0;

      await strapi.db.query('api::episodio.episodio').update({
        where: { id: episodio.id },
        data: {
          visualizacoes: viewsAtuais + 1,
        },
      });

      return ctx.send({ message: 'Visualização registrada com sucesso.' });
    } catch (err) {
      return ctx.throw(500, err);
    } finally {
      activeViewRequests.delete(lockKey);
    }
  },
}));
