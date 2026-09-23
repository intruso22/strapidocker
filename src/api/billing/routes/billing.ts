export default {
  routes: [
    {
      method: 'POST',

      path: '/billing/checkout',

      handler: 'billing.createCheckout',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'POST',

      path: '/billing/change-plan',

      handler: 'billing.changePlan',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'POST',

      path: '/billing/cancel-plan-change',

      handler: 'billing.cancelPlanChange',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'GET',

      path: '/billing/subscription',

      handler: 'billing.getSubscription',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'POST',

      path: '/billing/cancel',

      handler: 'billing.cancelAtPeriodEnd',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'POST',

      path: '/billing/reactivate',

      handler: 'billing.reactivateSubscription',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'GET',

      path: '/billing/order/:orderId',

      handler: 'billing.getOrderResult',

      config: {
        policies: [],
        middlewares: [],
      },
    },

    {
      method: 'POST',

      path: '/billing/webhook',

      handler: 'billing.webhook',

      config: {
        auth: false,

        policies: [],
        middlewares: [],
      },
    },
  ],
};
