const FREE_PLAN_SLUG = 'free';

function getDefaultValueForType(type: string) {
  switch (type) {
    case 'boolean':
      return false;

    case 'number':
    case 'string':
    case 'json':
    default:
      return null;
  }
}

function resolvePlanFeatureValue(planFeature: any) {
  const feature = planFeature?.feature;

  if (!feature) {
    return null;
  }

  if (!planFeature.enabled) {
    return getDefaultValueForType(feature.type);
  }

  if (feature.type === 'boolean') {
    return true;
  }

  const storedValue = planFeature.value;

  let rawValue: any = storedValue;

  // Aceita:
  // { "value": 100 }
  //
  // e também:
  // 100
  if (
    storedValue !== null &&
    typeof storedValue === 'object' &&
    !Array.isArray(storedValue) &&
    Object.prototype.hasOwnProperty.call(storedValue, 'value')
  ) {
    rawValue = storedValue.value;
  }

  switch (feature.type) {
    case 'number': {
      if (rawValue === null || rawValue === undefined || rawValue === '') {
        return null;
      }

      const numberValue = Number(rawValue);

      return Number.isFinite(numberValue) ? numberValue : null;
    }

    case 'string':
      if (rawValue === null || rawValue === undefined) {
        return null;
      }

      return String(rawValue);

    case 'json':
      return rawValue ?? null;

    default:
      return rawValue ?? null;
  }
}

async function getActiveFeatures(strapi: any) {
  return strapi.documents('api::feature.feature').findMany({
    status: 'published',

    filters: {
      active: true,
    },

    fields: ['name', 'code', 'type', 'active'],
  });
}

async function getPlanByDocumentId(strapi: any, documentId: string) {
  if (!documentId) {
    return null;
  }

  return strapi.documents('api::plan.plan').findOne({
    documentId,

    status: 'published',

    populate: {
      plan_features: {
        filters: {
          enabled: true,
        },

        populate: {
          feature: {
            fields: ['name', 'code', 'type', 'active'],
          },
        },
      },
    },
  });
}

async function getFreePlan(strapi: any) {
  return strapi.documents('api::plan.plan').findFirst({
    status: 'published',

    filters: {
      slug: FREE_PLAN_SLUG,
      active: true,
    },

    populate: {
      plan_features: {
        filters: {
          enabled: true,
        },

        populate: {
          feature: {
            fields: ['name', 'code', 'type', 'active'],
          },
        },
      },
    },
  });
}

export async function getEffectivePlan(strapi: any, userId: number) {
  if (!userId) {
    return getFreePlan(strapi);
  }

  const user = await strapi.db.query('plugin::users-permissions.user').findOne({
    where: {
      id: userId,
    },

    populate: {
      currentPlan: true,
    },
  });

  if (!user?.currentPlan?.documentId) {
    return getFreePlan(strapi);
  }

  const currentPlan = await getPlanByDocumentId(strapi, user.currentPlan.documentId);

  if (!currentPlan || currentPlan.active === false) {
    return getFreePlan(strapi);
  }

  return currentPlan;
}

export async function getUserEntitlements(strapi: any, userId: number) {
  const [allFeatures, plan] = await Promise.all([getActiveFeatures(strapi), getEffectivePlan(strapi, userId)]);

  const features: Record<string, any> = {};

  for (const feature of allFeatures) {
    features[feature.code] = getDefaultValueForType(feature.type);
  }

  for (const planFeature of plan?.plan_features ?? []) {
    const feature = planFeature.feature;

    if (!feature) {
      continue;
    }

    if (feature.active === false) {
      continue;
    }

    if (!feature.code) {
      continue;
    }

    features[feature.code] = resolvePlanFeatureValue(planFeature);
  }

  return {
    plan: plan
      ? {
          id: plan.id,
          documentId: plan.documentId,
          name: plan.name,
          slug: plan.slug,
        }
      : null,

    features,
  };
}

export async function hasFeature(strapi: any, userId: number, featureCode: string) {
  const entitlements = await getUserEntitlements(strapi, userId);

  return entitlements.features[featureCode] === true;
}

export async function getFeatureValue(strapi: any, userId: number, featureCode: string) {
  const entitlements = await getUserEntitlements(strapi, userId);

  return Object.prototype.hasOwnProperty.call(entitlements.features, featureCode)
    ? entitlements.features[featureCode]
    : null;
}
