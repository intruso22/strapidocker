import type { Context } from 'koa';

const USER_UID = 'plugin::users-permissions.user' as const;

const POST_UID = 'api::post.post' as const;

const POST_COMENTARIO_UID = 'api::post-comentario.post-comentario' as const;

type ObjetoDesconhecido = Record<string, unknown>;

type PostComentarioContext = Context & {
  params: {
    postDocumentId?: string;

    comentarioDocumentId?: string;
  };

  request: Context['request'] & {
    body?: unknown;
  };

  state: Context['state'] & {
    user?: {
      id?: number;
    };
  };
};

/**
 * =========================================================
 * HELPERS
 * =========================================================
 */

function ehObjeto(valor: unknown): valor is ObjetoDesconhecido {
  return typeof valor === 'object' && valor !== null;
}

function obterString(valor: unknown) {
  return typeof valor === 'string' ? valor : '';
}

function obterNumero(valor: unknown) {
  if (typeof valor === 'number' && Number.isFinite(valor)) {
    return valor;
  }

  if (typeof valor === 'string' && valor.trim() !== '') {
    const numero = Number(valor);

    if (Number.isFinite(numero)) {
      return numero;
    }
  }

  return 0;
}

function obterBooleano(valor: unknown, fallback = false) {
  return typeof valor === 'boolean' ? valor : fallback;
}

function obterDataString(valor: unknown) {
  if (typeof valor === 'string') {
    return valor;
  }

  if (valor instanceof Date) {
    return valor.toISOString();
  }

  return '';
}

function responderErro(ctx: PostComentarioContext, status: number, mensagem: string) {
  ctx.status = status;

  ctx.body = {
    error: {
      status,

      message: mensagem,
    },
  };
}

/**
 * =========================================================
 * PAGINAÇÃO
 * =========================================================
 */

function obterPagina(valor: unknown, fallback: number) {
  const numero = obterNumero(valor);

  if (!Number.isInteger(numero) || numero < 1) {
    return fallback;
  }

  return numero;
}

function obterPageSize(valor: unknown) {
  const numero = obterNumero(valor);

  if (!Number.isInteger(numero) || numero < 1) {
    return 10;
  }

  return Math.min(numero, 50);
}

/**
 * =========================================================
 * MEDIA
 * =========================================================
 */

function resolverUrlMedia(valor: unknown): string {
  if (Array.isArray(valor)) {
    return resolverUrlMedia(valor[0]);
  }

  if (!ehObjeto(valor)) {
    return '';
  }

  if (typeof valor.url === 'string' && valor.url) {
    return valor.url;
  }

  if ('data' in valor) {
    return resolverUrlMedia(valor.data);
  }

  if (ehObjeto(valor.attributes)) {
    return resolverUrlMedia(valor.attributes);
  }

  return '';
}

function resolverAvatarPadrao(valor: unknown) {
  if (!ehObjeto(valor)) {
    return '';
  }

  if (typeof valor.imagemUrl === 'string' && valor.imagemUrl) {
    return valor.imagemUrl;
  }

  if (typeof valor.url === 'string' && valor.url) {
    return valor.url;
  }

  if ('imagem' in valor) {
    return resolverUrlMedia(valor.imagem);
  }

  return '';
}

/**
 * =========================================================
 * AUTOR
 * =========================================================
 */

function formatarAutor(valor: unknown) {
  if (!ehObjeto(valor)) {
    return null;
  }

  const username = obterString(valor.username);

  const nomePerfil = obterString(valor.nomePerfil).trim();

  const avatarPersonalizado = resolverUrlMedia(valor.avatarPersonalizado);

  const avatarPadrao = resolverAvatarPadrao(valor.avatar);

  return {
    id: obterNumero(valor.id) || null,

    documentId: obterString(valor.documentId) || null,

    username: username || null,

    /**
     * IMPORTANTE:
     *
     * aqui usamos nomePerfil
     * antes de username.
     */
    nome: nomePerfil || username || null,

    /**
     * IMPORTANTE:
     *
     * avatar personalizado
     * antes do padrão.
     */
    avatar: avatarPersonalizado || avatarPadrao || null,
  };
}

/**
 * =========================================================
 * COMENTÁRIO
 * =========================================================
 */

function formatarComentario(valor: unknown): ObjetoDesconhecido | null {
  if (!ehObjeto(valor)) {
    return null;
  }

  const documentId = obterString(valor.documentId);

  if (!documentId) {
    return null;
  }

  const deletado = obterBooleano(valor.deletado);

  const respostas: ObjetoDesconhecido[] = [];

  if (Array.isArray(valor.respostas)) {
    for (const resposta of valor.respostas) {
      const formatada = formatarComentario(resposta);

      if (formatada) {
        respostas.push(formatada);
      }
    }
  }

  respostas.sort((primeiro, segundo) => {
    const dataPrimeiro = new Date(obterString(primeiro.createdAt)).getTime();

    const dataSegundo = new Date(obterString(segundo.createdAt)).getTime();

    if (Number.isNaN(dataPrimeiro) || Number.isNaN(dataSegundo)) {
      return 0;
    }

    return dataPrimeiro - dataSegundo;
  });

  let parentDocumentId: string | null = null;

  if (ehObjeto(valor.parent)) {
    parentDocumentId = obterString(valor.parent.documentId) || null;
  }

  return {
    id: obterNumero(valor.id) || null,

    documentId,

    conteudo: deletado ? null : obterString(valor.conteudo) || null,

    autor: formatarAutor(valor.autor),

    editado: obterBooleano(valor.editado),

    deletado,

    createdAt: obterDataString(valor.createdAt),

    updatedAt: obterDataString(valor.updatedAt),

    respostas,

    parentDocumentId,
  };
}

/**
 * =========================================================
 * POPULATE
 * =========================================================
 */

const populateAutor = {
  avatar: {
    populate: {
      imagem: true,
    },
  },

  avatarPersonalizado: true,
};

const populateComentario = {
  autor: {
    populate: populateAutor,
  },

  parent: true,

  respostas: {
    populate: {
      autor: {
        populate: populateAutor,
      },
    },
  },
};

/**
 * =========================================================
 * BUSCAR POST
 * =========================================================
 */

async function buscarPost(postDocumentId: string) {
  return strapi.db.query(POST_UID).findOne({
    where: {
      documentId: postDocumentId,
    },
  });
}

/**
 * =========================================================
 * RECARREGAR COMENTÁRIO
 * =========================================================
 */

async function recarregarComentario(id: number) {
  return strapi.db.query(POST_COMENTARIO_UID).findOne({
    where: {
      id,
    },

    populate: populateComentario,
  });
}

/**
 * =========================================================
 * CONTROLLER
 * =========================================================
 */

export default {
  /**
   * =======================================================
   * LISTAR COMENTÁRIOS
   * =======================================================
   *
   * GET
   *
   * /api/posts/:postDocumentId/comentarios
   */

  async listarPorPost(ctx: PostComentarioContext) {
    const postDocumentId = decodeURIComponent(ctx.params.postDocumentId || '').trim();

    if (!postDocumentId) {
      responderErro(ctx, 400, 'Publicação inválida.');

      return;
    }

    const post = await buscarPost(postDocumentId);

    if (!post) {
      responderErro(ctx, 404, 'Publicação não encontrada.');

      return;
    }

    const postId = obterNumero(post.id);

    if (!postId) {
      responderErro(ctx, 404, 'Publicação inválida.');

      return;
    }

    const page = obterPagina(ctx.query.page, 1);

    const pageSize = obterPageSize(ctx.query.pageSize);

    const offset = (page - 1) * pageSize;

    /**
     * Apenas comentários raiz
     * entram na paginação.
     */

    const whereRaiz = {
      post: {
        id: postId,
      },

      parent: {
        $null: true,
      },
    };

    const totalRaiz = await strapi.db.query(POST_COMENTARIO_UID).count({
      where: whereRaiz,
    });

    const comentarios = await strapi.db.query(POST_COMENTARIO_UID).findMany({
      where: whereRaiz,

      populate: populateComentario,

      orderBy: {
        createdAt: 'desc',
      },

      offset,

      limit: pageSize,
    });

    /**
     * Total inclui também respostas.
     */

    const totalComentarios = await strapi.db.query(POST_COMENTARIO_UID).count({
      where: {
        post: {
          id: postId,
        },

        deletado: false,
      },
    });

    const data: ObjetoDesconhecido[] = [];

    for (const comentario of comentarios) {
      const formatado = formatarComentario(comentario);

      if (formatado) {
        data.push(formatado);
      }
    }

    const pageCount = totalRaiz === 0 ? 0 : Math.ceil(totalRaiz / pageSize);

    ctx.body = {
      data,

      meta: {
        permiteComentarios: obterBooleano(post.permiteComentarios, true),

        totalComentarios,

        pagination: {
          page,

          pageSize,

          pageCount,

          total: totalRaiz,
        },
      },
    };
  },

  /**
   * =======================================================
   * CRIAR COMENTÁRIO
   * =======================================================
   *
   * POST
   *
   * /api/posts/:postDocumentId/comentarios
   */

  async criar(ctx: PostComentarioContext) {
    const userId = ctx.state.user?.id;

    if (!userId) {
      responderErro(ctx, 401, 'Faça login para comentar.');

      return;
    }

    const postDocumentId = decodeURIComponent(ctx.params.postDocumentId || '').trim();

    if (!postDocumentId) {
      responderErro(ctx, 400, 'Publicação inválida.');

      return;
    }

    const body = ctx.request.body;

    if (!ehObjeto(body)) {
      responderErro(ctx, 400, 'Dados inválidos.');

      return;
    }

    const conteudo = obterString(body.conteudo).trim();

    if (!conteudo) {
      responderErro(ctx, 400, 'Escreva um comentário.');

      return;
    }

    if (conteudo.length > 1000) {
      responderErro(ctx, 400, 'O comentário pode ter no máximo 1000 caracteres.');

      return;
    }

    const post = await buscarPost(postDocumentId);

    if (!post) {
      responderErro(ctx, 404, 'Publicação não encontrada.');

      return;
    }

    if (obterBooleano(post.permiteComentarios, true) === false) {
      responderErro(ctx, 403, 'Os comentários estão desativados nesta publicação.');

      return;
    }

    const postId = obterNumero(post.id);

    if (!postId) {
      responderErro(ctx, 404, 'Publicação inválida.');

      return;
    }

    const criado = await strapi.db.query(POST_COMENTARIO_UID).create({
      data: {
        conteudo,

        autor: userId,

        post: postId,

        editado: false,

        deletado: false,
      },
    });

    const id = obterNumero(criado.id);

    const completo = await recarregarComentario(id);

    if (!completo) {
      responderErro(ctx, 500, 'Comentário criado, mas não foi possível recarregá-lo.');

      return;
    }

    ctx.status = 201;

    ctx.body = {
      data: formatarComentario(completo),
    };
  },

  /**
   * =======================================================
   * RESPONDER
   * =======================================================
   */

  async responder(ctx: PostComentarioContext) {
    const userId = ctx.state.user?.id;

    if (!userId) {
      responderErro(ctx, 401, 'Faça login para responder.');

      return;
    }

    const comentarioDocumentId = decodeURIComponent(ctx.params.comentarioDocumentId || '').trim();

    if (!comentarioDocumentId) {
      responderErro(ctx, 400, 'Comentário inválido.');

      return;
    }

    const body = ctx.request.body;

    if (!ehObjeto(body)) {
      responderErro(ctx, 400, 'Dados inválidos.');

      return;
    }

    const conteudo = obterString(body.conteudo).trim();

    if (!conteudo) {
      responderErro(ctx, 400, 'Escreva uma resposta.');

      return;
    }

    if (conteudo.length > 1000) {
      responderErro(ctx, 400, 'A resposta pode ter no máximo 1000 caracteres.');

      return;
    }

    const comentario = await strapi.db.query(POST_COMENTARIO_UID).findOne({
      where: {
        documentId: comentarioDocumentId,
      },

      populate: {
        post: true,
      },
    });

    if (!comentario) {
      responderErro(ctx, 404, 'Comentário não encontrado.');

      return;
    }

    if (obterBooleano(comentario.deletado)) {
      responderErro(ctx, 400, 'Não é possível responder a um comentário removido.');

      return;
    }

    if (!ehObjeto(comentario.post)) {
      responderErro(ctx, 404, 'Publicação do comentário não encontrada.');

      return;
    }

    const postId = obterNumero(comentario.post.id);

    const comentarioId = obterNumero(comentario.id);

    if (!postId || !comentarioId) {
      responderErro(ctx, 404, 'Comentário inválido.');

      return;
    }

    const post = await strapi.db.query(POST_UID).findOne({
      where: {
        id: postId,
      },
    });

    if (!post) {
      responderErro(ctx, 404, 'Publicação não encontrada.');

      return;
    }

    if (obterBooleano(post.permiteComentarios, true) === false) {
      responderErro(ctx, 403, 'Os comentários estão desativados nesta publicação.');

      return;
    }

    const criado = await strapi.db.query(POST_COMENTARIO_UID).create({
      data: {
        conteudo,

        autor: userId,

        post: postId,

        parent: comentarioId,

        editado: false,

        deletado: false,
      },
    });

    const criadoId = obterNumero(criado.id);

    const completo = await recarregarComentario(criadoId);

    if (!completo) {
      responderErro(ctx, 500, 'Resposta criada, mas não foi possível recarregá-la.');

      return;
    }

    ctx.status = 201;

    ctx.body = {
      data: formatarComentario(completo),
    };
  },

  /**
   * =======================================================
   * EDITAR
   * =======================================================
   */

  async editar(ctx: PostComentarioContext) {
    const userId = ctx.state.user?.id;

    if (!userId) {
      responderErro(ctx, 401, 'Faça login para editar.');

      return;
    }

    const comentarioDocumentId = decodeURIComponent(ctx.params.comentarioDocumentId || '').trim();

    const body = ctx.request.body;

    if (!comentarioDocumentId || !ehObjeto(body)) {
      responderErro(ctx, 400, 'Dados inválidos.');

      return;
    }

    const conteudo = obterString(body.conteudo).trim();

    if (!conteudo) {
      responderErro(ctx, 400, 'O comentário não pode ficar vazio.');

      return;
    }

    if (conteudo.length > 1000) {
      responderErro(ctx, 400, 'O comentário pode ter no máximo 1000 caracteres.');

      return;
    }

    const comentario = await strapi.db.query(POST_COMENTARIO_UID).findOne({
      where: {
        documentId: comentarioDocumentId,
      },

      populate: {
        autor: true,
      },
    });

    if (!comentario) {
      responderErro(ctx, 404, 'Comentário não encontrado.');

      return;
    }

    if (obterBooleano(comentario.deletado)) {
      responderErro(ctx, 400, 'Este comentário foi removido.');

      return;
    }

    if (!ehObjeto(comentario.autor) || obterNumero(comentario.autor.id) !== userId) {
      responderErro(ctx, 403, 'Você não pode editar este comentário.');

      return;
    }

    const comentarioId = obterNumero(comentario.id);

    await strapi.db.query(POST_COMENTARIO_UID).update({
      where: {
        id: comentarioId,
      },

      data: {
        conteudo,

        editado: true,
      },
    });

    const completo = await recarregarComentario(comentarioId);

    ctx.body = {
      data: formatarComentario(completo),
    };
  },

  /**
   * =======================================================
   * EXCLUIR
   * =======================================================
   */

  async excluir(ctx: PostComentarioContext) {
    const userId = ctx.state.user?.id;

    if (!userId) {
      responderErro(ctx, 401, 'Faça login para excluir.');

      return;
    }

    const comentarioDocumentId = decodeURIComponent(ctx.params.comentarioDocumentId || '').trim();

    if (!comentarioDocumentId) {
      responderErro(ctx, 400, 'Comentário inválido.');

      return;
    }

    const comentario = await strapi.db.query(POST_COMENTARIO_UID).findOne({
      where: {
        documentId: comentarioDocumentId,
      },

      populate: {
        autor: true,

        parent: true,
      },
    });

    if (!comentario) {
      responderErro(ctx, 404, 'Comentário não encontrado.');

      return;
    }

    if (!ehObjeto(comentario.autor) || obterNumero(comentario.autor.id) !== userId) {
      responderErro(ctx, 403, 'Você não pode excluir este comentário.');

      return;
    }

    const jaEstavaDeletado = obterBooleano(comentario.deletado);

    const comentarioId = obterNumero(comentario.id);

    if (!jaEstavaDeletado) {
      await strapi.db.query(POST_COMENTARIO_UID).update({
        where: {
          id: comentarioId,
        },

        data: {
          deletado: true,
        },
      });
    }

    let parentDocumentId: string | null = null;

    if (ehObjeto(comentario.parent)) {
      parentDocumentId = obterString(comentario.parent.documentId) || null;
    }

    ctx.body = {
      data: {
        documentId: comentarioDocumentId,

        deletado: true,

        jaEstavaDeletado,

        parentDocumentId,
      },
    };
  },
};
