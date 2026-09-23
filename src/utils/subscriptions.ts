type SubscriptionStatus = 'pending' | 'active' | 'trialing' | 'past_due' | 'canceled' | 'expired' | 'unpaid';

type ActivateSubscriptionInput = {
  userId: number;

  planDocumentId: string;

  priceDocumentId?: string | null;

  orderId?: string | null;

  orderCode?: string | null;

  provider: string;

  providerCustomerId?: string | null;

  providerSubscriptionId: string;

  subscriptionStatus?: 'active' | 'trialing';

  currentPeriodStart?: Date | string | null;

  currentPeriodEnd?: Date | string | null;

  cancelAtPeriodEnd?: boolean;

  metadata?: Record<string, unknown> | null;
};

type UpdateSubscriptionInput = {
  providerSubscriptionId: string;

  subscriptionStatus?: SubscriptionStatus;

  providerCustomerId?: string | null;

  currentPeriodStart?: Date | string | null;

  currentPeriodEnd?: Date | string | null;

  cancelAtPeriodEnd?: boolean;

  canceledAt?: Date | string | null;

  endedAt?: Date | string | null;

  metadata?: Record<string, unknown> | null;

  planId?: number;

  priceId?: number;
};

const ACCESS_STATUSES: SubscriptionStatus[] = ['active', 'trialing', 'past_due'];

const ACCESS_STATUS_PRIORITY: Record<string, number> = {
  active: 3,
  trialing: 2,
  past_due: 1,
};

function normalizeDate(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toISOString();
}

async function getFreePlan(strapi: any) {
  const plans = await strapi.documents('api::plan.plan').findMany({
    filters: {
      slug: 'free',
      active: true,
    },

    limit: 1,
  });

  const freePlan = plans?.[0] ?? null;

  if (!freePlan) {
    throw new Error('Plano Gratuito não encontrado.');
  }

  return freePlan;
}

async function getPlanByDocumentId(strapi: any, documentId: string) {
  if (!documentId) {
    return null;
  }

  return strapi.documents('api::plan.plan').findOne({
    documentId,
  });
}

async function getPriceByDocumentId(strapi: any, documentId?: string | null) {
  if (!documentId) {
    return null;
  }

  return strapi.documents('api::plan-price.plan-price').findOne({
    documentId,

    populate: {
      plan: true,
    },
  });
}

async function setUserCurrentPlan(strapi: any, userId: number, plan: any) {
  if (!plan?.id) {
    throw new Error('Plano inválido ao atualizar currentPlan.');
  }

  const user = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: {
      id: userId,
    },
  });

  if (!user) {
    throw new Error(`Usuário ${userId} não encontrado.`);
  }

  await strapi.db.query('plugin::users-permissions.user').update({
    where: {
      id: userId,
    },

    data: {
      currentPlan: plan.id,
    },
  });

  const updatedUser = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: {
      id: userId,
    },

    populate: {
      currentPlan: true,
    },
  });

  if (!updatedUser?.currentPlan || updatedUser.currentPlan.id !== plan.id) {
    throw new Error(`Não foi possível atualizar currentPlan do usuário ${userId}.`);
  }

  return updatedUser;
}

export async function syncUserCurrentPlan(strapi: any, userId: number) {
  const subscriptions = await strapi.db.query('api::subscription.subscription').findMany({
    where: {
      user: userId,
    },

    populate: {
      plan: true,
      price: true,
    },

    orderBy: {
      createdAt: 'desc',
    },
  });

  const subscriptionsWithAccess = subscriptions
    .filter((subscription: any) => ACCESS_STATUSES.includes(subscription.subscriptionStatus) && subscription.plan)
    .sort((first: any, second: any) => {
      const firstPriority = ACCESS_STATUS_PRIORITY[first.subscriptionStatus] ?? 0;

      const secondPriority = ACCESS_STATUS_PRIORITY[second.subscriptionStatus] ?? 0;

      if (firstPriority !== secondPriority) {
        return secondPriority - firstPriority;
      }

      return new Date(second.createdAt).getTime() - new Date(first.createdAt).getTime();
    });

  const validSubscription = subscriptionsWithAccess[0];

  if (validSubscription?.plan) {
    await setUserCurrentPlan(strapi, userId, validSubscription.plan);

    return validSubscription.plan;
  }

  const freePlan = await getFreePlan(strapi);

  await setUserCurrentPlan(strapi, userId, freePlan);

  return freePlan;
}

export async function activateSubscription(strapi: any, input: ActivateSubscriptionInput) {
  const {
    userId,
    planDocumentId,
    priceDocumentId,
    orderId,
    orderCode,
    provider,
    providerCustomerId,
    providerSubscriptionId,

    subscriptionStatus = 'active',

    currentPeriodStart,
    currentPeriodEnd,

    cancelAtPeriodEnd = false,

    metadata = null,
  } = input;

  if (!userId) {
    throw new Error('userId não informado.');
  }

  if (!planDocumentId) {
    throw new Error('planDocumentId não informado.');
  }

  if (!providerSubscriptionId) {
    throw new Error('providerSubscriptionId não informado.');
  }

  const user = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: {
      id: userId,
    },
  });

  if (!user) {
    throw new Error(`Usuário ${userId} não encontrado.`);
  }

  const plan = await getPlanByDocumentId(strapi, planDocumentId);

  if (!plan) {
    throw new Error(`Plano ${planDocumentId} não encontrado.`);
  }

  if (!plan.active) {
    throw new Error(`Plano ${plan.name} está inativo.`);
  }

  const price = await getPriceByDocumentId(strapi, priceDocumentId);

  if (priceDocumentId && !price) {
    throw new Error(`Plan Price ${priceDocumentId} não encontrado.`);
  }

  if (price?.plan && price.plan.documentId !== plan.documentId) {
    throw new Error('O Plan Price informado não pertence ao plano informado.');
  }

  let existingSubscription = orderId
    ? await strapi.db.query('api::subscription.subscription').findOne({
        where: {
          orderId,
        },

        populate: {
          user: true,
          plan: true,
          price: true,
        },
      })
    : null;

  if (!existingSubscription) {
    existingSubscription = await strapi.db.query('api::subscription.subscription').findOne({
      where: {
        provider,
        providerSubscriptionId,
      },

      populate: {
        user: true,
        plan: true,
        price: true,
      },
    });
  }

  let subscription: any;

  if (existingSubscription) {
    if (existingSubscription.user?.id && existingSubscription.user.id !== userId) {
      throw new Error('O pedido pertence a outro usuário.');
    }

    subscription = await strapi.db.query('api::subscription.subscription').update({
      where: {
        id: existingSubscription.id,
      },

      data: {
        user: userId,

        plan: plan.id,

        price: price?.id ?? null,

        orderId: orderId ?? existingSubscription.orderId ?? null,

        orderCode: orderCode ?? existingSubscription.orderCode ?? null,

        provider,

        providerSubscriptionId,

        providerCustomerId: providerCustomerId ?? existingSubscription.providerCustomerId ?? null,

        subscriptionStatus,

        currentPeriodStart: normalizeDate(currentPeriodStart),

        currentPeriodEnd: normalizeDate(currentPeriodEnd),

        cancelAtPeriodEnd,

        canceledAt: null,

        endedAt: null,

        metadata: metadata ?? existingSubscription.metadata ?? null,
      },
    });
  } else {
    subscription = await strapi.db.query('api::subscription.subscription').create({
      data: {
        user: userId,

        plan: plan.id,

        price: price?.id ?? null,

        orderId: orderId ?? null,

        orderCode: orderCode ?? null,

        provider,

        providerCustomerId: providerCustomerId ?? null,

        providerSubscriptionId,

        subscriptionStatus,

        currentPeriodStart: normalizeDate(currentPeriodStart),

        currentPeriodEnd: normalizeDate(currentPeriodEnd),

        cancelAtPeriodEnd,

        canceledAt: null,

        endedAt: null,

        metadata,
      },
    });
  }

  await setUserCurrentPlan(strapi, userId, plan);

  return subscription;
}

export async function updateSubscription(strapi: any, input: UpdateSubscriptionInput) {
  const {
    providerSubscriptionId,
    subscriptionStatus,
    providerCustomerId,
    currentPeriodStart,
    currentPeriodEnd,
    cancelAtPeriodEnd,
    canceledAt,
    endedAt,
    metadata,
    planId,
    priceId,
  } = input;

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

  if (!existingSubscription) {
    throw new Error(`Subscription ${providerSubscriptionId} não encontrada.`);
  }

  const data: Record<string, unknown> = {};

  if (subscriptionStatus !== undefined) {
    data.subscriptionStatus = subscriptionStatus;
  }

  if (providerCustomerId !== undefined) {
    data.providerCustomerId = providerCustomerId;
  }

  if (currentPeriodStart !== undefined) {
    data.currentPeriodStart = normalizeDate(currentPeriodStart);
  }

  if (currentPeriodEnd !== undefined) {
    data.currentPeriodEnd = normalizeDate(currentPeriodEnd);
  }

  if (cancelAtPeriodEnd !== undefined) {
    data.cancelAtPeriodEnd = cancelAtPeriodEnd;
  }

  if (canceledAt !== undefined) {
    data.canceledAt = normalizeDate(canceledAt);
  }

  if (endedAt !== undefined) {
    data.endedAt = normalizeDate(endedAt);
  }

  if (metadata !== undefined) {
    data.metadata = metadata;
  }

  if (planId !== undefined) {
    data.plan = planId;
  }

  if (priceId !== undefined) {
    data.price = priceId;
  }

  const subscription = await strapi.db.query('api::subscription.subscription').update({
    where: {
      id: existingSubscription.id,
    },

    data,
  });

  if (existingSubscription.user?.id) {
    await syncUserCurrentPlan(strapi, existingSubscription.user.id);
  }

  return subscription;
}

export async function markCancelAtPeriodEnd(strapi: any, providerSubscriptionId: string, cancelAtPeriodEnd = true) {
  const subscription = await strapi.db.query('api::subscription.subscription').findOne({
    where: {
      providerSubscriptionId,
    },
  });

  if (!subscription) {
    throw new Error(`Subscription ${providerSubscriptionId} não encontrada.`);
  }

  return strapi.db.query('api::subscription.subscription').update({
    where: {
      id: subscription.id,
    },

    data: {
      cancelAtPeriodEnd,
    },
  });
}

export async function markSubscriptionPastDue(strapi: any, providerSubscriptionId: string) {
  return updateSubscription(strapi, {
    providerSubscriptionId,

    subscriptionStatus: 'past_due',
  });
}

export async function markSubscriptionUnpaid(strapi: any, providerSubscriptionId: string) {
  return updateSubscription(strapi, {
    providerSubscriptionId,

    subscriptionStatus: 'unpaid',
  });
}

export async function expireSubscription(
  strapi: any,
  providerSubscriptionId: string,
  endedAt: Date | string = new Date(),
) {
  return updateSubscription(strapi, {
    providerSubscriptionId,

    subscriptionStatus: 'expired',

    cancelAtPeriodEnd: false,

    endedAt,
  });
}

export async function cancelSubscription(
  strapi: any,
  providerSubscriptionId: string,
  canceledAt: Date | string = new Date(),
  endedAt?: Date | string | null,
) {
  return updateSubscription(strapi, {
    providerSubscriptionId,

    subscriptionStatus: 'canceled',

    cancelAtPeriodEnd: false,

    canceledAt,

    endedAt: endedAt ?? canceledAt,
  });
}
