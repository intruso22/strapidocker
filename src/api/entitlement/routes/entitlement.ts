export default {
  routes: [
    {
      method: 'GET',
      path: '/me/entitlements',
      handler: 'entitlement.me',

      config: {
        policies: [],
        middlewares: [],
      },
    },
  ],
};
