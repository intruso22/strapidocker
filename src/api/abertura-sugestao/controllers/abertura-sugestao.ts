import { factories } from '@strapi/strapi';

const ABERTURA_UID = 'api::abertura-sugestao.abertura-sugestao';

const EPISODIO_UID = 'api::episodio.episodio';

type UsuarioAutenticado = {
  id: number;
};

type ObjetoDesconhecido = Record<string, unknown>;

type CorpoSugestao = {
  episodioDocumentId: string;
  inicio: number;
  fim: number;
  observacao: string | null;
};

type ResultadoValidacao =
  | {
      valido: true;
      dados: CorpoSugestao;
    }
  | {
      valido: false;
      erro: string;
    };

function ehObjeto(valor: unknown): valor is ObjetoDesconhecido {
  return typeof valor === 'object' && valor !== null;
}

function converterNumero(valor: unknown): number | null {
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return valor;
  }

  if (typeof valor === 'string' && valor.trim() !== '') {
    const numero = Number(valor);

    if (Number.isFinite(numero)) {
      return numero;
    }
  }

  return null;
}

function extrairDocumentId(valor: unknown): string | null {
  if (!valor) {
    return null;
  }

  if (Array.isArray(valor)) {
    if (valor.length === 0) {
      return null;
    }

    return extrairDocumentId(valor[0]);
  }

  if (!ehObjeto(valor)) {
    return null;
  }

  if (typeof valor.documentId === 'string' && valor.documentId) {
    return valor.documentId;
  }

  if ('data' in valor) {
    return extrairDocumentId(valor.data);
  }

  return null;
}

function extrairIdRelacao(valor: unknown): number | null {
  if (!valor) {
    return null;
  }

  if (Array.isArray(valor)) {
    if (valor.length === 0) {
      return null;
    }

    return extrairIdRelacao(valor[0]);
  }

  if (!ehObjeto(valor)) {
    return null;
  }

  if (typeof valor.id === 'number' && Number.isFinite(valor.id)) {
    return valor.id;
  }

  if (typeof valor.id === 'string') {
    const numero = Number(valor.id);

    if (Number.isFinite(numero)) {
      return numero;
    }
  }

  if ('data' in valor) {
    return extrairIdRelacao(valor.data);
  }

  return null;
}

function validarCorpoSugestao(valor: unknown): ResultadoValidacao {
  if (!ehObjeto(valor)) {
    return {
      valido: false,
      erro: 'Corpo da requisição inválido.',
    };
  }

  const episodioDocumentId = typeof valor.episodioDocumentId === 'string' ? valor.episodioDocumentId.trim() : '';

  if (!episodioDocumentId) {
    return {
      valido: false,
      erro: 'episodioDocumentId é obrigatório.',
    };
  }

  const inicio = converterNumero(valor.inicio);

  const fim = converterNumero(valor.fim);

  if (inicio === null || !Number.isInteger(inicio) || inicio < 0) {
    return {
      valido: false,
      erro: 'O início da abertura é inválido.',
    };
  }

  if (fim === null || !Number.isInteger(fim) || fim < 1) {
    return {
      valido: false,
      erro: 'O fim da abertura é inválido.',
    };
  }

  if (fim <= inicio) {
    return {
      valido: false,
      erro: 'O fim precisa ser maior que o início.',
    };
  }

  let observacao: string | null = null;

  if (typeof valor.observacao === 'string') {
    const texto = valor.observacao.trim();

    observacao = texto || null;
  }

  return {
    valido: true,

    dados: {
      episodioDocumentId,
      inicio,
      fim,
      observacao,
    },
  };
}

export default factories.createCoreController(ABERTURA_UID, ({ strapi }) => ({
  /*
   * =====================================================
   * MINHA PENDENTE
   * =====================================================
   */

  async minhaPendente(ctx) {
    const usuario = ctx.state.user as UsuarioAutenticado | undefined;

    if (!usuario?.id) {
      return ctx.unauthorized('Você precisa estar autenticado.');
    }

    const parametro = ctx.params.episodioDocumentId;

    const episodioDocumentId = typeof parametro === 'string' ? parametro.trim() : '';

    if (!episodioDocumentId) {
      return ctx.badRequest('episodioDocumentId é obrigatório.');
    }

    /*
     * Buscamos todas as pendentes desse episódio
     * e conferimos o autor manualmente.
     *
     * Esse é o formato que evita problemas
     * com filtro profundo no users-permissions.
     */

    const pendentes = await strapi.documents(ABERTURA_UID).findMany({
      filters: {
        estado: {
          $eq: 'pendente',
        },

        episodio: {
          documentId: {
            $eq: episodioDocumentId,
          },
        },
      },

      populate: {
        autor: true,
      },
    });

    const sugestaoPendente = pendentes.find((item) => {
      const desconhecido: unknown = item;

      if (!ehObjeto(desconhecido)) {
        return false;
      }

      const autorId = extrairIdRelacao(desconhecido.autor);

      return autorId === usuario.id;
    });

    if (!sugestaoPendente) {
      ctx.body = {
        temPendente: false,
      };

      return;
    }

    ctx.body = {
      temPendente: true,

      sugestao: {
        id: sugestaoPendente.id,

        documentId: sugestaoPendente.documentId,

        inicio: sugestaoPendente.inicio,

        fim: sugestaoPendente.fim,

        observacao: sugestaoPendente.observacao,

        estado: sugestaoPendente.estado,

        createdAt: sugestaoPendente.createdAt,
      },
    };
  },

  /*
   * =====================================================
   * CRIAR SUGESTÃO
   * =====================================================
   */

  async sugerir(ctx) {
    const usuario = ctx.state.user as UsuarioAutenticado | undefined;

    if (!usuario?.id) {
      return ctx.unauthorized('Você precisa estar autenticado.');
    }

    const validacao = validarCorpoSugestao(ctx.request.body);

    if (validacao.valido === false) {
      return ctx.badRequest(validacao.erro);
    }

    const { episodioDocumentId, inicio, fim, observacao } = validacao.dados;

    /*
     * ===================================================
     * BUSCAR EPISÓDIO + ANIME
     * ===================================================
     */

    const episodio = await strapi.documents(EPISODIO_UID).findOne({
      documentId: episodioDocumentId,

      populate: {
        anime: true,
      },
    });

    if (!episodio) {
      return ctx.notFound('Episódio não encontrado.');
    }

    const episodioDesconhecido: unknown = episodio;

    if (!ehObjeto(episodioDesconhecido)) {
      return ctx.internalServerError('Não foi possível interpretar o episódio.');
    }

    const animeDocumentId = extrairDocumentId(episodioDesconhecido.anime);

    if (!animeDocumentId) {
      return ctx.badRequest('Este episódio não possui um anime relacionado.');
    }

    /*
     * ===================================================
     * VERIFICAR PENDENTE DO MESMO USUÁRIO
     * ===================================================
     */

    const pendentes = await strapi.documents(ABERTURA_UID).findMany({
      filters: {
        estado: {
          $eq: 'pendente',
        },

        episodio: {
          documentId: {
            $eq: episodioDocumentId,
          },
        },
      },

      populate: {
        autor: true,
      },
    });

    const pendenteDoUsuario = pendentes.find((item) => {
      const desconhecido: unknown = item;

      if (!ehObjeto(desconhecido)) {
        return false;
      }

      const autorId = extrairIdRelacao(desconhecido.autor);

      return autorId === usuario.id;
    });

    if (pendenteDoUsuario) {
      ctx.status = 409;

      ctx.body = {
        error: {
          status: 409,

          name: 'PendingSuggestionExists',

          message: 'Você já possui uma solicitação pendente em análise para este episódio.',
        },
      };

      return;
    }

    /*
     * ===================================================
     * CRIAR
     * ===================================================
     */

    const sugestao = await strapi.documents(ABERTURA_UID).create({
      data: {
        inicio,

        fim,

        observacao,

        estado: 'pendente',

        autor: {
          id: usuario.id,
        },

        episodio: {
          documentId: episodioDocumentId,
        },

        anime: {
          documentId: animeDocumentId,
        },
      },
    });

    ctx.status = 201;

    ctx.body = {
      data: {
        id: sugestao.id,

        documentId: sugestao.documentId,

        inicio: sugestao.inicio,

        fim: sugestao.fim,

        observacao: sugestao.observacao,

        estado: sugestao.estado,

        createdAt: sugestao.createdAt,
      },
    };
  },

  /*
   * =====================================================
   * APROVAR / SUBSTITUIR
   * =====================================================
   *
   * POST /api/aberturas/aprovar/:documentId
   *
   * Regra:
   *
   * Um episódio só poderá manter UMA
   * AberturaSugestao aprovada.
   *
   * Se já existir uma aprovada, ela será
   * removida quando outra for aprovada.
   */

  async aprovar(ctx) {
    try {
      const parametro = ctx.params.documentId;

      const documentId = typeof parametro === 'string' ? parametro.trim() : '';

      if (!documentId) {
        return ctx.badRequest('documentId da solicitação é obrigatório.');
      }

      /*
       * =================================================
       * BUSCAR SOLICITAÇÃO SELECIONADA
       * =================================================
       */

      const solicitacao = await strapi.documents(ABERTURA_UID).findOne({
        documentId,

        populate: {
          episodio: true,
        },
      });

      if (!solicitacao) {
        return ctx.notFound('Solicitação não encontrada.');
      }

      const solicitacaoDesconhecida: unknown = solicitacao;

      if (!ehObjeto(solicitacaoDesconhecida)) {
        return ctx.internalServerError('Não foi possível interpretar a solicitação.');
      }

      /*
       * =================================================
       * IDENTIFICAR EPISÓDIO
       * =================================================
       */

      const episodioDocumentId = extrairDocumentId(solicitacaoDesconhecida.episodio);

      if (!episodioDocumentId) {
        return ctx.badRequest('A solicitação não possui um episódio vinculado.');
      }

      /*
       * =================================================
       * BUSCAR APROVADAS DESTE EPISÓDIO
       * =================================================
       */

      const aprovadas = await strapi.documents(ABERTURA_UID).findMany({
        filters: {
          estado: {
            $eq: 'aprovada',
          },

          episodio: {
            documentId: {
              $eq: episodioDocumentId,
            },
          },
        },
      });

      /*
       * Não incluímos a própria solicitação.
       */

      const anteriores = aprovadas.filter((item) => item.documentId !== documentId);

      /*
       * =================================================
       * APROVAR A NOVA PRIMEIRO
       * =================================================
       */

      const atualizada = await strapi.documents(ABERTURA_UID).update({
        documentId,

        data: {
          estado: 'aprovada',
        },
      });

      /*
       * =================================================
       * REMOVER APROVADAS ANTIGAS
       * =================================================
       */

      const removidas: string[] = [];

      for (const anterior of anteriores) {
        const anteriorDocumentId = anterior.documentId;

        if (!anteriorDocumentId || anteriorDocumentId === documentId) {
          continue;
        }

        await strapi.documents(ABERTURA_UID).delete({
          documentId: anteriorDocumentId,
        });

        removidas.push(anteriorDocumentId);
      }

      /*
       * =================================================
       * RESPOSTA
       * =================================================
       */

      ctx.status = 200;

      ctx.body = {
        data: {
          id: atualizada.id,

          documentId: atualizada.documentId,

          inicio: atualizada.inicio,

          fim: atualizada.fim,

          observacao: atualizada.observacao,

          estado: atualizada.estado,

          createdAt: atualizada.createdAt,

          updatedAt: atualizada.updatedAt,
        },

        substituidasCount: removidas.length,

        substituidas: removidas,
      };
    } catch (error: unknown) {
      strapi.log.error('[AberturaSugestao] Erro ao aprovar/substituir:', error);

      ctx.status = 500;

      ctx.body = {
        error: {
          status: 500,

          name: 'ApprovalError',

          message: error instanceof Error ? error.message : 'Erro interno ao aprovar a solicitação.',
        },
      };
    }
  },
}));
