import type { Context } from 'koa';

const USER_UID = 'plugin::users-permissions.user' as const;

const UPLOAD_FILE_UID = 'plugin::upload.file' as const;

/**
 * =========================================================
 * TIPOS
 * =========================================================
 */

type ObjetoDesconhecido = Record<string, unknown>;

type PerfilContext = Context & {
  params: {
    username?: string;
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

type ResultadoSocial =
  | {
      ok: true;

      valor: string;
    }
  | {
      ok: false;

      mensagem: string;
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

function responderErro(ctx: PerfilContext, status: number, mensagem: string) {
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
 * SOCIAIS
 * =========================================================
 */

function removerArroba(valor: string) {
  return valor.trim().replace(/^@+/, '');
}

/**
 * =========================================================
 * YOUTUBE
 * =========================================================
 *
 * Banco:
 *
 * alan
 *
 * Frontend:
 *
 * https://www.youtube.com/@alan
 */

function validarYoutube(valor: unknown): ResultadoSocial {
  if (typeof valor !== 'string') {
    return {
      ok: false,

      mensagem: 'O identificador do YouTube é inválido.',
    };
  }

  const limpo = removerArroba(valor);

  /**
   * Campo vazio é permitido.
   */
  if (!limpo) {
    return {
      ok: true,

      valor: '',
    };
  }

  if (limpo.length < 3 || limpo.length > 30 || !/^[A-Za-z0-9._-]+$/.test(limpo)) {
    return {
      ok: false,

      mensagem: 'O YouTube deve conter somente o identificador do canal, sem URL.',
    };
  }

  return {
    ok: true,

    valor: limpo,
  };
}

/**
 * =========================================================
 * X
 * =========================================================
 *
 * Banco:
 *
 * alan
 *
 * Frontend:
 *
 * https://x.com/alan
 */

function validarX(valor: unknown): ResultadoSocial {
  if (typeof valor !== 'string') {
    return {
      ok: false,

      mensagem: 'O usuário do X é inválido.',
    };
  }

  const limpo = removerArroba(valor);

  if (!limpo) {
    return {
      ok: true,

      valor: '',
    };
  }

  if (limpo.length > 15 || !/^[A-Za-z0-9_]+$/.test(limpo)) {
    return {
      ok: false,

      mensagem: 'O X deve conter somente o nome de usuário, sem URL.',
    };
  }

  return {
    ok: true,

    valor: limpo,
  };
}

/**
 * =========================================================
 * INSTAGRAM
 * =========================================================
 *
 * Banco:
 *
 * alan
 *
 * Frontend:
 *
 * https://www.instagram.com/alan/
 */

function validarInstagram(valor: unknown): ResultadoSocial {
  if (typeof valor !== 'string') {
    return {
      ok: false,

      mensagem: 'O usuário do Instagram é inválido.',
    };
  }

  const limpo = removerArroba(valor);

  if (!limpo) {
    return {
      ok: true,

      valor: '',
    };
  }

  if (limpo.length > 30 || !/^[A-Za-z0-9._]+$/.test(limpo)) {
    return {
      ok: false,

      mensagem: 'O Instagram deve conter somente o nome de usuário, sem URL.',
    };
  }

  return {
    ok: true,

    valor: limpo,
  };
}

/**
 * =========================================================
 * DISCORD
 * =========================================================
 *
 * Banco:
 *
 * anicore
 *
 * Frontend:
 *
 * https://discord.gg/anicore
 */

function validarDiscord(valor: unknown): ResultadoSocial {
  if (typeof valor !== 'string') {
    return {
      ok: false,

      mensagem: 'O convite do Discord é inválido.',
    };
  }

  const limpo = valor.trim();

  if (!limpo) {
    return {
      ok: true,

      valor: '',
    };
  }

  /**
   * Não permitimos:
   *
   * /
   * :
   * ?
   * #
   *
   * Portanto o usuário não consegue
   * inserir uma URL completa.
   */
  if (limpo.length > 100 || !/^[A-Za-z0-9-]+$/.test(limpo)) {
    return {
      ok: false,

      mensagem: 'O Discord deve conter somente o código do convite, sem discord.gg/.',
    };
  }

  return {
    ok: true,

    valor: limpo,
  };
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

  return '';
}

/**
 * =========================================================
 * AVATAR PADRÃO
 * =========================================================
 */

function resolverAvatarPadrao(valor: unknown): string {
  if (!ehObjeto(valor)) {
    return '';
  }

  /**
   * Alguns avatares antigos
   * podem possuir imagemUrl.
   */
  if (typeof valor.imagemUrl === 'string' && valor.imagemUrl) {
    return valor.imagemUrl;
  }

  /**
   * Compatibilidade caso exista
   * uma URL diretamente.
   */
  if (typeof valor.url === 'string' && valor.url) {
    return valor.url;
  }

  /**
   * Estrutura atual:
   *
   * avatar.imagem.url
   */
  if ('imagem' in valor) {
    return resolverUrlMedia(valor.imagem);
  }

  return '';
}

/**
 * =========================================================
 * FORMATAR PERFIL
 * =========================================================
 */

function formatarPerfil(valor: unknown) {
  if (!ehObjeto(valor)) {
    return null;
  }

  const avatar = ehObjeto(valor.avatar) ? valor.avatar : null;

  const avatarPersonalizado = ehObjeto(valor.avatarPersonalizado) ? valor.avatarPersonalizado : null;

  const backdrop = ehObjeto(valor.backdrop) ? valor.backdrop : null;

  /**
   * Avatar padrão.
   */
  const avatarPadraoUrl = resolverAvatarPadrao(avatar);

  /**
   * Avatar personalizado.
   */
  const avatarPersonalizadoUrl = resolverUrlMedia(avatarPersonalizado);

  /**
   * Backdrop.
   */
  const backdropUrl = resolverUrlMedia(backdrop);

  return {
    id: obterNumero(valor.id),

    documentId: obterString(valor.documentId),

    username: obterString(valor.username),

    nomePerfil: obterString(valor.nomePerfil),

    descricao: obterString(valor.descricao),

    /**
     * =====================================================
     * SOCIAIS
     * =====================================================
     */

    youtubeHandle: obterString(valor.youtubeHandle),

    xUsername: obterString(valor.xUsername),

    instagramUsername: obterString(valor.instagramUsername),

    discordInvite: obterString(valor.discordInvite),

    /**
     * =====================================================
     * AVATAR
     * =====================================================
     */

    avatar,

    avatarPersonalizado,

    avatarPadraoUrl,

    /**
     * Prioridade:
     *
     * personalizado
     * ||
     * padrão
     */
    avatarUrl: avatarPersonalizadoUrl || avatarPadraoUrl,

    /**
     * =====================================================
     * BACKDROP
     * =====================================================
     */

    backdrop,

    backdropUrl,
  };
}

/**
 * =========================================================
 * POPULATE
 * =========================================================
 */

const populatePerfil = {
  avatar: {
    populate: {
      imagem: true,
    },
  },

  avatarPersonalizado: true,

  backdrop: true,
};

/**
 * =========================================================
 * CONTROLLER
 * =========================================================
 */

export default {
  /**
   * =======================================================
   * PERFIL PÚBLICO
   * =======================================================
   *
   * GET
   *
   * /api/perfis/:username
   */

  async publico(ctx: PerfilContext) {
    const username = decodeURIComponent(ctx.params.username || '').trim();

    if (!username) {
      responderErro(ctx, 400, 'Usuário inválido.');

      return;
    }

    /**
     * =====================================================
     * BUSCAR USUÁRIO
     * =====================================================
     */

    const usuarios = await strapi.db.query(USER_UID).findMany({
      where: {
        username: {
          $eqi: username,
        },
      },

      populate: populatePerfil,

      limit: 1,
    });

    const usuario = usuarios[0];

    if (!usuario) {
      responderErro(ctx, 404, 'Perfil não encontrado.');

      return;
    }

    ctx.body = {
      data: formatarPerfil(usuario),
    };
  },

  /**
   * =======================================================
   * ATUALIZAR PERFIL
   * =======================================================
   *
   * PUT
   *
   * /api/perfil/me
   */

  async atualizar(ctx: PerfilContext) {
    /**
     * =====================================================
     * AUTENTICAÇÃO
     * =====================================================
     */

    const userId = ctx.state.user?.id;

    if (!userId) {
      responderErro(ctx, 401, 'Você precisa estar autenticado.');

      return;
    }

    /**
     * =====================================================
     * BODY
     * =====================================================
     */

    const body = ctx.request.body;

    if (!ehObjeto(body)) {
      responderErro(ctx, 400, 'Dados inválidos.');

      return;
    }

    /**
     * Dados que serão efetivamente
     * enviados para o Strapi.
     */
    const data: Record<string, unknown> = {};

    /**
     * =====================================================
     * USERNAME
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'username')) {
      const username = obterString(body.username).trim();

      if (username.length < 3 || username.length > 30) {
        responderErro(ctx, 400, 'O nome de usuário deve ter entre 3 e 30 caracteres.');

        return;
      }

      if (!/^[A-Za-z0-9._]+$/.test(username)) {
        responderErro(ctx, 400, 'Use apenas letras, números, pontos e sublinhados no nome de usuário.');

        return;
      }

      /**
       * Verifica username duplicado
       * ignorando maiúsculas/minúsculas.
       */
      const existentes = await strapi.db.query(USER_UID).findMany({
        where: {
          username: {
            $eqi: username,
          },
        },

        limit: 1,
      });

      const existente = existentes[0];

      /**
       * Se encontrou alguém com o mesmo
       * username, permitimos somente se
       * for o próprio usuário.
       */
      if (existente && obterNumero(existente.id) !== userId) {
        responderErro(ctx, 409, 'Este nome de usuário já está em uso.');

        return;
      }

      data.username = username;
    }

    /**
     * =====================================================
     * NOME DO PERFIL
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'nomePerfil')) {
      const nomePerfil = obterString(body.nomePerfil).trim();

      if (!nomePerfil) {
        responderErro(ctx, 400, 'O nome do perfil não pode estar vazio.');

        return;
      }

      if (nomePerfil.length > 50) {
        responderErro(ctx, 400, 'O nome do perfil pode ter no máximo 50 caracteres.');

        return;
      }

      data.nomePerfil = nomePerfil;
    }

    /**
     * =====================================================
     * DESCRIÇÃO
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'descricao')) {
      const descricao = obterString(body.descricao);

      if (descricao.length > 80) {
        responderErro(ctx, 400, 'A descrição pode ter no máximo 80 caracteres.');

        return;
      }

      data.descricao = descricao;
    }

    /**
     * =====================================================
     * YOUTUBE
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'youtubeHandle')) {
      const resultado = validarYoutube(body.youtubeHandle);

      /**
       * IMPORTANTE:
       *
       * usamos === false para que
       * o TypeScript faça corretamente
       * o narrowing da união discriminada.
       */
      if (resultado.ok === false) {
        responderErro(ctx, 400, resultado.mensagem);

        return;
      }

      data.youtubeHandle = resultado.valor || null;
    }

    /**
     * =====================================================
     * X
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'xUsername')) {
      const resultado = validarX(body.xUsername);

      if (resultado.ok === false) {
        responderErro(ctx, 400, resultado.mensagem);

        return;
      }

      data.xUsername = resultado.valor || null;
    }

    /**
     * =====================================================
     * INSTAGRAM
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'instagramUsername')) {
      const resultado = validarInstagram(body.instagramUsername);

      if (resultado.ok === false) {
        responderErro(ctx, 400, resultado.mensagem);

        return;
      }

      data.instagramUsername = resultado.valor || null;
    }

    /**
     * =====================================================
     * DISCORD
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'discordInvite')) {
      const resultado = validarDiscord(body.discordInvite);

      if (resultado.ok === false) {
        responderErro(ctx, 400, resultado.mensagem);

        return;
      }

      data.discordInvite = resultado.valor || null;
    }

    /**
     * =====================================================
     * AVATAR PERSONALIZADO
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'avatarPersonalizadoId')) {
      /**
       * Null significa remover
       * o avatar personalizado.
       */
      if (body.avatarPersonalizadoId === null) {
        data.avatarPersonalizado = null;
      } else {
        const mediaId = obterNumero(body.avatarPersonalizadoId);

        if (!mediaId) {
          responderErro(ctx, 400, 'Avatar personalizado inválido.');

          return;
        }

        /**
         * Confirma que a imagem existe.
         */
        const arquivo = await strapi.db.query(UPLOAD_FILE_UID).findOne({
          where: {
            id: mediaId,
          },
        });

        if (!arquivo) {
          responderErro(ctx, 404, 'Imagem do avatar não encontrada.');

          return;
        }

        data.avatarPersonalizado = mediaId;
      }
    }

    /**
     * =====================================================
     * BACKDROP
     * =====================================================
     */

    if (Object.prototype.hasOwnProperty.call(body, 'backdropId')) {
      /**
       * Null significa remover
       * o backdrop.
       */
      if (body.backdropId === null) {
        data.backdrop = null;
      } else {
        const mediaId = obterNumero(body.backdropId);

        if (!mediaId) {
          responderErro(ctx, 400, 'Backdrop inválido.');

          return;
        }

        /**
         * Confirma que a imagem existe.
         */
        const arquivo = await strapi.db.query(UPLOAD_FILE_UID).findOne({
          where: {
            id: mediaId,
          },
        });

        if (!arquivo) {
          responderErro(ctx, 404, 'Imagem do backdrop não encontrada.');

          return;
        }

        data.backdrop = mediaId;
      }
    }

    /**
     * =====================================================
     * UPDATE DO USUÁRIO
     * =====================================================
     */

    await strapi.db.query(USER_UID).update({
      where: {
        id: userId,
      },

      data,
    });

    /**
     * =====================================================
     * RECARREGAR PERFIL
     * =====================================================
     *
     * Recarregamos todas as relações
     * necessárias para devolver ao
     * Next.js o usuário já atualizado.
     */

    const atualizado = await strapi.db.query(USER_UID).findOne({
      where: {
        id: userId,
      },

      populate: populatePerfil,
    });

    if (!atualizado) {
      responderErro(ctx, 404, 'Não foi possível recarregar o perfil.');

      return;
    }

    /**
     * =====================================================
     * RESPONSE
     * =====================================================
     */

    ctx.body = {
      data: formatarPerfil(atualizado),
    };
  },
};
