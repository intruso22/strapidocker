import Stripe from 'stripe';

import { randomBytes, randomInt } from 'crypto';

import stripe from '../../../utils/stripe';

import { activateSubscription } from '../../../utils/subscriptions';

import { getUserEntitlements } from '../../../utils/entitlements';

const BLOCKING_SUBSCRIPTION_STATUSES = ['active', 'trialing', 'past_due', 'unpaid'];

const ACCESS_SUBSCRIPTION_STATUSES = ['active', 'trialing', 'past_due'];

function getStripeObjectId(value: string | { id?: string } | null | undefined): string | null {
  if (!value) {
    return null;
  }

  if (typeof value === 'string') {
    return value;
  }

  return value.id ?? null;
}

function getMetadataString(metadata: unknown, key: string): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null;
  }

  const value = Reflect.get(metadata, key);

  return typeof value === 'string' ? value : null;
}

async function generateOrderIdentifiers(strapi: any) {
  const now = new Date();

  const date = now.toISOString().slice(0, 10).replace(/-/g, '');

  for (let attempt = 0; attempt < 10; attempt += 1) {
    const number = randomInt(100000, 1000000);

    const rawCode = randomBytes(4).toString('hex').toUpperCase();

    const orderId = `ORD-${date}-${number}`;

    const orderCode = `${rawCode.slice(0, 4)}-${rawCode.slice(4, 8)}`;

    const existingOrder = await strapi.db.query('api::subscription.subscription').findOne({
      where: {
        orderId,
      },
    });

    if (!existingOrder) {
      return {
        orderId,
        orderCode,
      };
    }
  }

  throw new Error('Não foi possível gerar um ID único para o pedido.');
}

export default {
  /**
   * =========================================================
   * POST /api/billing/checkout
   * =========================================================
   */
  async createCheckout(ctx: any) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Você precisa estar autenticado.');
    }

    const { planSlug, priceDocumentId } = ctx.request.body ?? {};

    if ((!planSlug || typeof planSlug !== 'string') && (!priceDocumentId || typeof priceDocumentId !== 'string')) {
      return ctx.badRequest('planSlug ou priceDocumentId é obrigatório.');
    }

    let pendingSubscriptionId: number | null = null;

    let stripeSessionId: string | null = null;

    try {
      let plan: any = null;

      let planPrice: any = null;

      /**
       * =====================================================
       * NOVO FLUXO:
       * resolve o preço pelo slug do plano.
       * =====================================================
       */
      if (planSlug && typeof planSlug === 'string') {
        const plans = await strapi.documents('api::plan.plan').findMany({
          filters: {
            slug: planSlug,

            active: true,

            public: true,
          },

          limit: 1,
        });

        plan = plans?.[0] ?? null;

        if (!plan) {
          return ctx.notFound('Plano não encontrado.');
        }

        /**
         * A página exibe /mês, portanto
         * procuramos preço Stripe mensal.
         */
        const prices = await strapi.db.query('api::plan-price.plan-price').findMany({
          where: {
            plan: plan.id,

            active: true,

            provider: 'stripe',

            interval: 'month',
          },

          populate: {
            plan: true,
          },

          orderBy: {
            amount: 'asc',
          },

          limit: 1,
        });

        planPrice = prices?.[0] ?? null;
      } else if (priceDocumentId && typeof priceDocumentId === 'string') {
        /**
         * Compatibilidade com chamadas antigas
         * usando priceDocumentId.
         */
        planPrice = await strapi.documents('api::plan-price.plan-price').findOne({
          documentId: priceDocumentId,

          populate: {
            plan: true,
          },
        });

        plan = planPrice?.plan ?? null;
      }

      if (!planPrice) {
        return ctx.notFound('Preço do plano não encontrado.');
      }

      if (!planPrice.active) {
        return ctx.badRequest('Este preço não está disponível.');
      }

      if (planPrice.provider !== 'stripe') {
        return ctx.badRequest('Este preço não pertence à Sistema.');
      }

      if (!planPrice.providerPriceId) {
        return ctx.badRequest('Este preço ainda não está configurado no Sistema.');
      }

      if (!plan) {
        return ctx.badRequest('Este preço não possui um plano associado.');
      }

      if (!plan.active) {
        return ctx.badRequest('Este plano não está disponível.');
      }

      if (plan.public === false) {
        return ctx.forbidden('Este plano não pode ser adquirido publicamente.');
      }

      /**
       * =====================================================
       * VERIFICA ASSINATURAS EXISTENTES
       * =====================================================
       */
      const existingSubscriptions = await strapi.db.query('api::subscription.subscription').findMany({
        where: {
          user: user.id,

          provider: 'stripe',
        },

        populate: {
          user: true,

          plan: true,

          price: true,
        },

        orderBy: {
          createdAt: 'desc',
        },
      });

      const existingSubscription = existingSubscriptions?.find((subscription: any) =>
        BLOCKING_SUBSCRIPTION_STATUSES.includes(subscription.subscriptionStatus),
      );

      if (existingSubscription) {
        return ctx.conflict(
          'Você já possui uma assinatura ativa. Alterações de plano devem ser feitas pelo gerenciamento da assinatura.',
        );
      }

      const previousSubscription =
        existingSubscriptions?.find((subscription: any) => Boolean(subscription.providerCustomerId)) ?? null;

      const existingCustomerId = previousSubscription?.providerCustomerId ?? null;

      const frontendUrl = process.env.FRONTEND_URL;

      if (!frontendUrl) {
        throw new Error('FRONTEND_URL não foi configurada no .env.');
      }

      const { orderId, orderCode } = await generateOrderIdentifiers(strapi);

      /**
       * =====================================================
       * CRIA PEDIDO PENDING
       * =====================================================
       */
      const pendingSubscription = await strapi.db.query('api::subscription.subscription').create({
        data: {
          user: user.id,

          plan: plan.id,

          price: planPrice.id,

          orderId,

          orderCode,

          provider: 'stripe',

          providerSubscriptionId: `pending:${orderId}`,

          providerCustomerId: existingCustomerId,

          subscriptionStatus: 'pending',

          currentPeriodStart: null,

          currentPeriodEnd: null,

          cancelAtPeriodEnd: false,

          canceledAt: null,

          endedAt: null,

          metadata: {
            orderId,
            orderCode,
          },
        },
      });

      pendingSubscriptionId = pendingSubscription.id;

      const metadata = {
        userId: String(user.id),

        planDocumentId: String(plan.documentId),

        priceDocumentId: String(planPrice.documentId),

        orderId,

        orderCode,
      };

      /**
       * =====================================================
       * STRIPE CHECKOUT
       * =====================================================
       */
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',

        line_items: [
          {
            price: planPrice.providerPriceId,

            quantity: 1,
          },
        ],

        client_reference_id: String(user.id),

        metadata,

        subscription_data: {
          metadata,
        },

        success_url: `${frontendUrl}/premium/pagamento/sucesso/${orderId}`,

        cancel_url: `${frontendUrl}/premium/pagamento/cancelada`,

        ...(existingCustomerId
          ? {
              customer: existingCustomerId,
            }
          : {
              customer_email: user.email,
            }),

        locale: 'pt-BR',
      });

      stripeSessionId = session.id;

      if (!session.url) {
        throw new Error('A Stripe não retornou uma URL de Checkout.');
      }

      /**
       * Atualiza o pedido pending com o ID
       * da Checkout Session.
       */
      await strapi.db.query('api::subscription.subscription').update({
        where: {
          id: pendingSubscription.id,
        },

        data: {
          providerSubscriptionId: `checkout:${session.id}`,

          metadata: {
            orderId,

            orderCode,

            checkoutSessionId: session.id,
          },
        },
      });

      console.log('\n===== CHECKOUT CRIADO =====');

      console.log('USER:', user.id);

      console.log('PLAN:', plan.name);

      console.log('PLAN SLUG:', plan.slug);

      console.log('PRICE:', planPrice.name);

      console.log('ORDER:', orderId);

      console.log('SESSION:', session.id);

      console.log('============================\n');

      ctx.body = {
        data: {
          checkoutUrl: session.url,

          sessionId: session.id,

          orderId,

          orderCode,

          plan: {
            name: plan.name,

            slug: plan.slug,
          },
        },
      };
    } catch (error: unknown) {
      /**
       * Se o Checkout falhar,
       * remove o pedido pending.
       */
      if (pendingSubscriptionId) {
        try {
          await strapi.db.query('api::subscription.subscription').delete({
            where: {
              id: pendingSubscriptionId,
            },
          });
        } catch (cleanupError: unknown) {
          console.error('Erro removendo pedido pending:', cleanupError);
        }
      }

      /**
       * Expira a Checkout Session se ela
       * já tiver sido criada.
       */
      if (stripeSessionId) {
        try {
          await stripe.checkout.sessions.expire(stripeSessionId);
        } catch {
          /**
           * Ignorado.
           */
        }
      }

      const message = error instanceof Error ? error.message : 'Erro desconhecido';

      console.error('\n===== BILLING CHECKOUT ERROR =====');

      console.error(message);

      console.error('==================================\n');

      return ctx.internalServerError('Não foi possível iniciar o pagamento.');
    }
  },

  /**
   * =========================================================
   * GET /api/billing/order/:orderId
   * =========================================================
   */
  async getOrderResult(ctx: any) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Autenticação necessária.');
    }

    const { orderId } = ctx.params;

    if (!orderId || typeof orderId !== 'string') {
      return ctx.notFound('Pedido não encontrado.');
    }

    if (!/^ORD-\d{8}-\d{6}$/.test(orderId)) {
      return ctx.notFound('Pedido não encontrado.');
    }

    try {
      const subscription = await strapi.db.query('api::subscription.subscription').findOne({
        where: {
          orderId,

          user: user.id,
        },

        populate: {
          user: true,

          plan: true,

          price: true,
        },
      });

      if (!subscription) {
        return ctx.notFound('Pedido não encontrado.');
      }

      if (subscription.subscriptionStatus === 'pending') {
        const checkoutSessionId = getMetadataString(subscription.metadata, 'checkoutSessionId');

        if (!checkoutSessionId) {
          return ctx.notFound('Pedido não encontrado.');
        }

        try {
          const session = await stripe.checkout.sessions.retrieve(checkoutSessionId);

          const paymentConfirmed =
            session.payment_status === 'paid' || session.payment_status === 'no_payment_required';

          if (!paymentConfirmed) {
            return ctx.notFound('Pedido não encontrado.');
          }

          ctx.status = 202;

          ctx.body = {
            data: {
              state: 'processing',

              orderId: subscription.orderId,
            },
          };

          return;
        } catch {
          return ctx.notFound('Pedido não encontrado.');
        }
      }

      if (!ACCESS_SUBSCRIPTION_STATUSES.includes(subscription.subscriptionStatus)) {
        return ctx.notFound('Pedido não encontrado.');
      }

      const entitlements = await getUserEntitlements(strapi, user.id);

      let amount = Number(subscription.price?.amount ?? 0);

      let currency = subscription.price?.currency ?? 'BRL';

      let paymentStatus = 'paid';

      const checkoutSessionId = getMetadataString(subscription.metadata, 'checkoutSessionId');

      if (checkoutSessionId) {
        try {
          const session = await stripe.checkout.sessions.retrieve(checkoutSessionId);

          paymentStatus = session.payment_status;

          if (session.amount_total !== null && session.amount_total !== undefined) {
            amount = session.amount_total / 100;
          }

          if (session.currency) {
            currency = session.currency;
          }
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : 'Erro desconhecido';

          strapi.log.warn(`Não foi possível recuperar Checkout Session ${checkoutSessionId}: ${message}`);
        }
      }

      ctx.body = {
        data: {
          state: 'ready',

          id: subscription.orderId,

          pedido: subscription.orderCode ?? subscription.orderId,

          subscriptionId: subscription.providerSubscriptionId,

          plano: subscription.plan?.name ?? null,

          planSlug: subscription.plan?.slug ?? null,

          status: subscription.subscriptionStatus,

          paymentStatus,

          amount,

          currency: String(currency).toUpperCase(),

          currentPeriodStart: subscription.currentPeriodStart,

          currentPeriodEnd: subscription.currentPeriodEnd,

          cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),

          features: entitlements.features,
        },
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';

      console.error('\n===== GET ORDER ERROR =====');

      console.error(message);

      console.error('===========================\n');

      return ctx.notFound('Pedido não encontrado.');
    }
  },

  /**
   * =========================================================
   * POST /api/billing/webhook
   * =========================================================
   */
  async webhook(ctx: any) {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

    if (!webhookSecret) {
      return ctx.internalServerError('Webhook não configurado.');
    }

    const signature = ctx.request.headers['stripe-signature'];

    if (!signature || typeof signature !== 'string') {
      return ctx.badRequest('Stripe-Signature ausente.');
    }

    const request = ctx.request as {
      body?: unknown;

      rawBody?: unknown;
    };

    const parsedBody = request.body;

    const bodySymbols = parsedBody && typeof parsedBody === 'object' ? Object.getOwnPropertySymbols(parsedBody) : [];

    const unparsedSymbol = bodySymbols.find((symbol) => symbol.description === 'unparsedBody');

    let symbolRawBody: unknown = null;

    if (unparsedSymbol && parsedBody && typeof parsedBody === 'object') {
      symbolRawBody = Reflect.get(parsedBody, unparsedSymbol);
    }

    const koaReq = ctx.req as {
      rawBody?: unknown;
    };

    const rawBody =
      request.rawBody ??
      koaReq?.rawBody ??
      symbolRawBody ??
      (Buffer.isBuffer(parsedBody) ? parsedBody : null) ??
      (typeof parsedBody === 'string' ? parsedBody : null);

    if (!rawBody) {
      return ctx.badRequest('Raw body ausente.');
    }

    let event: Stripe.Event;

    try {
      event = stripe.webhooks.constructEvent(
        rawBody as string | Buffer,

        signature,

        webhookSecret,
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';

      console.error('Webhook Stripe inválido:', message);

      return ctx.badRequest('Assinatura do webhook inválida.');
    }

    try {
      switch (event.type) {
        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;

          const metadata = session.metadata;

          const userId = Number(metadata?.userId);

          const planDocumentId = metadata?.planDocumentId;

          const priceDocumentId = metadata?.priceDocumentId;

          const orderId = metadata?.orderId;

          const orderCode = metadata?.orderCode;

          if (!userId || !planDocumentId || !priceDocumentId || !orderId || !orderCode) {
            throw new Error('Metadata obrigatória não encontrada na Checkout Session.');
          }

          const subscriptionId = getStripeObjectId(session.subscription);

          if (!subscriptionId) {
            throw new Error('Checkout concluído sem Subscription ID.');
          }

          const stripeSubscription = await stripe.subscriptions.retrieve(subscriptionId);

          if (stripeSubscription.status !== 'active' && stripeSubscription.status !== 'trialing') {
            break;
          }

          const customerId = getStripeObjectId(stripeSubscription.customer);

          const subscriptionItem = stripeSubscription.items?.data?.[0];

          const currentPeriodStart = subscriptionItem?.current_period_start
            ? new Date(subscriptionItem.current_period_start * 1000)
            : null;

          const currentPeriodEnd = subscriptionItem?.current_period_end
            ? new Date(subscriptionItem.current_period_end * 1000)
            : null;

          await activateSubscription(strapi, {
            userId,

            planDocumentId,

            priceDocumentId,

            orderId,

            orderCode,

            provider: 'stripe',

            providerCustomerId: customerId,

            providerSubscriptionId: stripeSubscription.id,

            subscriptionStatus: stripeSubscription.status === 'trialing' ? 'trialing' : 'active',

            currentPeriodStart,

            currentPeriodEnd,

            cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,

            metadata: {
              checkoutSessionId: session.id,

              stripeEventId: event.id,

              stripeSubscriptionStatus: stripeSubscription.status,

              orderId,

              orderCode,
            },
          });

          console.log(`ASSINATURA ${stripeSubscription.id} ATIVADA PARA USER ${userId}`);

          break;
        }

        case 'checkout.session.expired': {
          const session = event.data.object as Stripe.Checkout.Session;

          const orderId = session.metadata?.orderId;

          if (!orderId) {
            break;
          }

          const pendingOrder = await strapi.db.query('api::subscription.subscription').findOne({
            where: {
              orderId,

              subscriptionStatus: 'pending',
            },
          });

          if (!pendingOrder) {
            break;
          }

          await strapi.db.query('api::subscription.subscription').update({
            where: {
              id: pendingOrder.id,
            },

            data: {
              subscriptionStatus: 'expired',

              endedAt: new Date().toISOString(),
            },
          });

          break;
        }

        default: {
          console.log(`Evento ignorado: ${event.type}`);

          break;
        }
      }

      ctx.status = 200;

      ctx.body = {
        received: true,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Erro desconhecido';

      console.error('\n===== STRIPE WEBHOOK ERROR =====');

      console.error('EVENT:', event.type);

      console.error('MESSAGE:', message);

      console.error('================================\n');

      return ctx.internalServerError('Erro ao processar webhook.');
    }
  },
};
