import Stripe from 'stripe';

import { randomBytes, randomInt } from 'crypto';

import stripe from '../../../utils/stripe';

import {
  activateSubscription,
  cancelSubscription,
  expireSubscription,
  updateSubscription,
} from '../../../utils/subscriptions';

import { getUserEntitlements } from '../../../utils/entitlements';

type LocalSubscriptionStatus = 'pending' | 'active' | 'trialing' | 'past_due' | 'canceled' | 'expired' | 'unpaid';

type ScheduleInterval = 'day' | 'week' | 'month' | 'year';

type ScheduledPlanChange = {
  type: 'downgrade';

  scheduleId: string;

  effectiveAt: string;

  targetPlanDocumentId: string;

  targetPlanSlug: string;

  targetPlanName: string;

  targetPriceDocumentId: string;

  targetAmount: number;

  targetCurrency: string;

  targetInterval: string;
};

const BLOCKING_SUBSCRIPTION_STATUSES = ['active', 'trialing', 'past_due', 'unpaid'];

const ACCESS_SUBSCRIPTION_STATUSES = ['active', 'trialing', 'past_due'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getStripeObjectId(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }

  if (!isRecord(value)) {
    return null;
  }

  const id = value.id;

  return typeof id === 'string' ? id : null;
}

function getMetadataString(metadata: unknown, key: string): string | null {
  if (!isRecord(metadata)) {
    return null;
  }

  const value = metadata[key];

  return typeof value === 'string' ? value : null;
}

function getLocalMetadata(metadata: unknown): Record<string, unknown> {
  if (!isRecord(metadata)) {
    return {};
  }

  return {
    ...metadata,
  };
}

function getScheduledPlanChange(metadata: unknown): ScheduledPlanChange | null {
  if (!isRecord(metadata)) {
    return null;
  }

  const scheduled = metadata.scheduledPlanChange;

  if (!isRecord(scheduled)) {
    return null;
  }

  if (
    scheduled.type !== 'downgrade' ||
    typeof scheduled.scheduleId !== 'string' ||
    typeof scheduled.effectiveAt !== 'string' ||
    typeof scheduled.targetPlanDocumentId !== 'string' ||
    typeof scheduled.targetPlanSlug !== 'string' ||
    typeof scheduled.targetPlanName !== 'string' ||
    typeof scheduled.targetPriceDocumentId !== 'string' ||
    typeof scheduled.targetAmount !== 'number' ||
    typeof scheduled.targetCurrency !== 'string' ||
    typeof scheduled.targetInterval !== 'string'
  ) {
    return null;
  }

  return {
    type: 'downgrade',

    scheduleId: scheduled.scheduleId,

    effectiveAt: scheduled.effectiveAt,

    targetPlanDocumentId: scheduled.targetPlanDocumentId,

    targetPlanSlug: scheduled.targetPlanSlug,

    targetPlanName: scheduled.targetPlanName,

    targetPriceDocumentId: scheduled.targetPriceDocumentId,

    targetAmount: scheduled.targetAmount,

    targetCurrency: scheduled.targetCurrency,

    targetInterval: scheduled.targetInterval,
  };
}

function removeScheduledPlanChange(metadata: unknown): Record<string, unknown> {
  const result = getLocalMetadata(metadata);

  delete result.scheduledPlanChange;

  return result;
}

function normalizeScheduleInterval(value: unknown): ScheduleInterval {
  if (value === 'day' || value === 'week' || value === 'month' || value === 'year') {
    return value;
  }

  return 'month';
}

function normalizeIntervalCount(value: unknown): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1) {
    return 1;
  }

  return parsed;
}

function getSubscriptionPeriods(subscription: Stripe.Subscription) {
  const item = subscription.items.data[0];

  return {
    currentPeriodStart: item?.current_period_start ? new Date(item.current_period_start * 1000) : null,

    currentPeriodEnd: item?.current_period_end ? new Date(item.current_period_end * 1000) : null,
  };
}

function mapStripeStatus(status: Stripe.Subscription.Status): LocalSubscriptionStatus {
  switch (status) {
    case 'active':
      return 'active';

    case 'trialing':
      return 'trialing';

    case 'past_due':
      return 'past_due';

    case 'unpaid':
      return 'unpaid';

    case 'canceled':
      return 'canceled';

    case 'incomplete_expired':
      return 'expired';

    case 'incomplete':
      return 'pending';

    case 'paused':
      return 'pending';

    default:
      return 'pending';
  }
}

function getInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const invoiceRecord = invoice as unknown;

  if (!isRecord(invoiceRecord)) {
    return null;
  }

  const directSubscription = getStripeObjectId(invoiceRecord.subscription);

  if (directSubscription) {
    return directSubscription;
  }

  const parent = invoiceRecord.parent;

  if (!isRecord(parent)) {
    return null;
  }

  const subscriptionDetails = parent.subscription_details;

  if (!isRecord(subscriptionDetails)) {
    return null;
  }

  return getStripeObjectId(subscriptionDetails.subscription);
}

async function generateOrderIdentifiers(strapi: any) {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');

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

async function resolvePublicMonthlyPlanPrice(strapi: any, planSlug: string) {
  const plans = await strapi.documents('api::plan.plan').findMany({
    filters: {
      slug: planSlug,

      active: true,

      public: true,
    },

    limit: 1,
  });

  const plan = plans?.[0] ?? null;

  if (!plan) {
    return null;
  }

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

  const planPrice = prices?.[0] ?? null;

  if (!planPrice) {
    return null;
  }

  return {
    plan,
    planPrice,
  };
}

async function findLocalPriceByStripePrice(strapi: any, providerPriceId: string) {
  return strapi.db.query('api::plan-price.plan-price').findOne({
    where: {
      provider: 'stripe',

      providerPriceId,
    },

    populate: {
      plan: true,
    },
  });
}

async function findUserStripeSubscription(strapi: any, userId: number) {
  const subscriptions = await strapi.db.query('api::subscription.subscription').findMany({
    where: {
      user: userId,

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

  return (
    subscriptions.find(
      (subscription: any) =>
        typeof subscription.providerSubscriptionId === 'string' &&
        subscription.providerSubscriptionId.startsWith('sub_') &&
        ['active', 'trialing', 'past_due', 'unpaid'].includes(subscription.subscriptionStatus),
    ) ?? null
  );
}

async function clearScheduledChangeLocally(strapi: any, localSubscription: any) {
  await strapi.db.query('api::subscription.subscription').update({
    where: {
      id: localSubscription.id,
    },

    data: {
      metadata: removeScheduledPlanChange(localSubscription.metadata),
    },
  });
}

async function releaseStripeSchedule(scheduleId: string) {
  const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);

  if (schedule.status === 'active' || schedule.status === 'not_started') {
    await stripe.subscriptionSchedules.release(schedule.id);
  }
}

async function releaseSubscriptionScheduleIfAny(
  strapi: any,
  localSubscription: any,
  stripeSubscription: Stripe.Subscription,
) {
  const localChange = getScheduledPlanChange(localSubscription.metadata);

  const stripeScheduleId = getStripeObjectId(stripeSubscription.schedule);

  const scheduleId = stripeScheduleId ?? localChange?.scheduleId ?? null;

  if (scheduleId) {
    await releaseStripeSchedule(scheduleId);
  }

  if (localChange) {
    await clearScheduledChangeLocally(strapi, localSubscription);
  }
}

async function scheduleDowngrade(
  strapi: any,
  userId: number,
  localSubscription: any,
  stripeSubscription: Stripe.Subscription,
  targetPlan: any,
  targetPrice: any,
) {
  const subscriptionItem = stripeSubscription.items.data[0];

  if (!subscriptionItem) {
    throw new Error('Subscription Item não encontrado.');
  }

  let schedule: Stripe.SubscriptionSchedule;

  const existingScheduleId = getStripeObjectId(stripeSubscription.schedule);

  /**
   * =========================================================
   * JÁ EXISTE UM SUBSCRIPTION SCHEDULE
   * =========================================================
   */
  if (existingScheduleId) {
    schedule = await stripe.subscriptionSchedules.retrieve(existingScheduleId);
  } else {

  /**
   * =========================================================
   * CRIA O SCHEDULE A PARTIR DA ASSINATURA
   * =========================================================
   *
   * IMPORTANTE:
   *
   * Quando usamos from_subscription,
   * a Stripe NÃO permite enviar metadata,
   * phases ou outras modificações nesta
   * mesma requisição.
   *
   * Primeiro criamos o schedule puro.
   *
   * Depois, abaixo, fazemos um update.
   */
    schedule = await stripe.subscriptionSchedules.create({
      from_subscription: stripeSubscription.id,
    });
  }

  /**
   * Depois de criar o schedule baseado
   * na assinatura atual, a Stripe deve
   * possuir uma fase ativa.
   */
  if (!schedule.current_phase) {
    /**
     * Fazemos uma recuperação adicional
     * por segurança.
     */
    schedule = await stripe.subscriptionSchedules.retrieve(schedule.id);
  }

  if (!schedule.current_phase) {
    throw new Error('Não foi possível determinar o período atual da assinatura.');
  }

  const currentPhaseStart = schedule.current_phase.start_date;

  const effectiveTimestamp = schedule.current_phase.end_date;

  const effectiveAt = new Date(effectiveTimestamp * 1000).toISOString();

  const quantity = subscriptionItem.quantity ?? 1;

  /**
   * Metadata atual da Subscription.
   *
   * Durante a fase atual continuamos
   * mantendo os dados do ANICORE+.
   */
  const currentMetadata = {
    ...stripeSubscription.metadata,
  };

  /**
   * Metadata que entrará quando a próxima
   * fase começar.
   *
   * Exemplo:
   *
   * ANICORE+ até 16/10
   *
   * 16/10:
   * planDocumentId -> Start
   * priceDocumentId -> Start
   */
  const nextMetadata = {
    ...stripeSubscription.metadata,

    userId: String(userId),

    planDocumentId: String(targetPlan.documentId),

    priceDocumentId: String(targetPrice.documentId),

    scheduledDowngrade: 'false',

    lastPlanChangeAt: effectiveAt,
  };

  /**
   * =========================================================
   * AGORA SIM ATUALIZAMOS O SCHEDULE
   * =========================================================
   *
   * Fase 1:
   * mantém o plano atual até o fim do
   * período já pago.
   *
   * Fase 2:
   * começa o Start na próxima renovação.
   *
   * Não existe prorrata no downgrade.
   */
  const updatedSchedule = await stripe.subscriptionSchedules.update(schedule.id, {
    end_behavior: 'release',

    proration_behavior: 'none',

    /**
     * Aqui metadata É permitida,
     * pois estamos no UPDATE,
     * não no CREATE com
     * from_subscription.
     */
    metadata: {
      userId: String(userId),

      type: 'scheduled_downgrade',

      targetPlanSlug: String(targetPlan.slug),

      targetPlanDocumentId: String(targetPlan.documentId),

      targetPriceDocumentId: String(targetPrice.documentId),

      effectiveAt,
    },

    phases: [
      /**
       * =================================================
       * FASE ATUAL
       * =================================================
       *
       * ANICORE+ continua intacto
       * até currentPeriodEnd.
       */
      {
        start_date: currentPhaseStart,

        end_date: effectiveTimestamp,

        items: [
          {
            price: subscriptionItem.price.id,

            quantity,
          },
        ],

        proration_behavior: 'none',

        metadata: currentMetadata,
      },

      /**
       * =================================================
       * PRÓXIMA FASE
       * =================================================
       *
       * No momento da renovação,
       * passa para Start.
       */
      {
        start_date: effectiveTimestamp,

        duration: {
          interval: normalizeScheduleInterval(targetPrice.interval),

          interval_count: normalizeIntervalCount(targetPrice.intervalCount),
        },

        items: [
          {
            price: targetPrice.providerPriceId,

            quantity,
          },
        ],

        proration_behavior: 'none',

        metadata: nextMetadata,
      },
    ],
  });

  /**
   * =========================================================
   * SALVA A MUDANÇA PENDENTE NO STRAPI
   * =========================================================
   *
   * NÃO alteramos:
   *
   * plan
   * price
   * currentPlan
   *
   * O usuário continua ANICORE+.
   */
  const metadata = getLocalMetadata(localSubscription.metadata);

  const scheduledPlanChange: ScheduledPlanChange = {
    type: 'downgrade',

    scheduleId: updatedSchedule.id,

    effectiveAt,

    targetPlanDocumentId: String(targetPlan.documentId),

    targetPlanSlug: String(targetPlan.slug),

    targetPlanName: String(targetPlan.name),

    targetPriceDocumentId: String(targetPrice.documentId),

    targetAmount: Number(targetPrice.amount),

    targetCurrency: String(targetPrice.currency),

    targetInterval: String(targetPrice.interval),
  };

  metadata.scheduledPlanChange = scheduledPlanChange;

  await strapi.db.query('api::subscription.subscription').update({
    where: {
      id: localSubscription.id,
    },

    data: {
      metadata,
    },
  });

  console.log('\n===== DOWNGRADE AGENDADO =====');

  console.log('Subscription:', stripeSubscription.id);

  console.log('Schedule:', updatedSchedule.id);

  console.log('Plano atual:', localSubscription.plan?.name ?? 'desconhecido');

  console.log('Próximo plano:', targetPlan.name);

  console.log('Data da mudança:', effectiveAt);

  console.log('==============================\n');

  return scheduledPlanChange;
}

async function syncStripeSubscription(strapi: any, stripeSubscription: Stripe.Subscription) {
  const providerSubscriptionId = stripeSubscription.id;

  const localStatus = mapStripeStatus(stripeSubscription.status);

  const { currentPeriodStart, currentPeriodEnd } = getSubscriptionPeriods(stripeSubscription);

  const providerCustomerId = getStripeObjectId(stripeSubscription.customer);

  const stripeItem = stripeSubscription.items.data[0];

  const stripePriceId = stripeItem?.price?.id ?? null;

  const localPrice = stripePriceId ? await findLocalPriceByStripePrice(strapi, stripePriceId) : null;

  const existingSubscription = await strapi.db.query('api::subscription.subscription').findOne({
    where: {
      providerSubscriptionId,
    },

    populate: {
      user: true,

      plan: true,

      price: true,
    },
  });

  if (existingSubscription) {
    if (localStatus === 'canceled') {
      return cancelSubscription(strapi, providerSubscriptionId, new Date(), currentPeriodEnd ?? new Date());
    }

    if (localStatus === 'expired') {
      return expireSubscription(strapi, providerSubscriptionId, currentPeriodEnd ?? new Date());
    }

    const scheduledChange = getScheduledPlanChange(existingSubscription.metadata);

    let metadata: Record<string, unknown> | undefined = undefined;

    /**
     * Se o Price atual da Stripe já é
     * exatamente o Price que estava
     * agendado, a transição aconteceu.
     *
     * Removemos então o estado pending
     * da mudança local.
     */
    if (scheduledChange && localPrice?.documentId === scheduledChange.targetPriceDocumentId) {
      metadata = removeScheduledPlanChange(existingSubscription.metadata);
    }

    return updateSubscription(strapi, {
      providerSubscriptionId,

      subscriptionStatus: localStatus,

      providerCustomerId,

      currentPeriodStart,

      currentPeriodEnd,

      cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,

      ...(localPrice?.plan?.id
        ? {
            planId: localPrice.plan.id,

            priceId: localPrice.id,
          }
        : {}),

      ...(metadata
        ? {
            metadata,
          }
        : {}),
    });
  }

  const metadata = stripeSubscription.metadata;

  const userId = Number(metadata?.userId);

  const planDocumentId = metadata?.planDocumentId;

  const priceDocumentId = metadata?.priceDocumentId;

  const orderId = metadata?.orderId;

  const orderCode = metadata?.orderCode;

  if ((localStatus === 'active' || localStatus === 'trialing') && userId && planDocumentId) {
    return activateSubscription(strapi, {
      userId,

      planDocumentId,

      priceDocumentId: priceDocumentId ?? null,

      orderId: orderId ?? null,

      orderCode: orderCode ?? null,

      provider: 'stripe',

      providerCustomerId,

      providerSubscriptionId,

      subscriptionStatus: localStatus,

      currentPeriodStart,

      currentPeriodEnd,

      cancelAtPeriodEnd: stripeSubscription.cancel_at_period_end,

      metadata: {
        stripeSubscriptionStatus: stripeSubscription.status,

        orderId: orderId ?? null,

        orderCode: orderCode ?? null,
      },
    });
  }

  return null;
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

      if (planSlug && typeof planSlug === 'string') {
        const resolved = await resolvePublicMonthlyPlanPrice(strapi, planSlug);

        plan = resolved?.plan ?? null;

        planPrice = resolved?.planPrice ?? null;
      } else {
        planPrice = await strapi.documents('api::plan-price.plan-price').findOne({
          documentId: priceDocumentId,

          populate: {
            plan: true,
          },
        });

        plan = planPrice?.plan ?? null;
      }

      if (!plan || !planPrice) {
        return ctx.notFound('Plano ou preço não encontrado.');
      }

      if (!planPrice.active || planPrice.provider !== 'stripe' || !planPrice.providerPriceId) {
        return ctx.badRequest('Este preço não está disponível.');
      }

      if (!plan.active || plan.public === false) {
        return ctx.badRequest('Este plano não está disponível.');
      }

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

      const blockingSubscription = existingSubscriptions.find((subscription: any) =>
        BLOCKING_SUBSCRIPTION_STATUSES.includes(subscription.subscriptionStatus),
      );

      if (blockingSubscription) {
        return ctx.conflict('Você já possui uma assinatura. Use a opção de mudar plano.');
      }

      const previousSubscription =
        existingSubscriptions.find((subscription: any) => Boolean(subscription.providerCustomerId)) ?? null;

      const existingCustomerId = previousSubscription?.providerCustomerId ?? null;

      const frontendUrl = process.env.FRONTEND_URL;

      if (!frontendUrl) {
        throw new Error('FRONTEND_URL não foi configurada.');
      }

      const { orderId, orderCode } = await generateOrderIdentifiers(strapi);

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
        throw new Error('Stripe não retornou URL de Checkout.');
      }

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
      if (pendingSubscriptionId) {
        try {
          await strapi.db.query('api::subscription.subscription').delete({
            where: {
              id: pendingSubscriptionId,
            },
          });
        } catch {
          //
        }
      }

      if (stripeSessionId) {
        try {
          await stripe.checkout.sessions.expire(stripeSessionId);
        } catch {
          //
        }
      }

      console.error('BILLING CHECKOUT ERROR:', error);

      return ctx.internalServerError('Não foi possível iniciar o pagamento.');
    }
  },

  /**
   * =========================================================
   * POST /api/billing/change-plan
   * =========================================================
   */
  async changePlan(ctx: any) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Autenticação necessária.');
    }

    const { planSlug } = ctx.request.body ?? {};

    if (!planSlug || typeof planSlug !== 'string') {
      return ctx.badRequest('planSlug é obrigatório.');
    }

    try {
      const target = await resolvePublicMonthlyPlanPrice(strapi, planSlug);

      if (!target) {
        return ctx.notFound('Plano não encontrado.');
      }

      const {
        plan: targetPlan,

        planPrice: targetPrice,
      } = target;

      const localSubscription = await findUserStripeSubscription(strapi, user.id);

      if (!localSubscription) {
        return ctx.notFound('Você não possui uma assinatura ativa.');
      }

      if (localSubscription.cancelAtPeriodEnd) {
        return ctx.conflict(
          'Sua assinatura está programada para cancelamento. Mantenha sua assinatura antes de mudar de plano.',
        );
      }

      const scheduledChange = getScheduledPlanChange(localSubscription.metadata);

      /**
       * Já existe exatamente esse
       * downgrade agendado.
       */
      if (scheduledChange && scheduledChange.targetPlanSlug === targetPlan.slug) {
        ctx.body = {
          data: {
            success: true,

            noChange: false,

            changeType: 'downgrade_scheduled',

            effectiveAt: scheduledChange.effectiveAt,

            plan: {
              name: targetPlan.name,

              slug: targetPlan.slug,
            },

            price: {
              amount: Number(targetPrice.amount),

              currency: targetPrice.currency,

              interval: targetPrice.interval,
            },

            currentPeriodEnd: localSubscription.currentPeriodEnd ?? null,
          },
        };

        return;
      }

      if (localSubscription.plan?.slug === targetPlan.slug) {
        ctx.body = {
          data: {
            success: true,

            noChange: true,

            changeType: 'same',

            effectiveAt: null,

            plan: {
              name: targetPlan.name,

              slug: targetPlan.slug,
            },

            price: {
              amount: Number(targetPrice.amount),

              currency: targetPrice.currency,

              interval: targetPrice.interval,
            },

            currentPeriodEnd: localSubscription.currentPeriodEnd ?? null,
          },
        };

        return;
      }

      let stripeSubscription = await stripe.subscriptions.retrieve(localSubscription.providerSubscriptionId);

      if (stripeSubscription.status !== 'active' && stripeSubscription.status !== 'trialing') {
        return ctx.conflict('Sua assinatura não está em um estado que permita mudar de plano.');
      }

      const subscriptionItem = stripeSubscription.items.data[0];

      if (!subscriptionItem) {
        throw new Error('Subscription Item não encontrado.');
      }

      const currentAmount = Number(
        localSubscription.price?.amount ??
          (subscriptionItem.price.unit_amount ? subscriptionItem.price.unit_amount / 100 : 0),
      );

      const targetAmount = Number(targetPrice.amount);

      /**
       * =====================================================
       * DOWNGRADE
       * =====================================================
       *
       * ANICORE+ -> Start
       *
       * NÃO altera o plano agora.
       * NÃO gera crédito agora.
       *
       * Apenas cria a próxima fase.
       */
      if (targetAmount < currentAmount) {
        const scheduled = await scheduleDowngrade(
          strapi,

          user.id,

          localSubscription,

          stripeSubscription,

          targetPlan,

          targetPrice,
        );

        ctx.body = {
          data: {
            success: true,

            noChange: false,

            changeType: 'downgrade_scheduled',

            effectiveAt: scheduled.effectiveAt,

            plan: {
              name: targetPlan.name,

              slug: targetPlan.slug,
            },

            price: {
              amount: Number(targetPrice.amount),

              currency: targetPrice.currency,

              interval: targetPrice.interval,
            },

            currentPeriodEnd: localSubscription.currentPeriodEnd ?? null,
          },
        };

        return;
      }

      /**
       * =====================================================
       * UPGRADE
       * =====================================================
       *
       * Start -> ANICORE+
       *
       * Se existir um Schedule antigo,
       * libera antes.
       */
      if (stripeSubscription.schedule || scheduledChange) {
        await releaseSubscriptionScheduleIfAny(
          strapi,

          localSubscription,

          stripeSubscription,
        );

        stripeSubscription = await stripe.subscriptions.retrieve(localSubscription.providerSubscriptionId);
      }

      if (stripeSubscription.pending_update) {
        return ctx.conflict('Já existe uma alteração de plano aguardando pagamento.');
      }

      const currentItem = stripeSubscription.items.data[0];

      if (!currentItem) {
        throw new Error('Subscription Item não encontrado.');
      }

      /**
       * UPGRADE IMEDIATO.
       *
       * always_invoice:
       * cobra diferença proporcional agora.
       *
       * pending_if_incomplete:
       * só troca o plano se o pagamento
       * necessário for concluído.
       */
      const updatedSubscription = await stripe.subscriptions.update(stripeSubscription.id, {
        items: [
          {
            id: currentItem.id,

            price: targetPrice.providerPriceId,

            quantity: currentItem.quantity ?? 1,
          },
        ],

        proration_behavior: 'always_invoice',

        payment_behavior: 'pending_if_incomplete',

        metadata: {
          ...stripeSubscription.metadata,

          userId: String(user.id),

          planDocumentId: String(targetPlan.documentId),

          priceDocumentId: String(targetPrice.documentId),

          lastPlanChangeAt: new Date().toISOString(),
        },
      });

      /**
       * Pagamento da diferença não
       * foi concluído.
       *
       * Start continua ativo.
       */
      if (updatedSubscription.pending_update) {
        ctx.status = 402;

        ctx.body = {
          error: {
            message: 'Não foi possível concluir a cobrança necessária para o upgrade. Seu plano atual foi mantido.',
          },

          data: {
            success: false,

            paymentRequired: true,
          },
        };

        return;
      }

      const { currentPeriodStart, currentPeriodEnd } = getSubscriptionPeriods(updatedSubscription);

      await updateSubscription(strapi, {
        providerSubscriptionId: updatedSubscription.id,

        subscriptionStatus: mapStripeStatus(updatedSubscription.status),

        providerCustomerId: getStripeObjectId(updatedSubscription.customer),

        currentPeriodStart,

        currentPeriodEnd,

        cancelAtPeriodEnd: updatedSubscription.cancel_at_period_end,

        planId: targetPlan.id,

        priceId: targetPrice.id,

        metadata: removeScheduledPlanChange(localSubscription.metadata),
      });

      ctx.body = {
        data: {
          success: true,

          noChange: false,

          changeType: 'upgrade',

          effectiveAt: new Date().toISOString(),

          plan: {
            name: targetPlan.name,

            slug: targetPlan.slug,
          },

          price: {
            amount: Number(targetPrice.amount),

            currency: targetPrice.currency,

            interval: targetPrice.interval,
          },

          currentPeriodEnd: currentPeriodEnd?.toISOString() ?? null,
        },
      };
    } catch (error: unknown) {
      console.error('\n===== CHANGE PLAN ERROR =====');

      console.error(error);

      console.error('=============================\n');

      return ctx.internalServerError('Não foi possível alterar seu plano.');
    }
  },

  /**
   * =========================================================
   * POST /api/billing/cancel-plan-change
   * =========================================================
   *
   * Desfaz um downgrade ainda não executado.
   *
   * Ex:
   *
   * ANICORE+ -> Start estava agendado
   *
   * Usuário escolhe continuar com ANICORE+.
   */
  async cancelPlanChange(ctx: any) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Autenticação necessária.');
    }

    try {
      const localSubscription = await findUserStripeSubscription(strapi, user.id);

      if (!localSubscription) {
        return ctx.notFound('Assinatura não encontrada.');
      }

      const scheduledChange = getScheduledPlanChange(localSubscription.metadata);

      if (!scheduledChange) {
        ctx.body = {
          data: {
            success: true,

            scheduledChange: null,
          },
        };

        return;
      }

      await releaseStripeSchedule(scheduledChange.scheduleId);

      await clearScheduledChangeLocally(strapi, localSubscription);

      ctx.body = {
        data: {
          success: true,

          scheduledChange: null,

          plan: localSubscription.plan
            ? {
                name: localSubscription.plan.name,

                slug: localSubscription.plan.slug,
              }
            : null,
        },
      };
    } catch (error: unknown) {
      console.error('CANCEL PLAN CHANGE ERROR:', error);

      return ctx.internalServerError('Não foi possível cancelar a mudança de plano.');
    }
  },

  /**
   * =========================================================
   * GET /api/billing/subscription
   * =========================================================
   */
  async getSubscription(ctx: any) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Autenticação necessária.');
    }

    const subscription = await findUserStripeSubscription(strapi, user.id);

    if (!subscription) {
      ctx.body = {
        data: null,
      };

      return;
    }

    const scheduledChange = getScheduledPlanChange(subscription.metadata);

    ctx.body = {
      data: {
        id: subscription.id,

        subscriptionId: subscription.providerSubscriptionId,

        status: subscription.subscriptionStatus,

        cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),

        currentPeriodStart: subscription.currentPeriodStart,

        currentPeriodEnd: subscription.currentPeriodEnd,

        plan: subscription.plan
          ? {
              name: subscription.plan.name,

              slug: subscription.plan.slug,
            }
          : null,

        price: subscription.price
          ? {
              amount: Number(subscription.price.amount),

              currency: subscription.price.currency,

              interval: subscription.price.interval,
            }
          : null,

        scheduledChange: scheduledChange
          ? {
              type: 'downgrade',

              effectiveAt: scheduledChange.effectiveAt,

              plan: {
                name: scheduledChange.targetPlanName,

                slug: scheduledChange.targetPlanSlug,
              },

              price: {
                amount: scheduledChange.targetAmount,

                currency: scheduledChange.targetCurrency,

                interval: scheduledChange.targetInterval,
              },
            }
          : null,

        canCancel:
          ACCESS_SUBSCRIPTION_STATUSES.includes(subscription.subscriptionStatus) && !subscription.cancelAtPeriodEnd,

        canReactivate:
          ACCESS_SUBSCRIPTION_STATUSES.includes(subscription.subscriptionStatus) &&
          Boolean(subscription.cancelAtPeriodEnd),
      },
    };
  },

  /**
   * =========================================================
   * POST /api/billing/cancel
   * =========================================================
   */
  async cancelAtPeriodEnd(ctx: any) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Autenticação necessária.');
    }

    const subscription = await findUserStripeSubscription(strapi, user.id);

    if (!subscription) {
      return ctx.notFound('Assinatura não encontrada.');
    }

    if (!ACCESS_SUBSCRIPTION_STATUSES.includes(subscription.subscriptionStatus)) {
      return ctx.badRequest('Esta assinatura não pode ser cancelada.');
    }

    try {
      let stripeSubscription = await stripe.subscriptions.retrieve(subscription.providerSubscriptionId);

      /**
       * Cancelamento da assinatura inteira
       * prevalece sobre eventual downgrade.
       *
       * Removemos o schedule primeiro.
       */
      if (stripeSubscription.schedule || getScheduledPlanChange(subscription.metadata)) {
        await releaseSubscriptionScheduleIfAny(
          strapi,

          subscription,

          stripeSubscription,
        );

        stripeSubscription = await stripe.subscriptions.retrieve(subscription.providerSubscriptionId);
      }

      if (stripeSubscription.cancel_at_period_end) {
        ctx.body = {
          data: {
            success: true,

            cancelAtPeriodEnd: true,

            currentPeriodEnd: subscription.currentPeriodEnd,
          },
        };

        return;
      }

      const updatedSubscription = await stripe.subscriptions.update(stripeSubscription.id, {
        cancel_at_period_end: true,
      });

      const { currentPeriodStart, currentPeriodEnd } = getSubscriptionPeriods(updatedSubscription);

      await updateSubscription(strapi, {
        providerSubscriptionId: updatedSubscription.id,

        subscriptionStatus: mapStripeStatus(updatedSubscription.status),

        providerCustomerId: getStripeObjectId(updatedSubscription.customer),

        currentPeriodStart,

        currentPeriodEnd,

        cancelAtPeriodEnd: updatedSubscription.cancel_at_period_end,

        metadata: removeScheduledPlanChange(subscription.metadata),
      });

      ctx.body = {
        data: {
          success: true,

          cancelAtPeriodEnd: updatedSubscription.cancel_at_period_end,

          currentPeriodEnd: currentPeriodEnd?.toISOString() ?? null,
        },
      };
    } catch (error: unknown) {
      console.error('CANCEL SUBSCRIPTION ERROR:', error);

      return ctx.internalServerError('Não foi possível cancelar a assinatura.');
    }
  },

  /**
   * =========================================================
   * POST /api/billing/reactivate
   * =========================================================
   */
  async reactivateSubscription(ctx: any) {
    const user = ctx.state.user;

    if (!user) {
      return ctx.unauthorized('Autenticação necessária.');
    }

    const subscription = await findUserStripeSubscription(strapi, user.id);

    if (!subscription) {
      return ctx.notFound('Assinatura não encontrada.');
    }

    try {
      const stripeSubscription = await stripe.subscriptions.retrieve(subscription.providerSubscriptionId);

      if (!stripeSubscription.cancel_at_period_end) {
        ctx.body = {
          data: {
            success: true,

            cancelAtPeriodEnd: false,

            currentPeriodEnd: subscription.currentPeriodEnd,
          },
        };

        return;
      }

      const updatedSubscription = await stripe.subscriptions.update(stripeSubscription.id, {
        cancel_at_period_end: false,
      });

      const { currentPeriodStart, currentPeriodEnd } = getSubscriptionPeriods(updatedSubscription);

      await updateSubscription(strapi, {
        providerSubscriptionId: updatedSubscription.id,

        subscriptionStatus: mapStripeStatus(updatedSubscription.status),

        providerCustomerId: getStripeObjectId(updatedSubscription.customer),

        currentPeriodStart,

        currentPeriodEnd,

        cancelAtPeriodEnd: updatedSubscription.cancel_at_period_end,
      });

      ctx.body = {
        data: {
          success: true,

          cancelAtPeriodEnd: false,

          currentPeriodEnd: currentPeriodEnd?.toISOString() ?? null,
        },
      };
    } catch (error: unknown) {
      console.error('REACTIVATE SUBSCRIPTION ERROR:', error);

      return ctx.internalServerError('Não foi possível reativar a assinatura.');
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

    if (!orderId || typeof orderId !== 'string' || !/^ORD-\d{8}-\d{6}$/.test(orderId)) {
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

        const session = await stripe.checkout.sessions.retrieve(checkoutSessionId);

        const paymentConfirmed = session.payment_status === 'paid' || session.payment_status === 'no_payment_required';

        if (!paymentConfirmed) {
          return ctx.notFound('Pedido não encontrado.');
        }

        ctx.status = 202;

        ctx.body = {
          data: {
            state: 'processing',

            orderId,
          },
        };

        return;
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
        } catch {
          //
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
      console.error('GET ORDER ERROR:', error);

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
      console.error('STRIPE SIGNATURE ERROR:', error);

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
            throw new Error('Metadata obrigatória não encontrada.');
          }

          const subscriptionId = getStripeObjectId(session.subscription);

          if (!subscriptionId) {
            throw new Error('Checkout concluído sem Subscription ID.');
          }

          const stripeSubscription = await stripe.subscriptions.retrieve(subscriptionId);

          if (stripeSubscription.status !== 'active' && stripeSubscription.status !== 'trialing') {
            break;
          }

          const { currentPeriodStart, currentPeriodEnd } = getSubscriptionPeriods(stripeSubscription);

          await activateSubscription(strapi, {
            userId,

            planDocumentId,

            priceDocumentId,

            orderId,

            orderCode,

            provider: 'stripe',

            providerCustomerId: getStripeObjectId(stripeSubscription.customer),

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

          if (pendingOrder) {
            await strapi.db.query('api::subscription.subscription').update({
              where: {
                id: pendingOrder.id,
              },

              data: {
                subscriptionStatus: 'expired',

                endedAt: new Date().toISOString(),
              },
            });
          }

          break;
        }

        /**
         * Também acontece quando uma fase
         * do Subscription Schedule entra
         * em vigor.
         */
        case 'customer.subscription.updated': {
          const subscription = event.data.object as Stripe.Subscription;

          await syncStripeSubscription(strapi, subscription);

          break;
        }

        case 'customer.subscription.pending_update_applied': {
          const subscription = event.data.object as Stripe.Subscription;

          await syncStripeSubscription(strapi, subscription);

          break;
        }

        case 'customer.subscription.pending_update_expired': {
          const eventSubscription = event.data.object as Stripe.Subscription;

          const subscription = await stripe.subscriptions.retrieve(eventSubscription.id);

          await syncStripeSubscription(strapi, subscription);

          break;
        }

        case 'customer.subscription.deleted': {
          const subscription = event.data.object as Stripe.Subscription;

          const localSubscription = await strapi.db.query('api::subscription.subscription').findOne({
            where: {
              providerSubscriptionId: subscription.id,
            },
          });

          if (localSubscription) {
            const { currentPeriodEnd } = getSubscriptionPeriods(subscription);

            await cancelSubscription(
              strapi,

              subscription.id,

              new Date(subscription.canceled_at ? subscription.canceled_at * 1000 : Date.now()),

              currentPeriodEnd ?? new Date(),
            );
          }

          break;
        }

        case 'invoice.paid': {
          const invoice = event.data.object as Stripe.Invoice;

          const subscriptionId = getInvoiceSubscriptionId(invoice);

          if (!subscriptionId) {
            break;
          }

          const subscription = await stripe.subscriptions.retrieve(subscriptionId);

          await syncStripeSubscription(strapi, subscription);

          break;
        }

        case 'invoice.payment_failed': {
          const invoice = event.data.object as Stripe.Invoice;

          const subscriptionId = getInvoiceSubscriptionId(invoice);

          if (!subscriptionId) {
            break;
          }

          const subscription = await stripe.subscriptions.retrieve(subscriptionId);

          await syncStripeSubscription(strapi, subscription);

          break;
        }

        /**
         * Se o schedule for liberado pelo
         * Dashboard ou pelo nosso endpoint,
         * removemos o downgrade local.
         */
        case 'subscription_schedule.released':
        case 'subscription_schedule.completed': {
          const schedule = event.data.object as Stripe.SubscriptionSchedule;

          const subscriptionId =
            getStripeObjectId(schedule.subscription) ?? getStripeObjectId(schedule.released_subscription);

          if (!subscriptionId) {
            break;
          }

          const localSubscription = await strapi.db.query('api::subscription.subscription').findOne({
            where: {
              providerSubscriptionId: subscriptionId,
            },
          });

          if (localSubscription && getScheduledPlanChange(localSubscription.metadata)) {
            await clearScheduledChangeLocally(strapi, localSubscription);
          }

          break;
        }

        default: {
          console.log(`Evento Stripe ignorado: ${event.type}`);

          break;
        }
      }

      ctx.status = 200;

      ctx.body = {
        received: true,
      };
    } catch (error: unknown) {
      console.error('\n===== STRIPE WEBHOOK ERROR =====');

      console.error('EVENT:', event.type);

      console.error('EVENT ID:', event.id);

      console.error(error);

      console.error('================================\n');

      return ctx.internalServerError('Erro ao processar webhook.');
    }
  },
};
