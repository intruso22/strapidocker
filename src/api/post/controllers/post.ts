/**
 * post controller
 */

import { factories } from '@strapi/strapi';

/**
 * =========================================================
 * UIDs
 * =========================================================
 */

const POST_UID = 'api::post.post';

const POST_OPCAO_UID = 'api::post-opcao.post-opcao';

const POST_VOTO_UID = 'api::post-voto.post-voto';

const POST_LIKE_UID = 'api::post-like.post-like';

const POST_COMENTARIO_UID = 'api::post-comentario.post-comentario';

/**
 * =========================================================
 * TYPES
 * =========================================================
 */

type TipoPost = 'normal' | 'enquete';

interface CriarPostBody {
  tipo?: TipoPost;
  conteudo?: string;
  opcoes?: string[];
  encerraEm?: string | null;
  permiteComentarios?: boolean;
}

interface VotarBody {
  opcaoDocumentId?: string;
}

interface EditarPostBody {
  conteudo?: string;
  permiteComentarios?: boolean;
  encerraEm?: string | null;
  encerrada?: boolean;
}

/**
 * =========================================================
 * HELPERS
 * =========================================================
 */

function numeroPositivo(valor: unknown, fallback: number) {
  const numero = Number(valor);

  if (!Number.isFinite(numero) || numero <= 0) {
    return fallback;
  }

  return Math.floor(numero);
}

function referenciaUsuario(usuario: any) {
  return usuario?.documentId ?? usuario?.id;
}

function filtroUsuario(usuario: any) {
  if (usuario?.documentId) {
    return {
      documentId: {
        $eq: usuario.documentId,
      },
    };
  }

  return {
    id: {
      $eq: usuario.id,
    },
  };
}

function mesmoUsuario(usuarioA: any, usuarioB: any) {
  if (!usuarioA || !usuarioB) {
    return false;
  }

  if (usuarioA.documentId && usuarioB.documentId) {
    return usuarioA.documentId === usuarioB.documentId;
  }

  return Number(usuarioA.id) === Number(usuarioB.id);
}

function formatarMedia(media: any) {
  if (!media) {
    return null;
  }

  if (typeof media === 'string') {
    return {
      url: media,
    };
  }

  return {
    id: media.id ?? null,

    documentId: media.documentId ?? null,

    name: media.name ?? null,

    alternativeText: media.alternativeText ?? null,

    width: media.width ?? null,

    height: media.height ?? null,

    url: media.url ?? null,

    formats: media.formats ?? null,
  };
}

function formatarAutor(autor: any) {
  if (!autor) {
    return null;
  }

  return {
    id: autor.id ?? null,

    documentId: autor.documentId ?? null,

    username: autor.username ?? null,

    nome: autor.nome ?? null,

    avatar: autor.avatar ?? null,
  };
}

function enqueteEstaEncerrada(post: any) {
  if (post?.encerrada) {
    return true;
  }

  if (!post?.encerraEm) {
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
 * RESULTADO DA ENQUETE
 * =========================================================
 */

async function calcularResultadoEnquete(strapi: any, post: any, usuarioLogado: any = null) {
  const totalVotos = await strapi.documents(POST_VOTO_UID).count({
    filters: {
      post: {
        documentId: {
          $eq: post.documentId,
        },
      },
    } as any,
  });

  let opcaoVotadaDocumentId: string | null = null;

  if (usuarioLogado) {
    const votoUsuario = (await strapi.documents(POST_VOTO_UID).findFirst({
      filters: {
        post: {
          documentId: {
            $eq: post.documentId,
          },
        },

        usuario: filtroUsuario(usuarioLogado),
      } as any,

      populate: {
        opcao: {
          fields: ['texto', 'ordem'],
        },
      } as any,
    })) as any;

    opcaoVotadaDocumentId = votoUsuario?.opcao?.documentId ?? null;
  }

  const opcoesOrdenadas = Array.isArray(post?.opcoes)
    ? [...post.opcoes].sort((a: any, b: any) => (a.ordem ?? 0) - (b.ordem ?? 0))
    : [];

  const opcoes = await Promise.all(
    opcoesOrdenadas.map(async (opcao: any) => {
      const votos = await strapi.documents(POST_VOTO_UID).count({
        filters: {
          post: {
            documentId: {
              $eq: post.documentId,
            },
          },

          opcao: {
            documentId: {
              $eq: opcao.documentId,
            },
          },
        } as any,
      });

      const percentual = totalVotos > 0 ? Math.round((votos / totalVotos) * 100) : 0;

      return {
        id: opcao.id,

        documentId: opcao.documentId,

        texto: opcao.texto,

        ordem: opcao.ordem,

        votos,

        percentual,

        usuarioVotou: opcaoVotadaDocumentId === opcao.documentId,
      };
    }),
  );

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
  POST_UID,

  ({ strapi }) => ({
    /**
     * =====================================================
     * CRIAR POST
     * =====================================================
     */

    async criar(ctx) {
      const usuario = ctx.state.user;

      if (!usuario) {
        return ctx.unauthorized('Você precisa estar autenticado para criar uma publicação.');
      }

      const body = (ctx.request.body || {}) as CriarPostBody;

      const { tipo, conteudo, opcoes, encerraEm, permiteComentarios } = body;

      if (!tipo) {
        return ctx.badRequest('O tipo da publicação é obrigatório.');
      }

      if (tipo !== 'normal' && tipo !== 'enquete') {
        return ctx.badRequest('Tipo de publicação inválido.');
      }

      if (!conteudo || typeof conteudo !== 'string' || !conteudo.trim()) {
        return ctx.badRequest('O conteúdo da publicação é obrigatório.');
      }

      const conteudoLimpo = conteudo.trim();

      if (conteudoLimpo.length > 1000) {
        return ctx.badRequest('O conteúdo pode ter no máximo 1000 caracteres.');
      }

      /**
       * ===================================================
       * NORMAL
       * ===================================================
       */

      if (tipo === 'normal') {
        if (Array.isArray(opcoes) && opcoes.length > 0) {
          return ctx.badRequest('Uma publicação normal não pode possuir opções.');
        }

        try {
          const criado = (await strapi.documents(POST_UID).create({
            data: {
              tipo: 'normal',

              conteudo: conteudoLimpo,

              autor: referenciaUsuario(usuario),

              publicado: true,

              editado: false,

              fixado: false,

              permiteComentarios: typeof permiteComentarios === 'boolean' ? permiteComentarios : true,

              encerrada: false,

              encerraEm: null,
            } as any,
          })) as any;

          const post = (await strapi.documents(POST_UID).findOne({
            documentId: criado.documentId,

            populate: {
              autor: true,

              imagem: true,
            } as any,
          })) as any;

          ctx.status = 201;

          ctx.body = {
            data: {
              ...post,

              autor: formatarAutor(post?.autor),

              imagem: formatarMedia(post?.imagem),

              totalLikes: 0,

              totalComentarios: 0,

              totalVotos: 0,

              usuarioCurtiu: false,

              opcoes: [],
            },
          };

          return;
        } catch (error) {
          strapi.log.error('Erro ao criar post:', error);

          return ctx.internalServerError('Não foi possível criar a publicação.');
        }
      }

      /**
       * ===================================================
       * ENQUETE
       * ===================================================
       */

      if (!Array.isArray(opcoes)) {
        return ctx.badRequest('As opções da enquete são obrigatórias.');
      }

      const opcoesLimpas = opcoes
        .filter((opcao): opcao is string => typeof opcao === 'string')
        .map((opcao) => opcao.trim())
        .filter(Boolean);

      if (opcoesLimpas.length < 2) {
        return ctx.badRequest('A enquete precisa ter pelo menos 2 opções.');
      }

      if (opcoesLimpas.length > 6) {
        return ctx.badRequest('A enquete pode ter no máximo 6 opções.');
      }

      if (opcoesLimpas.some((opcao) => opcao.length > 100)) {
        return ctx.badRequest('Cada opção pode ter no máximo 100 caracteres.');
      }

      const normalizadas = opcoesLimpas.map((opcao) => opcao.toLocaleLowerCase('pt-BR').trim());

      if (new Set(normalizadas).size !== opcoesLimpas.length) {
        return ctx.badRequest('A enquete possui opções repetidas.');
      }

      let dataEncerramento: string | null = null;

      if (encerraEm) {
        const data = new Date(encerraEm);

        if (Number.isNaN(data.getTime())) {
          return ctx.badRequest('A data de encerramento é inválida.');
        }

        if (data.getTime() <= Date.now()) {
          return ctx.badRequest('A data de encerramento deve estar no futuro.');
        }

        dataEncerramento = data.toISOString();
      }

      let postCriado: any = null;

      const opcoesCriadas: any[] = [];

      try {
        postCriado = (await strapi.documents(POST_UID).create({
          data: {
            tipo: 'enquete',

            conteudo: conteudoLimpo,

            autor: referenciaUsuario(usuario),

            publicado: true,

            editado: false,

            fixado: false,

            permiteComentarios: typeof permiteComentarios === 'boolean' ? permiteComentarios : true,

            encerrada: false,

            encerraEm: dataEncerramento,
          } as any,
        })) as any;

        for (let indice = 0; indice < opcoesLimpas.length; indice++) {
          const opcao = (await strapi.documents(POST_OPCAO_UID).create({
            data: {
              texto: opcoesLimpas[indice],

              ordem: indice + 1,

              post: postCriado.documentId,
            } as any,
          })) as any;

          opcoesCriadas.push(opcao);
        }

        const completo = (await strapi.documents(POST_UID).findOne({
          documentId: postCriado.documentId,

          populate: {
            autor: true,

            imagem: true,

            opcoes: {
              fields: ['texto', 'ordem'],
            },
          } as any,
        })) as any;

        if (Array.isArray(completo?.opcoes)) {
          completo.opcoes.sort((a: any, b: any) => (a.ordem ?? 0) - (b.ordem ?? 0));
        }

        ctx.status = 201;

        ctx.body = {
          data: {
            ...completo,

            autor: formatarAutor(completo?.autor),

            imagem: formatarMedia(completo?.imagem),

            totalLikes: 0,

            totalComentarios: 0,

            totalVotos: 0,

            usuarioCurtiu: false,

            opcoes: (completo?.opcoes ?? []).map((opcao: any) => ({
              ...opcao,

              votos: 0,

              percentual: 0,

              usuarioVotou: false,
            })),
          },
        };

        return;
      } catch (error) {
        strapi.log.error('Erro ao criar enquete:', error);

        for (const opcao of opcoesCriadas) {
          try {
            await strapi.documents(POST_OPCAO_UID).delete({
              documentId: opcao.documentId,
            });
          } catch {}
        }

        if (postCriado?.documentId) {
          try {
            await strapi.documents(POST_UID).delete({
              documentId: postCriado.documentId,
            });
          } catch {}
        }

        return ctx.internalServerError('Não foi possível criar a enquete.');
      }
    },

    /**
     * =====================================================
     * PERFIL
     * =====================================================
     */

    async perfil(ctx) {
      try {
        const { usuarioDocumentId } = ctx.params;

        if (!usuarioDocumentId || typeof usuarioDocumentId !== 'string') {
          return ctx.badRequest('O usuário do perfil é obrigatório.');
        }

        const usuarioLogado = ctx.state.user ?? null;

        const page = numeroPositivo(ctx.query.page, 1);

        const pageSize = Math.min(numeroPositivo(ctx.query.pageSize, 10), 30);

        const start = (page - 1) * pageSize;

        const filtros = {
          publicado: {
            $eq: true,
          },

          autor: {
            documentId: {
              $eq: usuarioDocumentId,
            },
          },
        };

        const [resultado, totalPosts] = await Promise.all([
          strapi.documents(POST_UID).findMany({
            filters: filtros as any,

            sort: [
              {
                fixado: 'desc',
              },

              {
                createdAt: 'desc',
              },
            ] as any,

            start,

            limit: pageSize,

            populate: {
              autor: true,

              imagem: true,

              opcoes: {
                fields: ['texto', 'ordem'],
              },
            } as any,
          }),

          strapi.documents(POST_UID).count({
            filters: filtros as any,
          }),
        ]);

        const posts = resultado as any[];

        const data = await Promise.all(
          posts.map(async (post: any) => {
            const totalLikes = await strapi.documents(POST_LIKE_UID).count({
              filters: {
                post: {
                  documentId: {
                    $eq: post.documentId,
                  },
                },
              } as any,
            });

            const totalComentarios = await strapi.documents(POST_COMENTARIO_UID).count({
              filters: {
                post: {
                  documentId: {
                    $eq: post.documentId,
                  },
                },

                deletado: {
                  $eq: false,
                },
              } as any,
            });

            let usuarioCurtiu = false;

            if (usuarioLogado) {
              usuarioCurtiu =
                (await strapi.documents(POST_LIKE_UID).count({
                  filters: {
                    post: {
                      documentId: {
                        $eq: post.documentId,
                      },
                    },

                    usuario: filtroUsuario(usuarioLogado),
                  } as any,
                })) > 0;
            }

            let totalVotos = 0;

            let opcoes: any[] = [];

            if (post.tipo === 'enquete') {
              const resultadoEnquete = await calcularResultadoEnquete(strapi, post, usuarioLogado);

              totalVotos = resultadoEnquete.totalVotos;

              opcoes = resultadoEnquete.opcoes;
            }

            return {
              id: post.id,

              documentId: post.documentId,

              tipo: post.tipo,

              conteudo: post.conteudo,

              imagem: formatarMedia(post.imagem),

              autor: formatarAutor(post.autor),

              publicado: post.publicado,

              editado: post.editado,

              fixado: post.fixado,

              permiteComentarios: post.permiteComentarios,

              encerrada: enqueteEstaEncerrada(post),

              encerraEm: post.encerraEm ?? null,

              totalLikes,

              totalComentarios,

              usuarioCurtiu,

              totalVotos,

              opcoes,

              createdAt: post.createdAt,

              updatedAt: post.updatedAt,
            };
          }),
        );

        ctx.body = {
          data,

          meta: {
            pagination: {
              page,

              pageSize,

              pageCount: totalPosts > 0 ? Math.ceil(totalPosts / pageSize) : 0,

              total: totalPosts,
            },
          },
        };

        return;
      } catch (error) {
        strapi.log.error('Erro ao buscar posts:', error);

        return ctx.internalServerError('Não foi possível carregar as publicações.');
      }
    },

    /**
     * =====================================================
     * LIKE
     * =====================================================
     */

    async like(ctx) {
      const usuario = ctx.state.user;

      if (!usuario) {
        return ctx.unauthorized('Você precisa estar autenticado para curtir.');
      }

      const { documentId } = ctx.params;

      try {
        const post = (await strapi.documents(POST_UID).findOne({
          documentId,
        })) as any;

        if (!post || !post.publicado) {
          return ctx.notFound('Publicação não encontrada.');
        }

        const existentes = (await strapi.documents(POST_LIKE_UID).findMany({
          filters: {
            post: {
              documentId: {
                $eq: documentId,
              },
            },

            usuario: filtroUsuario(usuario),
          } as any,
        })) as any[];

        let usuarioCurtiu = false;

        if (existentes.length > 0) {
          await Promise.all(
            existentes.map((like: any) =>
              strapi.documents(POST_LIKE_UID).delete({
                documentId: like.documentId,
              }),
            ),
          );
        } else {
          await strapi.documents(POST_LIKE_UID).create({
            data: {
              usuario: referenciaUsuario(usuario),

              post: documentId,
            } as any,
          });

          usuarioCurtiu = true;
        }

        const totalLikes = await strapi.documents(POST_LIKE_UID).count({
          filters: {
            post: {
              documentId: {
                $eq: documentId,
              },
            },
          } as any,
        });

        ctx.body = {
          data: {
            documentId,

            usuarioCurtiu,

            totalLikes,
          },
        };

        return;
      } catch (error) {
        strapi.log.error('Erro no like:', error);

        return ctx.internalServerError('Não foi possível alterar a curtida.');
      }
    },

    /**
     * =====================================================
     * VOTAR
     * =====================================================
     */

    async votar(ctx) {
      const usuario = ctx.state.user;

      if (!usuario) {
        return ctx.unauthorized('Você precisa estar autenticado para votar.');
      }

      const { documentId } = ctx.params;

      const { opcaoDocumentId } = (ctx.request.body || {}) as VotarBody;

      if (!opcaoDocumentId) {
        return ctx.badRequest('A opção é obrigatória.');
      }

      try {
        const post = (await strapi.documents(POST_UID).findOne({
          documentId,

          populate: {
            opcoes: {
              fields: ['texto', 'ordem'],
            },
          } as any,
        })) as any;

        if (!post || !post.publicado) {
          return ctx.notFound('Publicação não encontrada.');
        }

        if (post.tipo !== 'enquete') {
          return ctx.badRequest('Esta publicação não é uma enquete.');
        }

        if (enqueteEstaEncerrada(post)) {
          return ctx.badRequest('Esta enquete já foi encerrada.');
        }

        const opcao = (await strapi.documents(POST_OPCAO_UID).findOne({
          documentId: opcaoDocumentId,

          populate: {
            post: {
              fields: ['documentId'],
            },
          } as any,
        })) as any;

        if (!opcao) {
          return ctx.notFound('Opção não encontrada.');
        }

        if (opcao?.post?.documentId !== documentId) {
          return ctx.badRequest('Esta opção não pertence à enquete.');
        }

        const existentes = (await strapi.documents(POST_VOTO_UID).findMany({
          filters: {
            post: {
              documentId: {
                $eq: documentId,
              },
            },

            usuario: filtroUsuario(usuario),
          } as any,

          populate: {
            opcao: true,
          } as any,
        })) as any[];

        let votoAnterior: string | null = null;

        let votoAlterado = false;

        if (existentes.length === 0) {
          await strapi.documents(POST_VOTO_UID).create({
            data: {
              usuario: referenciaUsuario(usuario),

              post: documentId,

              opcao: opcaoDocumentId,
            } as any,
          });

          votoAlterado = true;
        } else {
          const principal = existentes[0];

          votoAnterior = principal?.opcao?.documentId ?? null;

          if (votoAnterior !== opcaoDocumentId) {
            await strapi.documents(POST_VOTO_UID).update({
              documentId: principal.documentId,

              data: {
                opcao: opcaoDocumentId,
              } as any,
            });

            votoAlterado = true;
          }

          for (const duplicado of existentes.slice(1)) {
            await strapi.documents(POST_VOTO_UID).delete({
              documentId: duplicado.documentId,
            });
          }
        }

        const atualizado = (await strapi.documents(POST_UID).findOne({
          documentId,

          populate: {
            opcoes: true,
          } as any,
        })) as any;

        const resultado = await calcularResultadoEnquete(strapi, atualizado, usuario);

        ctx.body = {
          data: {
            documentId,

            votoAnteriorDocumentId: votoAnterior,

            votoAlterado,

            ...resultado,

            encerrada: enqueteEstaEncerrada(atualizado),

            encerraEm: atualizado?.encerraEm ?? null,
          },
        };

        return;
      } catch (error) {
        strapi.log.error('Erro ao votar:', error);

        return ctx.internalServerError('Não foi possível registrar o voto.');
      }
    },

    /**
     * =====================================================
     * EDITAR POST
     * =====================================================
     *
     * PUT /api/posts/:documentId/editar
     */

    async editar(ctx) {
      const usuario = ctx.state.user;

      if (!usuario) {
        return ctx.unauthorized('Você precisa estar autenticado para editar uma publicação.');
      }

      const { documentId } = ctx.params;

      const body = (ctx.request.body || {}) as EditarPostBody;

      try {
        const post = (await strapi.documents(POST_UID).findOne({
          documentId,

          populate: {
            autor: true,

            imagem: true,

            opcoes: true,
          } as any,
        })) as any;

        if (!post) {
          return ctx.notFound('Publicação não encontrada.');
        }

        /**
         * Somente o autor.
         */
        if (!mesmoUsuario(usuario, post.autor)) {
          return ctx.forbidden('Você não pode editar esta publicação.');
        }

        const data: Record<string, any> = {};

        /**
         * =================================================
         * CONTEÚDO
         * =================================================
         */

        if (body.conteudo !== undefined) {
          if (typeof body.conteudo !== 'string' || !body.conteudo.trim()) {
            return ctx.badRequest('O conteúdo não pode estar vazio.');
          }

          const conteudo = body.conteudo.trim();

          if (conteudo.length > 1000) {
            return ctx.badRequest('O conteúdo pode ter no máximo 1000 caracteres.');
          }

          data.conteudo = conteudo;
        }

        /**
         * =================================================
         * COMENTÁRIOS
         * =================================================
         */

        if (typeof body.permiteComentarios === 'boolean') {
          data.permiteComentarios = body.permiteComentarios;
        }

        /**
         * =================================================
         * ENQUETE
         * =================================================
         */

        if (post.tipo === 'enquete') {
          /**
           * Data de encerramento.
           */
          if (body.encerraEm !== undefined) {
            if (body.encerraEm === null) {
              if (post.encerrada) {
                return ctx.badRequest('Uma enquete encerrada não pode ter o prazo removido.');
              }

              data.encerraEm = null;
            } else {
              const dataNova = new Date(body.encerraEm);

              if (Number.isNaN(dataNova.getTime())) {
                return ctx.badRequest('A data de encerramento é inválida.');
              }

              if (dataNova.getTime() <= Date.now()) {
                return ctx.badRequest('A data de encerramento precisa estar no futuro.');
              }

              if (post.encerrada) {
                return ctx.badRequest('Uma enquete encerrada não pode ter seu prazo alterado.');
              }

              data.encerraEm = dataNova.toISOString();
            }
          }

          /**
           * Permite encerrar manualmente.
           *
           * Não permitimos:
           *
           * encerrada: false
           *
           * para reabrir uma enquete.
           */
          if (body.encerrada === true) {
            data.encerrada = true;
          }

          if (body.encerrada === false && post.encerrada) {
            return ctx.badRequest('Uma enquete encerrada não pode ser reaberta.');
          }
        } else if (body.encerraEm !== undefined || body.encerrada !== undefined) {

        /**
         * Post normal não usa esses campos.
         */
          return ctx.badRequest('Campos de encerramento só podem ser usados em enquetes.');
        }

        /**
         * Se nenhum campo válido veio.
         */
        if (Object.keys(data).length === 0) {
          return ctx.badRequest('Nenhuma alteração válida foi enviada.');
        }

        /**
         * Qualquer alteração feita pelo autor
         * marca como editado.
         */
        data.editado = true;

        await strapi.documents(POST_UID).update({
          documentId,

          data: data as any,
        });

        const atualizado = (await strapi.documents(POST_UID).findOne({
          documentId,

          populate: {
            autor: true,

            imagem: true,

            opcoes: {
              fields: ['texto', 'ordem'],
            },
          } as any,
        })) as any;

        let totalVotos = 0;

        let opcoes: any[] = [];

        if (atualizado?.tipo === 'enquete') {
          const resultado = await calcularResultadoEnquete(strapi, atualizado, usuario);

          totalVotos = resultado.totalVotos;

          opcoes = resultado.opcoes;
        }

        ctx.body = {
          data: {
            id: atualizado.id,

            documentId: atualizado.documentId,

            tipo: atualizado.tipo,

            conteudo: atualizado.conteudo,

            autor: formatarAutor(atualizado.autor),

            imagem: formatarMedia(atualizado.imagem),

            publicado: atualizado.publicado,

            editado: atualizado.editado,

            fixado: atualizado.fixado,

            permiteComentarios: atualizado.permiteComentarios,

            encerrada: enqueteEstaEncerrada(atualizado),

            encerraEm: atualizado.encerraEm ?? null,

            totalVotos,

            opcoes,

            createdAt: atualizado.createdAt,

            updatedAt: atualizado.updatedAt,
          },
        };

        return;
      } catch (error) {
        strapi.log.error('Erro ao editar publicação:', error);

        return ctx.internalServerError('Não foi possível editar a publicação.');
      }
    },

    /**
     * =====================================================
     * EXCLUIR POST
     * =====================================================
     *
     * DELETE /api/posts/:documentId/excluir
     */

    async excluir(ctx) {
      const usuario = ctx.state.user;

      if (!usuario) {
        return ctx.unauthorized('Você precisa estar autenticado para excluir uma publicação.');
      }

      const { documentId } = ctx.params;

      try {
        /**
         * =================================================
         * POST
         * =================================================
         */

        const post = (await strapi.documents(POST_UID).findOne({
          documentId,

          populate: {
            autor: true,
          } as any,
        })) as any;

        if (!post) {
          return ctx.notFound('Publicação não encontrada.');
        }

        if (!mesmoUsuario(usuario, post.autor)) {
          return ctx.forbidden('Você não pode excluir esta publicação.');
        }

        /**
         * =================================================
         * BUSCA DADOS DEPENDENTES
         * =================================================
         */

        const [votosResultado, likesResultado, comentariosResultado, opcoesResultado] = await Promise.all([
          strapi.documents(POST_VOTO_UID).findMany({
            filters: {
              post: {
                documentId: {
                  $eq: documentId,
                },
              },
            } as any,

            limit: 10000,
          }),

          strapi.documents(POST_LIKE_UID).findMany({
            filters: {
              post: {
                documentId: {
                  $eq: documentId,
                },
              },
            } as any,

            limit: 10000,
          }),

          strapi.documents(POST_COMENTARIO_UID).findMany({
            filters: {
              post: {
                documentId: {
                  $eq: documentId,
                },
              },
            } as any,

            limit: 10000,
          }),

          strapi.documents(POST_OPCAO_UID).findMany({
            filters: {
              post: {
                documentId: {
                  $eq: documentId,
                },
              },
            } as any,

            limit: 1000,
          }),
        ]);

        const votos = votosResultado as any[];

        const likes = likesResultado as any[];

        const comentarios = comentariosResultado as any[];

        const opcoes = opcoesResultado as any[];

        /**
         * =================================================
         * 1. REMOVE VOTOS
         * =================================================
         */

        for (const voto of votos) {
          await strapi.documents(POST_VOTO_UID).delete({
            documentId: voto.documentId,
          });
        }

        /**
         * =================================================
         * 2. REMOVE LIKES
         * =================================================
         */

        for (const like of likes) {
          await strapi.documents(POST_LIKE_UID).delete({
            documentId: like.documentId,
          });
        }

        /**
         * =================================================
         * 3. REMOVE COMENTÁRIOS
         * =================================================
         *
         * Como todos possuem relação
         * direta com o Post, podemos
         * removê-los sem depender da
         * relação parent.
         */

        for (const comentario of comentarios) {
          await strapi.documents(POST_COMENTARIO_UID).delete({
            documentId: comentario.documentId,
          });
        }

        /**
         * =================================================
         * 4. REMOVE OPÇÕES
         * =================================================
         */

        for (const opcao of opcoes) {
          await strapi.documents(POST_OPCAO_UID).delete({
            documentId: opcao.documentId,
          });
        }

        /**
         * =================================================
         * 5. REMOVE O POST
         * =================================================
         */

        await strapi.documents(POST_UID).delete({
          documentId,
        });

        /**
         * Não apagamos a imagem da
         * Media Library.
         *
         * Ela pode estar sendo usada
         * em outro lugar.
         */

        ctx.body = {
          data: {
            documentId,

            excluido: true,

            removidos: {
              votos: votos.length,

              likes: likes.length,

              comentarios: comentarios.length,

              opcoes: opcoes.length,
            },
          },
        };

        return;
      } catch (error) {
        strapi.log.error('Erro ao excluir publicação:', error);

        return ctx.internalServerError('Não foi possível excluir a publicação.');
      }
    },
  }),
);
