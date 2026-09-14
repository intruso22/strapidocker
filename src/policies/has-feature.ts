import { hasFeature } from '../utils/entitlements';

export default async (policyContext: any, config: any, { strapi }: any) => {
  const user = policyContext.state.user;

  if (!user) {
    return false;
  }

  const featureCode = config?.feature;

  if (!featureCode) {
    strapi.log.error('global::has-feature foi chamada sem config.feature');

    return false;
  }

  try {
    return await hasFeature(strapi, user.id, featureCode);
  } catch (error) {
    strapi.log.error(`Erro ao validar feature "${featureCode}":`, error);

    return false;
  }
};
