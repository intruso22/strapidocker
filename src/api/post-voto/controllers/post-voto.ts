import { factories } from '@strapi/strapi';

/**
 * =========================================================
 * UIDs
 * =========================================================
 */

const POST_UID = 'api::post.post';

const POST_OPCAO_UID = 'api::post-opcao.post-opcao';

const POST_VOTO_UID = 'api::post-voto.post-voto';

/**
 * =========================================================
 * TYPES
 * =========================================================
 */

interface UsuarioAutenticado {
  id: number;

  documentId?: string | null;
}

interface ToggleVotoBody {
  opcaoDocumentId?: string;
}

interface PostBanco {
  id: number;

  documentId: string;

  tipo: 'normal' | 'enquete';

  publicado: boolean;

  encerrada: boolean;

  encerraEm?: string | null;
}

interface PostOpcaoBanco {
  id: number;

  documentId: string;

  texto: string;

  ordem: number;

  post?: {
    id?: number;

    documentId?: string;
  } | null;
}

interface PostVotoBanco {
  id: number;

  documentId: string;

  opcao?: {
    id?: number;

    documentId?: string;
  } | null;
}

interface OpcaoResultado {
  id: number;

  documentId: string;

  texto: string;

  ordem: number;

  votos: number;

  percentual: number;

  usuarioVotou: boolean;
}

/**
 * =========================================================
 * HELPERS
 * =========================================================
 */

function enqueteEstaEncerrada(post: PostBanco) {
  if (post.encerrada) {
    return true;
  }

  if (!post.encerraEm) {
    return false;
  }

  const horario = new Date(post.encerraEm).getTime();

  if (Number.isNaN(horario)) {
    return false;
  }

  return horario <= Date.now();
}

/**
 * =========================================================
 * RESULTADO
 * =========================================================
 */

async function calcularResultadoEnquete(post: PostBanco, usuario: UsuarioAutenticado) {
  const votosQuery = strapi.db.query(POST_VOTO_UID);

  const opcoesQuery = strapi.db.query(POST_OPCAO_UID);

  /**
   * Todos os votos da enquete.
   */

  const totalVotos = await votosQuery.count({
    where: {
      post: {
        id: post.id,
      },
    },
  });

  /**
   * Descobre se o usuário ainda possui
   * um voto nessa enquete.
   */

  const votoUsuarioRaw = await votosQuery.findOne({
    where: {
      post: {
        id: post.id,
      },

      usuario: {
        id: usuario.id,
      },
    },

    populate: {
      opcao: true,
    },
  });

  const votoUsuario = votoUsuarioRaw as unknown as PostVotoBanco | null;

  const opcaoVotadaDocumentId = votoUsuario?.opcao?.documentId ?? null;

  /**
   * Carrega todas as opções.
   */

  const opcoesRaw = await opcoesQuery.findMany({
    where: {
      post: {
        id: post.id,
      },
    },

    orderBy: {
      ordem: 'asc',
    },
  });

  const opcoesBanco = opcoesRaw as unknown as PostOpcaoBanco[];

  const opcoes: OpcaoResultado[] = [];

  for (const opcao of opcoesBanco) {
    const votos = await votosQuery.count({
      where: {
        post: {
          id: post.id,
        },

        opcao: {
          id: opcao.id,
        },
      },
    });

    const percentual = totalVotos > 0 ? Math.round((votos / totalVotos) * 100) : 0;

    opcoes.push({
      id: opcao.id,

      documentId: opcao.documentId,

      texto: opcao.texto,

      ordem: opcao.ordem,

      votos,

      percentual,

      usuarioVotou: opcaoVotadaDocumentId === opcao.documentId,
    });
  }

  return {
    totalVotos,

    opcaoVotadaDocumentId,

    opcoes,
  };
}

/**
 * =========================================================
 * CONTROLLER
 * =========================================================
 */

export default factories.createCoreController(
  POST_VOTO_UID,

  () => ({
    /**
     * =====================================================
     * TOGGLE DO VOTO
     * =====================================================
     *
     * POST
     *
     * /api/post-votos/toggle/:postDocumentId
     *
     * body:
     *
     * {
     *   opcaoDocumentId: "..."
     * }
     *
     * COMPORTAMENTO:
     *
     * sem voto -> A = cria
     * A -> B        = troca
     * A -> A        = remove
     */

    async toggle(ctx) {
      const usuario = ctx.state.user as UsuarioAutenticado | undefined;

      if (!usuario?.id) {
        return ctx.unauthorized('Você precisa estar autenticado para votar.');
      }

      const postDocumentId = typeof ctx.params.postDocumentId === 'string' ? ctx.params.postDocumentId.trim() : '';

      if (!postDocumentId) {
        return ctx.badRequest('A publicação é obrigatória.');
      }

      const body = (ctx.request.body ?? {}) as ToggleVotoBody;

      const opcaoDocumentId = typeof body.opcaoDocumentId === 'string' ? body.opcaoDocumentId.trim() : '';

      if (!opcaoDocumentId) {
        return ctx.badRequest('A opção é obrigatória.');
      }

      try {
        /**
         * =================================================
         * POST
         * =================================================
         */

        const postRaw = await strapi.db.query(POST_UID).findOne({
          where: {
            documentId: postDocumentId,
          },
        });

        const post = postRaw as unknown as PostBanco | null;

        if (!post || !post.publicado) {
          return ctx.notFound('Publicação não encontrada.');
        }

        if (post.tipo !== 'enquete') {
          return ctx.badRequest('Esta publicação não é uma enquete.');
        }

        if (enqueteEstaEncerrada(post)) {
          return ctx.badRequest('Esta enquete já foi encerrada.');
        }

        /**
         * =================================================
         * OPÇÃO
         * =================================================
         */

        const opcaoRaw = await strapi.db.query(POST_OPCAO_UID).findOne({
          where: {
            documentId: opcaoDocumentId,
          },

          populate: {
            post: true,
          },
        });

        const opcao = opcaoRaw as unknown as PostOpcaoBanco | null;

        if (!opcao) {
          return ctx.notFound('Opção não encontrada.');
        }

        const opcaoPertenceAoPost = opcao.post?.id === post.id || opcao.post?.documentId === post.documentId;

        if (!opcaoPertenceAoPost) {
          return ctx.badRequest('Esta opção não pertence à enquete.');
        }

        /**
         * =================================================
         * VOTOS EXISTENTES DO USUÁRIO
         * =================================================
         */

        const votosRaw = await strapi.db.query(POST_VOTO_UID).findMany({
          where: {
            post: {
              id: post.id,
            },

            usuario: {
              id: usuario.id,
            },
          },

          populate: {
            opcao: true,
          },
        });

        const existentes = votosRaw as unknown as PostVotoBanco[];

        let votoAnteriorDocumentId: string | null = null;

        let votoAlterado = false;

        /**
         * =================================================
         * NÃO VOTOU AINDA
         * =================================================
         */

        if (existentes.length === 0) {
          await strapi.db.query(POST_VOTO_UID).create({
            data: {
              usuario: usuario.id,

              post: post.id,

              opcao: opcao.id,
            },
          });

          votoAlterado = true;
        } else {
          const principal = existentes[0];

          votoAnteriorDocumentId = principal.opcao?.documentId ?? null;

          /**
           * ===============================================
           * CLICOU NA MESMA OPÇÃO
           * ===============================================
           *
           * Remove o voto.
           *
           * Se existirem votos duplicados antigos,
           * todos serão removidos também.
           */

          const clicouNaMesmaOpcao = existentes.some((voto) => voto.opcao?.documentId === opcaoDocumentId);

          if (clicouNaMesmaOpcao) {
            for (const voto of existentes) {
              await strapi.db.query(POST_VOTO_UID).delete({
                where: {
                  id: voto.id,
                },
              });
            }

            votoAlterado = true;
          } else {
            /**
             * =============================================
             * TROCOU DE OPÇÃO
             * =============================================
             */

            await strapi.db.query(POST_VOTO_UID).update({
              where: {
                id: principal.id,
              },

              data: {
                opcao: opcao.id,
              },
            });

            /**
             * Remove eventuais duplicados antigos.
             */

            for (const duplicado of existentes.slice(1)) {
              await strapi.db.query(POST_VOTO_UID).delete({
                where: {
                  id: duplicado.id,
                },
              });
            }

            votoAlterado = true;
          }
        }

        /**
         * =================================================
         * RESULTADO ATUALIZADO
         * =================================================
         */

        const resultado = await calcularResultadoEnquete(post, usuario);

        ctx.body = {
          data: {
            documentId: post.documentId,

            totalVotos: resultado.totalVotos,

            opcaoVotadaDocumentId: resultado.opcaoVotadaDocumentId,

            votoAnteriorDocumentId,

            votoAlterado,

            encerrada: enqueteEstaEncerrada(post),

            encerraEm: post.encerraEm ?? null,

            opcoes: resultado.opcoes,
          },
        };
      } catch (error: unknown) {
        strapi.log.error('Erro ao alternar voto da enquete:', error);

        return ctx.internalServerError('Não foi possível registrar o voto.');
      }
    },
  }),
);
