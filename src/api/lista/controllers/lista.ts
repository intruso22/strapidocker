import { randomUUID } from 'node:crypto';
import { factories } from '@strapi/strapi';

type UsuarioAutenticado = {
  id: number;
};

type ObjetoDados = Record<string, unknown>;

type RelacaoAnime = {
  connect?: string[];
  disconnect?: string[];
};

type DadosAtualizacaoLista = {
  titulo?: string;
  publica?: boolean;
  anime?: string[];
};

function ehObjeto(value: unknown): value is ObjetoDados {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function obterIdsNumericos(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((item: unknown) => typeof item === 'number' && Number.isInteger(item) && item > 0)) return null;
  return [...new Set(value as number[])];
}

function obterIdsDocumentos(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((item: unknown) => typeof item === 'string' && item.trim().length > 0)) return null;
  return [...new Set((value as string[]).map((item) => item.trim()))];
}

export default factories.createCoreController('api::lista.lista', ({ strapi }) => {
  async function buscarListaDoUsuario(documentId: string, usuarioId: number) {
    const listas = await strapi.documents('api::lista.lista').findMany({
      filters: {
        documentId: { $eq: documentId },
        usuario: { id: { $eq: usuarioId } },
      },
      populate: { anime: true },
      status: 'published',
    });

    return listas[0] ?? null;
  }

  return {
    async create(ctx) {
      const usuario = ctx.state.user as UsuarioAutenticado | undefined;
      if (!usuario || typeof usuario.id !== 'number') {
        return ctx.unauthorized('Você precisa estar autenticado para criar uma lista.');
      }

      const body = ctx.request.body as { data?: unknown };
      if (!ehObjeto(body?.data)) return ctx.badRequest('Dados da lista inválidos.');

      const entrada = body.data;
      const titulo = typeof entrada.titulo === 'string' ? entrada.titulo.trim() : '';
      if (!titulo) return ctx.badRequest('O título da lista é obrigatório.');

      const publica = typeof entrada.publica === 'boolean' ? entrada.publica : false;
      const slug = typeof entrada.slug === 'string' && entrada.slug.trim() ? entrada.slug.trim() : randomUUID();

      let idsAnimes: number[] = [];
      if (entrada.anime !== undefined) {
        const idsRecebidos = obterIdsNumericos(entrada.anime);
        if (idsRecebidos === null) return ctx.badRequest('A lista de animes enviada é inválida.');
        idsAnimes = idsRecebidos;
      }

      const listasExistentes = await strapi.documents('api::lista.lista').findMany({
        filters: { usuario: { id: { $eq: usuario.id } } },
        fields: ['documentId'],
        status: 'published',
      });

      if (listasExistentes.length >= 10) return ctx.badRequest('LIMIT_LISTAS');

      const animesEncontrados =
        idsAnimes.length > 0
          ? await strapi.db.query('api::anime.anime').findMany({
              where: { id: { $in: idsAnimes } },
              select: ['id', 'documentId'],
            })
          : [];

      const documentIdsAnimes = animesEncontrados
        .map((anime) => anime.documentId)
        .filter((documentId): documentId is string => typeof documentId === 'string' && documentId.length > 0);

      if (documentIdsAnimes.length !== idsAnimes.length) {
        return ctx.badRequest('Um ou mais animes não foram encontrados.');
      }

      const dadosLista = {
        titulo,
        slug,
        publica,
        usuario: { id: usuario.id },
        ...(documentIdsAnimes.length > 0 ? { anime: documentIdsAnimes } : {}),
      };

      const listaCriada = await strapi.documents('api::lista.lista').create({
        data: dadosLista,
      });

      const listaPublicada = await strapi.documents('api::lista.lista').publish({
        documentId: listaCriada.documentId,
      });

      const listaSanitizada = await this.sanitizeOutput(listaPublicada, ctx);
      return this.transformResponse(listaSanitizada);
    },

    async minhas(ctx) {
      const usuario = ctx.state.user as UsuarioAutenticado | undefined;
      if (!usuario || typeof usuario.id !== 'number') {
        return ctx.unauthorized('Você precisa estar autenticado para consultar suas listas.');
      }

      const listas = await strapi.documents('api::lista.lista').findMany({
        filters: { usuario: { id: { $eq: usuario.id } } },
        populate: { anime: true },
        sort: ['updatedAt:desc'],
        status: 'published',
      });

      const listasSanitizadas = await this.sanitizeOutput(listas, ctx);
      return this.transformResponse(listasSanitizadas);
    },

    async update(ctx) {
      const usuario = ctx.state.user as UsuarioAutenticado | undefined;
      if (!usuario || typeof usuario.id !== 'number') {
        return ctx.unauthorized('Você precisa estar autenticado para editar uma lista.');
      }

      // O Strapi core router injeta a documentId na propriedade 'id'
      const documentId = ctx.params.documentId || ctx.params.id;
      if (typeof documentId !== 'string' || !documentId.trim()) {
        return ctx.badRequest('Identificador da lista inválido.');
      }

      const lista = await buscarListaDoUsuario(documentId, usuario.id);
      if (!lista) return ctx.notFound('Lista não encontrada.');

      const body = ctx.request.body as { data?: unknown };
      if (!ehObjeto(body?.data)) return ctx.badRequest('Dados de atualização inválidos.');

      const entrada = body.data;
      const camposPermitidos = new Set(['titulo', 'publica', 'anime']);

      for (const campo of Object.keys(entrada)) {
        if (!camposPermitidos.has(campo)) return ctx.badRequest(`Campo não permitido: ${campo}.`);
      }

      const dadosAtualizacao: DadosAtualizacaoLista = {};

      if ('titulo' in entrada) {
        if (typeof entrada.titulo !== 'string') return ctx.badRequest('O título da lista é inválido.');
        const titulo = entrada.titulo.trim();
        if (!titulo) return ctx.badRequest('O título da lista é obrigatório.');
        dadosAtualizacao.titulo = titulo;
      }

      if ('publica' in entrada) {
        if (typeof entrada.publica !== 'boolean') return ctx.badRequest('A visibilidade da lista é inválida.');
        dadosAtualizacao.publica = entrada.publica;
      }

      if ('anime' in entrada) {
        if (!ehObjeto(entrada.anime)) return ctx.badRequest('Os dados de relacionamento dos animes são inválidos.');

        const relacao = entrada.anime as RelacaoAnime;
        const connect = relacao.connect === undefined ? [] : obterIdsDocumentos(relacao.connect);
        const disconnect = relacao.disconnect === undefined ? [] : obterIdsDocumentos(relacao.disconnect);

        if (connect === null || disconnect === null)
          return ctx.badRequest('Os identificadores dos animes são inválidos.');
        if (connect.length === 0 && disconnect.length === 0) return ctx.badRequest('Nenhuma alteração informada.');

        let animesAtuais: string[] = [];
        const relacaoAnimeRaw = lista.anime as any;

        // Garante a extração correta dos documentIds contornando inferência estrita do TS
        if (Array.isArray(relacaoAnimeRaw)) {
          animesAtuais = relacaoAnimeRaw
            .map((a: any) => a?.documentId)
            .filter((id: any): id is string => typeof id === 'string');
        } else if (relacaoAnimeRaw && typeof relacaoAnimeRaw === 'object' && Array.isArray(relacaoAnimeRaw.data)) {
          animesAtuais = relacaoAnimeRaw.data
            .map((a: any) => a?.documentId)
            .filter((id: any): id is string => typeof id === 'string');
        }

        if (disconnect.length > 0) {
          animesAtuais = animesAtuais.filter((id) => !disconnect.includes(id));
        }

        if (connect.length > 0) {
          animesAtuais = [...animesAtuais, ...connect];
        }

        dadosAtualizacao.anime = [...new Set(animesAtuais)];
      }

      if (Object.keys(dadosAtualizacao).length === 0) return ctx.badRequest('Nenhuma alteração foi informada.');

      await strapi.documents('api::lista.lista').update({
        documentId,
        data: dadosAtualizacao,
      });

      const listaPublicada = await strapi.documents('api::lista.lista').publish({
        documentId,
      });

      const listaSanitizada = await this.sanitizeOutput(listaPublicada, ctx);
      return this.transformResponse(listaSanitizada);
    },

    async delete(ctx) {
      const usuario = ctx.state.user as UsuarioAutenticado | undefined;
      if (!usuario || typeof usuario.id !== 'number') {
        return ctx.unauthorized('Você precisa estar autenticado para excluir uma lista.');
      }

      const documentId = ctx.params.documentId || ctx.params.id;
      if (typeof documentId !== 'string' || !documentId.trim())
        return ctx.badRequest('Identificador da lista inválido.');

      const lista = await buscarListaDoUsuario(documentId, usuario.id);
      if (!lista) return ctx.notFound('Lista não encontrada.');

      await strapi.documents('api::lista.lista').delete({ documentId });
      return this.transformResponse(null);
    },
  };
});
